import type { BriefingModelId } from '@/application/analysis/briefingModel';
import type { KeyPolicy } from '@/domain/keyRouting';
import type { CacheProvider } from '@/domain/ports/cache';
import type { ActiveModelId, Tier } from '@/domain/types';

/** 분석 AI 호출 옵션. worker의 11개 positional 인자를 옵션 객체로 대체한다. */
export interface CallAnalysisAiOptions {
    prompt: string;
    model: ActiveModelId;
    /**
     * 호출자가 이미 게이팅한 tier. `undefined`면 tier 검사를 생략하고
     * 서버 키/BYOK 판정만 수행한다(`shouldUseServerKey`).
     */
    tier?: Tier;
    /** BYOK. 서버 키를 쓰지 않는 경로(byok 등급 모델 + non-pro tier)에서 필수. */
    userApiKey?: string;
    /**
     * Which key pays for this call. Default `'tier'` (the pre-existing routing:
     * server key for free/member models, `userApiKey` for byok-class models on
     * non-pro tiers). `'byok-only'` always uses `userApiKey` — see
     * {@link KeyPolicy}. Under `'byok-only'`:
     *
     * - a missing/empty `userApiKey` throws `UserApiKeyMissingError` before any
     *   provider call;
     * - no server key is read anywhere in the call, and
     *   `fallbackOnProviderFailure` is ignored (the DeepSeek→gpt-6-luna fallback
     *   would bill the server's OpenAI key);
     * - `tier` no longer influences key selection.
     */
    keyPolicy?: KeyPolicy;
    signal?: AbortSignal;
    system?: string;
    responseSchema?: unknown;
    seed?: number;
    /**
     * "깊은 생각" 토글. `false`=모델 스펙의 `reasoning.off`, `true`=`reasoning.on`,
     * `undefined`=스펙의 `reasoning.default`.
     *
     * `false`가 곧 "추론 없음"은 아니다 — 완전히 끄지 못하는 모델이 있다
     * (`supportsHardOff` 참고). tier 강제(free→false)는 호출 측 책임이다.
     */
    reasoning?: boolean;
    /**
     * 로그 상관용 식별자. 이전에는 `jobId`였으나 job 큐가 제거되면서 이름만 남으면
     * 거짓이 되므로 개명했다. AI 호출 자체에는 영향을 주지 않는다.
     */
    correlationId?: string;
    /**
     * When `true`, a server-key DeepSeek call that fails for provider reasons is
     * retried once on the fallback model (`gpt-6-luna`, server OpenAI key). **Off by default.** Only callers
     * where the user cannot choose the model (SEO prewarm, the ai.siglens.io agent)
     * set it — a user-chosen model must not change silently; its failure should
     * surface so the user can switch models (product decision).
     *
     * Ignored when `keyPolicy` is `'byok-only'`.
     */
    fallbackOnProviderFailure?: boolean;
}

/**
 * 브리핑 AI 호출 옵션.
 *
 * 브리핑은 tier/BYOK 개념이 없이 항상 서버 키를 쓴다 — `callAnalysisAi`를 재사용하면
 * tier가 undefined일 때 non-free 모델이 BYOK 경로를 타서 브리핑이 깨진다
 * (예: gemini-4-argon override).
 */
export interface CallBriefingAiOptions {
    prompt: string;
    /** 요청된 모델(임의 값 허용). 브리핑 불가 모델이면 `fallbackModel`로 degrade된다. */
    requestedModel?: unknown;
    /**
     * 브리핑 가능 기본 모델. `BriefingModelId`(gemini | deepseek)로 제한되므로
     * claude/gpt를 fallback으로 넘기면 컴파일 단계에서 걸린다.
     */
    fallbackModel: BriefingModelId;
    signal?: AbortSignal;
    correlationId?: string;
}

/** @internal Knobs for `dedupeGeneration`; defaults suit LLM generations. */
export interface GenerationDedupeOptions {
    /**
     * Aborts a peer's wait (rejects with the signal's reason), same as an
     * aborted LLM call. In-process joiners share the FIRST caller's run, so
     * only that caller's signal is observed — see `dedupeGeneration`.
     */
    signal?: AbortSignal;
    /**
     * Key for the IN-PROCESS join only; defaults to `cacheKey`. The Redis
     * lock/result keys always derive from `cacheKey` so instances still
     * coordinate. See `resolveInFlightKey`.
     */
    inFlightKey?: string;
    /** Upper bound on waiting for a peer; defaults to `GENERATION_WAIT_MAX_MS`. */
    maxWaitMs?: number;
    /** Delay between checks; defaults to `GENERATION_POLL_INTERVAL_MS`. */
    pollIntervalMs?: number;
    /**
     * Whether a raw output is safe to hand to a peer: the winner publishes only
     * accepted output, and a waiter that reads output failing it generates
     * itself instead. Defaults to `isStrictJson` — strict enough that every
     * caller's own parse (`JSON.parse` or the fence-tolerant `parseLlmPayload`)
     * succeeds on it.
     */
    accept?: (raw: string) => boolean;
}

/** @internal Shape the winner publishes for waiting peers. */
export interface PublishedGeneration {
    raw: string;
}

/** @internal A provider that can take a cross-instance lock. */
export interface LockingCacheProvider extends CacheProvider {
    setIfAbsent: NonNullable<CacheProvider['setIfAbsent']>;
}

/**
 * @internal Outcome of trying to take the lock. `failOpen` is a Redis error
 * while claiming: this instance generates without a lock and must not release
 * anything, because it owns nothing.
 */
export type LockClaim =
    | { kind: 'owned'; token: string }
    | { kind: 'contended' }
    | { kind: 'failOpen' };

/** @internal The analyses that can be handed off to a consumer's own model. */
export type AnalysisHandoffKind =
    | 'technical'
    | 'news'
    | 'options'
    | 'fundamental'
    | 'financials'
    | 'congress'
    | 'investorFlows'
    | 'overall';

/**
 * An analysis stopped right before the model call, for a consumer whose own model writes the
 * reply. Send `system`, `prompt` and `responseSchema` to that model, keep `state`, and pass
 * both the state and the reply to `completeAnalysisHandoff`.
 */
export interface PromptHandoff {
    status: 'ready';
    /** The system message the run function would send. */
    system: string;
    /** The user message the run function would send. */
    prompt: string;
    /** JSON schema the reply must follow. */
    responseSchema: Readonly<Record<string, unknown>>;
    /** Prompt-template generation, so stored handoffs can be grouped. */
    promptVersion: string;
    /**
     * Opaque string `completeAnalysisHandoff` needs. Keep it on the server: it is trusted as
     * is, so a caller that could edit it could change the computed parts of the analysis.
     */
    state: string;
}

/** The reply cannot be used; `reason` says why and the same state takes a corrected one. */
export interface HandoffAnswerRejected {
    status: 'invalid_answer';
    reason: string;
}

/** The state cannot be finished by this version; prepare a new handoff. */
export interface HandoffStaleState {
    status: 'stale_state';
}
