import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import {
    assertByokOnlyKeyPresent,
    resolveInFlightKey,
} from '@/application/byok/gate';
import { dedupeGeneration } from '@/application/analysis/generationLock';
import { DEEPSEEK_V4_1_FLASH_MODEL } from '@/application/chat/constants';
import {
    assembleInvestorFlowsRun,
    completeInvestorFlowsRun,
    isEmptyInvestorFlowsAnalysis,
} from '@/application/investorFlows/investorFlowsRun';
import type {
    RunInvestorFlowsAnalysisOptions,
    RunInvestorFlowsAnalysisResult,
} from '@/application/investorFlows/types';
import { normalizeInvestorFlowsAnalysisResponse } from '@/domain/analysis/normalizeInvestorFlows';
import { isActiveModelId } from '@/domain/analysis/modelSpecs';
import { DEFAULT_ANALYSIS_LOCALE } from '@/domain/analysis/outputLocale';
import { INVESTOR_FLOWS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { DEFAULT_TIER } from '@/domain/tier';
import type {
    ActiveModelId,
    InvestorFlowsAnalysisResponse,
} from '@/domain/types';
import {
    buildInvestorFlowsCacheKey,
    INVESTOR_FLOWS_CACHE_TTL_SECONDS,
} from '@/infrastructure/cache/config';
import { resolveCacheProvider } from '@/application/shared/resolveCacheProvider';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';
import { reasoningSeedPart } from '@/infrastructure/skills/sampling';

/**
 * Run an investor-flows analysis end-to-end: cache lookup → snapshot fetch →
 * no-data guard → scorecard + prompt → LLM call → normalize → cache write.
 *
 * The scorecard is computed in code (`evaluateInvestorFlows`) and injected into
 * the prompt; the model only interprets it. The use-case consumes no skill
 * catalog, so the cache key carries no skill fingerprint.
 *
 * Investor flows data is public: there is no usage-limit gate and no BYOK-required
 * check — tier gating for `modelId` is the caller's responsibility. With
 * `options.keyPolicy: 'byok-only'` a missing key throws
 * `UserApiKeyMissingError` after the cache read (a cached result is still
 * served keyless) and before the snapshot fetch. The cache
 * key folds `reasoning`, `locale`, `includeFinraData`, `includeExchangeLists`
 * and whether a `squeezeContext` was supplied (`:squeeze=on`, because the
 * context changes the prompt's structure), and the seed folds `reasoning` (so
 * the toggles never share an entry). The bars themselves are input data like
 * the snapshot and are not hashed into the key; the 12-hour TTL bounds how
 * stale they get. With `options.market: 'kr'` those three US-source suffixes
 * are omitted (the key is built before the snapshot reveals its market).
 * A Korean snapshot (`market: 'kr'`) gets the DART prompt and persona.
 *
 * Concurrent calls for the same cache key are deduplicated via
 * `dedupeGeneration` (in-process and cross-instance). Pass `options.signal` so a
 * dropped connection aborts the in-flight call.
 *
 * @param options - See {@link RunInvestorFlowsAnalysisOptions}.
 * @returns `cached`, `done` (with the scorecard it interpreted),
 *   `miss_no_trigger`, `no_data` (no snapshot, or every axis insufficient) or
 *   `error` (`fetch_failed`).
 * @throws {UserApiKeyMissingError} When `options.keyPolicy` is `'byok-only'`
 *   and `options.userApiKey` is missing or empty on a cache miss.
 * @throws If the AI provider call fails (network, 5xx, abort).
 */
export async function runInvestorFlowsAnalysis(
    options: RunInvestorFlowsAnalysisOptions
): Promise<RunInvestorFlowsAnalysisResult> {
    const { symbol, modelId, dataProvider } = options;
    const tier = options.tier ?? DEFAULT_TIER;
    const locale = options.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const includeFinraData = options.includeFinraData ?? true;
    const includeExchangeLists = options.includeExchangeLists ?? true;

    // Korean listings have no FINRA, exchange-list or price-squeeze input, so
    // those switches cannot change the output and stay out of the key.
    const usSources = options.market !== 'kr';
    const cacheKey = buildInvestorFlowsCacheKey(
        symbol,
        modelId,
        options.reasoning,
        options.locale,
        usSources ? includeFinraData : undefined,
        usSources ? includeExchangeLists : undefined,
        usSources && options.squeezeContext !== undefined
    );
    const cache = resolveCacheProvider(options.cache);

    if (!options.force && cache !== null) {
        try {
            const cached =
                await cache.get<InvestorFlowsAnalysisResponse>(cacheKey);
            if (cached !== null) {
                const result = normalizeInvestorFlowsAnalysisResponse(cached);
                // A blank summary is worse than regenerating.
                if (result.summaryKo) return { status: 'cached', result };
            }
        } catch (error) {
            console.error(
                '[RunInvestorFlowsAnalysis] Cache read failed:',
                error
            );
        }
    }

    if (options.skipEnqueueIfMiss) return { status: 'miss_no_trigger' };

    // byok-only: a missing key fails here — after the cache read (a cached
    // result is still served keyless), before the snapshot fetch or Redis lock.
    assertByokOnlyKeyPresent(options.keyPolicy, options.userApiKey);

    const assembled = await assembleInvestorFlowsRun({
        symbol,
        dataProvider,
        locale,
        includeFinraData,
        includeExchangeLists,
        squeezeContext: options.squeezeContext,
    });
    if (assembled.status !== 'ready') return assembled;
    const { system, prompt, scorecard } = assembled;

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
                responseSchema: INVESTOR_FLOWS_RESPONSE_SCHEMA,
                seed: analysisSeed(
                    `${system}\n\n${prompt}\n${reasoningSeedPart(options.reasoning)}`
                ),
                reasoning: options.reasoning,
                correlationId: `${symbol}:investorFlows`,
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

    const result = completeInvestorFlowsRun(raw);

    if (isEmptyInvestorFlowsAnalysis(result)) {
        console.warn(
            '[RunInvestorFlowsAnalysis] Empty investor flows (수급) analysis',
            {
                symbol,
            }
        );
    }

    if (cache !== null) {
        cache
            .set(cacheKey, result, INVESTOR_FLOWS_CACHE_TTL_SECONDS)
            .catch(error =>
                console.error(
                    '[RunInvestorFlowsAnalysis] Cache write failed:',
                    error
                )
            );
    }

    return { status: 'done', result, scorecard };
}
