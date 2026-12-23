import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { dedupeGeneration } from '@/application/analysis/generationLock';
import { notifyPromptAssembled } from '@/application/analysis/notifyPromptAssembled';
import {
    buildUserApiKeyRequiredError,
    isUserApiKeyGateDeniedAt,
    resolveInFlightKey,
} from '@/application/byok/gate';
import { DEEPSEEK_V4_1_FLASH_MODEL } from '@/application/chat/constants';
import { fetchBarsWithIndicators } from '@/application/market/barsApi';
import { isEmptyAnalysis } from '@/application/market/peekAnalysisCache';
import { postProcessRawAnalysis } from '@/application/market/postProcessRawAnalysis';
import {
    buildTimeframeNotAllowedError,
    type RunAnalysisResult,
    type SubmitAnalysisOptions,
    type SubmitAnalysisErrorResult,
    type SubmitAnalysisMissNoTrigger,
} from '@/application/market/types';
import {
    buildUsageLimitError,
    checkAnalysisUsageAllowed,
    recordAnalysisUsageSafely,
} from '@/application/usage';
import { isDailyOrLonger } from '@/domain/constants/market';
import { standardDailyWindow } from '@/domain/analysis/standardDailyWindow';
import { computeRiskLevel } from '@/domain/analysis/riskLevel';
import { trendBasisOf } from '@/domain/analysis/analysisTrend';
import {
    dailyHistoryOf,
    higherTimeframeSeriesOf,
    type HigherContextInput,
} from '@/domain/analysis/higherTimeframe';
import {
    isFallbackAnalysis,
    normalizeCachedAnalysisResponse,
} from '@/domain/analysis/confidence';
import { filterAnalysisResult } from '@/domain/analysis/filterAnalysisResult';
import { marketEventHorizonMs } from '@/domain/analysis/marketEvents';
import { isActiveModelId } from '@/domain/analysis/modelSpecs';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
} from '@/domain/analysis/outputLocale';
import { buildAnalysisPrompt } from '@/domain/analysis/prompt';
import { priceQuoting } from '@/domain/analysis/promptFormat';
import { checkPriceProvenance } from '@/domain/analysis/priceProvenance';
import { TECHNICAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { aiSystemPrompt } from '@/domain/analysis/systemPrompt';
import {
    computeFearGreedIndex,
    fearGreedInputs,
} from '@/domain/indicators/fearGreed';
import { lastNonNull } from '@/domain/indicators/utils';
import type { CacheProvider } from '@/domain/ports/cache';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { DEFAULT_TIER, TIER_CONFIG, isTimeframeAllowed } from '@/domain/tier';
import type {
    ActiveModelId,
    AnalysisResponse,
    AssembledPromptRecord,
    BarsData,
    FearGreedSnapshot,
    Tier,
    TierConfig,
    Timeframe,
} from '@/domain/types';
import {
    ANALYSIS_CACHE_TTL,
    buildAnalysisCacheKey,
    buildAnalysisPeekCacheKey,
    computeEffectiveTtl,
    DEFAULT_ANALYSIS_MODEL_ID,
    narrowMarketEventsForCacheKey,
    narrowPriorAnalysesForCacheKey,
    PROMPT_TEMPLATE_VERSION,
} from '@/infrastructure/cache/config';
import { prepareAnalysisMarketContext } from '@/application/shared/prepareAnalysisMarketContext';
import { resolveCacheProvider } from '@/application/shared/resolveCacheProvider';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';
import { loadSkillsCached } from '@/infrastructure/skills/loader';
import {
    skillCatalogKeyPart,
    tierCapKeyPart,
} from '@/infrastructure/skills/sampling';

/**
 * Result of `runAnalysisForOverall` — the internal (non-filtered) sibling of
 * `runAnalysis` used by `runOverallAnalysis` to feed the full `AnalysisResponse`
 * into the overall prompt builder.
 *
 * Unlike `RunAnalysisResult`, the `result` field is always the unfiltered
 * `AnalysisResponse` — `filterAnalysisResult` is NOT called. The
 * overall prompt builder accesses `tech.keyLevels.*`
 * and similar fields directly, which would crash if those fields were null
 * (as they are in `FilteredAnalysisResponse` for lower tiers).
 *
 * Tier-level access control for the overall analysis is therefore enforced at
 * the overall layer (timeframe gate, usage gate, BYOK gate) rather than at the
 * per-field filtering level.
 *
 * @internal
 */
export type RunAnalysisForOverallResult =
    | { status: 'cached'; result: AnalysisResponse }
    | { status: 'done'; result: AnalysisResponse }
    | SubmitAnalysisMissNoTrigger
    | SubmitAnalysisErrorResult;

/**
 * Fear & Greed from the run's daily data, `null` without it or when the computation throws
 * (a missing sentiment section never fails the analysis).
 */
function computeFearGreedSafely(
    daily: BarsData | null
): FearGreedSnapshot | null {
    if (daily === null) return null;
    try {
        const input = fearGreedInputs(daily);
        return computeFearGreedIndex(input.bars, input.buySellVolume);
    } catch (error) {
        console.error(
            '[RunAnalysis] FearGreed daily fetch/compute failed; proceeding without sentiment:',
            error
        );
        return null;
    }
}

/**
 * `options.modelId`가 없을 때 실제로 호출할 모델.
 *
 * `DEFAULT_ANALYSIS_MODEL_ID`('analysis-worker')는 **캐시 키 센티널이지 호출 가능한
 * 모델이 아니다** — `TIER_CONFIG.models` 어디에도 등록돼 있지 않다. 구 worker는
 * `isSupportedModel` 가드에서 이 토큰을 400으로 거부했으므로, "modelId 없이 dispatch"
 * 경로는 사실상 도달 불가능했다(소비자 앱의 모델 선택기는 항상 실제 모델을 넘기고,
 * 봇/SSR 경로는 `skipEnqueueIfMiss`로 dispatch 전에 빠진다).
 *
 * 그래서 여기엔 "구 동작 보존"이라는 기준이 없다 — 보존할 동작이 400뿐이다. 대신 소비자 앱의
 * 모델 선택기가 실제로 쓰는 기본값과 일치시켜, modelId를 생략한
 * 호출이 사용자가 UI에서 받았을 결과와 같은 모델로 수행되게 한다.
 *
 * 캐시 키는 계속 `DEFAULT_ANALYSIS_MODEL_ID`를 쓴다(기존 캐시 호환).
 */
const DEFAULT_RUN_ANALYSIS_MODEL: ActiveModelId = DEEPSEEK_V4_1_FLASH_MODEL;

/**
 * Internal switches that distinguish the two entry points of
 * `runAnalysisImpl`. Never part of the public options surface.
 */
interface RunAnalysisImplMode {
    /**
     * `false` → applies `filterAnalysisResult` before returning (public API:
     * caller receives the tier-appropriate field set).
     * `true`  → returns the raw `AnalysisResponse` without filtering
     * (internal API: `runOverallAnalysis` needs the full payload for its
     * prompt builder).
     */
    skipFilter: boolean;
    /**
     * `true` → when the exact cache key misses (and `force` is off), fall back
     * to the peek pointer — the latest generation for this
     * symbol/timeframe/model/tier — before generating. Only
     * `runAnalysisForOverall` enables it; the public `runAnalysis` reads the
     * exact key only.
     *
     * Why the overall path needs it: the exact key folds a fingerprint of up
     * to 20 market events' publish time + classification labels, while the
     * prompt renders only the few events before the last bar. Prewarm runs the
     * news tab (which ingests and classifies new articles) between the
     * technical tab and the overall tab, so by the time overall re-reads the
     * events the KEY has moved while the PROMPT has not — an exact-key miss
     * that regenerates a technical analysis produced minutes earlier.
     *
     * Accepted risk: the peek key carries no skills fingerprint, so on a day
     * the skills catalog changes, overall may reuse a technical built with the
     * previous catalog until the peek entry's TTL lapses. The prompt template
     * version IS part of the peek key, so a prompt change never leaks through.
     * Because the overall cache key hashes the technical result, reusing it
     * also keeps overall's own key stable across repeated runs.
     *
     * The market-context digest IS part of the peek key (when the block prints
     * something), so reuse only returns a generation written for the same
     * block; a different context misses and regenerates, and a context-free
     * reader never gets a context-bearing result.
     */
    reuseLatestGeneration: boolean;
}

/**
 * Normalise a cached analysis into the return shape of the caller: the raw
 * payload for the internal (unfiltered) variant, the tier-filtered payload for
 * the public one.
 */
function toCachedResult(
    normalized: AnalysisResponse,
    skipFilter: boolean,
    tier: Tier,
    tierConfig: TierConfig
): RunAnalysisResult | RunAnalysisForOverallResult {
    if (skipFilter) {
        return { status: 'cached', result: normalized };
    }
    const filtered = filterAnalysisResult(normalized, tier, tierConfig);
    return { status: 'cached', ...filtered };
}

/**
 * @internal Log marker of the provenance warning: a plan price the model wrote that no
 * number of the dynamic prompt grounds. Consumers may alarm or count on the literal
 * string; renaming it silently kills that. The line carries counts and field names only,
 * never prompt text, prices or user data.
 */
export const PLAN_PROVENANCE_WARNING_LOG =
    '[PlanProvenance] ungrounded plan price';

/**
 * Warns when the post-processed plan holds a price the prompt never printed (the prompt
 * forbids every price that is not in the data). Observation only: the analysis is
 * returned unchanged, and a failure of the check itself is swallowed so it can never
 * fail a generation that already succeeded.
 */
function warnUngroundedPlanPrices(input: {
    symbol: string;
    timeframe: Timeframe;
    promptDynamic: string;
    result: AnalysisResponse;
    priceDecimals: number;
}): void {
    const { symbol, timeframe, promptDynamic, result, priceDecimals } = input;
    try {
        const { plan, keyPrices, checked } = checkPriceProvenance({
            promptDynamic,
            result,
            priceDecimals,
        });
        if (plan.length === 0) return;
        console.warn(PLAN_PROVENANCE_WARNING_LOG, {
            symbol,
            timeframe,
            checked: checked.plan,
            ungrounded: plan.length,
            // The key-price class is named when it also has findings, but never counted in
            // the plan figures above.
            fields: [
                ...new Set([
                    ...plan.map(finding => finding.field),
                    ...keyPrices.map(finding => finding.field),
                ]),
            ],
        });
    } catch (error) {
        console.error('[PlanProvenance] check failed:', error);
    }
}

/**
 * Read the peek pointer for reuse. Returns `null` — so the caller falls through
 * to generation — for a missing entry, a Redis read error or corrupt payload,
 * an entry generated while the skills load was degraded (the exact key keeps
 * such a result apart through its skills fingerprint; the peek key has none),
 * and a content-free shape left by normalizing a poisoned payload (same guard
 * as `peekAnalysisCache`).
 */
async function readPeekGeneration(
    cache: CacheProvider,
    peekKey: string
): Promise<AnalysisResponse | null> {
    try {
        const cached = await cache.get<
            AnalysisResponse & { skillsDegraded?: boolean }
        >(peekKey);
        if (cached === null || cached.skillsDegraded === true) return null;
        const normalized = normalizeCachedAnalysisResponse(cached);
        return isEmptyAnalysis(normalized) ? null : normalized;
    } catch (error) {
        console.error('[RunAnalysis] Peek cache read failed:', error);
        return null;
    }
}

/**
 * Shared implementation for `runAnalysis` (public, filtered) and
 * `runAnalysisForOverall` (internal, unfiltered, reuses the latest generation).
 * See {@link RunAnalysisImplMode} for the two switches.
 */
async function runAnalysisImpl(
    { skipFilter, reuseLatestGeneration }: RunAnalysisImplMode,
    symbol: string,
    companyName: string,
    timeframe: Timeframe,
    force?: boolean,
    fmpSymbol?: string,
    options: SubmitAnalysisOptions = {}
): Promise<RunAnalysisResult | RunAnalysisForOverallResult> {
    const tier = options.tierContext?.tier ?? DEFAULT_TIER;
    const tierConfig = options.tierConfig ?? TIER_CONFIG;

    if (!isTimeframeAllowed(tier, timeframe, tierConfig)) {
        return {
            status: 'error',
            error: buildTimeframeNotAllowedError(tier, timeframe, tierConfig),
        };
    }

    // effectiveModelId is used for cache-key construction and usage recording.
    // It may be 'analysis-worker' (the legacy routing sentinel) when no modelId
    // is supplied — that string is intentionally stable for cache compatibility.
    const effectiveModelId = options.modelId ?? DEFAULT_ANALYSIS_MODEL_ID;

    // callAnalysisAi requires a real ActiveModelId present in MODEL_SPECS.
    // 'analysis-worker' is not a model — it only lives in cache keys. When no
    // specific model was requested, resolve to the free-tier default.
    const callModelId: ActiveModelId =
        options.modelId !== undefined && isActiveModelId(options.modelId)
            ? options.modelId
            : DEFAULT_RUN_ANALYSIS_MODEL;

    // Key gate. Under the default policy it stays here, before the cache read
    // (a byok-class model keyless is denied even on a cache hit — unchanged).
    // Under `byok-only` it moves AFTER the cache read (see below) so a cached
    // result is served keyless; it also covers the "no modelId" default model,
    // because that call still goes to a provider with the caller's key.
    const gateModelId = options.modelId ?? callModelId;
    if (
        options.modelId !== undefined &&
        isUserApiKeyGateDeniedAt(
            'before-cache',
            tier,
            options.modelId,
            tierConfig,
            options.userApiKey,
            options.keyPolicy
        )
    ) {
        return buildUserApiKeyRequiredError(tier, options.modelId);
    }

    const usage = options.usage;
    const usageOccurredAt = usage?.occurredAt ?? new Date();

    // Both cache-served paths (exact-key hit, overall's peek reuse) bill the
    // call as a usage-counted analysis and return through the same shaping.
    // One helper keeps them from drifting apart.
    const serveCached = async (
        normalized: AnalysisResponse
    ): Promise<RunAnalysisResult | RunAnalysisForOverallResult> => {
        await recordAnalysisUsageSafely(
            usage,
            effectiveModelId,
            usageOccurredAt
        );
        return toCachedResult(normalized, skipFilter, tier, tierConfig);
    };

    if (usage !== undefined) {
        const allowed = await checkAnalysisUsageAllowed(
            usage,
            tier,
            usageOccurredAt,
            tierConfig
        );
        if (!allowed) {
            return {
                status: 'error',
                error: buildUsageLimitError('analysisPerDay', tier),
            };
        }
    }

    // Skills are loaded once; the same load serves the catalog fingerprint (cache
    // key), prompt assembly and confidence enrichment (post-LLM).
    // `skillsDegraded` reflects THIS load — the label written to the cache
    // entry always matches the data actually used.
    const { skills, skillsDegraded } = await loadSkillsCached();
    const skillKeyPart = skillCatalogKeyPart(tier, skills);
    const gatedSkillCap = gatedSkillCapForTier(tier);

    // `narrowPriorAnalysesForCacheKey` is called exactly ONCE, from a single
    // `Date`, and its `candidates` output is reused for BOTH the cache-key
    // fingerprint below AND the `buildAnalysisPrompt` call further down —
    // never re-derived from a second `new Date()`. Two independent calls
    // could straddle the cache-window boundary and make the key and the
    // prompt disagree about which prior analyses are "in the window" — see
    // `narrowPriorAnalysesForCacheKey`'s doc. (Named `priorAnalysisNow`,
    // distinct from the write-time `now` created later in this function for
    // `analyzedAt`/TTL — an unrelated timestamp.)
    const priorAnalysisNow = new Date();
    const {
        candidates: priorAnalysisCandidates,
        fingerprint: historyFingerprint,
    } = narrowPriorAnalysesForCacheKey(
        options.priorAnalyses ?? [],
        ANALYSIS_CACHE_TTL[timeframe],
        priorAnalysisNow,
        // 일봉은 마지막 세션 경계부터 버킷을 센다 — 캐시 만료와 같은 경계라
        // 같은 마감 세션 동안 `:hist=`가 바뀌지 않는다.
        options.session
    );

    // 이벤트는 봉 없이 좁힌다 — 캐시 키가 봉 fetch보다 먼저 만들어져야 하기
    // 때문이다(이력과 같은 순서 제약). 봉 기준 절단은 프롬프트 렌더 단계의
    // `selectMarketEvents`가 맡는다. 다만 봉이 없어도 정할 수 있는 시간 상한은
    // 여기서 건다 — 이미 있는 봉의 마지막 시각 이후에 발행된 이벤트(주말·휴장일
    // 뉴스, 다음 UTC 날짜 경계 뒤 뉴스)는 프롬프트가 읽을 수 없는데도 키만 바꿔
    // 같은 프롬프트로 LLM을 다시 돌리게 한다. 컷을 1단계 안에서 하므로 키와
    // 프롬프트는 같은 후보를 본다. 평일 장 시작 전 뉴스는 일부러 자르지 않는다 —
    // 소비자가 실시간 시세로 오늘 봉을 덧붙이므로 장 전 마지막 봉이 오늘일 수
    // 있고, `openMinute`로 조이면 상한이 낮아져 오래된 캐시가 남는다.
    const {
        candidates: marketEventCandidates,
        fingerprint: eventsFingerprint,
    } = narrowMarketEventsForCacheKey(
        options.marketEvents ?? [],
        marketEventHorizonMs(timeframe, options.session, priorAnalysisNow)
    );

    // Rendered once from the run's single clock read: the key carries a digest of this very
    // block, so the key and the prompt agree on which events sit inside the window.
    const { block: marketContextBlock, fingerprint: marketContextFingerprint } =
        prepareAnalysisMarketContext(options.marketContext, {
            kind: 'chart',
            now: priorAnalysisNow,
            timeframe,
            assetClass: options.assetClass,
        });

    const cache = resolveCacheProvider(options.cache);
    const cacheKey = buildAnalysisCacheKey(
        symbol,
        timeframe,
        effectiveModelId,
        skillKeyPart,
        options.reasoning,
        options.positionBucket,
        options.locale,
        historyFingerprint,
        eventsFingerprint,
        options.benchmark?.symbol,
        marketContextFingerprint,
        options.includesExtendedHours
    );

    if (!force && cache !== null) {
        try {
            const cached = await cache.get<AnalysisResponse>(cacheKey);
            if (cached !== null) {
                const normalized = normalizeCachedAnalysisResponse(cached);
                return await serveCached(normalized);
            }
        } catch (error) {
            console.error('[RunAnalysis] Cache read failed:', error);
        }

        // Exact-key miss. Overall reuses the latest generation instead of
        // regenerating one whose prompt is unchanged — see
        // `RunAnalysisImplMode.reuseLatestGeneration`. Read-only: nothing is
        // written back, the existing entries keep their own TTLs.
        if (reuseLatestGeneration) {
            const reused = await readPeekGeneration(
                cache,
                buildAnalysisPeekCacheKey(
                    symbol,
                    timeframe,
                    effectiveModelId,
                    tierCapKeyPart(tier),
                    options.reasoning,
                    options.positionBucket,
                    options.locale,
                    options.benchmark?.symbol,
                    marketContextFingerprint,
                    options.includesExtendedHours
                )
            );
            if (reused !== null) {
                return await serveCached(reused);
            }
        }
    }

    if (options.skipEnqueueIfMiss) {
        return { status: 'miss_no_trigger' };
    }

    // byok-only key gate: after the cache read, before the bars fetch.
    if (
        isUserApiKeyGateDeniedAt(
            'after-cache',
            tier,
            gateModelId,
            tierConfig,
            options.userApiKey,
            options.keyPolicy
        )
    ) {
        return buildUserApiKeyRequiredError(tier, gateModelId);
    }

    const { marketDataProvider } = options;
    if (marketDataProvider == null) {
        throw new Error(
            'runAnalysis: options.marketDataProvider is required to fetch bars on a cache miss'
        );
    }

    // One reference instant for every bars fetch and the weekly risk-grade window below, so
    // a run that crosses a UTC midnight cuts the daily history at the same date throughout.
    const barsNow = priorAnalysisNow;
    const barsData = await fetchBarsWithIndicators(
        marketDataProvider,
        symbol,
        timeframe,
        fmpSymbol,
        barsNow
    );
    const { bars, indicators } = barsData;

    // lastClose and atr are local variables — no Redis meta write needed.
    const lastClose = bars[bars.length - 1]?.close;
    const atr = lastNonNull(indicators.atr) ?? undefined;

    // A weekly request already carries the daily series (`fearGreedBars`), which
    // `fearGreedInputs` reads, so it needs no second fetch either.
    const dailyDataPromise = isDailyOrLonger(timeframe)
        ? Promise.resolve(barsData)
        : fetchBarsWithIndicators(
              marketDataProvider,
              symbol,
              '1Day',
              fmpSymbol,
              barsNow
          );

    // The benchmark's daily bars for the market backdrop, read in parallel with the daily fetch
    // above. A backdrop is context: a failed read only drops its block, never the analysis.
    const benchmarkPromise: Promise<BarsData | null> =
        options.benchmark === undefined || options.benchmark.symbol === symbol
            ? Promise.resolve(null)
            : fetchBarsWithIndicators(
                  marketDataProvider,
                  options.benchmark.symbol,
                  '1Day',
                  options.benchmark.fmpSymbol,
                  barsNow
              ).catch(error => {
                  console.error(
                      '[RunAnalysis] Benchmark daily fetch failed; proceeding without a market backdrop:',
                      error
                  );
                  return null;
              });

    const dailyData: BarsData | null = await dailyDataPromise.catch(error => {
        console.error(
            '[RunAnalysis] Daily history fetch failed; proceeding without Fear & Greed, higher-timeframe and backdrop context:',
            error
        );
        return null;
    });
    const fearGreed: FearGreedSnapshot | null =
        computeFearGreedSafely(dailyData);
    const benchmarkData = await benchmarkPromise;
    const higherContext: HigherContextInput = {
        higher:
            dailyData === null
                ? null
                : higherTimeframeSeriesOf(timeframe, dailyData),
        backdrop:
            dailyData === null ||
            benchmarkData === null ||
            options.benchmark === undefined
                ? null
                : {
                      label: options.benchmark.label,
                      symbolDaily: dailyHistoryOf(timeframe, dailyData),
                      benchmark: benchmarkData,
                  },
    };

    const locale = options.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const {
        stable,
        dynamic,
        overlayCandidates,
        overlayBuildFailures,
        patternScreenFailure,
        patternArbitration,
        patternGeometries,
        trend: trendReading,
        higherTimeframe,
        marketBackdrop,
        printedSupportPrices,
        injectedSkills,
        patternSkillNames,
        indicatorCards,
        cycleCards,
    } = buildAnalysisPrompt({
        symbol,
        companyName,
        bars,
        indicators,
        skills,
        timeframe,
        fearGreed: fearGreed ?? undefined,
        assetClass: options.assetClass ?? 'equity',
        positionBucket: options.positionBucket,
        locale,
        priorAnalyses: priorAnalysisCandidates,
        marketEvents: marketEventCandidates,
        currency: options.currency,
        krxTick: options.krxTickTable,
        earningsDates: options.earningsDates,
        // The daily pivot block needs to know whether the last bar's session has closed.
        // `priorAnalysisNow` is the one instant this run already reads once; reusing it
        // keeps the prompt from depending on a second clock read.
        marketClock:
            options.session === undefined
                ? undefined
                : { session: options.session, now: priorAnalysisNow },
        // Free carries every always-on skill plus its most relevant fired gated
        // skills per group; member and pro carry every fired skill. The tier and the
        // cap are in the cache key, so the two never share an entry.
        gatedSkillCap,
        // A weekly chart counts the sessions of its unfinished week from the daily
        // series it was built from.
        dailyBars: timeframe === '1Week' ? barsData.fearGreedBars : undefined,
        higherContext,
        marketContextBlock,
        includesExtendedHours: options.includesExtendedHours,
    });
    // Logged here, before the model call, so a failure is reported even when
    // the generation itself fails: without it a throwing qualifier reads as
    // "this chart has no patterns".
    if (patternScreenFailure !== null) {
        console.warn('[ChartPatterns] pattern screening failed', {
            symbol,
            timeframe,
            error: patternScreenFailure,
        });
    }
    // Which drawings the overlap arbitration removed, and what each lost to
    // (one shared pivot now counts as an overlap, and its
    // losers were never counted). Info, not a warning — dropping is the rule.
    if (patternArbitration.dropped.length > 0) {
        console.info('[ChartPatterns] arbitration dropped', {
            symbol,
            timeframe,
            kept: patternArbitration.kept,
            dropped: patternArbitration.dropped,
        });
    }

    // `stable` (Analysis Intent + Guidelines, then the always-on skill digests)
    // folds into SYSTEM so the cross-symbol-identical head becomes the
    // provider's cached prefix. For technical analysis `stable` is never
    // empty; the fallback only keeps the shape shared with other builders.
    const system = stable
        ? `${aiSystemPrompt(locale)}\n\n${stable}`
        : aiSystemPrompt(locale);
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale)}`;

    // True only in the caller whose generation factory ran (the dedupe winner).
    let generatedHere = false;
    const raw = await dedupeGeneration(
        cache,
        cacheKey,
        () => {
            generatedHere = true;
            // Fired INSIDE the dedup factory, not before it. Every concurrent
            // caller that misses the same cache key builds its own prompt, but
            // `dedupeGeneration` runs only the first one's factory (in this
            // process, and across instances via its Redis lock) and hands the
            // rest that winner's result. Firing outside would call back once per
            // caller for a single real generation, and — worse — hand every
            // losing caller a prompt that was never sent, while the result they
            // receive came from the winner's. A consumer persisting "the prompt
            // that produced this row" would store duplicates and misattribute
            // the text.
            notifyPromptAssembled(
                options.onPromptAssembled,
                {
                    system,
                    stable,
                    dynamic: prompt,
                    promptVersion: PROMPT_TEMPLATE_VERSION,
                    indicatorCards,
                    cycleCards,
                } satisfies AssembledPromptRecord,
                '[RunAnalysis]'
            );

            return callAnalysisAi({
                prompt,
                model: callModelId,
                tier,
                userApiKey: options.userApiKey,
                keyPolicy: options.keyPolicy,
                signal: options.signal,
                fallbackOnProviderFailure: options.providerFallback,
                system,
                responseSchema: TECHNICAL_RESPONSE_SCHEMA,
                seed: analysisSeed(`${system}\n\n${prompt}`),
                reasoning: options.reasoning,
                correlationId: `${symbol}:${timeframe}`,
            });
        },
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
    const { reconciled, resolvedOverlays, modelOutput } =
        postProcessRawAnalysis({
            rawResult,
            // Enrich with exactly the skills the prompt carried, on every tier: a
            // gated skill the gate or the cap left out must not weight the result,
            // and an uninjected one must never supply a confidence weight.
            skills: injectedSkills,
            overlayCandidates,
            patternGeometries,
            lastClose,
            atr,
            stopCandidates: printedSupportPrices,
            allowedPatternSkills: patternSkillNames,
            computedIndicatorResults: indicatorCards,
            computedStrategyResults: cycleCards,
            currency: options.currency,
            locale,
            krxTickTable: options.krxTickTable,
            timeframe,
        });
    // Once per generation: `dedupeGeneration` hands the winner's reply to every concurrent
    // caller, and each one post-processes it, so only the caller whose factory actually ran
    // reports it.
    if (generatedHere) {
        warnUngroundedPlanPrices({
            symbol,
            timeframe,
            promptDynamic: dynamic,
            result: modelOutput,
            priceDecimals: priceQuoting(
                lastClose,
                options.currency,
                options.assetClass,
                options.krxTickTable
            ).dp,
        });
    }
    if (overlayBuildFailures.length > 0) {
        console.warn('[ChartOverlays] candidate builder failed', {
            symbol,
            timeframe,
            kinds: overlayBuildFailures,
        });
    }
    if (resolvedOverlays.unknownIds.length > 0) {
        console.warn('[ChartOverlays] unknown candidate id', {
            symbol,
            timeframe,
            unknownIds: resolvedOverlays.unknownIds,
        });
    }
    if (resolvedOverlays.misplacedIds.length > 0) {
        // Not a model invention: the ids were offered. A rejected citation is
        // routine (the same id is often drawn from the slot that accepts it),
        // so this is informational.
        console.info(
            '[ChartOverlays] candidate id cited from a slot that does not accept it',
            {
                symbol,
                timeframe,
                misplacedIds: resolvedOverlays.misplacedIds,
            }
        );
    }
    // Referral-rate signal: candidates were offered but
    // the model cited none. Logged only on that anomaly — this layer has no
    // info-level logging convention to hang a per-call ratio on.
    if (
        overlayCandidates.length > 0 &&
        resolvedOverlays.chartOverlays.length === 0
    ) {
        console.warn('[ChartOverlays] no candidate referenced', {
            symbol,
            timeframe,
            offered: overlayCandidates.length,
        });
    }

    const now = new Date();
    const analyzedAt = now.toISOString();
    // The last bar is what the prompt anchored the text to, so its start time
    // and close tell a consumer which data the analysis describes — `analyzedAt`
    // alone cannot, since an analysis written before a close is reused after it.
    const lastBar = bars[bars.length - 1];
    // `riskLevel` is computed, not the model's pick: each locale is its own LLM
    // run and the schema gave no rubric, so the same inputs came back "high" in
    // one language and "medium" in another. The model's value is overwritten.
    // A weekly chart takes its grade from the daily series (the standard 1Day window of
    // `fearGreedBars`): the grade is one volatility reading per instrument, and the daily
    // scale and daily-only factors are the ones that were measured.
    const riskLevel = computeRiskLevel({
        bars:
            timeframe === '1Week'
                ? standardDailyWindow(barsData.fearGreedBars ?? [], barsNow)
                : bars,
        timeframe: timeframe === '1Week' ? '1Day' : timeframe,
        events: marketEventCandidates,
        earningsDates: options.earningsDates,
    });
    const emptyFallback = isFallbackAnalysis(reconciled);
    // `trend` is computed too, from the same reading the prompt stated: EMA20's 20-bar
    // move in ATR and the close against EMA20. The model's value is overwritten, and
    // `trendBasis` records what decided it. When the reading is `null` (too little
    // history, no usable ATR or close, or misaligned series) nothing is overwritten and
    // there is no basis: an unmeasurable chart is not proof of "neutral", so the model's
    // own value stands.
    const result = {
        ...reconciled,
        ...(trendReading !== null
            ? {
                  trend: trendReading.trend,
                  trendBasis: trendBasisOf(trendReading),
              }
            : {}),
        // The readings the prompt stated, attached by code (the model is never asked for them
        // and a value it sent does not survive normalization). Not attached to the empty
        // fallback: a reply with no analysis would read as one the readings describe.
        ...(!emptyFallback && higherTimeframe !== null
            ? { higherTimeframe }
            : {}),
        ...(!emptyFallback && marketBackdrop !== null
            ? { marketBackdrop }
            : {}),
        riskLevel,
        trendlines: resolvedOverlays.trendlines,
        chartOverlays: resolvedOverlays.chartOverlays,
        analyzedAt,
        ...(lastBar !== undefined
            ? { dataAsOf: { barTime: lastBar.time, close: lastBar.close } }
            : {}),
    };

    if (emptyFallback) {
        console.warn(
            '[RunAnalysis] LLM returned empty analysis; skipping cache write',
            { symbol }
        );
    } else if (cache !== null) {
        const ttl = computeEffectiveTtl(timeframe, now, options.session);
        // Fire-and-forget: cache write must not delay the SSE response.
        cache
            .set(cacheKey, { ...result, skillsDegraded }, ttl)
            .catch(error =>
                console.error('[RunAnalysis] Cache write failed:', error)
            );
        // Peek pointer — the key a read-only caller (SSR seed, chat tool) can
        // rebuild without this request's history/events reads. Same TTL, so
        // it never outlives the exact entry it mirrors. Written on fresh
        // generations only, not on cache hits: an exact entry that predates
        // the pointer self-heals within one TTL (and the anchored history
        // window already changes every key once on deploy, so there are no
        // pre-pointer entries worth backfilling).
        cache
            .set(
                buildAnalysisPeekCacheKey(
                    symbol,
                    timeframe,
                    effectiveModelId,
                    tierCapKeyPart(tier),
                    options.reasoning,
                    options.positionBucket,
                    options.locale,
                    options.benchmark?.symbol,
                    marketContextFingerprint,
                    options.includesExtendedHours
                ),
                { ...result, skillsDegraded },
                ttl
            )
            .catch(error =>
                console.error('[RunAnalysis] Peek cache write failed:', error)
            );
    }

    await recordAnalysisUsageSafely(usage, effectiveModelId, usageOccurredAt);

    if (skipFilter) {
        return { status: 'done', result };
    }
    const filtered = filterAnalysisResult(result, tier, tierConfig);
    // `result`(필터 전)를 함께 돌려준다 — 렌더는 `filtered`, 이력 저장은
    // `unfilteredResult`가 맞다. 근거는 `RunAnalysisResult` JSDoc 참고.
    return { status: 'done', ...filtered, unfilteredResult: result };
}

/**
 * Run a technical analysis end-to-end: tier gate → cache lookup → LLM call
 * → post-processing → cache write → tier-filtered return.
 *
 * The caller awaits a single promise; no job IDs, no
 * Redis meta, no polling loop.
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
 * @throws If `options.marketDataProvider` is absent on a cache miss, or if
 *   the AI provider call fails (network, 5xx, abort). Gate denials are
 *   returned as `{status:'error'}`, not thrown.
 */
export async function runAnalysis(
    symbol: string,
    companyName: string,
    timeframe: Timeframe,
    force?: boolean,
    fmpSymbol?: string,
    options: SubmitAnalysisOptions = {}
): Promise<RunAnalysisResult> {
    return runAnalysisImpl(
        { skipFilter: false, reuseLatestGeneration: false },
        symbol,
        companyName,
        timeframe,
        force,
        fmpSymbol,
        options
    ) as Promise<RunAnalysisResult>;
}

/**
 * Internal variant of {@link runAnalysis} for use by {@link runOverallAnalysis}.
 *
 * Identical to `runAnalysis` except that `filterAnalysisResult` is NOT applied —
 * the caller always receives the full, unfiltered `AnalysisResponse`. This is
 * required because `buildOverallAnalysisPrompt` accesses `tech.keyLevels.*`,
 * `tech.indicatorResults`, and other fields that `FilteredAnalysisResponse` can
 * set to `null` for lower tiers, causing a runtime crash.
 *
 * Unlike `runAnalysis`, an exact-key miss (without `force`) falls back to the
 * latest generation for the same symbol/timeframe/model/tier (the peek
 * pointer) and returns it as `cached` instead of regenerating: the exact key's
 * market-event fingerprint moves with every newly classified article even when
 * the rendered prompt does not.
 *
 * @internal Not exported from the package entrypoints.
 *
 * @see runAnalysis for the public (tier-filtered) variant.
 * @see runOverallAnalysis for the only intended caller.
 */
export async function runAnalysisForOverall(
    symbol: string,
    companyName: string,
    timeframe: Timeframe,
    force?: boolean,
    fmpSymbol?: string,
    options: SubmitAnalysisOptions = {}
): Promise<RunAnalysisForOverallResult> {
    return runAnalysisImpl(
        { skipFilter: true, reuseLatestGeneration: true },
        symbol,
        companyName,
        timeframe,
        force,
        fmpSymbol,
        options
    ) as Promise<RunAnalysisForOverallResult>;
}
