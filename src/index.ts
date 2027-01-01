// =============================================================================
// Tier 1 — Application Entrypoints
// =============================================================================
// Use-case functions called directly from Server Actions / API handlers / workers.

// Analysis AI provider — worker에서 승격된 LLM 호출 진입점
export { callAnalysisAi } from './application/analysis/callAnalysisAi';
export { callBriefingAi } from './application/analysis/callBriefingAi';
export { resolveBriefingModel } from './application/analysis/briefingModel';
export type { BriefingModelId } from './application/analysis/briefingModel';
export type {
    CallAnalysisAiOptions,
    CallBriefingAiOptions,
} from './application/analysis/types';
export {
    DEFAULT_KEY_POLICY,
    isModelAllowedForTier,
    requiresUserApiKey,
    shouldUseServerKey,
} from './domain/keyRouting';
export type { KeyPolicy } from './domain/keyRouting';
export { UserApiKeyMissingError } from './application/byok/errors';

// Market analysis
export { fetchBarsWithIndicators } from './application/market/barsApi';
export { peekAnalysisCache } from './application/market/peekAnalysisCache';
export type { PeekAnalysisOptions } from './application/market/peekAnalysisCache';
export { peekBriefingCache } from './application/market/peekBriefingCache';
export { runAnalysis } from './application/market/runAnalysis';
export {
    completeAnalysisHandoff,
    prepareAnalysisHandoff,
} from './application/market/analysisHandoff';
export { prepareNewsHandoff } from './application/news/newsHandoff';
export { prepareOptionsHandoff } from './application/options/optionsHandoff';
export { prepareFundamentalHandoff } from './application/fundamental/fundamentalHandoff';
export { prepareFinancialsHandoff } from './application/financials/financialsHandoff';
export { prepareCongressHandoff } from './application/congress/congressHandoff';
export { prepareInvestorFlowsHandoff } from './application/investorFlows/investorFlowsHandoff';
export { prepareOverallHandoff } from './application/overall/overallHandoff';
export { runBriefing } from './application/market/runBriefing';

// News analysis use-cases
export { runNewsAnalysis } from './application/news/runNewsAnalysis';
export { runNewsCardAnalysis } from './application/news/runNewsCardAnalysis';
export { runMarketNewsDigest } from './application/news/runMarketNewsDigest';
export { peekMarketNewsDigestCache } from './application/news/peekMarketNewsDigestCache';
export type { MarketNewsDigestCacheKeyOptions } from './application/news/marketNewsDigestTypes';

// Market wrap-up (daily after-the-close article) use-case
export { runMarketWrap } from './application/marketWrap/runMarketWrap';

// Major market issues: the brief use-case (title + a summary within the line limits, checked and reviewed)
export { runMarketIssueBrief } from './application/marketIssue/runMarketIssueBrief';

// Macro explainers: guide-style term / issue articles from official documents, verified sentence by sentence
export { runMacroExplainer } from './application/macroExplainer/runMacroExplainer';

// Overall / congress / investorFlows
export { runOverallAnalysis } from './application/overall/runOverallAnalysis';
export { runCongressTrend } from './application/congress/runCongressTrend';
export { runInvestorFlowsAnalysis } from './application/investorFlows/runInvestorFlowsAnalysis';

// Economy use-cases
export { runMacroBriefing } from './application/economy/runMacroBriefing';
export { runEconomicEventAnalysis } from './application/economy/runEconomicEventAnalysis';
export { runIndicatorTranslation } from './application/economy/runIndicatorTranslation';

// run* 결과 타입 — 소비자가 반환값을 좁힐 때 필요하다.
export type { RunBriefingResult } from './application/market/types';
export type { RunOverallAnalysisResult } from './application/overall/types';
export type { RunCongressTrendResult } from './application/congress/types';
export type {
    RunInvestorFlowsAnalysisCached,
    RunInvestorFlowsAnalysisDone,
    RunInvestorFlowsAnalysisFetchError,
    RunInvestorFlowsAnalysisMissNoTrigger,
    RunInvestorFlowsAnalysisNoData,
    RunInvestorFlowsAnalysisOptions,
    RunInvestorFlowsAnalysisResult,
} from './application/investorFlows/types';
export type {
    RunNewsAnalysisResult,
    RunNewsCardAnalysisResult,
} from './application/news/types';
export type { RunMarketNewsDigestResult } from './application/news/marketNewsDigestTypes';
export type {
    MarketWrapAttempt,
    MarketWrapPromptVersions,
    MarketWrapTrimming,
    MarketWrapVerification,
    RunMarketWrapOptions,
    RunMarketWrapResult,
} from './application/marketWrap/types';
export type {
    MarketIssueBriefAttempt,
    MarketIssueBriefPromptVersions,
    MarketIssueBriefVerification,
    RunMarketIssueBriefOptions,
    RunMarketIssueBriefResult,
} from './application/marketIssue/types';
export type {
    MacroExplainerPromptVersions,
    MacroExplainerVerificationRecord,
    RunMacroExplainerOptions,
    RunMacroExplainerResult,
} from './application/macroExplainer/types';
export type {
    MacroBriefingCacheEntry,
    RunMacroBriefingResult,
    RunEconomicEventAnalysisResult,
    RunIndicatorTranslationResult,
} from './application/economy/types';

// Dashboard
export { getMarketSummary } from './application/dashboard/getMarketSummary';
export { getSectorSignals } from './application/dashboard/sectorSignals';

// Economy (macro) briefing — mirrors market briefing for the /economy page
export {
    peekMacroBriefingCache,
    peekMacroBriefingCacheEntry,
} from './application/economy/peekMacroBriefingCache';

// Economy — per-event AI analysis (submit/poll worker-job pattern)

// Economy — indicator-name AI translation (submit/poll worker-job pattern)

// Application background-task options (used by market / dashboard use-cases)
export type { BackgroundTaskOptions, CacheOptions } from './application/types';

// Chat
export {
    DEEPSEEK_V4_1_FLASH_MODEL,
    DEEPSEEK_V4_1_PRO_MODEL,
    GEMINI_FLASH_LITE_MODEL,
    VALID_CHAT_MODELS,
} from './application/chat/constants';
export { requestChatCompletion } from './application/chat/requestChatCompletion';

export { checkAnalysisLimit, checkChatbotLimit } from './application/usage';

// Fundamental analysis use-cases
export { runFundamentalAnalysis } from './application/fundamental/runFundamentalAnalysis';

// Financials analysis use-cases
export { runFinancialsAnalysis } from './application/financials/runFinancialsAnalysis';

// Congress trend analysis use-cases

// News analysis use-cases

// Overall analysis use-cases
export { peekOverallAnalysisCache } from './application/overall/peekOverallAnalysisCache';
export type { PeekOverallOptions } from './application/overall/peekOverallAnalysisCache';

// Agent chat (ai.siglens.io) — application use-case
export { runAgentTurn } from './application/agent/runAgentTurn';

// =============================================================================
// Tier 2 — Domain Building Blocks
// =============================================================================
// High-level pure-function entry points. Low-level indicator calculators are
// internal; consumers receive precomputed IndicatorResult via the
// application-layer fetchBarsWithIndicators() use-case.

// Aggregate calculators / detectors
export {
    calculateIchimokuFutureCloud,
    calculateIndicators,
    computeCryptoFearGreedHistory,
    computeCryptoFearGreedIndex,
    computeFearGreedHistory,
    computeFearGreedIndex,
    computeLabelTransitions,
    computeMarketFearGreedHistory,
    computeMarketFearGreedIndex,
    computeMarketScoreGap,
    CRYPTO_FEAR_GREED_FACTOR_KEYS,
    EXTREME_FEAR_GREED_ZONES,
    EXTREME_ZONE_FORWARD_HORIZONS,
    EXTREME_ZONE_MIN_SAMPLE,
    EXTREME_ZONE_REENTRY_GAP,
    FEAR_GREED_LABEL_CUTOFFS,
    fearGreedInputs,
    findExtremeZoneEntryOn,
    MARKET_FEAR_GREED_FACTOR_KEYS,
    MARKET_FEAR_GREED_SERIES_KEYS,
    POC_WINDOW_DEFAULT,
    scoreToLabel,
    summarizeExtremeZoneEpisodes,
    summarizeExtremeZoneOutcomes,
} from './domain/indicators';
export { FEAR_GREED_LOOKBACK_DAYS } from './domain/constants/market';
export { isDailyOrLonger, isIntraday } from './domain/constants/market';
export type {
    DailyOrLongerTimeframe,
    IntradayTimeframe,
} from './domain/constants/market';
export { classifyTrend, detectSignals } from './domain/signals';
// The two swings behind the `rsi_*_divergence` signals, and how many bars they are searched in.
// Server entry only: the consumer is the agent tool executor, no browser code reads them
// (docs/PUBLIC_API.md#API-1).
export { findRsiDivergences } from './domain/signals/anticipation';
export { DIVERGENCE_LOOKBACK_BARS } from './domain/signals/constants';
export type {
    RsiDivergence,
    RsiDivergenceKind,
    RsiDivergenceSwing,
} from './domain/types';
export { detectNewConfirmedSignals } from './domain/signals/newSignals';
export {
    confirmedSignalTimeline,
    SIGNAL_SCAN_DAILY_LOOKBACK_DAYS,
} from './domain/signals/timeline';
export type {
    ConfirmedSignalDay,
    ConfirmedSignalTimelineOptions,
} from './domain/signals/timeline';
export {
    CROSS_LOOKBACK_BARS,
    GOLDEN_CROSS_FAST_PERIOD,
    GOLDEN_CROSS_SLOW_PERIOD,
    SHORT_MA_CROSS_FAST_PERIOD,
    SHORT_MA_CROSS_SLOW_PERIOD,
    TREND_EMA_PERIOD,
} from './domain/signals/constants';
export {
    confluenceFamilyWeight,
    CONFLUENCE_EXIT_MIN,
    CONFLUENCE_EXIT_SCORE,
    CONFLUENCE_EXPECTED_WEIGHT,
    CONFLUENCE_HTF_MODE,
    CONFLUENCE_MIN,
    CONFLUENCE_MIN_BARS,
    CONFLUENCE_SHRINK,
    CONFLUENCE_SPAN,
    CONFLUENCE_TREND_MA_PERIOD,
    CONFLUENCE_TRIGGER_SCORE,
    evaluateConfluence,
    isConfluenceExit,
    isExpectedSignal,
    scoreConfluence,
    signalFamily,
    VOLUME_FAMILIES,
} from './domain/signals/confluence';
export type {
    ConfluenceHtfMode,
    ConfluenceParams,
    ConfluenceSnapshot,
    EvaluateConfluenceOptions,
} from './domain/signals/confluence';
export {
    classifyPullback,
    evaluatePullback,
    PULLBACK_BASE_RATES,
    PULLBACK_EXIT_MA_PERIOD,
    PULLBACK_MEASURED_RATE_MEANING,
    PULLBACK_NEAR_WILLIAMS_R,
    PULLBACK_RSI_PERIOD,
    PULLBACK_TREND_MA_PERIOD,
    PULLBACK_WASHOUT_WILLIAMS_R,
    PULLBACK_WILLIAMS_R_PERIOD,
} from './domain/signals/pullback';
export type {
    PullbackReading,
    PullbackSnapshot,
} from './domain/signals/pullback';
// Exported so consumers stop re-implementing a moving average the library already has.
export { calculateMA } from './domain/indicators/ma';
export { findMaCrosses } from './domain/indicators/maCrosses';
export type { MaCross, MaCrossScan } from './domain/indicators/maCrosses';
export { rsiZone } from './domain/indicators/rsiZone';
export type { RsiZone } from './domain/indicators/rsiZone';
export { classifyOscillatorZones } from './domain/indicators/oscillatorZones';
export type {
    OscillatorKey,
    OscillatorReadings,
    OscillatorZone,
    OscillatorZonesView,
} from './domain/indicators/oscillatorZones';

// Prompt builders
export { buildChatPrompt } from './domain/chat/buildChatPrompt';
export { AI_SYSTEM_PROMPT } from './domain/analysis/systemPrompt';
export {
    ANALYSIS_LOCALES,
    DEFAULT_ANALYSIS_LOCALE,
    isValidAnalysisLocale,
    type AnalysisLocale,
} from './domain/analysis/outputLocale';

// Financials domain building blocks
export { computeFinancialsScorecard } from './domain/analysis/financialsScorecard';
export {
    readNetDebt,
    type NetDebtReading,
} from './domain/analysis/netDebtReading';
export { normalizeFinancialsAnalysisResponse } from './domain/analysis/normalizeFinancials';
export { normalizeFinancialsSnapshot } from './domain/analysis/normalizeFinancialsSnapshot';

// Congress domain building blocks
export { normalizeCongressTrades } from './domain/analysis/normalizeCongressTrades';
export { summarizeCongressTrades } from './domain/analysis/summarizeCongressTrades';
export { normalizeCongressTrendResponse } from './domain/analysis/normalizeCongressTrend';

// Investor flows (수급) domain building blocks (pure; the same set is in index.client.ts)
export { evaluateInvestorFlows } from './domain/investorFlows/evaluateInvestorFlows';
export { evaluateSqueezeRisk } from './domain/investorFlows/squeezeRisk';
export { normalizeInvestorFlowsAnalysisResponse } from './domain/analysis/normalizeInvestorFlows';

// Economy domain building blocks (normalization + 2s10s spread)
export { normalizeEconomicIndicatorSeries } from './domain/economy/normalizeEconomicIndicators';
export {
    normalizeTreasuryRates,
    computeYieldSpread,
} from './domain/economy/normalizeTreasuryRates';
export { normalizeEconomicCalendar } from './domain/economy/normalizeEconomicCalendar';
export {
    isRateDecisionEvent,
    selectCalendarEvents,
} from './domain/economy/selectCalendarEvents';
export type {
    CalendarSelection,
    SelectCalendarEventsOptions,
} from './domain/economy/types';

// Economy — per-event AI analysis domain building blocks
export { normalizeEconomicEventAnalysis } from './domain/economy/normalizeEconomicEventAnalysis';

// Economy — indicator-name AI translation domain building blocks
export { normalizeIndicatorTranslation } from './domain/economy/normalizeIndicatorTranslation';

// Model spec helpers
export {
    getProvider,
    getThinkingLevelSequence,
    isChatGPTModel,
    isClaudeModel,
    isDeepSeekModel,
    isGeminiModel,
    isReasoningToggleable,
    supportsHardOff,
} from './domain/analysis/modelSpecs';

// Candle patterns (used by UI for rendering and by prompt builders)
export {
    detectCandlePatternEntries,
    getDetectionBars,
    selectLastCandlePatternEntries,
} from './domain/analysis/candle-detection';
export {
    getCandlePatternLabel,
    getMultiCandlePatternLabel,
} from './domain/analysis/candle-labels';
export {
    getMultiPatternTrend,
    getSinglePatternTrend,
    type PatternTrend,
} from './domain/analysis/candle-trend';
// ISO-week bar aggregator — the consumer's bars tool uses it to build the `higherTimeframe` rollup for `1Day` bars, since the
// domain has no daily→weekly aggregation of its own. Pure/sync, so Tier 2.
export { aggregateBarsToWeekly } from './domain/analysis/aggregateBarsToWeekly';
export { aggregateBarsToMonthly } from './domain/analysis/aggregateBarsToMonthly';
export { barPeriodStartSeconds } from './domain/analysis/barPeriods';
export type { BarPeriod } from './domain/analysis/barPeriods';
export { hasUsablePrices } from './domain/analysis/analysisUtils';

// Analysis normalization / helpers
export {
    extractReconciledActionLines,
    validateActionPrices,
} from './domain/analysis/actionRecommendation';
// Deterministic plan-vs-price arithmetic — `runAnalysis` already attaches
// this to every technical-axis result via `planCheck`, but the agent tool
// layer (the consumer's cached-analysis tool) needs to run it a second time
// against a LIVE price (not the analysis-time close) to build
// `sinceAnalysis.planNow`. Pure/sync, so Tier 2.
export { buildPlanCheck } from './domain/analysis/planCheck';
// The plan state `runAnalysis` attaches as `actionRecommendation.planState` (and derives
// `entryRecommendation` from). Tier 2 for the agent's live-price `sinceAnalysis`: it feeds
// this a plan check built against a LIVE quote, so the state reads the same rule the stored
// one did. Server entrypoint only (like `buildPlanCheck`).
export { buildPlanState } from './domain/analysis/planState';
// Price-level alerts: which plan levels an alert can watch and the first daily close that
// meets a condition, with the plan state's own tie rules (inclusive edges, no tolerance) so an
// alert and the analysis card never disagree. Pure/sync, so Tier 2. Server entrypoint only
// (like `buildPlanState`): the proposal tool executor and the mail batch that evaluate alerts
// both run on the server; the browser only receives a signed proposal. The types are on both.
export {
    alertablePlanLevels,
    findPriceLevelTrigger,
    isPriceLevelMet,
    priceLevelStart,
} from './domain/analysis/priceLevelAlert';
export type {
    AlertablePlanLevels,
    PriceLevelCondition,
    PriceLevelStart,
    PriceLevelTarget,
    PriceLevelTrigger,
    PriceLevelZoneTrigger,
} from './domain/analysis/priceLevelAlert';
// What changed in the technical reading between two daily closes (computed trend, new confirmed
// signals, first close across a reference analysis's support/resistance, plan position), and the
// tier-depth reader of a stored analysis that feeds it. Pure/sync, so Tier 2. Server entrypoint
// only (like `buildPlanState`, which it runs): the morning mail batch and the agent tools that
// call it run on the server. The types are on both.
export {
    anchorBarIndexOf,
    changeReferenceOf,
    technicalChangesBetween,
} from './domain/analysis/technicalChanges';
export type {
    ChangeReference,
    ChangeReferenceAccess,
    PlanLevelName,
    TechnicalChange,
    TechnicalChangesOptions,
    TechnicalChangesResult,
} from './domain/analysis/technicalChanges';
// The entry-price reference buildPlanCheck/postProcessAnalysisWithReconcile
// use internally — exported so a consumer computing its OWN plan check
// against a live price (siglens `sinceAnalysis.planNow`) uses the exact same
// entry reference `planCheck.riskRewardAtEntry` was computed from, rather
// than a second, possibly different derivation.
export { planEntryPrice } from './domain/analysis/ai-levels';
export { filterAnalysisResult } from './domain/analysis/filterAnalysisResult';
// The measured base rates of the engines' claims on the daily replay set (WP-18 C4): the
// rows a pattern or candle card carries as `baseRate`, the price-level row, and the lookup
// the client uses for a result stored before `baseRate` existed. Pure, so both entrypoints.
export {
    BASE_RATE_MIN_N,
    CANDLE_BASE_RATES,
    CANDLE_POOLED_BASE_RATE,
    PATTERN_BASE_RATES,
    PATTERN_POOLED_BASE_RATE,
    PRICE_LEVEL_BASE_RATE,
    PRICE_LEVEL_FAMILY_BASE_RATES,
    measuredBaseRateFor,
    priceLevelFamilyBaseRateFor,
} from './domain/analysis/measuredBaseRates';
export { CANDLE_OUTCOME_BARS } from './domain/analysis/candleOutcomeBars';
export type {
    BaseRateSubject,
    BaseRateVerdict,
    MeasuredBaseRate,
} from './domain/analysis/measuredBaseRates';
// Canonical JSON text (sorted keys, no whitespace): the serialization behind
// `BacktestBenchmarks.tradesSha256`, exported so a consumer hashes the same text (WP-26).
export { canonicalJson } from './domain/canonicalJson';
// The measured past record of each confirmed signal type on the daily replay set (WP-32
// G14): the share of directional moves after the signal against a matched placebo at 1, 5,
// 10 and 20 bars, with n, a verdict and the pooled scope. Shares only, never a return.
export {
    MEASURED_SIGNAL_BASE_RATES,
    measuredSignalBaseRateFor,
} from './domain/signals/measuredSignalBaseRates';
export type {
    MeasuredSignalBaseRate,
    MeasuredSignalHorizon,
    MeasuredSignalScope,
} from './domain/signals/measuredSignalBaseRates';
export {
    clusterKeyLevels,
    validateKeyLevels,
} from './domain/analysis/keyLevels';
export { computeMarketReference } from './domain/analysis/marketReference';
export type { MarketReferenceClock } from './domain/analysis/marketReference';
export { isCompanyEarningsEvent } from './domain/analysis/earningsEvents';
export { pullbackEventCaveat } from './domain/analysis/confluenceSection';
export type { PullbackEventCaveatInput } from './domain/types';
// The product notice a consumer shows before or beside an analysis (same rule as `instrumentNotice`).
export { instrumentNoticeOf } from './domain/analysis/instrumentContext';
// The notice a consumer shows when the loaded intraday bars stop before the regular close.
export { detectEarlySessionEnd } from './domain/analysis/intradaySession';
export { krxTickSize, roundToKrxTick } from './domain/analysis/krxTick';
export type { KrxTickTable } from './domain/analysis/krxTick';
export { classifyMaStack } from './domain/analysis/trendStructure';
export {
    computeRelativeVolume,
    finishedBarVolume,
} from './domain/analysis/relativeVolume';
export type { FinishedBarVolume } from './domain/analysis/relativeVolume';
export type { BarEndOptions } from './domain/analysis/barEnd';
export { computeIndicatorStateRuns } from './domain/analysis/indicatorStateRuns';
export type {
    BollingerPosition,
    IndicatorStateRuns,
    LineSide,
    MoneyFlowState,
    StateRun,
} from './domain/analysis/indicatorStateRuns';
export {
    OVERLAY_LEVEL_LABELS,
    STRATEGY_KIND_SOURCE_REF,
    STRATEGY_OVERLAY_KINDS,
} from './domain/overlays/constants';
// Computed cards (WP-16): the `computed_card` values a skill's frontmatter may take, for the
// siglens catalog validator (a Tier 4 constant, its own block per PUBLIC_API.md#API-7).
export { COMPUTED_CARD_KINDS } from './domain/analysis/computedCardKinds';
// MA-cycle periods (5/20/60) and the cycle observation window (120 bars): one source for the
// prompt text and for renderers (Tier 4 constants, own block per PUBLIC_API.md#API-7).
export {
    CYCLE_LOOKBACK_BARS,
    MA_CYCLE_PERIODS,
} from './domain/analysis/cycleConstants';
// Position bucket — pure P&L-band bucketizer + its domain type. Consumers
// (siglens server action) compute the bucket, then pass the finished enum to
// runAnalysis; the cache-key/prompt wiring stays internal.
//
// Intentionally NOT mirrored to `index.client.ts` (documented exclusion,
// same "document instead of mirror" precedent as `buildMacroBriefingPrompt`/
// `normalizeMacroBriefing` — see docs/PUBLIC_API.md's economy-helpers Tier 2
// entry). Unlike those two, the reason here isn't "no partial-consumption
// entry point" — it's a trust boundary: `bucketizePosition`'s inputs include
// the member's average cost basis, which must be read server-side only
// (see this function's own JSDoc). Exposing the bucketizer on the browser
// entrypoint would hand consumers exactly the tool to compute a
// client-supplied/spoofed bucket and poison the shared analysis cache with
// it. `PositionBucket` (the type) stays server-only too, since its only
// legitimate producer is this function.
export { bucketizePosition } from './domain/analysis/positionBucket';
export type { PositionBucket } from './domain/types';

// Prior-analysis-context — the flat, language-neutral shape the consumer
// (the siglens web app or another consumer) reads out of its own database and passes back
// in via `options.priorAnalyses` on `runAnalysis` and
// `runOverallAnalysis`. Only the TYPE is public: the
// narrowing/rendering internals (`selectPriorAnalyses`,
// `formatPriorAnalysisSection` in `domain/`; `narrowPriorAnalysesForCacheKey`
// in `infrastructure/`) all stay internal, so a version bump is free to
// change how core narrows or renders history without that being a breaking
// change for the consumer — the consumer's only job is producing
// `PriorAnalysis[]` and sizing its query with `analysisHistoryQuery`.
export type { PriorAnalysis } from './domain/types';

// LLM provider mapping
export { getProviderForModel } from './domain/llm/providers';

// Tier gating
export {
    buildRevealedTierConfig,
    getAllowedModels,
    getAllowedTimeframes,
    getMeteredRevealPolicy,
    getModelAccess,
    getTierLimit,
    isAllowed,
    isInfoDepthAllowed,
    isFreeModel,
    isModelAllowed,
    isPremiumModel,
    isTier,
    isTimeframeAllowed,
    requiresAuth,
    requiresByokKey,
} from './domain/tier';

// Dashboard helpers
export {
    bucketedTimestamp,
    computeStockSignalResult,
    lookbackIsoFromNow,
} from './domain/dashboard';

// Market session — DST-safe US regular-session (ET) classification.
// Single source of truth shared by siglens UI, cache, and analysis gating.
export { getEtSessionStatus, isEtRegularSessionOpen } from './domain/utils';
export type { EtSessionStatus, MarketSessionStatus } from './domain/types';

// Spec-driven session model — MarketSessionSpec + generic helpers.
// Crypto consumers use CRYPTO_SESSION (always-open);
// US equity maps to US_EQUITY_SESSION (same semantics as getEtSessionStatus).
export {
    US_EQUITY_SESSION,
    CRYPTO_SESSION,
    getSessionStatus,
    isRegularSessionOpen,
    nextRegularSessionBoundaryMs,
} from './domain/session';

// NYSE 거래소 캘린더 — 휴장일·반장을 계산으로 판정한다 (외부 API 없음).
export {
    EARLY_CLOSE_MINUTE,
    REGULAR_CLOSE_MINUTE,
    isUsMarketEarlyClose,
    isUsMarketHoliday,
    isUsTradingDay,
    minutesUntilUsMarketClose,
    usMarketCloseMinute,
} from './domain/marketCalendar';
export type {
    AssetClass,
    CurrencyCode,
    EarlySessionEnd,
    MarketSessionSpec,
    NewsInstrumentKind,
} from './domain/types';

// Economy (macro) domain types — /economy page snapshot + briefing
export type {
    CalendarImpact,
    EconomicIndicatorPoint,
    EconomicIndicatorSeries,
    TreasuryRateSnapshot,
    EconomicCalendarEvent,
    EconomySnapshot,
    MacroRegime,
    MacroBriefingResponse,
    EconomicEventAnalysisInput,
    EconomicEventAnalysis,
} from './domain/economy/types';

// Economy application result types — produced by submit/poll use-cases, so they
// live in the application layer (Architecture #0), mirroring financials.
// Covers macro briefing, per-event AI analysis, and indicator-name translation.
export type {
    SubmitMacroBriefingResult,
    SubmitMacroBriefingCached,
    SubmitMacroBriefingSubmitted,
    PollMacroBriefingResult,
    PollMacroBriefingProcessing,
    PollMacroBriefingError,
    PollMacroBriefingDone,
    SubmitEconomicEventAnalysisResult,
    SubmitEconomicEventAnalysisCached,
    SubmitEconomicEventAnalysisSubmitted,
    PollEconomicEventAnalysisResult,
    PollEconomicEventAnalysisProcessing,
    PollEconomicEventAnalysisError,
    PollEconomicEventAnalysisDone,
    SubmitIndicatorTranslationResult,
    SubmitIndicatorTranslationCached,
    SubmitIndicatorTranslationSubmitted,
    PollIndicatorTranslationResult,
    PollIndicatorTranslationProcessing,
    PollIndicatorTranslationError,
    PollIndicatorTranslationDone,
} from './application/economy/types';

// Agent chat — policy limits, tool-set helpers, prompt/window builders, provider-error classifier
export {
    AGENT_LIMITS,
    AGENT_GLOBAL_LIMITS,
    AGENT_TURN_CAPS,
    TOOL_TIMEOUT_MS,
    agentLimit,
} from './application/agent/limits';
export { classifyProviderError } from './application/shared/providerError';
export {
    AGENT_BARS_TIMEFRAMES,
    FRESH_ANALYSIS_KINDS,
} from './domain/agent/tools';
export { selectToolSetSpecs } from './domain/agent/toolSet';
export {
    AGENT_IMAGES_PER_MESSAGE_MAX,
    formatAttachedImagesMarker,
} from './domain/agent/attachedImages';
export { validateArgs } from './domain/agent/validateArgs';
export {
    AGENT_THEMES,
    AGENT_THEME_IDS,
    findAgentTheme,
} from './domain/agent/themes';
export type { AgentTheme, AgentThemeId } from './domain/agent/themes';
export {
    THEME_CHANGE_WINDOWS,
    summarizeTheme,
} from './domain/agent/themeSnapshot';
export type {
    ThemeChangeWindow,
    ThemeMemberCloses,
    ThemeMemberStats,
    ThemeSnapshot,
    ThemeWindowSummary,
} from './domain/agent/themeSnapshot';
export {
    AGENT_HISTORY_INDICES,
    computeIndexHistoryStats,
} from './domain/agent/indexHistoryStats';
export type {
    AgentHistoryIndex,
    AnnualReturn,
    IndexHistoryStats,
    MonthEndClose,
    PresidentialCyclePosition,
    ReturnStats,
} from './domain/agent/indexHistoryStats';
// Server entry only: the swing statistics run in the agent tool executor, never in a browser bundle.
export {
    SWING_EPISODES_LISTED_MAX,
    SWING_LOOKBACK_YEARS,
    SWING_MIN_PCT,
    computeSwingHistory,
} from './domain/agent/swingHistory';
export type {
    AgeConditional,
    ChangeStats,
    DayStats,
    DeclineBand,
    DeclineEpisode,
    DeclineHistory,
    DeclineSummary,
    ExtraDayStats,
    RallyBand,
    RallyEpisode,
    RallyHistory,
    RallySummary,
    SizeBandBounds,
    SwingBand,
    SwingCurrent,
    SwingHistory,
    SwingHistoryOptions,
    SwingOpenLeg,
    SwingSummary,
    WindowHigh,
} from './domain/agent/swingHistory';
// Server entry only: the period statistics run in the agent tool executor, never in a browser bundle.
export {
    closeOnOrBefore,
    calendarPeriodChange,
    isIsoDate,
    minusCalendarMonths,
} from './domain/agent/calendarPeriods';
export type { CalendarPeriodChange } from './domain/agent/calendarPeriods';
// Server entry only: the bar statistics run in the agent tool executor, never in a browser bundle.
export {
    computeBarChangeStats,
    computeBarRangeStats,
    computeCloseStreak,
    computeEarningsReactions,
    LONG_TERM_MA_CROSS,
    scanLongTermMaCrosses,
} from './domain/agent/barStats';
export type {
    BarChangeStats,
    BarChangeStatsIndicators,
    BarChangeStatsOptions,
    BarExtreme,
    BarRangeStats,
    CloseStreak,
    CloseStreakDirection,
    CloseStreakOptions,
    EarningsReaction,
    EarningsReactionOptions,
} from './domain/agent/barStats';
// Server entry only: the intraday session statistics run in the agent tool executor, never in a browser bundle.
export {
    SESSION_WINDOW_SESSIONS,
    computeSessionWindowStats,
    summarizeIntradaySessions,
} from './domain/agent/intradaySessions';
export type {
    IntradaySessionSummary,
    IntradaySessionsOptions,
    SessionWindowComparison,
    SessionWindowDay,
    SessionWindowOptions,
    SessionWindowStats,
} from './domain/agent/intradaySessions';
// Server entry only: the reading shares `indicatorState`, which uses ES2023 array methods.
export { readMaAlignment } from './domain/analysis/cycleReadings';
export type {
    MaAlignment,
    MaAlignmentReading,
    MaCycleLineName,
} from './domain/types';
export {
    computePriceStats,
    priceStatsEarliestDate,
} from './domain/agent/priceStats';
export {
    AGENT_PRICE_STATS_DEFAULT_PERIOD,
    AGENT_PRICE_STATS_MAX_DATES,
    AGENT_PRICE_STATS_MAX_SUBJECTS,
    AGENT_PRICE_STATS_PERIODS,
    PRICE_STATS_CAGR_ABOVE_DAYS,
    PRICE_STATS_NOTE_TEMPLATES,
    PRICE_STATS_YEAR,
} from './domain/agent/priceStats';
export type {
    AgentPriceStatsPeriod,
    PriceStatsClose,
    PriceStatsCorrelation,
    PriceStatsCorrelationLeg,
    PriceStatsDateClose,
    PriceStatsDateStatus,
    PriceStatsDrawdown,
    PriceStatsRequest,
    PriceStatsResult,
    PriceStatsSubjectInput,
    PriceStatsSubjectView,
    PriceStatsWindow,
    PriceStatsWindowRequest,
} from './domain/agent/priceStats';
// Server entry only: the interpretive-fact helpers run in agent tool executors, never in a browser bundle.
export { tallyEarningsReactions } from './domain/agent/earningsReactionTally';
export type {
    EarningsReactionExtreme,
    EarningsReactionInput,
    EarningsReactionTally,
} from './domain/agent/earningsReactionTally';
export { readPutCallRatio } from './domain/options/putCallReading';
export type {
    PutCallBasis,
    PutCallReading,
    PutCallSide,
} from './domain/options/putCallReading';
export { buildLevelLadder } from './domain/analysis/levelLadder';
export type {
    LevelCandidate,
    LevelLadder,
    LevelLadderCloser,
    LevelRung,
    LevelSourceKind,
} from './domain/analysis/levelLadder';
export { alignNewsWithPriceMoves } from './domain/agent/newsPriceMoves';
export type {
    NewsMoveDay,
    NewsPriceMoves,
    NewsPriceMovesInput,
} from './domain/agent/newsPriceMoves';
export { findUngroundedNumbers } from './domain/agent/groundedNumbers';
// Market wrap-up: the deterministic draft check and the prompt versions a consumer stores with an article
export { checkMarketWrapDraft } from './domain/marketWrap/checkMarketWrapDraft';
export { MARKET_PREOPEN_PROMPT_VERSION } from './domain/marketWrap/marketPreopenPrompt';
export { MARKET_PREOPEN_KR_PROMPT_VERSION } from './domain/marketWrap/marketPreopenKrPrompt';
export { MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION } from './domain/marketWrap/marketPreopenKrReviewPrompt';
export { MARKET_WRAP_KR_PROMPT_VERSION } from './domain/marketWrap/marketWrapKrPrompt';
export { MARKET_WRAP_KR_REVIEW_PROMPT_VERSION } from './domain/marketWrap/marketWrapKrReviewPrompt';
export { validateMarketWrapInput } from './domain/marketWrap/validateMarketWrapInput';
export { getMarketWrapSessionGate } from './domain/marketWrap/sessionGate';
export type {
    MarketWrapGateReason,
    MarketWrapSessionGate,
} from './domain/marketWrap/sessionGate';
export {
    KR_MARKET_TIME_ZONE,
    KR_REGULAR_CLOSE_MINUTE,
    KR_REGULAR_OPEN_MINUTE,
    MARKET_WRAP_TIMING,
} from './domain/marketWrap/constants';
export type { MarketWrapTiming } from './domain/marketWrap/constants';
export { MARKET_PREOPEN_REVIEW_PROMPT_VERSION } from './domain/marketWrap/marketPreopenReviewPrompt';
export { MARKET_WRAP_PROMPT_VERSION } from './domain/marketWrap/marketWrapPrompt';
export { MARKET_WRAP_REVIEW_PROMPT_VERSION } from './domain/marketWrap/marketWrapReviewPrompt';
export type {
    MarketWrapActiveIssue,
    MarketWrapArticle,
    MarketWrapCheck,
    MarketWrapEarningsResult,
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapExpectation,
    MarketWrapExpectationSourceKind,
    MarketWrapInputProblem,
    MarketWrapIssueKind,
    MarketWrapMarket,
    MarketWrapNarrative,
    MarketWrapNewsDigest,
    MarketWrapNewsWindow,
    MarketWrapNextSession,
    MarketWrapParagraph,
    MarketWrapPreopenInput,
    MarketWrapPreopenTopic,
    MarketWrapPreviousClose,
    MarketWrapReleasedEvent,
    MarketWrapRemark,
    MarketWrapRemarkItem,
    MarketWrapReview,
    MarketWrapRow,
    MarketWrapScheduleItem,
    MarketWrapSectorFlow,
    MarketWrapSectorGroupMove,
    MarketWrapSession,
    MarketWrapTopicOf,
    MarketWrapSessionInput,
    MarketWrapTopic,
    MarketWrapUsOvernight,
} from './domain/marketWrap/types';
// Major market issues: the pass/stage rule, cluster matching, the gate constants, the brief check and prompt versions
export { evaluateMarketIssue } from './domain/marketIssue/evaluateMarketIssue';
export { matchIssueCluster } from './domain/marketIssue/matchIssueCluster';
export { mergeIssueClusters } from './domain/marketIssue/mergeIssueClusters';
export { isScheduledMarketEvent } from './domain/marketIssue/isScheduledMarketEvent';
export {
    MARKET_ISSUE_GENERIC_TITLE_WORDS,
    MARKET_ISSUE_KR_REACTION_THRESHOLDS,
    MARKET_ISSUE_SCHEDULED_EVENT_NAMES,
    MARKET_ISSUE_THRESHOLDS,
    MARKET_ISSUE_TOPICS,
} from './domain/marketIssue/constants';
export {
    checkKoreaImplication,
    checkMarketIssueBrief,
} from './domain/marketIssue/checkMarketIssueBrief';
export { wantsKoreaImplication } from './domain/marketIssue/wantsKoreaImplication';
export { MARKET_ISSUE_BRIEF_PROMPT_VERSION } from './domain/marketIssue/marketIssueBriefPrompt';
export { MARKET_ISSUE_BRIEF_REVIEW_PROMPT_VERSION } from './domain/marketIssue/marketIssueBriefReviewPrompt';
export type {
    MarketIssueBrief,
    MarketIssueBriefArticle,
    MarketIssueBriefCheck,
    MarketIssueBriefInput,
    MarketIssueBriefIssue,
    MarketIssueBriefLocation,
    MarketIssueBriefReview,
} from './domain/marketIssue/briefTypes';
export type {
    EvaluateMarketIssueInput,
    IssueClusterCandidate,
    MarketIssueArticle,
    MarketIssueEvaluation,
    MarketIssuePrevious,
    MarketIssueReaction,
    MarketIssueReactionMetric,
    MarketIssueStage,
    MarketIssueSurprise,
    MarketIssueSurpriseIndicator,
    MarketIssueThresholdOverrides,
    MarketIssueThresholds,
    MarketIssueTopic,
    MarketIssueVerdict,
    MergeableIssueArticle,
    MergeableIssueCluster,
    OpenMarketIssue,
} from './domain/marketIssue/types';
// Macro explainers: deterministic check, prompt versions and types
export { checkMacroExplainerDraft } from './domain/macroExplainer/checkMacroExplainerDraft';
export { truncateExplainerSources } from './domain/macroExplainer/renderMacroExplainerInput';
export { MACRO_EXPLAINER_PROMPT_VERSION } from './domain/macroExplainer/macroExplainerPrompt';
export { MACRO_EXPLAINER_VERIFY_PROMPT_VERSION } from './domain/macroExplainer/macroExplainerVerifyPrompt';
export type {
    MacroExplainerAuditResult,
    MacroExplainerCheck,
    MacroExplainerComputedValue,
    MacroExplainerDraft,
    MacroExplainerInput,
    MacroExplainerIssue,
    MacroExplainerIssueKind,
    MacroExplainerKind,
    MacroExplainerLocation,
    MacroExplainerRelatedIssue,
    MacroExplainerSection,
    MacroExplainerSentenceVerdict,
    MacroExplainerSource,
    MacroExplainerTopic,
} from './domain/macroExplainer/types';
// Market expectations: the fed funds path implied by futures, reflection labels and a track-record tally
export { impliedFedPath } from './domain/expectations/impliedFedPath';
export {
    bucket5pp,
    classifyReflection,
    compareToConsensus,
} from './domain/expectations/reflection';
export { summarizeExpectationTrack } from './domain/expectations/trackRecord';
export {
    ANALYSIS_EVENT_HORIZON_MS,
    renderAnalysisMarketContext,
    renderOutcomeBuckets,
} from './domain/expectations/analysisMarketContext';
export type { RenderAnalysisMarketContextOptions } from './domain/expectations/analysisMarketContext';
export type {
    AnalysisMarketContext,
    AnalysisMarketContextCrypto,
    AnalysisMarketContextEvent,
    AnalysisMarketContextIssue,
    AnalysisMarketContextKind,
    AnalysisMarketContextOptionsMove,
    AnalysisMarketContextOutcome,
    CompareToConsensusInput,
    ConsensusComparison,
    ExpectationReflection,
    ExpectationSourceKind,
    ExpectationTrackRecord,
    ExpectationTrackSummary,
    FedFundsContract,
    FedPathMeeting,
    FedPathOutcome,
    FedTargetRange,
    ImpliedFedPathInput,
} from './domain/expectations/types';
export {
    AGENT_FOLLOW_UP_MARKER,
    dropRepeatedFollowUps,
    formatAgentFollowUpLine,
    splitAgentFollowUps,
    stripAgentFollowUpMarker,
    visibleAgentAnswerLineLength,
} from './domain/agent/agentFollowUps';
export type { SplitAgentFollowUps } from './domain/agent/agentFollowUps';
export {
    buildAgentSystemPrompt,
    buildAgentTurnContext,
    composeAgentUserMessage,
    AGENT_PROMPT_VERSION,
} from './domain/agent/buildAgentSystemPrompt';
// Server entry only: a browser sends its zone as a header and never resolves it.
export { resolveAgentTimeZone } from './domain/agent/userTimeZone';
export {
    selectHistoryWindow,
    estimateTokens,
} from './domain/agent/selectHistoryWindow';
export {
    buildSuggestionsPrompt,
    parseSuggestions,
    SUGGESTIONS_PROMPT_VERSION,
    SUGGESTION_COUNT,
    SUGGESTION_MAX_CHARS,
} from './domain/agent/buildSuggestionsPrompt';

// =============================================================================
// Tier 3 — Infrastructure Factories & Config
// =============================================================================
// Dependency-injection entry points. Consumers create infra objects through
// these factories and supply env-derived configuration.

// Cache
export { computeBarsEffectiveTtl } from './infrastructure/cache/config';
// Sizes a consumer's own prior-analysis history DB query (limit + since).
// The narrowing this returns a coarse budget for (`narrowPriorAnalysesForCacheKey`
// / `selectPriorAnalyses`) stays internal — see the `PriorAnalysis` type
// export's comment above. `PRIOR_ANALYSIS_LIMIT`/`PRIOR_ANALYSIS_SLACK`
// themselves are deliberately NOT exported: this function is the only
// consumer-facing surface that needs to size anything, and re-exporting the
// raw constants would just invite a second, potentially-diverging place to
// compute the same limit.
export { analysisHistoryQuery } from './infrastructure/cache/config';
// Start of the analysis cache window for a timeframe/instant — the boundary the
// cache key cuts prior analyses and market events at. Server-only (API-1
// asymmetry): consumers size their own time-dependent inputs to it. The TTL and
// expiry constants it derives from stay `@internal` (API-2).
export { analysisCacheWindowStart } from './infrastructure/cache/config';
export { createCacheProvider } from './infrastructure/cache/redis';

// Chat token store
export {
    createChatTokenStore,
    hashClientIp,
} from './infrastructure/chat/tokenStore';

// Config readers
export { readFmpConfig, tryReadFmpConfig } from './infrastructure/fmp/config';

// Database
export { hashUsageIp } from './infrastructure/usage/hash';

// Job queue (worker-side primitives)

// Reanalyze cooldown
export {
    getReanalyzeCooldownMs,
    releaseReanalyzeCooldown,
    tryAcquireReanalyzeCooldown,
} from './infrastructure/market/reanalyzeCooldown';

// Agent chat — period counter factory & its fail-closed error. Kept together:
// consumers created via createCounterStore must catch CounterStoreUnavailableError,
// so the two travel as one unit even though the error class is defined in
// domain/ports/counterStore.ts (paired with the CounterStore port interface, Tier 4).
export { createCounterStore } from './infrastructure/usage/counterStore';
export { CounterStoreUnavailableError } from './domain/ports/counterStore';

// =============================================================================
// Tier 4 — Public Types & Constants
// =============================================================================

// LLM provider constants

// Tier gating constants
export { DEFAULT_TIER, TIER_CONFIG } from './domain/tier';

// Market session times + state (single source of truth, shared with siglens UI)
export {
    MARKET_CLOSE_HOUR,
    MARKET_CLOSE_MINUTE,
    MARKET_OPEN_HOUR,
    MARKET_OPEN_MINUTE,
} from './domain/utils';

// Model specs (single source of truth for AI SDK call parameters)
export {
    MODEL_SPECS,
    type ChatGPTModelId,
    type ClaudeModelId,
    type DeepSeekModelId,
    type GeminiModelId,
} from './domain/analysis/modelSpecs';
export type {
    ActiveModelId,
    AIProvider,
    ChatGPTModelSpec,
    ChatGptEffortLevel,
    ChatGptReasoningConfig,
    ClaudeAdaptiveModelSpec,
    ClaudeAdaptiveReasoningConfig,
    ClaudeBudgetModelSpec,
    ClaudeBudgetReasoningConfig,
    ClaudeEffortLevel,
    ClaudeModelSpec,
    DeepSeekModelSpec,
    DeepSeekReasoningConfig,
    EffortLevel,
    GeminiModelSpec,
    GeminiReasoningConfig,
    GeminiThinkingLevel,
    ModelSpec,
    ReasoningModes,
} from './domain/types';
export {
    isClaudeAdaptiveModelSpec,
    isClaudeBudgetModelSpec,
    isClaudeModelSpec,
    isTemperatureModelSpec,
    resolveReasoningConfig,
} from './domain/types';

// Dashboard tickers / sectors

// Indicator constants
export {
    CCI_DEFAULT_PERIOD,
    CCI_OVERBOUGHT_LEVEL,
    CCI_OVERSOLD_LEVEL,
    CCI_ZERO_LEVEL,
    DMI_DEFAULT_PERIOD,
    EMA_DEFAULT_PERIODS,
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
    HIGH_CONFIDENCE_WEIGHT,
    MA_DEFAULT_PERIODS,
    MACD_FAST_PERIOD,
    MACD_SIGNAL_PERIOD,
    MACD_SLOW_PERIOD,
    RSI_DEFAULT_PERIOD,
    RSI_OVERBOUGHT_LEVEL,
    RSI_OVERSOLD_LEVEL,
    STOCH_RSI_D_PERIOD,
    STOCH_RSI_K_PERIOD,
    STOCH_RSI_OVERBOUGHT_LEVEL,
    STOCH_RSI_OVERSOLD_LEVEL,
    STOCH_RSI_RSI_PERIOD,
    STOCH_RSI_STOCH_PERIOD,
    STOCHASTIC_D_PERIOD,
    STOCHASTIC_K_PERIOD,
    STOCHASTIC_OVERBOUGHT_LEVEL,
    STOCHASTIC_OVERSOLD_LEVEL,
    STOCHASTIC_SMOOTHING,
} from './domain/indicators/constants';

// Infrastructure interfaces
export type {
    AnalysisLimitError,
    AnalysisLimitErrorCode,
    ChatbotLimitError,
    ChatbotLimitErrorCode,
    UsageLimitDependencies,
    UsageLimitInput,
} from './application/usage';
export type {
    AiContents,
    CallAiProvider,
    CallAiProviderOptions,
    ConversationRole,
    ConversationTurn,
} from './domain/ports/aiProvider';

export type { CacheProvider } from './domain/ports/cache';
// Return type of `analysisHistoryQuery` (Tier 3, exported above).
export type {
    AnalysisHistoryAxis,
    AnalysisHistoryQuery,
} from './infrastructure/cache/types';
export type { ChatTokenStore } from './domain/ports/chatTokenStore';
export type { UserTier } from './domain/ports/userTierRepository';
export type {
    CreateUsageLogInput,
    UsageLogRepository,
} from './domain/ports/usageLogRepository';
export type {
    RecordUsageInput,
    UsageRepository,
} from './domain/ports/usageRepository';
export type {
    NormalizedUsage,
    UsageActionType,
    UsageCounts,
    UsageLogRecord,
} from './domain/types';
export type { FmpConfig } from './infrastructure/fmp/types';
export type { FundamentalDataProvider } from './domain/ports/fundamentalDataProvider';
export type { FinancialStatementsProvider } from './domain/ports/financialStatementsProvider';
export type { CongressTradesProvider } from './domain/ports/congressTradesProvider';
export type { InvestorFlowsDataProvider } from './domain/ports/investorFlowsDataProvider';
export type {
    GetBarsOptions,
    MarketDataProvider,
} from './domain/ports/marketDataProvider';
export type { AcquireReanalyzeCooldownResult } from './infrastructure/market/types';
export type { NewsTimeRange } from './domain/ports/newsProvider';

// Application types
export type {
    ChatActionResult,
    ChatErrorCode,
    RequestChatCompletionDependencies,
    RequestChatCompletionParams,
} from './application/chat/types';
export type {
    PollFundamentalAnalysisResult,
    SubmitFundamentalAnalysisApiKeyRequiredError,
    SubmitFundamentalAnalysisCached,
    RunFundamentalAnalysisResult,
    SubmitFundamentalAnalysisFetchError,
    SubmitFundamentalAnalysisLimitError,
    SubmitFundamentalAnalysisMissNoTrigger,
    SubmitFundamentalAnalysisOptions,
    SubmitFundamentalAnalysisResult,
    SubmitFundamentalAnalysisSubmitted,
} from './application/fundamental/types';
export type {
    PollFinancialsAnalysisResult,
    RunFinancialsAnalysisResult,
    SubmitFinancialsAnalysisApiKeyRequiredError,
    SubmitFinancialsAnalysisCached,
    SubmitFinancialsAnalysisFetchError,
    SubmitFinancialsAnalysisLimitError,
    SubmitFinancialsAnalysisMissNoTrigger,
    SubmitFinancialsAnalysisOptions,
    SubmitFinancialsAnalysisResult,
    SubmitFinancialsAnalysisSubmitted,
} from './application/financials/types';
export type {
    PollCongressTrendResult,
    SubmitCongressTrendCached,
    SubmitCongressTrendFetchError,
    SubmitCongressTrendMissNoTrigger,
    SubmitCongressTrendNoTrades,
    SubmitCongressTrendOptions,
    SubmitCongressTrendResult,
    SubmitCongressTrendSubmitted,
} from './application/congress/types';
export type {
    HandoffAnswerRejected,
    HandoffStaleState,
    PromptHandoff,
} from './application/analysis/types';
export type {
    NewsHandoff,
    NewsHandoffDone,
    NewsHandoffOptions,
    PrepareNewsHandoffResult,
} from './application/news/types';
export type {
    OptionsHandoff,
    OptionsHandoffDone,
    OptionsHandoffOptions,
    PrepareOptionsHandoffResult,
} from './application/options/types';
export type {
    FundamentalHandoff,
    FundamentalHandoffDone,
    FundamentalHandoffOptions,
    PrepareFundamentalHandoffResult,
} from './application/fundamental/types';
export type {
    FinancialsHandoff,
    FinancialsHandoffDone,
    FinancialsHandoffOptions,
    PrepareFinancialsHandoffResult,
} from './application/financials/types';
export type {
    CongressHandoff,
    CongressHandoffDone,
    CongressHandoffOptions,
    PrepareCongressHandoffResult,
} from './application/congress/types';
export type {
    InvestorFlowsHandoff,
    InvestorFlowsHandoffDone,
    InvestorFlowsHandoffOptions,
    PrepareInvestorFlowsHandoffResult,
} from './application/investorFlows/types';
export type {
    OverallHandoff,
    OverallHandoffDone,
    OverallHandoffOptions,
    PrepareOverallHandoffResult,
} from './application/overall/types';
export type {
    AnalysisUsageOptions,
    PollAnalysisOptions,
    RunAnalysisResult,
    TechnicalPromptOptions,
    AnalysisHandoffOptions,
    AnalysisHandoff,
    PrepareAnalysisHandoffResult,
    CompleteAnalysisHandoffOptions,
    CompleteAnalysisHandoffResult,
    AnalysisHandoffDone,
    SubmitAnalysisGatedResult,
    SubmitAnalysisMissNoTrigger,
    SubmitAnalysisOptions,
    SubmitAnalysisErrorResult,
    TierGateErrorResult,
    TierTimeframeAccessError,
    UserApiKeyRequiredError,
} from './application/market/types';
export type {
    PollMarketNewsDigestDone,
    PollMarketNewsDigestError,
    PollMarketNewsDigestProcessing,
    PollMarketNewsDigestResult,
    SubmitMarketNewsDigestCached,
    SubmitMarketNewsDigestMissNoTrigger,
    SubmitMarketNewsDigestNoNewsError,
    SubmitMarketNewsDigestOptions,
    SubmitMarketNewsDigestResult,
    SubmitMarketNewsDigestSubmitted,
} from './application/news/marketNewsDigestTypes';
export type {
    PollNewsAnalysisResult,
    PollNewsCardAnalysisResult,
    SubmitNewsAnalysisApiKeyRequiredError,
    SubmitNewsAnalysisCached,
    SubmitNewsAnalysisLimitError,
    SubmitNewsAnalysisMissNoTrigger,
    SubmitNewsAnalysisNoNewsError,
    SubmitNewsAnalysisOptions,
    SubmitNewsAnalysisResult,
    SubmitNewsAnalysisSubmitted,
    SubmitNewsCardAnalysisOptions,
    SubmitNewsCardAnalysisResult,
    SubmitNewsCardAnalysisSubmitted,
} from './application/news/types';
export type {
    OverallAxis,
    PollOverallAnalysisOptions,
    PollOverallAnalysisResult,
    SubmitOverallAnalysisOptions,
    SubmitOverallAnalysisResult,
    SubmitOverallAnalysisCached,
    SubmitOverallAnalysisPendingDependencies,
    SubmitOverallAnalysisSubmitted,
    SubmitOverallAnalysisError,
    SubmitOverallAnalysisLimitError,
    SubmitOverallAnalysisApiKeyRequiredError,
    SubmitOverallAnalysisMissNoTrigger,
    OverallDependencyInputs,
} from './application/overall/types';

// Domain types

export type {
    ActionRecommendation,
    AnalysisDataAsOf,
    AnalysisResponse,
    FilteredAnalysisResponse,
    FilteredAnalysisResult,
    AnalysisSignal,
    AnalysisSignalType,
    AnalysisType,
    AssembledPrompt,
    AssembledPromptRecord,
    CurrentAnalysisContext,
    BacktestBenchmarks,
    BacktestDistribution,
    BacktestEntryType,
    BacktestLegExitReason,
    BacktestRunData,
    BacktestRunInfo,
    BacktestTickerBaseline,
    BacktestTrade,
    BacktestTradeLeg,
    BacktestTradePlan,
    BacktestTrendLabelStat,
    BacktestTrendRecognition,
    BacktestAiAnalysis,
    BacktestAiEntryRecommendation,
    BacktestAiPriceTarget,
    BacktestAiResult,
    BacktestCase,
    BacktestData,
    BacktestExitReason,
    BacktestMeta,
    BacktestRiskLevel,
    BacktestSignalResult,
    Bar,
    BarsData,
    BollingerResult,
    BuySellVolumeResult,
    // Pro-indicator result types (IndicatorResult sub-types).
    BollingerDerivedResult,
    ChandelierResult,
    ChandelierTrend,
    ElderRayResult,
    ImpulseColor,
    RegressionResult,
    CandlePattern,
    CandlePatternEntry,
    // Chart-pattern pre-screener result types (domain/patterns).
    ChartPatternId,
    PatternCandidate,
    PivotKind,
    PivotPoint,
    CandlePatternSummary,
    ChartDisplayType,
    // Chart overlays — logic-drawn coordinates the model selects by id.
    ChartOverlay,
    ChatLoadingPhase,
    ChatMessage,
    ChatPromptPayload,
    ChatSession,
    ClusteredKeyLevel,
    ClusteredKeyLevels,
    ConfirmedSignalType,
    ConflictInfo,
    ConflictResolution,
    DashboardTimeframe,
    DMIResult,
    EarningsCalendarItem,
    EarningsReport,
    EnrichedNewsItem,
    NewsPromptItem,
    DonchianChannelResult,
    ComputeFearGreedOptions,
    FearGreedConfidence,
    FearGreedFactor,
    FearGreedFactorKey,
    FearGreedGroup,
    FearGreedGroupName,
    FearGreedHistoryPoint,
    FearGreedInputs,
    FearGreedLabel,
    FearGreedLabelTransition,
    FearGreedReading,
    FearGreedScoreGap,
    FearGreedSnapshot,
    FearGreedWarning,
    ExtremeFearGreedZone,
    ExtremeZoneEntry,
    ExtremeZoneEpisode,
    ExtremeZoneEpisodeOptions,
    ExtremeZoneEpisodeSummary,
    ExtremeZoneOutcome,
    ExtremeZoneOutcomeOptions,
    ForwardChangeStat,
    CryptoDailyBar,
    CryptoFearGreedInput,
    CryptoFearGreedFactorKey,
    CryptoFearGreedFactor,
    CryptoFearGreedSnapshot,
    MarketDailyClose,
    MarketFearGreedFactor,
    MarketFearGreedFactorKey,
    MarketFearGreedHistoryPoint,
    MarketFearGreedInput,
    MarketFearGreedSeriesKey,
    MarketFearGreedSnapshot,
    Chamber,
    CongressTradeSide,
    CongressOwner,
    CongressSentiment,
    CongressTrendDirection,
    CongressAmountRange,
    CongressTrade,
    RawCongressTrade,
    CongressTradeStats,
    CongressTrendResponse,
    StatementPeriod,
    FinancialsSentiment,
    FinancialsAxis,
    FinancialsGrade,
    IncomeStatementRow,
    BalanceSheetRow,
    CashFlowRow,
    IncomeGrowthRow,
    FinancialGrowthRow,
    CashFlowGrowthRow,
    FinancialsSnapshot,
    NormalizeFinancialsSnapshotInput,
    FinancialSignalType,
    FinancialSignal,
    FinancialSignalDirection,
    ScoreMetric,
    ScoreMetricId,
    ScoreMetricUnit,
    AxisScore,
    FinancialsCompositeScore,
    FinancialsScorecard,
    FinancialsAxisAssessment,
    FinancialsAnalysisResponse,
    FundamentalAnalysisResponse,
    FundamentalAnalystEstimateInput,
    FundamentalCashFlowInput,
    FundamentalCategoryAssessment,
    FundamentalCategory,
    FundamentalFinancialScoresInput,
    FundamentalGradesConsensusInput,
    FundamentalGrowthInput,
    FundamentalPeerInput,
    FundamentalPriceTargetConsensusInput,
    FundamentalPriceTargetSummaryInput,
    FundamentalRatiosInput,
    FundamentalSectorHistoricalInput,
    FundamentalSectorPerformanceInput,
    FundamentalSentiment,
    FundamentalProfile,
    FundamentalValuationMetrics,
    PriceTargetAvg,
    GradesAction,
    GradesEvent,
    EntryRecommendation,
    ExpectedSignalType,
    IchimokuFuturePoint,
    IchimokuResult,
    IndexTicker,
    IndicatorGuideResult,
    IndicatorResult,
    KeltnerChannelResult,
    KeyLevel,
    KeyLevels,
    KeyPrice,
    MarketReference,
    HorizonReference,
    PivotTables,
    StandardPivotLevels,
    CamarillaPivotLevels,
    FibonacciPivotLevels,
    WoodiePivotLevels,
    DeMarkPivotLevels,
    FibonacciProjection,
    FibonacciLevel,
    AbcExtensionProjection,
    SwingLegDirection,
    HorizonWindow,
    HorizonKey,
    TrendStructure,
    ReferenceLevel,
    ReferenceLevels,
    ReferenceLevelKind,
    PriceVsLevel,
    EmaStackState,
    MaStackDirection,
    SwingStructureState,
    MarketRegime,
    MACDResult,
    MarketBriefingContext,
    MarketBriefingResponse,
    MarketEvent,
    NewsAnalysisResponse,
    NewsCardAnalysis,
    NewsCardScope,
    NewsCardTopic,
    NewsCategory,
    NewsFeedCategory,
    NewsImpact,
    NewsItem,
    NewsSentiment,
    MarketBriefingSectorAnalysis,
    MarketBriefingVolatilityAnalysis,
    MarketIndexData,
    MarketQuote,
    ModelAccess,
    MarketSectorData,
    MarketSummaryData,
    ModelId,
    MultiCandlePattern,
    MultiCandlePatternEntry,
    ParabolicSARResult,
    PatternBreakoutDirection,
    PatternResult,
    PatternSummary,
    PatternTargetGeometry,
    PollAnalysisResult,
    PollBriefingResult,
    PriceScenario,
    PlanCheck,
    PlanPosition,
    PlanState,
    NoSetupReason,
    StopBasis,
    PriceTarget,
    PriceTargets,
    PriceTrend,
    OverallAnalysisResponse,
    OverallScenario,
    OverallScenarioName,
    QuadrantKey,
    ReconciledActionLevels,
    ReconciledActionLineData,
    ReconciledTpEntry,
    RiskLevel,
    SectorEtf,
    SectorGroupDef,
    SectorSignalsResult,
    SectorStock,
    Signal,
    SignalDirection,
    SignalPhase,
    SignalStrength,
    SignalType,
    SingleCandlePatternEntry,
    Skill,
    SkillCategory,
    SkillChartDisplay,
    SkillCounts,
    SkillDisplay,
    SkillGating,
    SkillShowcaseItem,
    SkillStateFeature,
    SkillStatePredicate,
    SkillStatePredicateKind,
    SkillType,
    SkillUsageRole,
    SMCBreakType,
    SMCEqualLevel,
    SMCFairValueGap,
    SMCOrderBlock,
    SMCResult,
    SMCStructureBreak,
    SMCStructureDirection,
    SMCSwingPoint,
    SMCSwingPointType,
    SMCZone,
    SMCZoneType,
    SqueezeMomentumResult,
    StochasticResult,
    StochRSIResult,
    StockSignalResult,
    StockWithConflict,
    StrategyResult,
    SubmitBriefingResult,
    SupertrendResult,
    Tier,
    MeteredRevealPolicy,
    TierConfig,
    TierFeatureFlags,
    TierFeatureLimits,
    TierInfoDepth,
    TierLimitedFeature,
    TierModel,
    Timeframe,
    ProviderTimeframe,
    Trend,
    TrendDirection,
    Trendline,
    TrendlineDirection,
    TrendlinePoint,
    TrendBasis,
    // Higher-timeframe block and market backdrop (WP-19).
    HigherTimeframeKind,
    TrendAlignment,
    HigherTimeframeReading,
    HourlyTimeframeReading,
    MarketBackdropSessions,
    MarketBackdropChange,
    MarketBackdropReading,
    AnalysisInstrument,
    InstrumentKind,
    InstrumentNotice,
    MarketBenchmark,
    TrendState,
    // Computed cards (WP-16) — the structured readings of indicator and cycle cards.
    IndicatorCardKind,
    CycleCardKind,
    ComputedCardKind,
    IndicatorCardBasis,
    IndicatorCardStates,
    IndicatorCardValues,
    IndicatorCardExtras,
    IndicatorCardSignal,
    IndicatorReading,
    CycleStage,
    CycleLineSlope,
    CycleReading,
    RawStrategyResult,
    OverlayKind,
    StrategyOverlayKind,
    OverlayPane,
    OverlayPoint,
    OverlaySegment,
    OverlayLevel,
    OverlayLabel,
    OverlayLineStyle,
    OverlayLabelPosition,
    OverlayVariant,
    UserTierContext,
    LlmProvider,
    ValidatedActionPrices,
    VolumeProfileResult,
    VolumeProfileRow,
    WaitUntil,
} from './domain/types';

// Options analysis — domain types (including expiration slot types and the
// `buildOptionsAnalysisPrompt` input shape). Routed through the
// `./domain/types` barrel so every domain type follows the same import path.
export type {
    BuildOptionsAnalysisPromptOptions,
    OptionsContract,
    OptionsChain,
    OptionsSnapshot,
    StrikeOpenInterest,
    LlmStrikeOpenInterest,
    StrikeVolumeAggregate,
    TopOiQuote,
    OptionsExpirationMetrics,
    ImpliedMoveRange,
    OptionsPerExpirationCommentary,
    OptionsSignal,
    OptionsAnalysisResponse,
    OptionsTone,
    OptionsSignalKind,
    ExpirationSlot,
    ExpirationSlotKey,
    SlotMapping,
    OptionsExpirationFilter,
} from './domain/types';

// Options analysis — provider interface (implementation injected by consumer)
export type { OptionsDataProvider } from './domain/ports/optionsDataProvider';

// Options analysis — Tier 4 constant (canonical chip slot table consumed by
// frontends for rendering and routing).

// --- Tier 2 — Options domain functions ---
//
// Aggregate entry point + the consumer-facing utilities that have no good
// substitute on the aggregate:
//
//   - summarizeChainForLlm: the canonical metrics entry point. Reads
//     summarize().maxPain / .putCallRatio / .impliedMovePercent /
//     .atmImpliedVolatility instead of importing the underlying calculators.
//   - aggregateOpenInterest: strike-by-strike OI map used by visualization
//     (the summary only carries the top-3 strikes; charts need the full
//     distribution).
//   - sanitizeOptionsChain: chain-level data-quality gate called by
//     OptionsDataProvider implementations (which live in consumer apps).
//   - pickNearestExpiration: the expiration runOverallAnalysis gives its options axis
//   - mapExpirationsToSlots: pairs provider expirations to the EXPIRATION_SLOTS
//     chip table.
//
// The individual `calculate*` helpers stay internal — consumers should read
// the derived fields from OptionsExpirationMetrics rather than re-running
// the math.
export { summarizeChainForLlm } from './domain/options/summarizeChainForLlm';
export { aggregateOpenInterest } from './domain/options/aggregateOpenInterest';
export { sanitizeOptionsChain } from './domain/options/sanitizeOptionsChain';
export { mapExpirationsToSlots } from './domain/options/expirationSlots';
export { pickNearestExpiration } from './domain/options/pickNearestExpiration';

// Options analysis — application use-cases (submit + poll + run, cache key builder)
export { runOptionsAnalysis } from './application/options';
export type {
    SubmitOptionsAnalysisOptions,
    SubmitOptionsAnalysisResult,
    SubmitOptionsAnalysisCached,
    SubmitOptionsAnalysisMissNoTrigger,
    SubmitOptionsAnalysisLimitError,
    SubmitOptionsAnalysisNoChainsError,
    SubmitOptionsAnalysisApiKeyRequiredError,
    RunOptionsAnalysisResult,
} from './application/options';

// Agent chat — provider port (tool-calling capable, streaming)
export type {
    AgentRole,
    AgentToolCall,
    AgentImage,
    AgentImageMediaType,
    AgentMessage,
    JsonSchemaProperty,
    JsonSchemaObject,
    AgentToolCostClass,
    AgentToolSpec,
    AgentStopReason,
    AgentStreamEvent,
    CallAgentProviderOptions,
    AgentProviderResult,
    CallAgentProvider,
} from './domain/ports/agentProvider';
export type {
    AgentRoutingRow,
    AgentToolArgs,
    AgentToolDefinition,
    AgentToolPerTurnCap,
    AgentToolSet,
    AgentToolSetFragments,
} from './domain/agent/toolSet';
export type {
    AgentBarsTimeframe,
    FreshAnalysisKind,
} from './domain/agent/tools';

// Agent chat (ai.siglens.io) — application use-case, policy, pure helper types
export type {
    AgentPerTierLimit,
    AgentGlobalLimits,
} from './application/agent/limits';
export type {
    AgentErrorCode,
    RunAgentTurnParams,
    RunAgentTurnDependencies,
    RunAgentTurnResult,
    AgentCounters,
    AgentTurnEvent,
    AgentTurnUsage,
    AgentRemaining,
    ExecuteTool,
    ToolExecutionContext,
    WebSearchClaim,
} from './application/agent/types';
export type { ProviderErrorCode } from './application/shared/providerError';
export type { ArgIssue, ValidateArgsResult } from './domain/agent/validateArgs';
export type {
    AgentLocale,
    AgentTurnContextInput,
    BuildAgentSystemPromptInput,
} from './domain/agent/buildAgentSystemPrompt';
export type { HistoryWindowOptions } from './domain/agent/selectHistoryWindow';
export type {
    SuggestionHeadline,
    BuildSuggestionsPromptInput,
    SuggestionsPrompt,
    ParseSuggestionsOptions,
} from './domain/agent/buildSuggestionsPrompt';
export type { CounterStore } from './domain/ports/counterStore';
export type {
    CounterStoreOptions,
    CounterPeriod,
    CounterFailurePolicy,
} from './infrastructure/usage/counterStore';

// Investor flows (수급) — snapshot, scorecard and analysis types (Tier 4)
export type {
    InstitutionalHolderChangeKind,
    InstitutionalQuarter,
    InstitutionalHolderChange,
    InsiderTransactionType,
    InsiderTransaction,
    InsiderStatistics,
    LargeHolderFiling,
    ShortInterestPoint,
    ShortVolumePoint,
    InstitutionalSnapshot,
    InsiderSnapshot,
    InvestorFlowsSnapshot,
    InvestorFlowsAxisId,
    InvestorFlowsSignalDirection,
    InvestorFlowsSignalStrength,
    InvestorFlowsSignalId,
    InvestorFlowsEvidence,
    InvestorFlowsSignal,
    InvestorFlowsLabel,
    InvestorFlowsSufficiency,
    InvestorFlowsAxisBase,
    NetShareChangeBasis,
    PartialInstitutionalQuarter,
    InstitutionalMetrics,
    InstitutionalAxis,
    InsiderMetrics,
    InsiderAxis,
    LargeHolderMetrics,
    LargeHolderAxis,
    ShortInterestTrend,
    ShortMetrics,
    ShortAxis,
    InvestorFlowsComposite,
    InvestorFlowsWindow,
    InvestorFlowsFreshness,
    InvestorFlowsScorecard,
    EvaluateInvestorFlowsOptions,
    InvestorFlowsAnalysisResponse,
    InvestorFlowsAxisInterpretation,
    InstitutionalOptionsQuarter,
    FailsToDeliverPoint,
    ProposedSale,
    OfferingKind,
    OfferingFiling,
    ThresholdListStatus,
    InvestorFlowsMarket,
    KrMajorHolderReportForm,
    KrMajorHolderReport,
    KrInsiderReport,
    KrTradingPlan,
    KrDisclosureSnapshot,
    KrInsiderMetrics,
    KrMajorHolderMetrics,
    DilutionMetrics,
    DilutionAxis,
    SqueezeRiskBar,
    SqueezeRiskContext,
    EvaluateSqueezeRiskOptions,
    SqueezeRiskLevel,
    SqueezeRiskComponentId,
    SqueezeRiskComponent,
    SqueezeRiskSufficiency,
    SqueezeRiskScore,
} from './domain/types';
export { INVESTOR_FLOWS_AXES } from './domain/investorFlows/constants';

// Public-signature closure (PUBLIC_API.md#API-3): types referenced by exported
// function parameters/returns or by exported result unions must be nameable.
export type {
    BaseModelSpec,
    FilteredActionRecommendation,
    NewsSourceLanguage,
    OverlayCandidate,
} from './domain/types';
export type {
    PeekBriefingCacheOptions,
    RunBriefingOptions,
} from './application/market/types';
export type { RunCongressTrendDone } from './application/congress/types';
export type {
    PeekMacroBriefingCacheOptions,
    RunEconomicEventAnalysisOptions,
    RunIndicatorTranslationOptions,
    RunMacroBriefingOptions,
} from './application/economy/types';
export type { RunMarketNewsDigestDone } from './application/news/marketNewsDigestTypes';
export type { RunNewsAnalysisDone } from './application/news/types';
export type {
    RunOverallAnalysisDone,
    RunOverallAnalysisOptions,
} from './application/overall/types';
export type { SubmitOptionsAnalysisSubmitted } from './application/options/types';

// Outcome labels (server-only; the labeller runs in a cron job, never in a browser):
// the functions and the two version constants are exported from this entrypoint only,
// their parameter and return types from both (API-1, API-3).
export { buildOutcomeWindow } from './domain/outcomes/buildOutcomeWindow';
export { computeForwardReturns } from './domain/outcomes/computeForwardReturns';
export { extractOutcomeSubject } from './domain/outcomes/extractOutcomeSubject';
export { labelAnalysisOutcome } from './domain/outcomes/labelAnalysisOutcome';
export { labelLevelOutcome } from './domain/outcomes/labelLevelOutcome';
export { outcomeEarliestLabelTime } from './domain/outcomes/outcomeEarliestLabelTime';
export { summarizeOutcomeRecord } from './domain/outcomes/summarizeOutcomeRecord';
export {
    OUTCOME_LABEL_VERSION,
    OUTCOME_SUBJECT_VERSION,
} from './domain/outcomes/constants';
export type {
    AnalysisOutcomeLabels,
    ForwardReturnLabel,
    LevelOutcome,
    LevelOutcomeEntry,
    LevelOutcomeLabel,
    LevelPlaceboLabel,
    LevelSide,
    LevelSkipReason,
    OutcomeAnchor,
    OutcomeAnchorSource,
    OutcomeBarTuple,
    OutcomeLevelRole,
    OutcomeSubject,
    OutcomeWindow,
    OutcomeWindowResult,
    PatternOutcome,
    PatternOutcomeLabel,
    PlanApproach,
    PlanOutcome,
    PlanOutcomeLabel,
    PlanReason,
    ScenarioTargetLabel,
} from './domain/outcomes/types';
export type {
    OutcomeRecordRow,
    OutcomeRecordSummary,
    OutcomeShareRecord,
} from './domain/outcomes/summarizeOutcomeRecord';
