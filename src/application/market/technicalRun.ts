import { fetchBarsWithIndicators } from '@/application/market/barsApi';
import {
    postProcessRawAnalysis,
    type PostProcessContext,
} from '@/application/market/postProcessRawAnalysis';
import type { TechnicalPromptOptions } from '@/application/market/types';
import { prepareAnalysisMarketContext } from '@/application/shared/prepareAnalysisMarketContext';
import { trendBasisOf } from '@/domain/analysis/analysisTrend';
import { isFallbackAnalysis } from '@/domain/analysis/confidence';
import {
    dailyHistoryOf,
    higherTimeframeSeriesOf,
    type HigherContextInput,
} from '@/domain/analysis/higherTimeframe';
import { instrumentNoticeOf } from '@/domain/analysis/instrumentContext';
import { marketEventHorizonMs } from '@/domain/analysis/marketEvents';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
} from '@/domain/analysis/outputLocale';
import { buildAnalysisPrompt } from '@/domain/analysis/prompt';
import { computeRiskLevel } from '@/domain/analysis/riskLevel';
import { standardDailyWindow } from '@/domain/analysis/standardDailyWindow';
import { aiSystemPrompt } from '@/domain/analysis/systemPrompt';
import { isDailyOrLonger } from '@/domain/constants/market';
import {
    computeFearGreedIndex,
    fearGreedInputs,
} from '@/domain/indicators/fearGreed';
import { lastNonNull } from '@/domain/indicators/utils';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import type {
    AnalysisDataAsOf,
    AnalysisResponse,
    BarsData,
    FearGreedSnapshot,
    HigherTimeframeReading,
    IndicatorGuideResult,
    InstrumentNotice,
    MarketBackdropReading,
    MarketEvent,
    OverlayKind,
    PriorAnalysis,
    RawStrategyResult,
    ResolvedChartOverlays,
    RiskLevel,
    Skill,
    Timeframe,
    Trend,
    TrendBasis,
} from '@/domain/types';
import {
    ANALYSIS_CACHE_TTL,
    narrowMarketEventsForCacheKey,
    narrowPriorAnalysesForCacheKey,
} from '@/infrastructure/cache/config';

/**
 * @internal The caller's history, events and market context, cut down once for a run: the
 * candidates the prompt reads and the fingerprints the cache key carries.
 */
export interface NarrowedTechnicalInputs {
    readonly priorAnalysisCandidates: readonly PriorAnalysis[];
    readonly historyFingerprint: string | undefined;
    readonly marketEventCandidates: readonly MarketEvent[];
    readonly eventsFingerprint: string | undefined;
    readonly marketContextBlock: string;
    readonly marketContextFingerprint: string | undefined;
}

/** @internal Inputs of {@link assembleTechnicalRun}. */
export interface AssembleTechnicalRunInput {
    readonly symbol: string;
    readonly companyName: string;
    readonly timeframe: Timeframe;
    readonly fmpSymbol: string | undefined;
    readonly marketDataProvider: MarketDataProvider;
    readonly options: TechnicalPromptOptions;
    readonly inputs: NarrowedTechnicalInputs;
    readonly skills: readonly Skill[];
    readonly gatedSkillCap: number | null;
    /**
     * The run's single clock read: every bars fetch, the weekly risk-grade window and the
     * prompt use it, so a run that crosses a UTC midnight cuts the daily history at the same
     * date throughout.
     */
    readonly now: Date;
}

/**
 * @internal The fields code computes for the analysis, read from the same data the prompt
 * stated. Nothing here depends on the model's reply.
 */
export interface TechnicalComputedFields {
    readonly riskLevel: RiskLevel;
    /** `null` when the trend cannot be measured; the model's own value then stands. */
    readonly trend: {
        readonly trend: Trend;
        readonly trendBasis: TrendBasis;
    } | null;
    readonly higherTimeframe: HigherTimeframeReading | null;
    readonly marketBackdrop: MarketBackdropReading | null;
    /** `null` when the provider returned no bar. */
    readonly dataAsOf: AnalysisDataAsOf | null;
    /** The product warning, from the caller's `instrument`. */
    readonly instrumentNotice: InstrumentNotice | null;
}

/**
 * @internal Everything {@link completeTechnicalRun} needs besides the model's reply. It is
 * plain data (one `Map` aside), so a caller can store it between the prompt and the reply.
 */
export interface TechnicalCompletion {
    readonly postProcess: PostProcessContext;
    readonly computed: TechnicalComputedFields;
}

/** @internal A technical run up to the model call: the messages, and what finishes the reply. */
export interface AssembledTechnicalRun {
    readonly system: string;
    readonly stable: string;
    /** The builder's per-call half, without the output-language reminder. */
    readonly dynamic: string;
    /** The user message actually sent: `dynamic` plus the output-language reminder. */
    readonly prompt: string;
    readonly indicatorCards: readonly IndicatorGuideResult[];
    readonly cycleCards: readonly RawStrategyResult[];
    readonly overlayBuildFailures: readonly OverlayKind[];
    readonly completion: TechnicalCompletion;
}

/** @internal The finished analysis, plus what the caller reports about the model's reply. */
export interface CompletedTechnicalRun {
    readonly result: AnalysisResponse;
    /** The reply held no analysis; `result` is then a placeholder that must not be cached. */
    readonly emptyFallback: boolean;
    readonly resolvedOverlays: ResolvedChartOverlays;
    /** See `PostProcessedRawAnalysis.modelOutput`. */
    readonly modelOutput: AnalysisResponse;
    /** When the reply was finished; `result.analyzedAt` is this instant. */
    readonly completedAt: Date;
}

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
 * @internal Narrows the caller's history, events and market context for one run.
 *
 * `now` must be the run's single clock read, the same one passed to
 * {@link assembleTechnicalRun}.
 */
export function narrowTechnicalInputs(
    timeframe: Timeframe,
    options: TechnicalPromptOptions,
    now: Date
): NarrowedTechnicalInputs {
    // Called exactly once per run, from the run's single `now`: the fingerprint goes into the
    // cache key (`runAnalysisImpl`) and the candidates into the prompt (`assembleTechnicalRun`).
    // Two calls could straddle the cache-window boundary and make the key and the prompt
    // disagree about which prior analyses are "in the window" — see
    // `narrowPriorAnalysesForCacheKey`'s doc.
    const {
        candidates: priorAnalysisCandidates,
        fingerprint: historyFingerprint,
    } = narrowPriorAnalysesForCacheKey(
        options.priorAnalyses ?? [],
        ANALYSIS_CACHE_TTL[timeframe],
        now,
        // 일봉은 마지막 세션 경계부터 버킷을 센다 — 캐시 만료와 같은 경계라
        // 같은 마감 세션 동안 `:hist=`가 바뀌지 않는다.
        options.session
    );

    // 이벤트는 봉 없이 좁힌다 — 캐시 키가 봉 fetch보다 먼저 만들어져야 하기
    // 때문이다(이력과 같은 순서 제약). 봉 기준 절단은 프롬프트 렌더 단계의
    // `selectMarketEvents`가 맡는다. 다만 봉이 없어도 정할 수 있는 시간 상한은
    // 여기서 건다 — 있을 수 있는 마지막 봉 이후에 발행된 이벤트(주말·휴장일 뉴스,
    // 다음 UTC 날짜 경계 뒤 뉴스)가 키를 바꿔 LLM을 다시 돌리게 하지 않으려는
    // 것이다. 컷은 키에 접히는 후보에만 걸린다. 그런 뉴스도 `freshMarketEvents`로
    // 들어오면 키 밖에서 `### After the last bar`에 실린다. 평일 장 시작 전 뉴스는 일부러 자르지 않는다 —
    // 소비자가 실시간 시세로 오늘 봉을 덧붙이므로 장 전 마지막 봉이 오늘일 수
    // 있고, `openMinute`로 조이면 상한이 낮아져 그 봉의 이벤트가 후보에서 빠진다.
    const {
        candidates: marketEventCandidates,
        fingerprint: eventsFingerprint,
    } = narrowMarketEventsForCacheKey(
        options.marketEvents ?? [],
        marketEventHorizonMs(timeframe, options.session, now)
    );

    // Rendered once from the run's single clock read: the key carries a digest of this very
    // block, so the key and the prompt agree on which events sit inside the window.
    const { block: marketContextBlock, fingerprint: marketContextFingerprint } =
        prepareAnalysisMarketContext(options.marketContext, {
            kind: 'chart',
            now,
            timeframe,
            assetClass: options.assetClass,
        });

    return {
        priorAnalysisCandidates,
        historyFingerprint,
        marketEventCandidates,
        eventsFingerprint,
        marketContextBlock,
        marketContextFingerprint,
    };
}

/**
 * @internal Fetches the bars and builds the prompt of a technical analysis, together with
 * everything needed to finish the reply. Makes no model call and touches no cache.
 */
export async function assembleTechnicalRun(
    input: AssembleTechnicalRunInput
): Promise<AssembledTechnicalRun> {
    const {
        symbol,
        companyName,
        timeframe,
        fmpSymbol,
        marketDataProvider,
        options,
        inputs,
        skills,
        gatedSkillCap,
        now,
    } = input;
    const {
        priorAnalysisCandidates,
        marketEventCandidates,
        marketContextBlock,
    } = inputs;
    const barsData = await fetchBarsWithIndicators(
        marketDataProvider,
        symbol,
        timeframe,
        fmpSymbol,
        now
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
              now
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
                  now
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
        // Rendered as they are at this generation and never fingerprinted: they came after
        // the consumer's key cut, so folding them in would undo that cut.
        freshMarketEvents: options.freshMarketEvents,
        instrument: options.instrument,
        now,
        currency: options.currency,
        krxTick: options.krxTickTable,
        earningsDates: options.earningsDates,
        // The daily pivot block needs to know whether the last bar's session has closed.
        // `now` is the one instant this run reads; reusing it
        // keeps the prompt from depending on a second clock read.
        marketClock:
            options.session === undefined
                ? undefined
                : { session: options.session, now: now },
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

    // `riskLevel` is computed, not the model's pick: each locale is its own LLM
    // run and the schema gave no rubric, so the same inputs came back "high" in
    // one language and "medium" in another. The model's value is overwritten.
    // A weekly chart takes its grade from the daily series (the standard 1Day window of
    // `fearGreedBars`): the grade is one volatility reading per instrument, and the daily
    // scale and daily-only factors are the ones that were measured.
    const riskLevel = computeRiskLevel({
        bars:
            timeframe === '1Week'
                ? standardDailyWindow(barsData.fearGreedBars ?? [], now)
                : bars,
        timeframe: timeframe === '1Week' ? '1Day' : timeframe,
        events: marketEventCandidates,
        earningsDates: options.earningsDates,
    });
    // The last bar is what the prompt anchored the text to, so its start time
    // and close tell a consumer which data the analysis describes — `analyzedAt`
    // alone cannot, since an analysis written before a close is reused after it.
    const lastBar = bars[bars.length - 1];

    return {
        system,
        stable,
        dynamic,
        prompt,
        indicatorCards,
        cycleCards,
        overlayBuildFailures,
        completion: {
            postProcess: {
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
            },
            computed: {
                riskLevel,
                // `trend` is computed too, from the same reading the prompt stated: EMA20's
                // 20-bar move in ATR and the close against EMA20. `trendBasis` records what
                // decided it. The reading is `null` with too little history, no usable ATR or
                // close, or misaligned series: an unmeasurable chart is not proof of
                // "neutral".
                trend:
                    trendReading === null
                        ? null
                        : {
                              trend: trendReading.trend,
                              trendBasis: trendBasisOf(trendReading),
                          },
                higherTimeframe,
                marketBackdrop,
                dataAsOf:
                    lastBar === undefined
                        ? null
                        : { barTime: lastBar.time, close: lastBar.close },
                instrumentNotice: instrumentNoticeOf(options.instrument),
            },
        },
    };
}

/**
 * @internal Turns the model's parsed reply into the finished analysis: the deterministic
 * post-processing, then the fields code computed over the model's own values.
 *
 * @param rawResult - The parsed model JSON (`JSON.parse` of the normalized reply).
 */
export function completeTechnicalRun(
    rawResult: unknown,
    { postProcess, computed }: TechnicalCompletion
): CompletedTechnicalRun {
    const { reconciled, resolvedOverlays, modelOutput } =
        postProcessRawAnalysis({ rawResult, ...postProcess });
    const completedAt = new Date();
    const emptyFallback = isFallbackAnalysis(reconciled);
    const {
        riskLevel,
        trend,
        higherTimeframe,
        marketBackdrop,
        dataAsOf,
        instrumentNotice,
    } = computed;
    const result: AnalysisResponse = {
        ...reconciled,
        // Overwrites the model's value when the trend was measurable.
        ...(trend ?? {}),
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
        instrumentNotice,
        trendlines: resolvedOverlays.trendlines,
        chartOverlays: resolvedOverlays.chartOverlays,
        analyzedAt: completedAt.toISOString(),
        ...(dataAsOf !== null ? { dataAsOf } : {}),
    };
    return {
        result,
        emptyFallback,
        resolvedOverlays,
        modelOutput,
        completedAt,
    };
}
