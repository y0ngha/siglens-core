import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { dedupeGeneration } from '@/application/analysis/generationLock';
import { DEEPSEEK_V4_1_FLASH_MODEL } from '@/application/chat/constants';
import {
    buildUserApiKeyRequiredError,
    isUserApiKeyGateDeniedAt,
    resolveInFlightKey,
} from '@/application/byok/gate';
import {
    buildUsageLimitError,
    checkAnalysisUsageAllowed,
    recordAnalysisUsageSafely,
} from '@/application/usage';
import type {
    RunFundamentalAnalysisResult,
    SubmitFundamentalAnalysisLimitError,
    SubmitFundamentalAnalysisOptions,
} from '@/application/fundamental/types';
import {
    assembleFundamentalRun,
    completeFundamentalRun,
    isEmptyFundamentalAnalysis,
} from '@/application/fundamental/fundamentalRun';
import { normalizeFundamentalAnalysisResponse } from '@/domain/analysis/normalizeFundamental';
import { FUNDAMENTAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { isActiveModelId } from '@/domain/analysis/modelSpecs';
import { DEFAULT_TIER, TIER_CONFIG } from '@/domain/tier';
import {
    buildFundamentalCacheKey,
    FUNDAMENTAL_CACHE_TTL_SECONDS,
} from '@/infrastructure/cache/config';
import { resolveCacheProvider } from '@/application/shared/resolveCacheProvider';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';
import { loadSkillsCached } from '@/infrastructure/skills/loader';
import { skillCatalogKeyPart } from '@/infrastructure/skills/sampling';
import type {
    ActiveModelId,
    FundamentalAnalysisResponse,
} from '@/domain/types';

/**
 * Run a fundamental analysis end-to-end: tier gate → cache lookup → provider
 * fetch → LLM call → normalisation → cache write → return.
 *
 * The caller * awaits a single promise; no job IDs, no Redis meta, no polling loop.
 *
 * Concurrent calls sharing the same in-flight key are deduplicated via
 * `dedupeGeneration` (in-process and cross-instance): only one LLM call fires; all waiting callers
 * with that key receive the same result.
 * "Same in-flight key" means the same `cacheKey` for `keyPolicy: 'tier'` (the
 * default), and the same `cacheKey` plus the same `userApiKey` (scoped by a hash,
 * never the raw key) for `'byok-only'` — callers on other keys or policies
 * neither join this run nor receive its result or failure.
 *
 * Pass `options.signal` (e.g. `request.signal` from the SSE route handler)
 * so a dropped connection aborts the in-flight LLM call.
 *
 * @throws If the provider fetch or normalisation fails (network, 5xx, abort).
 *   Gate denials (BYOK, usage limit, fetch error) are returned as
 *   discriminated-union variants, not thrown.
 */
export async function runFundamentalAnalysis(
    options: SubmitFundamentalAnalysisOptions
): Promise<RunFundamentalAnalysisResult> {
    const { symbol, modelId, dataProvider } = options;
    const usage = options.usage;
    const occurredAt = options.now ?? usage?.occurredAt ?? new Date();

    const tier = options.tier ?? DEFAULT_TIER;
    const tierConfig = options.tierConfig ?? TIER_CONFIG;

    // ── 0a. BYOK gate (tier + premium model + no userApiKey) ──
    if (
        isUserApiKeyGateDeniedAt(
            'before-cache',
            tier,
            modelId,
            tierConfig,
            options.userApiKey,
            options.keyPolicy
        )
    ) {
        return buildUserApiKeyRequiredError(tier, modelId);
    }

    // ── 0b. Usage limit check ──
    // Only when both tier and usage are provided.
    if (options.tier !== undefined && usage !== undefined) {
        const allowed = await checkAnalysisUsageAllowed(
            usage,
            tier,
            occurredAt,
            tierConfig
        );
        if (!allowed) {
            const limitError: SubmitFundamentalAnalysisLimitError = {
                status: 'error',
                code: 'usage_limit_exceeded',
                error: buildUsageLimitError('analysisPerDay', tier),
            };
            return limitError;
        }
    }

    // Skills are loaded once; the same load serves both the catalog fingerprint
    // (cache key) and prompt assembly. `skillsDegraded` reflects THIS load.
    const skillsResult = await loadSkillsCached();
    const skillKeyPart = skillCatalogKeyPart(tier, skillsResult.skills);

    const cacheKey = buildFundamentalCacheKey(
        symbol,
        modelId,
        skillKeyPart,
        options.reasoning,
        options.locale
    );
    const cache = resolveCacheProvider(options.cache);

    if (!options.force && cache !== null) {
        try {
            const cached =
                await cache.get<FundamentalAnalysisResponse>(cacheKey);
            if (cached !== null) {
                const result = normalizeFundamentalAnalysisResponse(cached);
                // Treat an empty conclusion as a cache miss — a blank result is
                // worse than re-running the analysis and should not be billed.
                if (result.overallConclusionKo) {
                    await recordAnalysisUsageSafely(usage, modelId, occurredAt);
                    return { status: 'cached', result };
                }
            }
        } catch (error) {
            console.error('[RunFundamental] Cache read failed:', error);
        }
    }

    if (options.skipEnqueueIfMiss) {
        return { status: 'miss_no_trigger' };
    }

    // byok-only key gate: after the cache read (a cached result is served
    // keyless), before any provider fetch or Redis lock. Under the default
    // policy the gate stays at the top, unchanged.
    if (
        isUserApiKeyGateDeniedAt(
            'after-cache',
            tier,
            modelId,
            tierConfig,
            options.userApiKey,
            options.keyPolicy
        )
    ) {
        return buildUserApiKeyRequiredError(tier, modelId);
    }

    const assembled = await assembleFundamentalRun({
        symbol,
        dataProvider,
        occurredAt,
        currentPrice: options.currentPrice,
        skills: skillsResult.skills,
        tier,
        locale: options.locale,
        currency: options.currency,
    });
    if (assembled.status === 'error') return assembled;
    const { system, prompt } = assembled;

    // callModelId resolves the actual ActiveModelId for the AI call.
    // Deprecated model strings live in ModelId but not in MODEL_SPECS; guard
    // them out so callAnalysisAi receives only a valid, dispatchable model.
    const callModelId: ActiveModelId = isActiveModelId(modelId)
        ? modelId
        : DEEPSEEK_V4_1_FLASH_MODEL;

    const raw = await dedupeGeneration(
        cache,
        cacheKey,
        () =>
            callAnalysisAi({
                prompt,
                model: callModelId,
                tier,
                userApiKey: options.userApiKey,
                keyPolicy: options.keyPolicy,
                signal: options.signal,
                fallbackOnProviderFailure: options.providerFallback,
                system,
                responseSchema: FUNDAMENTAL_RESPONSE_SCHEMA,
                seed: analysisSeed(`${system}\n\n${prompt}`),
                reasoning: options.reasoning,
                correlationId: `${symbol}:fundamental`,
            }),
        {
            signal: options.signal,
            inFlightKey: resolveInFlightKey(
                cacheKey,
                options.keyPolicy,
                options.userApiKey
            ),
        }
    );

    // Inline post-processing. No job queue involved.
    const rawResult = JSON.parse(raw) as unknown;
    const result = completeFundamentalRun(rawResult);

    if (isEmptyFundamentalAnalysis(result)) {
        console.warn('[RunFundamental] Empty fundamental analysis', { symbol });
    }

    // Cache the normalized result. Write even
    // when the result is content-empty (no skip — see the poll function's
    // empty-response handling comment for the rationale). Fire-and-forget so
    // the cache write does not delay the response.
    if (cache !== null) {
        cache
            .set(cacheKey, result, FUNDAMENTAL_CACHE_TTL_SECONDS)
            .catch(error =>
                console.error('[RunFundamental] Cache write failed:', error)
            );
    }

    // Record usage AFTER the LLM returns so an aborted or failed call does
    // not consume quota (invariant 4 of the worker-removal design).
    await recordAnalysisUsageSafely(usage, modelId, occurredAt);

    return { status: 'done', result };
}
