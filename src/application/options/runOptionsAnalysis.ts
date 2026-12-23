import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { dedupeGeneration } from '@/application/analysis/generationLock';
import { DEEPSEEK_V4_1_FLASH_MODEL } from '@/application/chat/constants';
import {
    buildUserApiKeyRequiredError,
    isUserApiKeyGateDenied,
    resolveInFlightKey,
} from '@/application/byok/gate';
import {
    analysisSeed,
    hashAnalysisInput,
} from '@/infrastructure/hash/analysisInput';
import {
    buildUsageLimitError,
    checkAnalysisUsageAllowed,
    recordAnalysisUsageSafely,
} from '@/application/usage';
import type {
    RunOptionsAnalysisResult,
    SubmitOptionsAnalysisLimitError,
    SubmitOptionsAnalysisOptions,
} from '@/application/options/types';
import {
    assembleOptionsRun,
    completeOptionsRun,
    isEmptyOptionsAnalysis,
    resolveUsableChains,
} from '@/application/options/optionsRun';
import { normalizeOptionsAnalysisResponse } from '@/domain/analysis/normalizeOptions';
import { OPTIONS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { isActiveModelId } from '@/domain/analysis/modelSpecs';
import { DEFAULT_TIER, TIER_CONFIG } from '@/domain/tier';
import {
    buildOptionsCacheKey,
    OPTIONS_CACHE_TTL_SECONDS,
} from '@/infrastructure/cache/config';
import { resolveCacheProvider } from '@/application/shared/resolveCacheProvider';
import type {
    ActiveModelId,
    OptionsAnalysisResponse,
    OptionsExpirationFilter,
    OptionsSnapshot,
} from '@/domain/types';

const LOG_PREFIX = '[RunOptions]';

/**
 * Derive a short deterministic hash of the options snapshot and expiration
 * date selection.
 *
 * Only structural identity is hashed; volatile fields are excluded so the
 * hash stays stable across refetches of the same chain.
 */
function hashOptionsInput(
    snapshot: OptionsSnapshot,
    expirationDate: OptionsExpirationFilter
): string {
    const targetChains =
        expirationDate === 'all'
            ? snapshot.chains
            : snapshot.chains.filter(c => c.expirationDate === expirationDate);

    return hashAnalysisInput(
        JSON.stringify({
            symbol: snapshot.symbol,
            expirationDate,
            chains: targetChains.map(c => ({
                expirationDate: c.expirationDate,
                callsLen: c.calls.length,
                putsLen: c.puts.length,
            })),
        })
    );
}

/**
 * Run an options analysis end-to-end: no-chains guard → cache lookup → tier
 * gate → LLM call → normalisation → cache write → return.
 *
 * The caller awaits a
 * single promise; no job IDs, no Redis meta, no polling loop.
 *
 * Gate order:
 *  1. No-chains guard (sanitise chains; return `no_chains_error` immediately
 *     if no usable chain exists — before any cache or tier check).
 *  2. Cache lookup (a cached result is returned without a BYOK or usage gate).
 *  3. `skipEnqueueIfMiss` check.
 *  4. BYOK gate.
 *  5. Usage limit check.
 *  6. LLM call + normalisation + cache write.
 *
 * `normalizeOptionsAnalysisResponse` never throws — every field has a fallback.
 * An empty response (summary blank, no expirations, no signals) is logged as a
 * warning and still written to cache.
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
 * @throws If the AI provider call fails (network, 5xx, abort). Gate denials
 *   are returned as discriminated-union variants, not thrown.
 */
export async function runOptionsAnalysis(
    options: SubmitOptionsAnalysisOptions
): Promise<RunOptionsAnalysisResult> {
    const {
        symbol,
        companyName = symbol,
        modelId,
        snapshot,
        expirationDate,
    } = options;
    const usage = options.usage;
    const occurredAt = options.now ?? usage?.occurredAt ?? new Date();

    // ── 1. No-chains guard (before cache) ──
    const chains = resolveUsableChains(snapshot, expirationDate);
    if (chains.status === 'no_chains_error') return chains;

    // ── 2. Hash snapshot → build cache key → check cache ──
    // Cache check runs BEFORE the BYOK gate and usage limit so a cached result
    // (which involves no new AI computation) is never blocked by a missing user
    // API key or an exhausted daily quota.
    const inputHash = hashOptionsInput(snapshot, expirationDate);
    const cacheKey = buildOptionsCacheKey(
        symbol,
        expirationDate,
        modelId,
        inputHash,
        options.reasoning,
        options.locale
    );
    const cache = resolveCacheProvider(options.cache);

    if (!options.force && cache !== null) {
        try {
            const cached = await cache.get<unknown>(cacheKey);
            if (cached !== null) {
                const result: OptionsAnalysisResponse =
                    normalizeOptionsAnalysisResponse(cached, occurredAt);
                await recordAnalysisUsageSafely(usage, modelId, occurredAt);
                return { status: 'cached', result };
            }
        } catch (error) {
            console.error(`${LOG_PREFIX} Cache read failed:`, error);
        }
    }

    if (options.skipEnqueueIfMiss) {
        return { status: 'miss_no_trigger' };
    }

    // ── 3. BYOK gate (after cache miss) ──
    const tier = options.tier ?? DEFAULT_TIER;
    const tierConfig = options.tierConfig ?? TIER_CONFIG;

    if (
        isUserApiKeyGateDenied(
            tier,
            modelId,
            tierConfig,
            options.userApiKey,
            options.keyPolicy
        )
    ) {
        return buildUserApiKeyRequiredError(tier, modelId);
    }

    // ── 4. Usage limit check ──
    if (options.tier !== undefined && usage !== undefined) {
        const allowed = await checkAnalysisUsageAllowed(
            usage,
            tier,
            occurredAt,
            tierConfig
        );
        if (!allowed) {
            const limitError: SubmitOptionsAnalysisLimitError = {
                status: 'limit_error',
                code: 'usage_limit_exceeded',
                error: buildUsageLimitError('analysisPerDay', tier),
            };
            return limitError;
        }
    }

    // ── 5. Build prompt, call LLM, normalise, cache, return ──
    const { system, prompt } = assembleOptionsRun({
        companyName,
        expirationDate,
        snapshot,
        usableChains: chains.usableChains,
        locale: options.locale,
    });

    // callModelId resolves the actual ActiveModelId for the AI call.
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
                responseSchema: OPTIONS_RESPONSE_SCHEMA,
                seed: analysisSeed(`${system}\n\n${prompt}`),
                reasoning: options.reasoning,
                correlationId: `${symbol}:options`,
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
    // normalizeOptionsAnalysisResponse never throws — every field has a fallback.
    const rawResult = JSON.parse(raw) as unknown;
    const result: OptionsAnalysisResponse = completeOptionsRun(
        rawResult,
        occurredAt
    );

    if (isEmptyOptionsAnalysis(result)) {
        console.warn(`${LOG_PREFIX} Empty options analysis`, { symbol });
    }

    // Cache the normalized result. Write even
    // when the result is content-empty. Fire-and-forget so the cache write
    // does not delay the response.
    if (cache !== null) {
        cache
            .set(cacheKey, result, OPTIONS_CACHE_TTL_SECONDS)
            .catch(error =>
                console.error(`${LOG_PREFIX} Cache write failed:`, error)
            );
    }

    // Record usage AFTER the LLM returns so an aborted or failed call does
    // not consume quota (invariant 4 of the worker-removal design).
    await recordAnalysisUsageSafely(usage, modelId, occurredAt);

    return { status: 'done', result };
}
