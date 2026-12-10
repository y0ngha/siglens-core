import type { CallAnalysisAiOptions } from '@/application/analysis/types';
import { MODEL_SPECS, supportsHardOff } from '@/domain/analysis/modelSpecs';
import { defaultableResponseKeys } from '@/domain/analysis/responseSchemas';
import type { ActiveModelId, ModelSpec } from '@/domain/types';
import { resolveReasoningConfig } from '@/domain/types';
import type {
    ChatGPTModelId,
    ClaudeModelId,
    DeepSeekModelId,
    GeminiModelId,
} from '@/domain/analysis/modelSpecs';
import { UserApiKeyMissingError } from '@/application/byok/errors';
import { isByokOnly, shouldUseServerKey } from '@/domain/keyRouting';
import { getProviderForModel } from '@/domain/llm/providers';
import { normalizeJsonResponse } from '@/infrastructure/ai/normalizeJsonResponse';
import { callClaudeWithRetry } from '@/infrastructure/ai/retry/anthropicRetry';
import { callDeepSeekWithRetry } from '@/infrastructure/ai/retry/deepseekRetry';
import { callGeminiWithRetry } from '@/infrastructure/ai/retry/geminiRetry';
import { callChatGPTWithRetry } from '@/infrastructure/ai/retry/openaiRetry';
import { resolveServerApiKey } from '@/infrastructure/ai/serverKeys';

/**
 * 비용/CPU 안전 상한 — provider가 5xx/429로 지속 degrade할 때 누적 재시도 지연을 제한한다.
 *
 * ⚠️ 이 cap은 **Gemini·DeepSeek 경로와 DeepSeek 장애 때의 제공사 폴백 호출**(`DEEPSEEK_FALLBACK_MODEL`)에만
 * 적용된다. 그 밖의 Claude/ChatGPT 호출은 `abortIfCumulativeDelayReachesMs` 없이 호출되어 의도적으로
 * `withRetry`의 default 5분 상한을 유지한다. 향후 유지보수자가 "누락된 cap"으로 오인해 추가하지 않도록
 * 명시한다.
 */
const ANALYSIS_MAX_RETRY_DELAY_MS = 30_000;

/**
 * Model a failed server-key DeepSeek analysis is retried on, once.
 *
 * DeepSeek is the default free-tier analysis provider, so when it degrades the
 * whole prewarm and every free analysis degrades with it — it has gone silent for an hour,
 * and prewarm batches hit their deadline with nothing harvested. OpenAI is a separate vendor,
 * already a server-key analysis model with the same response contract.
 *
 * Why `gpt-6-luna` (product decision, real-LLM A/B over 8 analyses against
 * `gemini-3.8-flash`): about 8x cheaper, about 1.75x faster, 0 ungrounded plan prices
 * against 2, and equal schema validity.
 *
 * Cost is $0.10 in / $0.50 out per 1M tokens. Its off state is reasoning effort
 * 'none' (hardOff true), so the fallback spends no thinking tokens unless the
 * caller passed `reasoning: true`. The fallback key is the server key of the
 * fallback model's own provider (`OPENAI_API_KEY`).
 *
 * @internal
 */
export const DEEPSEEK_FALLBACK_MODEL: ActiveModelId = 'gpt-6-luna';

/**
 * Whether a DeepSeek failure is worth one attempt on the fallback provider.
 *
 * Yes for provider trouble — stall watchdog, exhausted 5xx/429 retries, network
 * errors without an HTTP status, truncation or empty output. No for a 4xx other
 * than 429: that is a malformed request (bad schema, oversized prompt), and a
 * second vendor would reject or mangle the same request.
 */
function isFallbackEligible(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return true;
    const status = (error as { status?: unknown }).status;
    if (typeof status !== 'number') return true;
    return status === 429 || status >= 500;
}

/**
 * Models already warned about via {@link warnPartialHardOff}, so a batch of
 * calls on the same model logs once instead of once per item.
 */
const warnedPartialHardOffModels = new Set<string>();

/**
 * Log, at most once per model, that `reasoning: false` could not fully disable
 * reasoning.
 *
 * The call still succeeds — the model runs at the lowest strength it accepts —
 * but it keeps spending thinking tokens, so a caller that assumed "off means
 * zero" would be wrong about both cost and latency.
 *
 * @param model - A model whose spec sets `hardOff: false`.
 */
function warnPartialHardOff(model: string): void {
    if (warnedPartialHardOffModels.has(model)) return;
    warnedPartialHardOffModels.add(model);
    console.warn(
        `[callAnalysisAi] reasoning:false only partially honored — "${model}" cannot disable reasoning; using its lowest supported level instead.`
    );
}

/** @internal Test helper — clears the once-per-model warning set. */
export function _resetPartialHardOffWarningsForTest(): void {
    warnedPartialHardOffModels.clear();
}

/**
 * 분석용 AI 호출 — provider 라우팅, `reasoning` 해석, 재시도, JSON 정규화를 포함한다.
 *
 * `reasoning`은 provider별로 번역되지 않는다. 각 모델 스펙이 두 상태를 모두
 * 들고 있고(`ReasoningModes`), `resolveReasoningConfig`가 그중 하나를 골라
 * 어댑터에 그대로 넘긴다:
 *
 * - `reasoning === false` → `spec.reasoning.off`
 * - `reasoning === true` → `spec.reasoning.on`
 * - `reasoning === undefined` → `spec.reasoning.default`가 가리키는 쪽
 *
 * ⚠️ `false`가 "추론 없음"을 보장하지는 않는다. 일부 모델은 완전 비활성이
 * 불가능해 `off`가 최저 강도일 뿐이며, 그 경우 모델당 1회 경고를 남긴다
 * (`supportsHardOff` 참고).
 */
export async function callAnalysisAi(
    options: CallAnalysisAiOptions
): Promise<string> {
    const {
        prompt,
        model,
        tier,
        userApiKey,
        keyPolicy,
        signal,
        system,
        responseSchema,
        seed,
        reasoning,
        correlationId,
        fallbackOnProviderFailure = false,
    } = options;

    // 레지스트리에 없는 id(퇴역했거나 타입을 지우고 넘어온 값)는 키 정책과 무관하게
    // provider 호출 전에 이름을 밝혀 거절한다 — 그렇지 않으면 `supportsHardOff`나
    // 디스패치에서 "Cannot read properties of undefined"로 죽는다.
    if (!Object.hasOwn(MODEL_SPECS, model)) {
        throw new Error(`[callAnalysisAi] Unknown model: ${model}`);
    }

    // `byok-only` never reaches `resolveServerApiKey`: `shouldUseServerKey`
    // answers false for every model and tier, so the server-key branch below —
    // and the fallback in `generate`, which is gated on `useServerKey` — are
    // unreachable. An empty key is treated as missing there (a blank header
    // would only surface later as an opaque provider 401).
    const useServerKey = shouldUseServerKey(model, tier, keyPolicy);
    const apiKey = useServerKey
        ? resolveServerApiKey(getProviderForModel(model))
        : userApiKey;

    if (apiKey === undefined || (isByokOnly(keyPolicy) && apiKey === '')) {
        throw new UserApiKeyMissingError();
    }

    // 추론 OFF를 요청했지만 모델이 완전히 끄지 못하는 경우(`hardOff: false`)를
    // 모델당 한 번 알린다. 요청은 성공하되 사고 토큰이 계속 소비된다.
    if (reasoning === false && !supportsHardOff(model)) {
        warnPartialHardOff(model);
    }

    const defaultable = defaultableResponseKeys(responseSchema);
    const raw = await generate();
    if (raw.trim() === '') {
        throw new Error('AI returned an empty response');
    }
    try {
        return normalizeJsonResponse(raw, responseSchema, defaultable);
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        // One fresh generation when the provider returned text that no salvage step
        // could turn into JSON. The provider retry wrappers only retry transport and
        // status errors, so before this a malformed-but-200 response failed the whole
        // analysis — 41 prewarm units in one night after DeepSeek moved to the
        // Responses API. A second sample is independent of the first, so one retry
        // clears the intermittent case without masking a systematic one: a model
        // that always emits broken JSON still fails here, visibly.
        console.warn(
            '[callAnalysisAi] response was not parseable JSON; regenerating once',
            // `reason` separates a plain parse failure (`SyntaxError`) from an answer
            // that parsed but lacked schema keys (`IncompleteJsonResponseError`), so a
            // rise in either one is visible in the logs without reading messages.
            {
                model,
                correlationId,
                reason: error.name,
                message: error.message,
            }
        );
        const retried = await generate();
        if (retried.trim() === '') {
            throw new Error('AI returned an empty response');
        }
        return normalizeJsonResponse(retried, responseSchema, defaultable);
    }

    /**
     * {@link dispatch} on the requested model, with one {@link DEEPSEEK_FALLBACK_MODEL}
     * attempt when a server-key DeepSeek call fails for provider reasons — only when
     * the caller opted in with `fallbackOnProviderFailure` (model not user-chosen).
     *
     * Server key only: a BYOK user chose and pays for DeepSeek, so silently billing
     * our fallback-provider key instead would be wrong in both directions. A caller abort is
     * final, and a missing fallback-provider key (`OPENAI_API_KEY`) rethrows the original DeepSeek error — the
     * fallback must never hide the real failure behind a config error.
     *
     * Callers still record usage under the **requested** model. That row is request
     * accounting (per-user daily quota/abuse, `usageLogRepository`), and the user
     * asked for DeepSeek — a provider outage must not move the request into another
     * model's quota. Which model actually generated and was billed is recorded by
     * the provider `[Usage]` telemetry (same `correlationId`) and the warn below.
     */
    async function generate(): Promise<string> {
        try {
            return await dispatch(model, apiKey as string);
        } catch (error) {
            if (
                !fallbackOnProviderFailure ||
                MODEL_SPECS[model].provider !== 'deepseek' ||
                !useServerKey ||
                signal?.aborted === true ||
                !isFallbackEligible(error)
            ) {
                throw error;
            }
            let fallbackKey: string;
            try {
                fallbackKey = resolveServerApiKey(
                    getProviderForModel(DEEPSEEK_FALLBACK_MODEL)
                );
            } catch {
                throw error;
            }
            console.warn(
                '[callAnalysisAi] DeepSeek failed; retrying once on fallback model',
                {
                    model,
                    fallbackModel: DEEPSEEK_FALLBACK_MODEL,
                    correlationId,
                    message:
                        error instanceof Error ? error.message : String(error),
                }
            );
            return dispatch(DEEPSEEK_FALLBACK_MODEL, fallbackKey, {
                capRetryDelay: true,
            });
        }
    }

    function dispatch(
        targetModel: ActiveModelId,
        key: string,
        { capRetryDelay = false }: { readonly capRetryDelay?: boolean } = {}
    ): Promise<string> {
        // 스펙이 OFF/ON 두 상태를 모두 들고 있어 provider별 번역 분기가 필요 없다.
        // `resolveReasoningConfig`가 호출자의 `reasoning`(또는 스펙 기본)을 해석해
        // 그 provider가 이해하는 설정을 그대로 돌려준다. 이 덕분에
        // `reasoning === true`가 전 provider에서 스펙을 오버라이드한다 — 예전에는
        // DeepSeek만 그랬고, 그래서 스펙 기본이 OFF가 되면 토글을 켜도 아무 일도
        // 일어나지 않았다.
        const spec: ModelSpec = MODEL_SPECS[targetModel];

        switch (spec.provider) {
            case 'claude':
                return callClaudeWithRetry(
                    prompt,
                    targetModel as ClaudeModelId,
                    key,
                    {
                        signal,
                        system,
                        responseSchema,
                        jobId: correlationId,
                        reasoning: resolveReasoningConfig(
                            spec.reasoning,
                            reasoning
                        ),
                    }
                );
            case 'chatgpt':
                return callChatGPTWithRetry(
                    prompt,
                    targetModel as ChatGPTModelId,
                    key,
                    {
                        signal,
                        // 제공사 폴백 호출만 상한을 건다(장애 중에 도는 경로라 프리웜 마감과 겹친다).
                        ...(capRetryDelay
                            ? {
                                  abortIfCumulativeDelayReachesMs:
                                      ANALYSIS_MAX_RETRY_DELAY_MS,
                              }
                            : {}),
                        system,
                        responseSchema,
                        jobId: correlationId,
                        reasoning: resolveReasoningConfig(
                            spec.reasoning,
                            reasoning
                        ),
                    }
                );
            case 'gemini':
                return callGeminiWithRetry(
                    prompt,
                    targetModel as GeminiModelId,
                    key,
                    {
                        signal,
                        abortIfCumulativeDelayReachesMs:
                            ANALYSIS_MAX_RETRY_DELAY_MS,
                        system,
                        responseSchema,
                        seed,
                        jobId: correlationId,
                        levelRef: {
                            current: resolveReasoningConfig(
                                spec.reasoning,
                                reasoning
                            ).level,
                        },
                    }
                );
            case 'deepseek':
                return callDeepSeekWithRetry(
                    prompt,
                    targetModel as DeepSeekModelId,
                    key,
                    {
                        signal,
                        // DeepSeek은 free/server-key 모델(모든 tier 사용 가능)이라 Gemini free
                        // 경로와 동일한 리스크 프로파일 — 같은 30s cap을 적용한다.
                        abortIfCumulativeDelayReachesMs:
                            ANALYSIS_MAX_RETRY_DELAY_MS,
                        system,
                        responseSchema,
                        jobId: correlationId,
                        reasoning: resolveReasoningConfig(
                            spec.reasoning,
                            reasoning
                        ),
                    }
                );
        }
    }
}
