import type { OptionsAnalysisResponse } from './options/types';
import type { PriceQuoting } from './analysis/promptFormat';
import type { MeasuredBaseRate } from './analysis/measuredBaseRates';
import type { MarketReferenceClock } from './analysis/marketReference';

/**
 * Bar resolution literal accepted by the analysis pipeline. `'1Week'` is built
 * by core from daily bars (ISO week, Monday 00:00 UTC); no provider serves it
 * (see {@link ProviderTimeframe}).
 */
export type Timeframe =
    '5Min' | '15Min' | '30Min' | '1Hour' | '4Hour' | '1Day' | '1Week';

/**
 * Timeframes a `MarketDataProvider` serves: the six members `Timeframe` had
 * before `'1Week'` existed. Core builds the others from `'1Day'` bars.
 */
export type ProviderTimeframe = Exclude<Timeframe, '1Week'>;

/** U.S. regular-session state — weekend, regular-session-open, or weekday-closed. */
export type EtSessionStatus = 'weekend' | 'open' | 'closed';

/**
 * Generic market-session state alias for the spec-driven session helpers
 * ({@link getSessionStatus}, {@link isRegularSessionOpen}).
 *
 * Identical to {@link EtSessionStatus} at the type level — introduced as a
 * forward-compatible alias so callers of the generic helpers can annotate with
 * the semantically neutral name without a breaking rename of `EtSessionStatus`.
 * Both names remain valid; `EtSessionStatus` is kept for backward compatibility.
 *
 * @see {@link EtSessionStatus} for the underlying union (`'weekend' | 'open' | 'closed'`).
 */
export type MarketSessionStatus = EtSessionStatus;

/** Top-level asset class. Controls prompt framing across the analysis and chat layers. */
export type AssetClass = 'equity' | 'crypto';

/**
 * What an equity-class symbol is, for news framing. `'company'` (default) is an
 * operating company with earnings and company milestones. `'fund'` is an ETF,
 * ETN, or index product: it has no earnings or company events, and macro
 * releases are among its main scheduled catalysts. Supplied by the consumer
 * (core does not classify tickers). `'fund'` is folded into the news input
 * hash; `'company'` adds nothing. Ignored for `assetClass: 'crypto'`.
 */
export type NewsInstrumentKind = 'company' | 'fund';

/**
 * Currency used to render prices in generated prose.
 *
 * Core never infers this from the symbol. That `005930.KS` is quoted in won is
 * a market-profile fact, not analysis-domain knowledge, and the exchange
 * catalog lives in the consumer (siglens `shared/config/marketProfile`) — so
 * the currency is *supplied*, never derived. Callers that omit it get `'USD'`,
 * byte-for-byte the output produced before this type existed.
 */
export type CurrencyCode = 'USD' | 'KRW';

/**
 * Coarse unrealized profit/loss band for a member's holding in a symbol.
 *
 * Deliberately a 5-level qualitative band — not a raw return percentage or
 * average price — so the value is safe to fold into the shared analysis
 * cache key and prompt without leaking a per-member number: members in the
 * same band share both the cache entry and the prompt hint. See
 * {@link bucketizePosition} (pure derivation) and `positionKeySuffix` /
 * `buildAnalysisCacheKey` (cache-key composition) in `infrastructure/cache/config.ts`.
 */
export type PositionBucket =
    'deep-profit' | 'profit' | 'near-breakeven' | 'loss' | 'deep-loss';

/**
 * Declarative trading-session schedule. `always-open` = 24/7 (crypto);
 * `scheduled` = a regional regular session (US ET today, KST later).
 * Pure data so callers can branch without per-market code.
 *
 * DST is handled automatically by `Intl.DateTimeFormat` with the IANA
 * `timeZone` — no `dst` field is needed on the spec.
 */
export type MarketSessionSpec =
    | { kind: 'always-open' }
    | {
          kind: 'scheduled';
          /** IANA timezone, e.g. `'America/New_York'`. */
          timeZone: string;
          /** Open time in minutes from local midnight (inclusive), e.g. 570 for 09:30. */
          openMinute: number;
          /** Close time in minutes from local midnight (exclusive), e.g. 960 for 16:00. */
          closeMinute: number;
          /** Local weekday indexes treated as weekend (0 = Sun … 6 = Sat). */
          weekendDays: readonly number[];
          /**
           * Optional exchange calendar: per-day close override.
           *
           * Returns the close minute for the local calendar day containing the
           * instant, or `0` when the exchange is closed that day (a holiday).
           * Omit it and the session is a pure weekday schedule — which is what
           * NYSE specs used to be, and why a half day read as open for the three
           * hours after the 13:00 bell.
           */
          closeMinuteFor?: (now: Date) => number;
          /**
           * Optional exchange calendar: per-day open override, for days the
           * exchange opens late (KRX on the first trading day of the year and on
           * the college-entrance-exam day open at 10:00). Returns the open minute
           * for the local calendar day containing the instant. Omit it and every
           * day opens at `openMinute`.
           */
          openMinuteFor?: (now: Date) => number;
      };

/** Definition of a market index tracked by the dashboard. */
export interface IndexTicker {
    symbol: string;
    fmpSymbol: string;
    displayName: string;
    koreanName: string;
}

/** Definition of a sector ETF tracked by the dashboard. */
export interface SectorEtf {
    symbol: string;
    sectorName: string;
    koreanName: string;
}

/** Real-time quote returned by the market data provider. */
export interface MarketQuote {
    /** Provider symbol (FMP-style; matches the request symbol). */
    symbol: string;
    /** Last traded price. */
    price: number;
    /** Day-over-day change as a percentage (e.g. `1.23` for +1.23%). */
    changesPercentage: number;
    /** Display name returned by the provider. */
    name: string;
    /**
     * Unix seconds of the provider's quote time, when it reports one — used to compute an `asOf` freshness label for the quote.
     * Optional and additive: a provider adapter that does not carry a
     * timestamp through simply omits it.
     */
    timestamp?: number;
}

/** Quote-enriched index entry used by the dashboard summary. */
export interface MarketIndexData {
    /** Canonical ticker (e.g. `"SPY"`). */
    symbol: string;
    /** FMP symbol used by the provider (e.g. `"^GSPC"` for S&P 500). */
    fmpSymbol: string;
    /** English display name. */
    displayName: string;
    /** Korean display name. */
    koreanName: string;
    /** Last traded price; `0` if the quote could not be fetched. */
    price: number;
    /** Day-over-day percent change; `0` if the quote could not be fetched. */
    changesPercentage: number;
}

/** Quote-enriched sector ETF entry used by the dashboard summary. */
export interface MarketSectorData {
    /** Sector ETF ticker (e.g. `"XLK"`). */
    symbol: string;
    /** English sector name. */
    sectorName: string;
    /** Korean sector name. */
    koreanName: string;
    /** Last traded price; `0` if the quote could not be fetched. */
    price: number;
    /** Day-over-day percent change; `0` if the quote could not be fetched. */
    changesPercentage: number;
}

/** Combined indices + sector ETFs view used by the dashboard summary endpoint. */
export interface MarketSummaryData {
    /** Quoted market indices (S&P, Nasdaq, etc.). */
    indices: MarketIndexData[];
    /** Quoted sector ETFs (XLK, XLF, XLE, ...). */
    sectors: MarketSectorData[];
}

/**
 * Sector ranking + descriptive commentary fragment of a market briefing.
 */
export interface MarketBriefingSectorAnalysis {
    /**
     * Leading sector **display names** (Korean), ordered by relative strength.
     *
     * The prompt requires these to be copied verbatim from the sector rows it
     * was given, so they are always names the caller actually passed in — not
     * tickers, and never a sector from another market. Display-only: nothing
     * keys off these strings.
     */
    leadingSectors: string[];
    /** Lagging sector display names, ordered by relative weakness. Same rule. */
    laggingSectors: string[];
    /** Korean prose describing the rotation between leaders and laggards. */
    performanceDescription: string;
}

/**
 * Volatility (VIX) commentary fragment of a market briefing.
 */
export interface MarketBriefingVolatilityAnalysis {
    /** Last VIX level; `undefined` when the value could not be parsed. */
    vixLevel?: number;
    /** Korean prose interpreting the VIX level. */
    description: string;
}

/**
 * Which market a briefing describes, plus the volatility reading (if any) the
 * caller can supply for it.
 *
 * **Why the caller owns this.** This library knows economic roles, not
 * exchanges: it has no idea whether the rows it was handed are S&P sectors or
 * KOSPI sectors, and no idea whether a volatility index exists for them. Before
 * this type existed the prompt hardcoded US framing — a `'XLK'` ticker example
 * and a mandatory "VIX 지수 값" field — so a Korean summary came back with US
 * tickers and an invented VIX number. The model was doing what it was asked:
 * the schema demanded a field the input never contained.
 *
 * `volatility: null` removes the volatility block from the prompt entirely
 * rather than asking for a value nobody supplied.
 */
export interface MarketBriefingContext {
    /** Market name for the prompt framing, e.g. `'미국 증시'`, `'한국 증시'`. */
    marketLabel: string;
    /**
     * The market's volatility index reading, or `null` when it has none the
     * caller can source. Never ask the model to produce this number — it is
     * given, not inferred.
     */
    volatility: { label: string; level: number } | null;
}

/** Normalized AI market briefing. Always present in `done` poll outcomes. */
export interface MarketBriefingResponse {
    /** One-sentence Korean overall-market summary. */
    summary: string;
    /** Headline themes driving the day's price action. */
    dominantThemes: string[];
    /** Sector leaders/laggards and a short narrative. */
    sectorAnalysis: MarketBriefingSectorAnalysis;
    /**
     * Volatility level + commentary.
     *
     * When the caller passed {@link MarketBriefingContext.volatility} as `null`
     * — the market has no volatility index to source — the prompt omits the key
     * entirely and this normalizes to `{ vixLevel: undefined, description: '' }`.
     * That is indistinguishable from "the model returned nothing", so a consumer
     * that wants to explain *why* the section is empty must look at the context
     * it supplied, not at this field.
     */
    volatilityAnalysis: MarketBriefingVolatilityAnalysis;
    /** Risk-on / risk-off / neutral verdict in Korean. */
    riskSentiment: string;
}

/** Outcome of the retired queued briefing submit step: cached result or a `jobId` to poll. */
export type SubmitBriefingResult =
    | {
          status: 'cached';
          briefing: MarketBriefingResponse;
          generatedAt: string;
      }
    | { status: 'submitted'; jobId: string };

/** Outcome of the retired queued briefing poll step: still processing, finished, or errored. */
export type PollBriefingResult =
    | { status: 'processing' }
    | { status: 'done'; briefing: MarketBriefingResponse; generatedAt: string }
    | { status: 'error'; error: string };

/**
 * Definition of a sector grouping (label + member symbols).
 */
export interface SectorGroupDef {
    /** Human-readable sector label (e.g. `"Technology"`). */
    label: string;
    /** Constituent ticker symbols belonging to this sector group. */
    symbols: readonly string[];
}

/** OHLCV price bar — the canonical input for every indicator and signal. */
export interface Bar {
    /** Unix timestamp (seconds since epoch). */
    time: number;
    /** Open price. */
    open: number;
    /** High price. */
    high: number;
    /** Low price. */
    low: number;
    /** Close price. */
    close: number;
    /** Trading volume for the bar. */
    volume: number;
    /** Volume-weighted average price; provided by Alpaca only. */
    vwap?: number;
}

/**
 * Per-bar MACD output: line, signal, histogram. `null` during the warm-up window.
 */
export interface MACDResult {
    macd: number | null;
    signal: number | null;
    histogram: number | null;
}

/**
 * Per-bar Bollinger Band output: upper / middle / lower. `null` during the warm-up window.
 */
export interface BollingerResult {
    upper: number | null;
    middle: number | null;
    lower: number | null;
}

/**
 * Per-bar DMI output: +DI, -DI, ADX. `null` during the warm-up window.
 */
export interface DMIResult {
    diPlus: number | null;
    diMinus: number | null;
    adx: number | null;
}

/**
 * Per-bar Stochastic output: %K, %D. `null` during the warm-up window.
 */
export interface StochasticResult {
    percentK: number | null;
    percentD: number | null;
}

/**
 * Result of `calculateStochRSI`. `null` during the warm-up window.
 */
export interface StochRSIResult {
    k: number | null;
    d: number | null;
}

/**
 * Single price-level row of a volume profile histogram.
 */
export interface VolumeProfileRow {
    price: number;
    volume: number;
}

/**
 * Result of `calculateVolumeProfile`: POC + value-area boundaries + histogram.
 */
export interface VolumeProfileResult {
    /** Point of Control — price level with the largest traded volume. */
    poc: number;
    /** Value-Area High — upper boundary of the value area. */
    vah: number;
    /** Value-Area Low — lower boundary of the value area. */
    val: number;
    /** Per-price-level volume distribution. */
    profile: VolumeProfileRow[];
}

/**
 * Result of `calculateIchimoku`. `null` during the warm-up window.
 */
export interface IchimokuResult {
    tenkan: number | null;
    kijun: number | null;
    senkouA: number | null;
    senkouB: number | null;
    chikou: number | null;
}

/** Forward-projected Ichimoku cloud point used for chart rendering. */
export interface IchimokuFuturePoint {
    senkouA: number | null;
    senkouB: number | null;
}

/**
 * Direction of price movement (up / down).
 */
export type PriceTrend = 'up' | 'down';

/**
 * Indicator trend direction; `null` indicates "not yet determined".
 */
export type TrendDirection = PriceTrend | null;

/**
 * Result of `calculateParabolicSAR`. `null` during the warm-up window.
 */
export interface ParabolicSARResult {
    sar: number | null;
    trend: TrendDirection;
}

/**
 * Result of `calculateSupertrend`. `null` during the warm-up window.
 */
export interface SupertrendResult {
    supertrend: number | null;
    trend: TrendDirection;
}

/**
 * Result of `calculateKeltnerChannel`. `null` during the warm-up window.
 */
export interface KeltnerChannelResult {
    upper: number | null;
    middle: number | null;
    lower: number | null;
}

/**
 * Result of `calculateDonchianChannel`. `null` during the warm-up window.
 */
export interface DonchianChannelResult {
    upper: number | null;
    middle: number | null;
    lower: number | null;
}

/** Buy-side and sell-side volume split for a single bar. */
export interface BuySellVolumeResult {
    buyVolume: number;
    sellVolume: number;
}

export type {
    FearGreedLabel,
    FearGreedConfidence,
    FearGreedWarning,
    FearGreedFactorKey,
    FearGreedGroupName,
    FearGreedFactor,
    FearGreedGroup,
    FearGreedSnapshot,
    FearGreedHistoryPoint,
    ComputeFearGreedOptions,
    FearGreedReading,
    FearGreedLabelTransition,
    ExtremeFearGreedZone,
    ForwardChangeStat,
    ExtremeZoneEntry,
    ExtremeZoneEpisode,
    ExtremeZoneEpisodeOptions,
    ExtremeZoneEpisodeSummary,
    ExtremeZoneOutcome,
    ExtremeZoneOutcomeOptions,
    FearGreedScoreGap,
} from '@/domain/indicators/fearGreed/types';
export type { FearGreedInputs } from '@/domain/indicators/fearGreed/inputs';
export type {
    AnalysisOutcomeLabels,
    EvaluablePlan,
    ForwardBar,
    ForwardReturnLabel,
    LevelBarEvent,
    LevelCore,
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
    OutcomePatternSubject,
    OutcomePlanSubject,
    OutcomeSubject,
    OutcomeWindow,
    OutcomeWindowResult,
    PatternBreakout,
    PatternOutcome,
    PatternOutcomeLabel,
    PatternRaceResult,
    PlanApproach,
    PlanEntry,
    PlanFillVia,
    PlanOutcome,
    PlanOutcomeLabel,
    PlanReason,
    PlanResolution,
    ScenarioTargetLabel,
} from '@/domain/outcomes/types';

export type {
    MarketFearGreedSeriesKey,
    MarketFearGreedFactorKey,
    MarketDailyClose,
    MarketFearGreedInput,
    MarketFearGreedFactor,
    MarketFearGreedSnapshot,
    MarketFearGreedHistoryPoint,
} from '@/domain/indicators/marketFearGreed/types';

export type {
    CryptoDailyBar,
    CryptoFearGreedInput,
    CryptoFearGreedFactorKey,
    CryptoFearGreedFactor,
    CryptoFearGreedSnapshot,
} from '@/domain/indicators/cryptoFearGreed/types';

// ─── Smart Money Concepts ────────────────────────────────────────────────────
// Concept reference: Smart Money Concepts (SMC) / ICT methodology
// Original TradingView indicator: "Smart Money Concepts [LuxAlgo]" by LuxAlgo
// This is an independent TypeScript implementation based on publicly documented
// SMC trading concepts. Not a port of LuxAlgo's PineScript source code.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Direction of an SMC structure break or order block.
 */
export type SMCStructureDirection = 'bullish' | 'bearish';
/**
 * SMC structure break type: BOS = Break of Structure; CHoCH = Change of Character.
 */
export type SMCBreakType = 'bos' | 'choch';
/**
 * Whether an SMC swing point is a high or a low.
 */
export type SMCSwingPointType = 'high' | 'low';
/**
 * SMC zone classification.
 */
export type SMCZoneType = 'premium' | 'discount' | 'equilibrium';

/**
 * A detected swing high or swing low used by SMC structure analysis.
 */
export interface SMCSwingPoint {
    index: number;
    price: number;
    type: SMCSwingPointType;
}

/**
 * A detected order block. `isMitigated` flips when price returns through it.
 */
export interface SMCOrderBlock {
    startIndex: number;
    high: number;
    low: number;
    type: SMCStructureDirection;
    isMitigated: boolean;
}

/**
 * A detected fair-value gap. `isMitigated` flips when price fills the gap.
 */
export interface SMCFairValueGap {
    index: number;
    high: number;
    low: number;
    type: SMCStructureDirection;
    isMitigated: boolean;
}

/**
 * A clustered equal-level liquidity zone (equal highs / equal lows) — a price
 * level revisited by ≥2 swing points within an ATR threshold.
 *
 * `firstIndex`/`secondIndex` span the cluster: the first-touch and the
 * most-recent-touch swing indices (firstIndex < secondIndex). `price` is the
 * average price of the swings in the cluster.
 */
export interface SMCEqualLevel {
    /** Average price of the swings in the cluster. */
    price: number;
    /** Index of the first (oldest) swing that touched the level. */
    firstIndex: number;
    /** Index of the most-recent swing that touched the level. */
    secondIndex: number;
}

/**
 * A premium / discount / equilibrium price band on the chart.
 */
export interface SMCZone {
    high: number;
    low: number;
    type: SMCZoneType;
}

/**
 * A structure break event (BOS or CHoCH) at a specific bar/price.
 */
export interface SMCStructureBreak {
    index: number;
    price: number;
    type: SMCStructureDirection;
    breakType: SMCBreakType;
}

/**
 * Aggregated SMC analysis output produced by `calculateSmc`.
 */
export interface SMCResult {
    swingHighs: SMCSwingPoint[];
    swingLows: SMCSwingPoint[];
    orderBlocks: SMCOrderBlock[];
    fairValueGaps: SMCFairValueGap[];
    equalHighs: SMCEqualLevel[];
    equalLows: SMCEqualLevel[];
    premiumZone: SMCZone | null;
    discountZone: SMCZone | null;
    equilibriumZone: SMCZone | null;
    structureBreaks: SMCStructureBreak[];
}

// ─── Squeeze Momentum Indicator ─────────────────────────────────────────────
// Original concept: "Squeeze Momentum Indicator [LazyBear]" by LazyBear
// PineScript source: https://www.tradingview.com/v/4IneGo8h/
// This is an independent TypeScript implementation based on the publicly
// documented algorithm. Not a direct port of the PineScript source code.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Result of `calculateSqueezeMomentum` for a single bar.
 */
export interface SqueezeMomentumResult {
    /** Momentum value from linear regression. Positive = bullish, negative = bearish. */
    momentum: number | null;
    /** BB is inside KC — volatility compressed, breakout imminent */
    sqzOn: boolean | null;
    /** BB is outside KC — squeeze released, momentum expanding */
    sqzOff: boolean | null;
    /** Neither sqzOn nor sqzOff — transitional state */
    noSqz: boolean | null;
    /** momentum is increasing vs previous bar (momentum strengthening) */
    increasing: boolean | null;
}

/**
 * Aggregate of every indicator computed for a series of bars.
 *
 * Returned by {@link calculateIndicators}. Each array-typed field is aligned
 * with the input `bars` (one entry per bar; warm-up entries are `null`).
 * Object-typed fields like `volumeProfile` and `smc` summarize the entire
 * series.
 */
export interface IndicatorResult {
    /** MACD line / signal line / histogram per bar. */
    macd: MACDResult[];
    /** Bollinger Band upper / middle / lower per bar. */
    bollinger: BollingerResult[];
    /** DMI +DI / -DI / ADX per bar. */
    dmi: DMIResult[];
    /** Stochastic %K / %D per bar. */
    stochastic: StochasticResult[];
    /** Stochastic-RSI K / D per bar. */
    stochRsi: StochRSIResult[];
    /** RSI value per bar. */
    rsi: (number | null)[];
    /** CCI value per bar. */
    cci: (number | null)[];
    /** VWAP per bar. */
    vwap: (number | null)[];
    /** Simple moving averages keyed by period (e.g. `ma[20]`, `ma[50]`). */
    ma: Record<number, (number | null)[]>;
    /** Exponential moving averages keyed by period. */
    ema: Record<number, (number | null)[]>;
    /** Aggregate volume-profile snapshot for the full bar series. */
    volumeProfile: VolumeProfileResult | null;
    /** Ichimoku components per bar. */
    ichimoku: IchimokuResult[];
    /** Average True Range per bar. */
    atr: (number | null)[];
    /** On-Balance Volume per bar. */
    obv: (number | null)[];
    /** Parabolic SAR per bar. */
    parabolicSar: ParabolicSARResult[];
    /** Williams %R per bar. */
    williamsR: (number | null)[];
    /** Supertrend value + direction per bar. */
    supertrend: SupertrendResult[];
    /** Money Flow Index per bar. */
    mfi: (number | null)[];
    /** Keltner Channel upper / middle / lower per bar. */
    keltnerChannel: KeltnerChannelResult[];
    /** Chaikin Money Flow per bar. */
    cmf: (number | null)[];
    /** Donchian Channel upper / middle / lower per bar. */
    donchianChannel: DonchianChannelResult[];
    /** Estimated buy/sell volume split per bar. */
    buySellVolume: BuySellVolumeResult[];
    /** Smart Money Concepts analysis for the full series. */
    smc: SMCResult;
    /** Squeeze Momentum indicator per bar. */
    squeezeMomentum: SqueezeMomentumResult[];
    /** MACD-V (volatility-normalized MACD) per bar. */
    macdV: (number | null)[];
    /** Connors RSI composite per bar. */
    connorsRsi: (number | null)[];
    /** Elder Force Index (EMA-smoothed) per bar. */
    forceIndex: (number | null)[];
    /** Elder-Ray bull/bear power per bar. */
    elderRay: ElderRayResult[];
    /** Elder Impulse System color per bar. */
    elderImpulse: (ImpulseColor | null)[];
    /** Bollinger %B + BandWidth per bar. */
    bollingerDerived: BollingerDerivedResult[];
    /** Chandelier Exit stops + trend per bar. */
    chandelierExit: ChandelierResult[];
    /** Yang-Zhang volatility per bar. */
    yangZhang: (number | null)[];
    /** EWMA (RiskMetrics) volatility per bar. */
    ewmaVolatility: (number | null)[];
    /** Hurst exponent (rolling R/S) per bar. */
    hurst: (number | null)[];
    /** Variance ratio (rolling) per bar. */
    varianceRatio: (number | null)[];
    /** Rolling linear-regression result (slope/r²) per bar. */
    regression: RegressionResult[];
}

// ─── Pro Indicators Phase 1 ──────────────────────────────────────────────────

/**
 * Bull Power / Bear Power output from Elder-Ray.
 * `null` during the EMA warm-up window.
 */
export interface ElderRayResult {
    /** Maximum buyer strength: High − EMA(13); positive when buyers dominate. */
    bullPower: number | null;
    /** Maximum seller strength: Low − EMA(13); negative when sellers dominate. */
    bearPower: number | null;
}

/**
 * Elder Impulse System bar color.
 * `green` = EMA rising AND MACD histogram rising (bullish momentum).
 * `red`   = EMA falling AND MACD histogram falling (bearish momentum).
 * `blue`  = mixed signals (neutral / transitional).
 */
export type ImpulseColor = 'green' | 'red' | 'blue';

/**
 * Chandelier Exit position side: holding a long or short position.
 */
export type ChandelierTrend = 'long' | 'short';

/**
 * Per-bar Bollinger %B and BandWidth derived values.
 * `null` during the Bollinger warm-up window or when the band is degenerate
 * (zero-width → pctB undefined; zero middle → bandwidth undefined).
 */
export interface BollingerDerivedResult {
    /** (close − lower) / (upper − lower); null when band width = 0. */
    pctB: number | null;
    /** (upper − lower) / middle; null when middle = 0 or band is null. */
    bandwidth: number | null;
}

/**
 * Chandelier Exit stop levels and trend direction.
 * `null` during the ATR / sliding-window warm-up window.
 */
export interface ChandelierResult {
    /** Trailing stop for a long position: highest-high − ATR × multiplier. */
    longStop: number | null;
    /** Trailing stop for a short position: lowest-low + ATR × multiplier. */
    shortStop: number | null;
    /** Current trend side determined by the Chandelier state machine. */
    trend: ChandelierTrend | null;
}

/**
 * Per-bar linear-regression (OLS) fit over the trailing window.
 * `null` during the warm-up window; `r2` is `null` when the series is flat
 * (SS_tot = 0 → coefficient of determination undefined).
 */
export interface RegressionResult {
    /** OLS slope of close vs bar index [0..period-1]. */
    slope: number | null;
    /** Coefficient of determination (1 − SS_res/SS_tot); null when SS_tot = 0. */
    r2: number | null;
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * How a chart-display directive should render (line / marker / region).
 */
export type ChartDisplayType = 'line' | 'marker' | 'region';

/** Skill category — drives ordering and grouping in prompts. */
export type SkillCategory =
    | 'reversal_bullish'
    | 'reversal_bearish'
    | 'continuation_bullish'
    | 'continuation_bearish'
    | 'neutral'
    | 'fundamental'
    | 'news'
    | 'congress';

/** Chart-rendering directive carried by a skill (color, label, style). */
export interface SkillChartDisplay {
    show: boolean;
    type: ChartDisplayType;
    color: string;
    label: string;
}

/** Skill display configuration; currently only carries the chart directive. */
export interface SkillDisplay {
    chart: SkillChartDisplay;
}

/** Skill type — determines which prompt section the skill is injected into. */
export type SkillType =
    | 'pattern'
    | 'indicator_guide'
    | 'strategy'
    | 'candlestick'
    | 'support_resistance';

/**
 * Usage role of an `indicator_guide` skill — what analytical job the indicator
 * performs. Decoupled from `confidenceWeight` (which is *how much* to trust the
 * interpretation, not *what kind* of interpretation). Canonical order:
 * signal → confirmation → regime → measurement → risk.
 */
export type SkillUsageRole =
    'signal' | 'confirmation' | 'regime' | 'measurement' | 'risk';

/** A single skill loaded from `skills/*.md` and consumed by the prompt builders. */
export interface Skill {
    name: string;
    description: string;
    type?: SkillType;
    category?: SkillCategory;
    pattern?: string;
    indicators: string[];
    /**
     * How much to trust the skill's interpretation (0 to 1). The technical prompt prints it as a
     * Low / Medium / High label in the skill's header, except for pattern and candlestick skills,
     * whose header carries the measured base-rate label instead. Between gated skills of any type
     * with the same trigger score, the higher weight comes first (so a tier cap keeps it). It never
     * excludes a skill by itself.
     */
    confidenceWeight: number;
    content: string;
    display?: SkillDisplay;
    /**
     * Dynamic-gating metadata parsed from the skill's frontmatter. When absent,
     * the skill is treated as untagged and the skill selector throws
     * (fail-closed) when the skill passes the prompt-context whitelist — every
     * shipped skill must carry an explicit gating block.
     */
    gating?: SkillGating;
    /**
     * Build-time precomputed token count of the skill body. Tokenizers are I/O
     * and therefore forbidden in the domain layer, so this value is baked into
     * the frontmatter by a build script and read here as plain metadata.
     */
    tokenCost?: number;
    /**
     * Marks the single Smart Money Concepts full-guide skill. Set from the
     * `smc_full_guide: true` frontmatter flag (snake_case, repo convention).
     * The prompt builder buckets this skill specially (replaced by a compressed
     * concept note), so identifying it by an explicit flag rather than by
     * display name keeps the routing stable if the skill is renamed.
     */
    smcFullGuide?: boolean;
    /**
     * Usage roles for `indicator_guide` skills (e.g. `[signal, confirmation]`).
     * Optional in the public type for compatibility with external/older
     * catalogs; the siglens catalog validator enforces it as required on
     * `indicator_guide`. Stored in canonical order; the loader normalizes
     * invalid/missing values to `undefined` (fail-safe).
     */
    usageRoles?: SkillUsageRole[];
    /**
     * The one overlay kind this strategy's card may draw (`overlay_kind`
     * frontmatter, `type: strategy` only). The chart menu names a strategy
     * drawing after its card, so an Elliott card citing a Fibonacci candidate
     * showed "Elliott wave" over a Fibonacci ladder; `resolveChartOverlays`
     * now draws only this kind under the card, and re-homes the card's ids of
     * another strategy kind to the analysis' card of that kind (else to
     * `STRATEGY_KIND_SOURCE_REF[kind]`). A strategy skill without it draws
     * nothing under its own card.
     */
    overlayKind?: StrategyOverlayKind;
    /**
     * The card kind core builds for this skill in code (`computed_card`
     * frontmatter): an `indicator_guide` gets one {@link IndicatorGuideResult}
     * per prompt that injects it, `ma-cycle` / `macd-cycle` a {@link StrategyResult}
     * with a {@link CycleReading}. An unknown value is dropped, so the skill
     * then has no card (the siglens catalog validator fails the build first).
     * It joins the catalog fingerprint: a tag edit changes the prompt and the
     * card output.
     */
    computedCard?: ComputedCardKind;
}

/**
 * @internal
 * Which gating path a gated {@link SkillGating} entry uses.
 *
 * - `'event'` — gate on transient `detectSignals` events (cross / flip /
 *   breakout) via the variant's `triggers` list.
 * - `'state'` — gate on a persistent textbook condition (overbought, band
 *   proximity, …) via the variant's `state` predicate.
 *
 * Not part of the public API: `SkillGating` discriminates on inline
 * `signalKind` literals, so this type is referenced only by the loader's
 * frontmatter validation, never by the public transitive closure.
 */
export type SignalKind = 'event' | 'state';

/**
 * Indicator feature a state predicate inspects. Each maps to a field of
 * {@link IndicatorResult} that the `detectSignals` catalog under-covers, so it
 * is gated on a textbook *state* threshold rather than a discrete event.
 */
export type SkillStateFeature =
    | 'bollinger'
    | 'keltner'
    | 'williamsR'
    | 'stochastic'
    | 'stochRsi'
    | 'donchian'
    | 'vwap'
    | 'buySellVolume'
    // ── Pro-indicators Phase 3 (advisory / regime / volatility) ──────────────
    // All gated on `predicate: 'level'`. "Level" here is generalized beyond a
    // raw oscillator bound: each feature's evaluator decides what "notable" means
    // (extreme reading, sign/colour/trend flip, or a vol-regime extreme) — see
    // `skillGatingPredicates.ts`. Bollinger %B is event-gated separately, not here.
    | 'macdV'
    | 'connorsRsi'
    | 'forceIndex'
    | 'elderRay'
    | 'elderImpulse'
    | 'chandelier'
    | 'hurst'
    | 'varianceRatio'
    | 'regression'
    | 'yangZhang'
    | 'ewma';

/**
 * Predicate key selecting how a feature's current value is compared against a
 * textbook threshold.
 *
 * - `'pctB'` — Bollinger %B vs timeframe-aware hi/lo bounds.
 * - `'bandDistAtr'` — distance to a channel band measured in ATR multiples.
 * - `'level'` — feature-defined "notable level". For the simple oscillators this
 *   is a raw value vs overbought/oversold bounds; for the pro-indicators it is
 *   generalized per feature (an extreme reading, a sign/colour/trend flip, or a
 *   volatility-regime extreme) — the backing evaluator owns the exact meaning.
 * - `'ratio'` — a 0–1 ratio (e.g. buy/(buy+sell)) vs hi/lo bounds.
 * - `'channelProximity'` — proximity to (or breach of) a channel high/low.
 */
export type SkillStatePredicateKind =
    'pctB' | 'bandDistAtr' | 'level' | 'ratio' | 'channelProximity';

/**
 * A textbook *state* predicate: "this indicator feature is currently notable".
 *
 * The thresholds backing each `(feature, predicate)` pair live as named
 * constants inside `skillGatingPredicates.ts`; `hi`/`lo` are optional manual
 * overrides for the rare skill that needs a non-default bound.
 */
export interface SkillStatePredicate {
    /** Indicator feature inspected. */
    feature: SkillStateFeature;
    /** How the feature's value is compared (percent-B, band distance, …). */
    predicate: SkillStatePredicateKind;
    /** Upper / overbought threshold override (optional). */
    hi?: number;
    /** Lower / oversold threshold override (optional). */
    lo?: number;
}

/**
 * Frontmatter gating metadata controlling whether a skill is injected into the
 * chart prompt. A discriminated union on `tier` (then `signalKind` for the gated
 * arm) so each variant carries exactly the fields its path needs — there is no
 * optional `triggers` / `state` that could be present on the wrong tier.
 *
 * - `tier: 'always_on'` — injected unconditionally (Tier-0).
 * - `tier: 'gated'`, `signalKind: 'event'` — injected when one of `triggers` is
 *   present in the detected signals/candles.
 * - `tier: 'gated'`, `signalKind: 'state'` — injected when `state` evaluates
 *   notable for the current chart.
 *
 * Every variant may carry `timeframes`, an allowlist of the analyzed bars'
 * timeframe: on any other timeframe the skill is not injected, `always_on`
 * included. Absent means every timeframe. Prompts without a chart (news,
 * fundamental, congress) ignore it. The loader drops the field when its value is
 * empty or names an unknown timeframe.
 */
export type SkillGating =
    | {
          readonly tier: 'always_on';
          /** Timeframes the skill applies to; absent = all. */
          readonly timeframes?: readonly Timeframe[];
      }
    | {
          readonly tier: 'gated';
          /** Timeframes the skill applies to; absent = all. */
          readonly timeframes?: readonly Timeframe[];
          readonly signalKind: 'event';
          /** Event path: `detectSignals` signal names that load this skill. */
          readonly triggers: readonly string[];
      }
    | {
          readonly tier: 'gated';
          /** Timeframes the skill applies to; absent = all. */
          readonly timeframes?: readonly Timeframe[];
          readonly signalKind: 'state';
          /** State path: textbook predicate that loads this skill when notable. */
          readonly state: SkillStatePredicate;
      };

/**
 * @internal
 * Read-only chart context consumed by the skill selector and the state
 * predicates. Every field is already in scope inside `buildAnalysisPrompt`, so
 * the selector stays a pure function of already-computed data (no I/O).
 */
export interface SkillSelectionContext {
    /** Indicator suite for the analyzed bars (state predicates read its last values). */
    indicators: IndicatorResult;
    /** Result of {@link detectSignals} — drives the event gating path. */
    signals: readonly Signal[];
    /**
     * The types in {@link SkillSelectionContext.signals} that were not detected on the previous
     * bar: the `Newly lit on this bar` set of the prompt, read once for the printed lines and
     * the cards. An event card puts these first and reads its trend from them alone. Omitted
     * (too few bars for the confluence section, or a hand-built context), no signal counts as
     * newly lit and a card keeps detection order.
     */
    newSignalTypes?: readonly string[];
    /** Timeframe of the analyzed bars; drives TF-aware thresholds and `gating.timeframes`. */
    timeframe: Timeframe;
    /**
     * Direction of the Elder-Ray EMA (`ELDER_RAY_PERIOD`) from the previous bar to the last
     * one: the trend Elder's setups require. `IndicatorResult` carries only the two powers, so
     * the builder reads it from the bars. Omitted or `null` (fewer bars than the EMA needs, a
     * chartless context), no Elder-Ray setup is recognised.
     */
    elderRayEmaDirection?: 'rising' | 'falling' | 'flat' | null;
    /**
     * Candle pattern names the prompt prints under `## Detected Candle Patterns
     * (computed)` (the latest multi-bar and latest single-bar entry), not every
     * entry in the detection window.
     */
    detectedCandles: readonly string[];
    /**
     * Chart-pattern IDs the prompt prints under `## Chart Pattern Candidates
     * (computed)` — the qualified patterns only (loose pre-screener shape hints
     * and hits the price has already spent select nothing) — a third
     * event-trigger source alongside `signals` and `detectedCandles` (see
     * {@link ChartPatternId}). `[]` for chartless prompts (no bars in scope),
     * when nothing is found, or when ATR is unavailable/non-positive.
     */
    patternCandidates: readonly ChartPatternId[];
    /**
     * Last close of the analyzed bars. Channel/band/VWAP state predicates need
     * the spot price, which `IndicatorResult` does not carry on its own.
     */
    price: number;
    /** ATR as a percent of price (`ATR / price * 100`) for ATR-extreme promotion. */
    atrPercent: number;
    /**
     * The precision the prompt prints its price-axis figures and price differences at. When
     * given, the band, VWAP and Bollinger state predicates decide on the figures as printed
     * (the price, the band edges, VWAP and ATR rounded to it), so a recomputation from the
     * prompt text reaches the same state and the card built for the skill cannot disagree
     * with a line the model reads. Omitted (a chartless prompt, a caller with no prompt), they
     * decide on the unrounded values.
     */
    print?: {
        readonly quoting: PriceQuoting;
        readonly differenceDp: number;
    };
}

/** Lightweight skill summary used for showcase / listing UIs. */
export type SkillShowcaseItem = Pick<
    Skill,
    'name' | 'description' | 'type' | 'confidenceWeight'
>;

/** Per-category file counts produced by `countSkillFiles`. */
export interface SkillCounts {
    indicators: number;
    candlesticks: number;
    patterns: number;
    strategies: number;
    supportResistance: number;
    fundamental: number;
    news: number;
}

/** Origin marker carried by AnalysisSignal (currently always `'skill'`). */
export type AnalysisSignalType = 'skill';

/** Signal-strength label assigned by the AI analyst. */
export type SignalStrength = 'strong' | 'moderate' | 'weak';

/** Directional bias of a price action, pattern, or signal. */
export type Trend = 'bullish' | 'bearish' | 'neutral';

/**
 * What the computed analysis trend was decided on: the EMA slope in ATR units, and the
 * constants it was measured with. Stored next to `AnalysisResponse.trend` so a consumer
 * can show the basis (a tooltip) instead of re-deriving it.
 */
export interface TrendBasis {
    /** (EMA[last] − EMA[last − lookbackBars]) / ATR(14)[last], rounded to 2 decimals. */
    slopeAtr: number;
    /** Bars between the two EMA values compared. */
    lookbackBars: number;
    /** Period of the EMA that was compared. */
    emaPeriod: number;
}

/**
 * @internal
 * The computed analysis trend with the numbers the prompt prints, so the text and the
 * label can never disagree (see `computeAnalysisTrend`).
 */
export interface AnalysisTrendReading {
    readonly trend: Trend;
    /** (EMA[last] − EMA[last − lookback]) / ATR(14)[last], rounded to 2 dp; the label is decided on this rounded value. */
    readonly slopeAtr: number;
    readonly emaLast: number;
    readonly emaFrom: number;
    readonly close: number;
}

/**
 * Which timeframe a {@link HigherTimeframeReading} describes: the one above the analysed chart.
 * An intraday chart reads the daily series, `1Day` the weekly one, `1Week` the monthly one.
 */
export type HigherTimeframeKind = 'daily' | 'weekly' | 'monthly';

/**
 * How the analysed chart's trend sits against the higher timeframe's: both bullish or both
 * bearish is `aligned`, bullish against bearish `opposed`, anything with a neutral side `mixed`.
 */
export type TrendAlignment = 'aligned' | 'opposed' | 'mixed';

/**
 * The computed higher-timeframe reading stored on {@link AnalysisResponse.higherTimeframe}: the
 * same figures the prompt's `### Higher Timeframe (computed)` block printed, at the printed
 * precision. Descriptive only: it never changes the top-level `trend`, the plan or the zone.
 */
export interface HigherTimeframeReading {
    readonly kind: HigherTimeframeKind;
    /**
     * The analysis trend rule (EMA20 move in ATR(14), `computeAnalysisTrend`) applied to the
     * higher-timeframe bars. `null` = not measurable (too few bars, no usable ATR or close),
     * which is not the same as `neutral`.
     */
    readonly trend: Trend | null;
    /** EMA20's move over 20 higher-timeframe bars in ATR(14), 2 dp (the value `trend` was decided on); `null` with `trend`. */
    readonly slopeAtr: number | null;
    /** RSI(14) on the higher-timeframe closes, 1 dp; `null` when not computable. */
    readonly rsi14: number | null;
    /** (close − SMA50) / SMA50 × 100 on the higher-timeframe bars, 1 dp; `null` under 50 bars. */
    readonly closeVsMa50Pct: number | null;
    /**
     * `true` only when the clock proved the last higher-timeframe bar is still forming (the
     * current week, month or session). `false` means finished **or** unknown (no clock supplied):
     * the prompt states nothing about progress in the unknown case.
     */
    readonly lastBarInProgress: boolean;
    /** Higher-timeframe bars the reading was computed on. */
    readonly bars: number;
    /** Analysed chart's trend against the higher one; `null` when either is not measurable. */
    readonly alignment: TrendAlignment | null;
    /**
     * The hourly picture between the chart and the daily series, on `5Min`, `15Min` and `30Min`
     * charts analysed with a session schedule. Absent on every other timeframe, without a
     * schedule and on results stored before the field existed. It needs only the chart's own bars:
     * when the daily fetch failed it is still present, on a reading whose `bars` is 0 and whose
     * daily figures are `null`.
     */
    readonly hourly?: HourlyTimeframeReading;
}

/**
 * The trend rule and RSI(14) on hourly bars built from the analysed chart's own bars, counted
 * from each session's open. See {@link HigherTimeframeReading.hourly}.
 */
export interface HourlyTimeframeReading {
    /** `null` = not measurable (too few hourly bars, no usable ATR), which is not `neutral`. */
    readonly trend: Trend | null;
    /** EMA20's move over 20 hourly bars in ATR(14), 2 dp; `null` with `trend`. */
    readonly slopeAtr: number | null;
    /** RSI(14) on the hourly closes, 1 dp; `null` when not computable. */
    readonly rsi14: number | null;
    /** Hourly bars the reading was computed on; the last one can cover less than an hour. */
    readonly bars: number;
}

/** Sessions over which {@link MarketBackdropReading} compares the symbol with its benchmark. */
export type MarketBackdropSessions = 20 | 60;

/** One window of {@link MarketBackdropReading.relative}. */
export interface MarketBackdropChange {
    readonly sessions: MarketBackdropSessions;
    /** The symbol's close-to-close change (percent, 1 dp) over the last `sessions` daily sessions to `endDate`; `null` with too little history. */
    readonly symbolPct: number | null;
    /** The benchmark's change over the same window, 1 dp; `null` with too little history. */
    readonly benchmarkPct: number | null;
}

/**
 * The computed market backdrop stored on {@link AnalysisResponse.marketBackdrop}: the benchmark's
 * own daily trend and the symbol's change against it. Percentages only, never an index price.
 */
export interface MarketBackdropReading {
    /** The consumer's name of the benchmark, e.g. `S&P 500 (SPY)`. */
    readonly label: string;
    /** The analysis trend rule on the benchmark's daily bars; `null` = not measurable. */
    readonly trend: Trend | null;
    /** (close − SMA200) / SMA200 × 100 on the benchmark's daily bars, 1 dp; `null` under 200 bars. */
    readonly closeVsMa200Pct: number | null;
    /** Latest `YYYY-MM-DD` both series have a session on: the end of every window in {@link relative}. `null` when they share none. */
    readonly endDate: string | null;
    /** The 20- and 60-session changes, both series ending on `endDate`. */
    readonly relative: readonly MarketBackdropChange[];
}

/**
 * The market a symbol is read against, chosen by the consumer's market profile (core never
 * derives it from the symbol): a name to fetch daily bars under and a label to print.
 *
 * Only `symbol` enters the cache keys, so a consumer must pass one fixed `label` and
 * `fmpSymbol` per benchmark `symbol`; two calls that share a `symbol` but differ in either
 * would be served each other's cached entry. A benchmark equal to the analysed symbol
 * still adds its key suffix, though no backdrop is fetched for it.
 */
export interface MarketBenchmark {
    /** Symbol the provider is asked for (the benchmark's own code, e.g. `SPY`); must not contain `:`, the cache-key segment separator. */
    readonly symbol: string;
    /** Provider-specific identifier when it differs from `symbol` (e.g. `^KS11` for `KS11`). */
    readonly fmpSymbol?: string;
    /** Name printed in the prompt, e.g. `S&P 500 (SPY)` or `KOSPI`. */
    readonly label: string;
}

/** What kind of product a chart belongs to (see {@link AnalysisInstrument}). */
export type InstrumentKind =
    'stock' | 'etf' | 'leveraged_etf' | 'inverse_etf' | 'etn' | 'crypto';

/** The analysed product, supplied by the consumer; core never infers it from the symbol. */
export interface AnalysisInstrument {
    readonly kind: InstrumentKind;
    /**
     * Daily multiple (`3`, `-1`). `inverse_etf` reads it as negative whichever sign is given. On
     * any other kind a multiple other than 1 marks a product that resets daily, so a leveraged
     * ETN is `{ kind: 'etn', leverage: 3 }`. Omit it when it is not known.
     */
    readonly leverage?: number;
    /** What the fund tracks, as a short name. Omit it when it is not known. */
    readonly tracks?: string;
}

/**
 * The product warning a screen shows next to an analysis. `leveraged_etf` and `inverse_etf` are
 * the instrument's own kind, or the sign of a `leverage` other than 1 on any other kind (an ETN
 * at 3× reads `'leveraged_etf'`, at -2× `'inverse_etf'`); an ETF or ETN without one is `'etf'`.
 */
export type InstrumentNotice = 'etf' | 'leveraged_etf' | 'inverse_etf';

/**
 * Single-bar candle pattern label. See {@link detectCandlePattern}.
 */
export type CandlePattern =
    // Doji 계열
    | 'flat'
    | 'gravestone_doji'
    | 'dragonfly_doji'
    | 'doji'
    // Marubozu 계열
    | 'bullish_marubozu'
    | 'bearish_marubozu'
    // 단봉 반전
    | 'shooting_star'
    | 'inverted_hammer'
    | 'hammer'
    | 'hanging_man'
    | 'bullish_belt_hold'
    | 'bearish_belt_hold'
    // 기본 형태
    | 'spinning_top'
    | 'bullish'
    | 'bearish';

/**
 * Multi-bar candle pattern label. See {@link detectMultiCandlePattern}.
 */
export type MultiCandlePattern =
    // 상승 반전
    | 'bullish_engulfing'
    | 'bullish_harami'
    | 'bullish_harami_cross'
    | 'piercing_line'
    | 'bullish_counterattack_line'
    | 'morning_star'
    | 'morning_doji_star'
    | 'bullish_abandoned_baby'
    | 'three_white_soldiers'
    | 'three_inside_up'
    | 'three_outside_up'
    | 'bullish_triple_star'
    | 'ladder_bottom'
    | 'tweezers_bottom'
    | 'downside_gap_two_rabbits'
    | 'above_the_stomach'
    // 하락 반전
    | 'bearish_engulfing'
    | 'bearish_harami'
    | 'bearish_harami_cross'
    | 'dark_cloud_cover'
    | 'bearish_counterattack_line'
    | 'evening_star'
    | 'evening_doji_star'
    | 'bearish_abandoned_baby'
    | 'three_black_crows'
    | 'three_inside_down'
    | 'three_outside_down'
    | 'bearish_triple_star'
    | 'advance_block'
    | 'tweezers_top'
    | 'upside_gap_two_crows'
    | 'below_the_stomach'
    // 지속
    | 'upside_gap_tasuki'
    | 'downside_gap_tasuki'
    | 'on_neck'
    | 'in_neck'
    | 'rising_three_methods'
    | 'falling_three_methods'
    // 3선 타격 — 이름은 전통 명칭, 방향은 측정값(getMultiPatternTrend 참고)
    | 'bullish_three_line_strike'
    | 'bearish_three_line_strike';

/**
 * Detected single-bar pattern entry.
 */
export interface SingleCandlePatternEntry {
    barIndex: number;
    patternType: 'single';
    singlePattern: CandlePattern;
    multiPattern: null;
}

/**
 * Detected multi-bar pattern entry.
 */
export interface MultiCandlePatternEntry {
    barIndex: number;
    patternType: 'multi';
    singlePattern: null;
    multiPattern: MultiCandlePattern;
}

/** A detected candle pattern at a specific bar — single or multi. */
export type CandlePatternEntry =
    SingleCandlePatternEntry | MultiCandlePatternEntry;

/**
 * @internal
 * The move a candle pattern follows: `decline` / `advance` when the close over
 * the bars before the pattern's first bar moved at least the prior-move
 * threshold (in ATR) down / up, `none` otherwise or when it cannot be measured.
 */
export type CandlePriorTrend = 'decline' | 'advance' | 'none';

/**
 * @internal
 * Prior move of a candle pattern. `moveAtr` is the signed close-to-close move
 * in ATR units, `null` when it could not be measured (too few bars, or the ATR
 * is missing or not positive); `trend` is then `'none'`.
 */
export interface CandlePriorMove {
    trend: CandlePriorTrend;
    moveAtr: number | null;
}

/**
 * @internal
 * Direction of an indicator cross (up / down).
 */
export type CrossDirection = 'up' | 'down';

/**
 * Volatility grade of an analysis (`low` / `medium` / `high`): how far price typically
 * moves, from ATR% of the close, drawdown from the recent high, the MA200 position and
 * company-event context (see `computeRiskLevel`). The field is still called `riskLevel`
 * (API-5: a rename costs a deprecation cycle for no behaviour change).
 *
 * It grades movement in **both** directions, not downside or direction. Measured on the
 * 65-symbol daily replay set (2017 to 2026, 838 analyses): the mean 10-session high-low
 * range was 9.0% for `low`, 15.0% for `medium` and 21.9% for `high`. Consumers label it
 * "volatility", never "risk of loss".
 */
export type RiskLevel = 'low' | 'medium' | 'high';

// ─── Computed cards (WP-16) ──────────────────────────────────────────────────

/**
 * The indicator guides core builds a card for (`computed_card` frontmatter of an
 * `indicator_guide` skill), one per kind. Listed once in {@link COMPUTED_CARD_KINDS}
 * order: always-on kinds, event kinds, then state kinds.
 */
export type IndicatorCardKind =
    | 'ma'
    | 'ema'
    | 'adx'
    | 'atr'
    | 'obv'
    | 'volume_profile'
    | 'rsi'
    | 'macd'
    | 'cci'
    | 'cmf'
    | 'dmi'
    | 'ichimoku'
    | 'mfi'
    | 'parabolic_sar'
    | 'squeeze_momentum'
    | 'supertrend'
    | 'bollinger_percent_b'
    | 'stochastic'
    | 'stoch_rsi'
    | 'williams_r'
    | 'connors_rsi'
    | 'bollinger'
    | 'keltner'
    | 'donchian'
    | 'vwap'
    | 'buy_sell_volume'
    | 'macd_v'
    | 'force_index'
    | 'elder_ray'
    | 'elder_impulse'
    | 'chandelier'
    | 'hurst'
    | 'variance_ratio'
    | 'regression'
    | 'yang_zhang'
    | 'ewma';

/** The strategy skills core builds a card for (`computed_card` of a `strategy` skill). */
export type CycleCardKind = 'ma_cycle' | 'macd_cycle';

/** Every value `computed_card` frontmatter may take. */
export type ComputedCardKind = IndicatorCardKind | CycleCardKind;

/**
 * Where an indicator card's state comes from: `always_on` guides are read on every chart,
 * `event` guides fire on detected signals, `state` guides on a textbook extreme.
 */
export type IndicatorCardBasis = 'always_on' | 'event' | 'state';

/** The states an indicator card of each kind takes. */
export interface IndicatorCardStates {
    ma: 'bullish_stack' | 'bearish_stack' | 'mixed';
    ema: 'bullish_stack' | 'bearish_stack' | 'mixed';
    adx: 'trending' | 'between' | 'weak';
    atr: 'rising' | 'falling' | 'flat';
    obv: 'rising' | 'falling' | 'flat';
    volume_profile:
        'above_value_area' | 'inside_value_area' | 'below_value_area';
    rsi: SignalType;
    macd: SignalType;
    cci: SignalType;
    cmf: SignalType;
    dmi: SignalType;
    ichimoku: SignalType;
    mfi: SignalType;
    parabolic_sar: SignalType;
    squeeze_momentum: SignalType;
    supertrend: SignalType;
    bollinger_percent_b: SignalType;
    stochastic: 'overbought' | 'oversold';
    stoch_rsi: 'overbought' | 'oversold';
    williams_r: 'overbought' | 'oversold';
    connors_rsi: 'overbought' | 'oversold';
    bollinger: 'above_band_pctb' | 'below_band_pctb';
    keltner: 'beyond_upper' | 'beyond_lower' | 'near_upper' | 'near_lower';
    donchian: 'beyond_upper' | 'beyond_lower' | 'near_upper' | 'near_lower';
    vwap: 'above' | 'below';
    buy_sell_volume: 'buy_dominant' | 'sell_dominant';
    macd_v: 'high_positive' | 'high_negative';
    force_index: 'turned_positive' | 'turned_negative';
    /** `both` is only on stored cards: a setup now needs its own EMA direction, so two cannot hold at once. */
    elder_ray: 'bear_power_rising' | 'bull_power_falling' | 'both';
    elder_impulse: 'green' | 'red' | 'blue';
    chandelier: 'flipped_long' | 'flipped_short';
    hurst: 'trending' | 'mean_reverting';
    variance_ratio: 'trending' | 'mean_reverting';
    regression: 'strong_fit_up' | 'strong_fit_down';
    yang_zhang: 'high_volatility' | 'low_volatility';
    ewma: 'high_volatility' | 'low_volatility';
}

/**
 * The value keys of an indicator card of each kind. A value is the number the prompt printed
 * for it (the price axis at the quoted precision, `fmt` figures at two decimals, volumes as
 * integers, percentages in percent units), `null` only when the section printed `N/A`.
 */
export interface IndicatorCardValues {
    ma: 'close' | 'ma5' | 'ma20' | 'ma60' | 'ma120' | 'ma200';
    ema: 'ema9' | 'ema20' | 'ema21' | 'ema60';
    adx: 'adx' | 'diPlus' | 'diMinus';
    atr: 'atr' | 'atrPercent';
    obv: 'obv';
    volume_profile: 'close' | 'poc' | 'vah' | 'val' | 'bars';
    rsi: 'rsi';
    macd: 'macd' | 'signal' | 'histogram';
    cci: 'cci';
    cmf: 'cmf';
    dmi: 'diPlus' | 'diMinus' | 'adx';
    ichimoku: 'tenkan' | 'kijun' | 'senkouA' | 'senkouB';
    mfi: 'mfi';
    parabolic_sar: 'sar';
    squeeze_momentum: 'momentum';
    supertrend: 'supertrend';
    bollinger_percent_b: 'pctB';
    stochastic: 'percentK' | 'percentD';
    stoch_rsi: 'k' | 'd';
    williams_r: 'williamsR';
    connors_rsi: 'crsi';
    bollinger: 'close' | 'upper' | 'lower' | 'pctB';
    keltner: 'close' | 'upper' | 'lower' | 'atr';
    donchian: 'close' | 'upper' | 'lower';
    vwap: 'close' | 'vwap' | 'atr';
    buy_sell_volume: 'buyRatio';
    macd_v: 'macdV';
    force_index: 'forceIndex';
    elder_ray: 'bullPower' | 'bearPower';
    elder_impulse: never;
    chandelier: 'stop';
    hurst: 'hurst';
    variance_ratio: 'varianceRatio';
    regression: 'r2';
    yang_zhang: 'sigma';
    ewma: 'sigma';
}

/** Fields only some kinds carry on top of the common reading shape. */
export interface IndicatorCardExtras extends Record<IndicatorCardKind, object> {
    /** The colour of the previous coloured bar when the impulse flipped to the current one, else `null`. */
    elder_impulse: { readonly flippedFrom: ImpulseColor | null };
}

/** One fired signal of an event card. */
export interface IndicatorCardSignal {
    readonly type: SignalType;
    readonly phase: SignalPhase;
    /** Bars between the signal's bar and the last bar (0 = the last bar). */
    readonly barsAgo: number;
}

/**
 * What an indicator card says, as data: the kind, how the state was reached, the state, the
 * printed values it rests on and the signals that fired. `IndicatorReading` is the union over
 * kinds, so a renderer's `switch (reading.kind)` is exhaustive.
 */
export type IndicatorReading = {
    [K in IndicatorCardKind]: {
        readonly kind: K;
        readonly basis: IndicatorCardBasis;
        /** Event cards: the first fired signal's type; `signals` carries all of them. */
        readonly state: IndicatorCardStates[K];
        /** As printed in the prompt (its precision); `null` only for a value the section printed as N/A. */
        readonly values: Readonly<
            Record<IndicatorCardValues[K], number | null>
        >;
        readonly signals: readonly IndicatorCardSignal[];
    } & IndicatorCardExtras[K];
}[IndicatorCardKind];

/** A single AI-derived signal entry inside an indicator-guide result. */
export interface AnalysisSignal {
    /** Signal source — currently always `'skill'`. */
    type: AnalysisSignalType;
    /**
     * Korean explanation including the indicator name + numeric condition. A card core computed
     * carries an English canonical fact line instead (it feeds the agent, the legacy chat prompt
     * and API users); render {@link AnalysisSignal.reading} in the reader's language.
     */
    description: string;
    /** Signal strength: the AI analyst's, or the code rule's for RSI, Stochastic and CCI cards. */
    strength?: SignalStrength;
    /** Directional bias of the signal. */
    trend: Trend;
    /**
     * The structured reading behind a card core computed. Absent on a signal the model wrote
     * and on results cached before the field existed (those carry a Korean `description`).
     */
    reading?: IndicatorReading;
}

/**
 * An indicator-guide card: core builds one per injected `indicator_guide` skill that carries a
 * `computed_card` tag (the model no longer writes them), with a single signal that holds the
 * reading.
 */
export interface IndicatorGuideResult {
    /** Skill name (matches a loaded indicator-guide skill verbatim). */
    indicatorName: string;
    /** One or more signals derived from the indicator's current values. */
    signals: AnalysisSignal[];
}

/**
 * A single support / resistance level with explanatory reason.
 */
export interface KeyLevel {
    /** Price level. */
    price: number;
    /** Korean rationale (e.g. confluence sources, swing reference, etc.). */
    reason: string;
}

/**
 * A labelled price reference inside a pattern (e.g. `"넥라인"` at 150.00).
 */
export interface KeyPrice {
    label: string;
    price: number;
}

/**
 * Set of support / resistance levels and the optional volume Point-of-Control.
 */
export interface KeyLevels {
    /** Support levels (typically below current price). */
    support: KeyLevel[];
    /** Resistance levels (typically above current price). */
    resistance: KeyLevel[];
    /** Volume Profile Point-of-Control if available. */
    poc?: KeyLevel;
}

/** Internal: clustered support/resistance level. */
export interface ClusteredKeyLevel extends KeyLevel {
    count: number;
    sources: KeyLevel[];
}

/** Internal: clustered support/resistance result. */
export interface ClusteredKeyLevels {
    support: ClusteredKeyLevel[];
    resistance: ClusteredKeyLevel[];
    poc?: KeyLevel;
}

/** Horizon buckets for multi-timeframe reference (short/medium/long lookback). */
export type HorizonKey = 'short' | 'medium' | 'long';

/** Source of a reference level (descriptive label only — not a conviction rank). */
export type ReferenceLevelKind =
    | 'fib_retracement'
    | 'fib_extension'
    | 'fib_abc_extension'
    | 'vp_poc'
    | 'vp_vah'
    | 'vp_val'
    | 'swing_high'
    | 'swing_low'
    | 'ma'
    | 'ema'
    | 'round'
    | 'pivot_standard'
    | 'pivot_camarilla'
    | 'pivot_fibonacci'
    | 'pivot_woodie'
    | 'pivot_demark'
    | 'ichimoku'
    | 'donchian'
    | 'bollinger'
    | 'keltner'
    | 'supertrend'
    | 'vwap'
    | 'avwap';

/** A single commonly-watched reference price. Advisory context, not a prediction. */
export interface ReferenceLevel {
    /** The reference price level. */
    price: number;
    /** Human-readable label, e.g. "Fib 61.8%", "POC", "MA200", "Camarilla R3". */
    label: string;
    /** Origin category of the level (descriptive label, not a conviction rank). */
    kind: ReferenceLevelKind;
    /** Signed percent distance from current price (negative = below). */
    distancePercent: number;
    /**
     * `true` when the level sits inside the bar-noise band around the price (closer than
     * half the recent mean bar range). Such a level is context — price is on it — but not
     * a usable stop or target. Absent otherwise.
     */
    atPrice?: true;
}

/** Reference levels split by side relative to current price, nearest-first. */
export interface ReferenceLevels {
    /** Levels below the current price, ordered nearest-first. */
    support: ReferenceLevel[];
    /** Levels above the current price, ordered nearest-first. */
    resistance: ReferenceLevel[];
}

/**
 * @internal
 * Landmarks beyond the printed level lists, from the long horizon window
 * (`selectWideStructureLevels`). Prompt context only: they never enter `MarketReference`,
 * the stop and target candidates or the plan checks. Each `price` is the printed price and
 * `distancePercent` is measured from it.
 */
export interface WideStructureLevels {
    /** Bars of the long horizon window the landmarks come from. */
    windowBars: number;
    /** Last close the sides and distances are measured from. */
    close: number;
    /** ATR(14) of the same bars, the unit of the distance floor and of each row's distance. */
    atr: number;
    /** Landmarks above the close, nearest first (possibly empty). */
    resistance: ReferenceLevel[];
    /** Landmarks below the close, nearest first (possibly empty). */
    support: ReferenceLevel[];
}

/** @internal Optional per-horizon overrides for indicator level collection. */
export interface IndicatorLevelOptions {
    /** Volume profile to use (e.g. a window-local recompute). Defaults to indicators.volumeProfile. */
    volumeProfile?: VolumeProfileResult | null;
    /** MA periods to include (defaults to all present). */
    maPeriods?: readonly number[];
    /** EMA periods to include (defaults to all present). */
    emaPeriods?: readonly number[];
}

/** Whether the current price sits above or below a reference level (`unknown` when undecidable). */
export type PriceVsLevel = 'above' | 'below' | 'unknown';
/** Ordering of the fast/slow EMAs: stacked bullishly, bearishly, or interleaved. */
export type EmaStackState = 'aligned_up' | 'aligned_down' | 'mixed';
/**
 * Ordering of the latest simple-moving-average values across periods:
 * `'bullish'` when they strictly decrease as the period grows
 * (MA5 > MA20 > MA60 …), `'bearish'` when they strictly increase, `'mixed'`
 * otherwise. Returned by `classifyMaStack`.
 */
export type MaStackDirection = 'bullish' | 'bearish' | 'mixed';
/** Swing sequence shape: higher-highs/higher-lows, lower-highs/lower-lows, or neither. */
export type SwingStructureState = 'HH_HL' | 'LH_LL' | 'mixed';
/** Whether the window is directionally trending or range-bound. */
export type MarketRegime = 'trending' | 'ranging';

/** Descriptive trend structure for a horizon — facts, NOT a directional prediction. */
export interface TrendStructure {
    /** Current price relative to the 60-period moving average. */
    priceVsMA60: PriceVsLevel;
    /** Current price relative to the 200-period moving average. */
    priceVsMA200: PriceVsLevel;
    /** Stacking order of the fast/slow EMAs. */
    emaStack: EmaStackState;
    /** Shape of the recent swing-high/swing-low sequence. */
    swingStructure: SwingStructureState;
    /** Latest ADX reading; `null` during the warm-up window. */
    adx: number | null;
    /** Kaufman efficiency ratio over the window; `null` when not computable. */
    efficiencyRatio: number | null;
    /** Trending vs ranging classification derived from ADX and efficiency ratio. */
    regime: MarketRegime;
}

/** Lookback window backing a single horizon's reference levels and structure. */
export interface HorizonWindow {
    /** Number of bars included in the window. */
    bars: number;
    /** Unix timestamp (seconds) of the window's first bar; `null` when empty. */
    fromTime: number | null;
    /** Unix timestamp (seconds) of the window's last bar; `null` when empty. */
    toTime: number | null;
}

/** Reference levels plus trend structure for a single horizon. */
export interface HorizonReference {
    /** Lookback window the levels and structure were computed over. */
    window: HorizonWindow;
    /** Support/resistance reference levels for the window. */
    levels: ReferenceLevels;
    /** Descriptive trend structure for the window. */
    structure: TrendStructure;
    /**
     * The swing high/low this horizon's `Fib …%` / `Fib ext …%` levels (in
     * `levels`) are anchored on, or `null` when there were not enough swing
     * points in the window to compute one. Optional so existing
     * `HorizonReference` literals (tests, older snapshots) keep compiling —
     * added so the prompt can print the anchor instead of leaving the Fib
     * skill's "cite the swing it's anchored on" instruction with nothing to
     * cite.
     */
    fibProjection?: FibonacciProjection | null;
    /**
     * The A→B→C swing triplet this horizon's `Fib ABC ext …%` levels are
     * anchored on, or `null`/`undefined` when the window has fewer than 3
     * alternating confirmed swing points after B. Most
     * charts will not have a confirmed C most of the time — the retracement
     * swing after the latest extreme needs bars to confirm — so `null` here
     * is the common case, not a bug.
     */
    abcExtension?: AbcExtensionProjection | null;
}

/**
 * Every pivot family computed from the shared pivot bar. The per-horizon level lists keep only the levels
 * nearest price, so a far pivot the model may need for a second target could be
 * missing there; the prompt renders these complete sets as a table instead of
 * letting the model compute one. `null` per family when the pivot bar was
 * missing or unusable.
 */
export interface PivotTables {
    /** Standard pivot set (classic PP/R1–R3/S1–S3), or `null` when the pivot bar was missing or unusable. */
    standard: StandardPivotLevels | null;
    /** Camarilla pivot set (R3/R4/S3/S4), or `null` when the pivot bar was missing or unusable. */
    camarilla: CamarillaPivotLevels | null;
    /** Fibonacci pivot set (PP, R1–R3, S1–S3), or `null` when the pivot bar was missing or unusable. */
    fibonacci: FibonacciPivotLevels | null;
    /** Woodie pivot set (PP, R1–R2, S1–S2), or `null` when the pivot bar was missing or unusable. */
    woodie: WoodiePivotLevels | null;
    /** DeMark pivot set (PP, R1, S1), or `null` when the pivot bar was missing or unusable. */
    demark: DeMarkPivotLevels | null;
}

/** Deterministic, multi-horizon advisory reference for the chart prompt. */
export interface MarketReference {
    /** Short-lookback horizon reference. */
    short: HorizonReference;
    /** Medium-lookback horizon reference. */
    medium: HorizonReference;
    /** Long-lookback horizon reference. */
    long: HorizonReference;
    /**
     * Complete pivot sets from the shared pivot bar. Optional so existing
     * `MarketReference` literals (tests, older snapshots) keep compiling.
     */
    pivots?: PivotTables;
}

/**
 * Standard pivot point set derived from a prior period's high/low/close.
 *
 * `pp` is the central pivot; `r1`–`r3` are resistance levels above it and
 * `s1`–`s3` are support levels below it, following the classic pivot formulas:
 * `r1 = 2·pp − low`, `r2 = pp + (high − low)`, `r3 = high + 2·(pp − low)`,
 * `s1 = 2·pp − high`, `s2 = pp − (high − low)`, `s3 = low − 2·(high − pp)`.
 */
export interface StandardPivotLevels {
    /** Central pivot: (high + low + close) / 3. */
    pp: number;
    /** First resistance level. */
    r1: number;
    /** Second resistance level. */
    r2: number;
    /** Third resistance level. */
    r3: number;
    /** First support level. */
    s1: number;
    /** Second support level. */
    s2: number;
    /** Third support level. */
    s3: number;
}

/** Camarilla pivot levels (the four most-watched). */
export interface CamarillaPivotLevels {
    /** Central pivot: (high + low + close) / 3. */
    pp: number;
    /** Third Camarilla resistance level. */
    r3: number;
    /** Fourth (outermost) Camarilla resistance level. */
    r4: number;
    /** Third Camarilla support level. */
    s3: number;
    /** Fourth (outermost) Camarilla support level. */
    s4: number;
}

/** Fibonacci pivot levels: `pp ± 0.382/0.618/1.000 × range`. */
export interface FibonacciPivotLevels {
    /** Central pivot: (high + low + close) / 3. */
    pp: number;
    /** First resistance level: pp + 0.382 × (high − low). */
    r1: number;
    /** Second resistance level: pp + 0.618 × (high − low). */
    r2: number;
    /** Third resistance level: pp + 1.000 × (high − low). */
    r3: number;
    /** First support level: pp − 0.382 × (high − low). */
    s1: number;
    /** Second support level: pp − 0.618 × (high − low). */
    s2: number;
    /** Third support level: pp − 1.000 × (high − low). */
    s3: number;
}

/** Woodie pivot levels: `pp = (H + L + 2C) / 4`. */
export interface WoodiePivotLevels {
    /** Central pivot: (high + low + 2 × close) / 4. */
    pp: number;
    /** First resistance level: 2·pp − low. */
    r1: number;
    /** Second resistance level: pp + (high − low). */
    r2: number;
    /** First support level: 2·pp − high. */
    s1: number;
    /** Second support level: pp − (high − low). */
    s2: number;
}

/** DeMark pivot levels — the "X" rule's PP/R1/S1. */
export interface DeMarkPivotLevels {
    /** Central pivot: X / 4, where X is the close-vs-open weighted high/low/close sum. */
    pp: number;
    /** First resistance level: X/2 − low. */
    r1: number;
    /** First support level: X/2 − high. */
    s1: number;
}

/**
 * One Fibonacci retracement or extension level (ratio + resulting price).
 */
export interface FibonacciLevel {
    /** Fibonacci ratio as a fraction (e.g. 0.382 for 38.2%). */
    ratio: number;
    /** Price at this ratio between (or beyond) the swing high and low. */
    price: number;
}

/**
 * Fibonacci retracement/extension levels anchored on a swing high and low.
 *
 * `direction` reflects the swing the projection is based on: `up` when the most
 * recent swing low precedes the swing high (an up-leg), `down` otherwise. The
 * anchor `high`/`low` are echoed back so the consumer can show the source leg.
 */
export interface FibonacciProjection {
    /** Swing high price used as the upper anchor. */
    high: number;
    /** Swing low price used as the lower anchor. */
    low: number;
    /** `bars` index of the swing-high anchor. */
    highIndex: number;
    /** `bars` index of the swing-low anchor. */
    lowIndex: number;
    /** Whether the most recent leg is an up-leg (`up`) or down-leg (`down`). */
    direction: SwingLegDirection;
    /** Retracement levels (23.6%–78.6%) within the high–low range. */
    retracements: FibonacciLevel[];
    /** Extension levels (100%–261.8%) projected beyond the range as targets. */
    extensions: FibonacciLevel[];
}

/**
 * Direction of the most recent swing leg used for Fibonacci projection.
 */
export type SwingLegDirection = 'up' | 'down';

/**
 * ABC extension levels — Fibonacci extension ratios
 * projected from point C, using the A→B leg's measured distance, in the
 * A→B leg's own direction (continuation past the B→C retracement).
 */
export interface AbcExtensionProjection {
    /** Price at point A (the older of the two A→B anchor swings). */
    a: number;
    /** Price at point B (the newer of the two A→B anchor swings). */
    b: number;
    /** Price at point C — the confirmed retracement swing after B. */
    c: number;
    /** `bars` index of point A. */
    aIndex: number;
    /** `bars` index of point B. */
    bIndex: number;
    /** `bars` index of point C. */
    cIndex: number;
    /** Direction of the A→B leg (the leg the extension continues). */
    direction: SwingLegDirection;
    /** Extension levels (100%–261.8%) projected from C in the A→B direction. */
    extensions: FibonacciLevel[];
}

/**
 * A single price target (price + rationale string).
 */
export interface PriceTarget {
    /** Target price level. */
    price: number;
    /** Korean rationale (pattern measured move, swing reference, etc.). */
    basis: string;
}

/** Bullish or bearish scenario: targets list + trigger condition. */
export interface PriceScenario {
    /** Targets sorted by proximity to current price. */
    targets: PriceTarget[];
    /** Korean trigger condition (e.g. breakout reference). */
    condition: string;
}

/**
 * Bullish + bearish scenarios for AI-projected price targets.
 */
export interface PriceTargets {
    /** Bullish-side scenario; `null` when not provided. */
    bullish: PriceScenario | null;
    /** Bearish-side scenario; `null` when not provided. */
    bearish: PriceScenario | null;
}

/**
 * AI summary of a chart pattern detection (used inside `patternSummaries`).
 */
export interface PatternSummary {
    /** Stable per-result ID assigned during enrichment. */
    id: string;
    /** Pattern identifier (e.g. `"head_and_shoulders"`). */
    patternName: string;
    /** Skill name that defined the pattern. */
    skillName: string;
    /** Whether the pattern was detected in the current bars. */
    detected: boolean;
    /** Directional bias (always present, even when `detected: false`). */
    trend: Trend;
    /** Korean summary of the AI's interpretation. */
    summary: string;
    /** Optional labelled price points (e.g. neckline). */
    keyPrices?: KeyPrice[];
    /**
     * Id of the `OverlayCandidate` this pattern was confirmed from. Set by the model from `## Chart Pattern Candidates
     * (computed)`; absent for a pattern the pre-screener did not list.
     */
    candidateId?: string;
    /**
     * Display weight from the skill catalog (a literature value, not a measurement). For
     * chart patterns it is superseded by {@link PatternResult.baseRate}.
     */
    confidenceWeight: number;
    /**
     * Model-authored geometry for THIS pattern — the
     * app computes `측정 목표가`/`보수 목표가(50%)` from it and appends them
     * to `keyPrices`; the model must never compute a target itself. Copied
     * verbatim from `## Chart Pattern Candidates (computed)` when the
     * pattern is listed there; for a pattern the pre-screener missed, the
     * model reads the chart itself and fills this in. For a card whose
     * `candidateId` resolves to a drawn pattern overlay, `runAnalysis`
     * replaces it with that candidate's printed geometry, and drops a
     * model geometry whose direction contradicts the skill's category.
     */
    geometry?: PatternTargetGeometry;
}

/**
 * Model-authored measured-move anchor for one detected chart pattern
 * (`PatternSummary.geometry`). `domain/analysis/ai-levels.ts`
 * derives `측정 목표가`/`보수 목표가(50%)` from this — never trust a
 * model-computed target string.
 */
export interface PatternTargetGeometry {
    /** Neckline / boundary / rim / handle resistance / flag channel edge the pattern breaks through. */
    breakoutLevel: number;
    /** Textbook measured-move anchor: head, peak/trough average, cup/saucer bottom, flagpole start, or the opposite boundary. */
    extremeLevel: number;
    /** Expected breakout direction. */
    direction: PatternBreakoutDirection;
    /** Right-shoulder high / second peak / opposite boundary / handle low, when the model can name one. */
    invalidationLevel?: number;
}

/** Pattern summary enriched with chart-render configuration from the skill. */
export interface PatternResult extends PatternSummary {
    /** Chart-render directive copied from the skill, if any. */
    renderConfig?: SkillChartDisplay;
    /**
     * What this engine measured for the pattern's family on daily bars: how often its target
     * came before its invalidation, against a matched placebo, and whether that beats it.
     * Attached by code (never the model's) from `measuredBaseRateFor`; `null` off daily bars
     * (not measured), absent on a result stored before it existed. A target of a card whose
     * `verdict` is not `beats_placebo` is a measured distance, not a likely outcome.
     */
    baseRate?: MeasuredBaseRate | null;
}

/** AI summary of a strategy skill. */
export interface StrategyResult {
    id: string;
    /** Strategy skill name. */
    strategyName: string;
    /** Directional bias of the strategy's verdict. */
    trend: Trend;
    /** Korean summary in the strategy skill's specified format. */
    summary: string;
    /** Confidence weight inherited from the strategy skill. */
    confidenceWeight: number;
    /**
     * Ids of the `OverlayCandidate`s this verdict relies on (divergence /
     * fibonacci / elliott). For elliott, index 0 is the primary count and
     * index 1 the alternate.
     */
    candidateIds?: string[];
    /**
     * The structured reading of a cycle card core computed (`ma-cycle`, `macd-cycle`);
     * `summary` is then an English canonical line and this is what to render. Absent on every
     * other strategy card and on results cached before the field existed.
     */
    cycle?: CycleReading;
}

/** The six stages of a moving-average or MACD cycle (1 = all lines rising, 4 = all falling). */
export type CycleStage = 1 | 2 | 3 | 4 | 5 | 6;

/** Which way a cycle line moved over the prompt's trend sample; `null` when it cannot be told. */
export type CycleLineSlope = 'rising' | 'falling' | 'flat' | null;

/**
 * A cycle card's facts. `stage` is the stage the prompt printed on its `- MA cycle` /
 * `- MACD cycle` line, the history is read from the same per-bar stage series over the last
 * `CYCLE_LOOKBACK_BARS` bars (the current bar included): a bar with no stage (a transition)
 * neither ends a run nor counts as a change.
 */
export interface CycleReading {
    readonly kind: CycleCardKind;
    readonly stage: CycleStage;
    /** The stage of the run before the current one within the window, or `null`. */
    readonly previousStage: CycleStage | null;
    /** Bars with a stage in the current run; `null` when the run reaches the first bar of the window (or of the series). */
    readonly barsInStage: number | null;
    /**
     * Bars from the one the current stage began on to the last one, every bar counted (one
     * without a stage too, unlike `barsInStage`): 0 when it began on the last bar. `null` when no
     * earlier stage lies inside the window, so the bar it began on is not known. Absent on
     * results cached before the field existed.
     */
    readonly barsSinceStageChange?: number | null;
    /** previous → current is the next step of 1→2→…→6→1 (`'forward'`), the previous step (`'reverse'`), else `null`. */
    readonly progression: 'forward' | 'reverse' | null;
    /** Changes between consecutive stages inside the window (no verdict attached). */
    readonly stageChanges: number;
    /**
     * As printed: `ma_cycle` — `ma5`, `ma20`, `ma60` (price axis); `macd_cycle` — `upper`
     * (EMA9−EMA21), `middle` (EMA9−EMA60), `lower` (EMA21−EMA60) at the difference precision.
     */
    readonly values: Readonly<Record<string, number>>;
    /** `ma_cycle` only: the three lines from highest to lowest. */
    readonly order?: readonly ('short' | 'medium' | 'long')[];
    /** Direction of each line over the prompt's trend sample (`ma5`/`ma20`/`ma60`, `ema9`/`ema21`/`ema60`). */
    readonly slopes: Readonly<Record<string, CycleLineSlope>>;
}

// ─── Computed-card internals (WP-16) ─────────────────────────────────────────

/** @internal How the prompt printed the figures an indicator card repeats. */
export interface IndicatorPrintContext {
    /** The price axis: bars, bands, averages, stops. */
    readonly quoting: PriceQuoting;
    /** Decimals of a difference of prices (MACD, ATR, momentum, Elder-Ray). */
    readonly differenceDp: number;
    /** The prompt's trend sample (`config.trendSampleCount`) behind the `[rising]` tags. */
    readonly trendSampleCount: number;
    /** Bars the prompt was built from; the age of a signal is counted against the last one. */
    readonly barCount: number;
}

/** @internal What an indicator reader works from: the selection context the gates read, plus the print settings. */
export interface IndicatorReadInput {
    readonly selection: SkillSelectionContext;
    readonly print: IndicatorPrintContext;
}

/** @internal The reading of one indicator kind. */
export type ReadingOf<K extends IndicatorCardKind> = Extract<
    IndicatorReading,
    { kind: K }
>;

/** @internal A notable state and the values it was decided on (see `readIndicatorState`). */
export interface StateRead<S extends string, V extends string> {
    readonly state: S;
    readonly raw: Readonly<Record<V, number | null>>;
}

/** @internal What `readIndicatorState` returns for any feature: the state it found. */
export interface IndicatorStateRead {
    readonly state: string;
}

/** @internal The signals an event guide listens to that fired: the first one's type is the card's state. */
export interface FiredSignals {
    readonly state: SignalType;
    readonly signals: IndicatorCardSignal[];
}

/** @internal A volatility series in a regime extreme: its latest read and which extreme. */
export interface VolRegimeRead {
    readonly latest: number;
    readonly state: 'high_volatility' | 'low_volatility';
}

/** @internal How a prompt prints the numbers a cycle card repeats. */
export interface CyclePrintContext {
    /** The price axis (the `- MA:` line). */
    readonly quoting: PriceQuoting;
    /** Decimals of a difference of prices (the `- MACD cycle` line). */
    readonly differenceDp: number;
    /** The prompt's trend sample (`config.trendSampleCount`) for the line slopes. */
    readonly trendSampleCount: number;
}

/** @internal The history fields of a {@link CycleReading}. */
export interface CycleHistory {
    readonly previousStage: CycleStage | null;
    readonly barsInStage: number | null;
    readonly barsSinceStageChange: number | null;
    readonly progression: 'forward' | 'reverse' | null;
    readonly stageChanges: number;
}

/** @internal A cycle read once for both of its surfaces: the card and the end of the prompt line. */
export interface CycleSnapshot {
    readonly reading: CycleReading;
    /** Bars of the lookback window that have a stage. */
    readonly stagedBars: number;
    /** The window holds `CYCLE_LOOKBACK_BARS` bars and its first one has a stage. */
    readonly coversLookback: boolean;
}

/** @internal Both cycles of a chart; `null` where the prompt line reads `N/A`. */
export type CycleSnapshots = Readonly<
    Record<CycleCardKind, CycleSnapshot | null>
>;

/** @internal One of the three lines of the MA cycle. */
export type MaCycleRole = 'short' | 'medium' | 'long';

/** @internal The MA cycle at one bar: the three lines from highest to lowest and the stage that order gives. */
export interface MaCycleStage {
    readonly stage: CycleStage;
    readonly order: readonly MaCycleRole[];
}

/**
 * Result of `detectEarlySessionEnd`: the minute at which the loaded intraday bars stop in all or
 * nearly all finished sessions, and the close they do not reach. Plain JSON data.
 */
export interface EarlySessionEnd {
    /** IANA zone of the exchange; every minute and time below is on its clock. */
    readonly timeZone: string;
    /** End of the last regular bar of each session counted in `sessions`, in minutes from local midnight. */
    readonly lastBarEndMinute: number;
    /** `lastBarEndMinute` as `HH:MM` (`'15:00'`). */
    readonly lastBarEndTime: string;
    /**
     * The regular close, in minutes from local midnight. When the counted sessions close at
     * different minutes it is the earliest of them, so the span between the two minutes is
     * missing from every one of them.
     */
    readonly closeMinute: number;
    /** `closeMinute` as `HH:MM` (`'15:30'`). */
    readonly closeTime: string;
    /** Whether some session counted in `sessions` closes later than `closeMinute`. */
    readonly closesDiffer: boolean;
    /** Finished loaded sessions whose bars end at `lastBarEndMinute`, before their own close. */
    readonly sessions: number;
    /** All finished loaded sessions; above `sessions` when a few of them end elsewhere. */
    readonly finishedSessions: number;
    /** Whether any session counted in `sessions` has a price-only point (no volume) at its close. */
    readonly closingPointLoaded: boolean;
}

/** One line of the MA cycle by name; the periods are `MA_CYCLE_PERIODS`. */
export type MaCycleLineName = 'MA5' | 'MA20' | 'MA60';

/**
 * How the three MA-cycle lines are stacked: `bullish` = MA5 > MA20 > MA60 (stage 1),
 * `bearish` = MA60 > MA20 > MA5 (stage 4), `mixed` = any other order.
 */
export type MaAlignment = 'bullish' | 'bearish' | 'mixed';

/** Result of `readMaAlignment`: the MA cycle at the last bar. */
export interface MaAlignmentReading {
    /**
     * MA-cycle stage, from the same table as the MA cycle card. The reading
     * averages the last closes directly while the card uses running sums, so
     * the two can differ after an old non-finite close or when rounding noise
     * builds up over a very long series.
     */
    readonly stage: CycleStage;
    /** The three lines from highest to lowest value. */
    readonly order: readonly MaCycleLineName[];
    /** Full alignment only; transitions between the two are `mixed`. */
    readonly alignment: MaAlignment;
    /** The stage before the current one within the last `CYCLE_LOOKBACK_BARS` bars, or `null` when there is none. */
    readonly previousStage: CycleStage | null;
    /**
     * Bars since the current stage began (0 = on the last bar), or `null` when no earlier stage
     * lies inside that window, so the bar it began on is not known.
     */
    readonly barsSinceStageChange: number | null;
}

/** @internal Options of `enrichAnalysisWithConfidence`. */
export interface EnrichOptions {
    /**
     * Drop the model's `indicatorResults` and every strategy entry whose skill carries a
     * `computed_card` tag: core computes those cards (`attachComputedCards`) and a model that
     * still writes them (older schema, a provider that ignores the schema) must not show its
     * own numbers next to the computed ones (CP-13: a computed field is never trusted from
     * the model).
     */
    readonly withoutModelCards?: boolean;
    /**
     * The timeframe the analysis was made on. With it every pattern and candle card carries
     * its measured `baseRate` (`null` off daily bars); without it the field is left off.
     */
    readonly timeframe?: Timeframe;
}

/** @internal The cards core computed for a prompt (see `attachComputedCards`). */
export interface ComputedCards {
    /** `TechnicalAssembledPrompt.indicatorCards`. */
    readonly indicatorResults: readonly IndicatorGuideResult[];
    /** `TechnicalAssembledPrompt.cycleCards`. */
    readonly strategyResults: readonly RawStrategyResult[];
}

/**
 * AI summary of a detected candle pattern (for the `candlePatterns` field).
 */
export interface CandlePatternSummary {
    id: string;
    /** Single- or multi-bar pattern identifier. */
    patternName: string;
    /** Whether the pattern was detected in the current bars. */
    detected: boolean;
    /** Directional bias of the pattern. */
    trend: Trend;
    /** Korean interpretation enriched with the candlestick guide. */
    summary: string;
    /**
     * What this engine measured for the candle on daily bars: how often the next five bars
     * moved in its direction, against a prior-move-matched placebo. Attached by code; `null`
     * off daily bars, absent on a result stored before it existed.
     */
    baseRate?: MeasuredBaseRate | null;
}

/** @internal Raw pattern summary before id/confidenceWeight enrichment. */
export type RawPatternSummary = Omit<PatternSummary, 'confidenceWeight' | 'id'>;
/** Raw strategy result before id/confidenceWeight enrichment. */
export type RawStrategyResult = Omit<StrategyResult, 'confidenceWeight' | 'id'>;

/** Trendline direction (rising vs falling). */
export type TrendlineDirection = 'ascending' | 'descending';

/**
 * Single endpoint of a trendline (Unix timestamp + price).
 */
export interface TrendlinePoint {
    /** Unix timestamp (seconds since epoch). */
    time: number;
    /** Price at this endpoint. */
    price: number;
}

/** A trendline with direction + two endpoints. */
export interface Trendline {
    direction: TrendlineDirection;
    start: TrendlinePoint;
    end: TrendlinePoint;
}

/**
 * @internal
 * Internal: source of a reconciled action level.
 */
export type LevelSource = 'ai' | 'fallback' | 'missing';

/**
 * @internal
 * Internal: reconciled level value + provenance.
 */
export interface ResolvedLevel {
    readonly value: number | undefined;
    readonly source: LevelSource;
}

/**
 * @internal
 * A resolved stop: {@link ResolvedLevel} plus where the value came from. `basis` is `null`
 * only when `source` is `'missing'`.
 */
export interface ResolvedStop extends ResolvedLevel {
    readonly basis: StopBasis | null;
}

/**
 * @internal
 * Internal: result of action-recommendation reconciliation.
 */
export interface ReconcileResult {
    readonly recommendation: ActionRecommendation;
    readonly wasReconciled: boolean;
    readonly changes: readonly string[];
}

/** Internal: validated action prices after numeric checks. */
export interface ValidatedActionPrices {
    entryPrices: number[];
    stopLoss: number | undefined;
    takeProfitPrices: number[];
}

/**
 * Action recommendation verdict for the long-position decision tree. Computed by code from
 * {@link PlanState} (`in_zone` is `enter`, `above_zone` and `below_zone` are `wait`,
 * `no_setup` is `avoid`); the model's own pick is overwritten.
 */
export type EntryRecommendation = 'enter' | 'wait' | 'avoid';

/**
 * Where the last close sits relative to the plan's entry zone, or `no_setup` when the plan
 * has no usable place to stand. Each name states the fact that was measured, not what to do:
 * `above_zone` is "the close is above the zone", not "wait for a pullback".
 */
export type PlanPosition = 'in_zone' | 'above_zone' | 'below_zone' | 'no_setup';

/**
 * Why a plan is `no_setup`; the first matching row of the state table wins. `no_stop`: no
 * effective stop exists (none given and none derivable, the model's was rejected, or the zone
 * is too wide for any stop to fit the stop band); `stopped`: the close is at or below the
 * stop; `no_room_above`: no target lies at least one ATR above the zone top.
 */
export type NoSetupReason = 'no_zone' | 'no_stop' | 'stopped' | 'no_room_above';

/**
 * Where the effective stop came from: the model's own value (`model`), the highest printed
 * support that clears the stop floor (`level`), or an ATR multiple below the zone low because
 * no printed support cleared it (`atr`, not a price level the chart shows).
 */
export type StopBasis = 'model' | 'level' | 'atr';

/** Fields every {@link PlanState} carries. */
interface PlanStateBase {
    /** ATR(14) of the last bar the state was measured with; `null` when unusable. */
    readonly atr: number | null;
    /** Zone low minus the effective stop, in ATR (2 dp); `null` without a stop or ATR. */
    readonly stopDistanceAtr: number | null;
    /** Where the effective stop came from; `null` when there is no stop or its origin is unknown (a result stored before the field existed). */
    readonly stopBasis: StopBasis | null;
}

/**
 * The plan's state against the last close, computed by `buildPlanState`. First matching
 * row wins: no zone, no stop, close at or below the stop, no target at least one ATR above
 * the zone top (`no_setup`); otherwise the close above the zone top, below the zone low, or
 * inside it (`zoneLow <= close <= zoneTop`, exact edges with no tolerance).
 */
export type PlanState =
    | (PlanStateBase & {
          readonly position: 'no_setup';
          readonly reason: NoSetupReason;
      })
    | (PlanStateBase & {
          readonly position: 'in_zone' | 'above_zone' | 'below_zone';
          /** Close beyond the nearer zone edge, in ATR (2 dp, 0 in the zone); `null` without ATR. */
          readonly distanceAtr: number | null;
      });

/**
 * Domain-reconciled stopLoss/takeProfit fallback levels for an ActionRecommendation.
 */
export interface ReconciledActionLevels {
    /** Reconciled stop-loss — the AI value when it clears the stop floor (one ATR below the zone low, at most five ATR below its mid), otherwise the highest printed support in that band, otherwise 1.5 ATR below the zone low. `stopBasis` says which. */
    readonly stopLoss?: number;
    /** Reconciled take-profit prices — the AI array with every target that is not strictly above the entry zone's top edge (or past the ATR cap) dropped. A dropped target is never replaced by a computed one, so the array can be shorter than the AI's, or empty (no valid target: `riskReward` is then `''`). */
    readonly takeProfitPrices?: readonly number[];
    /** Regenerated exit-strategy text reflecting the reconciled levels. */
    readonly exit: string;
    /** Regenerated risk-reward text reflecting the reconciled levels. */
    readonly riskReward: string;
    /** One-sentence reason for the reconciliation, suitable for a tooltip. */
    readonly reason: string;
    /**
     * `true` when no stop could stand and core had nothing to replace it with: the model's
     * `stopLoss` is not below the entry zone's low edge and there is no usable ATR to derive a
     * fallback from, or the zone is so wide (its mid more than four ATR above its low) that no
     * stop fits one ATR below the low and within five ATR of the mid. Core never invents a
     * level. `stopLoss` above is then absent, `exit` names no stop
     * and `riskReward` is `''`, so a consumer must treat the plan as having **no stop** and must
     * not fall back to `ActionRecommendation.stopLoss` (the rejected value). Absent otherwise.
     */
    readonly stopLossRejected?: true;
    /**
     * Present only when core moved the stop to meet the stop floor (one ATR below the zone
     * low): `level` when it took the highest printed support in the allowed band, `atr` when
     * it fell back to 1.5 ATR below the zone low. Absent when the model's own stop stood.
     */
    readonly stopBasis?: Exclude<StopBasis, 'model'>;
}

/**
 * 보정값 takeProfit 단일 항목 — 차트 라벨 분기에 사용.
 */
export interface ReconciledTpEntry {
    readonly index: number;
    readonly price: number;
    /** 다중 TP일 때 "#N 청산" 라벨, 단일일 때 "목표가" 라벨로 분기 */
    readonly totalCount: number;
}

/**
 * 차트 오버레이용 "보정값 라인" 정보.
 * AI 원본과 실제로 값이 다른 인덱스만 포함하므로 중복 라인 렌더를 방지한다.
 */
export interface ReconciledActionLineData {
    /** 보정된 stopLoss. AI 값과 다를 때만 존재. */
    readonly stopLoss?: number;
    /** 보정된 takeProfitPrices 중 AI 원본과 다른 인덱스만 포함. */
    readonly takeProfitPrices: readonly ReconciledTpEntry[];
}

/**
 * Long-position recommendation after tier-based field filtering.
 */
export interface FilteredActionRecommendation extends Omit<
    ActionRecommendation,
    'positionAnalysis' | 'entry' | 'exit' | 'riskReward'
> {
    /** Korean prose: current price position vs key levels. */
    positionAnalysis: string | null;
    /** Korean prose: long entry strategy with specific price ranges. */
    entry: string | null;
    /** Korean prose: take-profit + stop-loss strategy. */
    exit: string | null;
    /** Korean prose: risk-reward ratio summary. */
    riskReward: string | null;
}

/** Deterministic plan-vs-price arithmetic, attached to every recommendation. */
export interface PlanCheck {
    /** Price this was measured against — the last close at analysis time. */
    currentPrice: number;
    /** Highest recommended entry price, or `null` when the plan names no entry. */
    entryZoneTop: number | null;
    /** The close is above the top of the entry zone (exact edge, no tolerance). */
    exceedsEntryZone: boolean;
    /** Price has already fallen through the plan's stop — the plan is void, not merely stale. */
    belowStopLoss: boolean;
    /** Risk:reward measured from the plan's own entry. `null` when inputs are missing. */
    riskRewardAtEntry: number | null;
    /**
     * Risk:reward measured from the current price — what a reader acting now would get.
     *
     * `0` and `null` are different answers: `0` means take-profit targets exist but none of
     * them is above the current price (there is nothing left to capture), while `null` means
     * the inputs could not support a ratio. Only the former is a finding.
     */
    riskRewardAtCurrent: number | null;
}

/** Long-position trading recommendation produced by the AI analyst. */
export interface ActionRecommendation {
    /** Korean prose: current price position vs key levels. */
    positionAnalysis: string;
    /** Korean prose: long entry strategy with specific price ranges. */
    entry: string;
    /** Korean prose: take-profit + stop-loss strategy. */
    exit: string;
    /** Korean prose: risk-reward ratio summary. */
    riskReward: string;
    /** Verdict used by the UI to enable / disable the entry CTA. Computed from {@link PlanState} (`planState`); the model's own value is overwritten whenever a plan state exists. */
    entryRecommendation?: EntryRecommendation;
    /** Entry price range `[low, high]` or single `[price]`. */
    entryPrices?: number[];
    /** Stop-loss price (single value). */
    stopLoss?: number;
    /** Take-profit price targets in ascending order. */
    takeProfitPrices?: number[];
    /** Domain-derived fallback levels attached when the AI's stopLoss / takeProfitPrices are invalid or missing. The original numeric AI fields above are never mutated — consumers can compare and decide which values to display. When the stop is moved (`stopBasis` present), the model's stop figure in `exit` and `riskReward` is replaced with the reconciled stop, so that prose names the stop the plan uses. Only core writes it: `postProcessAnalysisWithReconcile` drops any model-supplied value, so its presence means the domain corrected the AI's levels. */
    reconciledLevels?: ReconciledActionLevels;
    /** Where the last close sits against the plan's zone (and why a plan is `no_setup`). Computed by core after reconciliation; a model-supplied value is dropped. Absent on results stored before the field existed and when no close was available. */
    planState?: PlanState;
    /** Deterministic plan-vs-current-price arithmetic. Unlike `reconciledLevels` this is attached on every path, including the one where the AI's own levels passed validation — that path is precisely where a computed risk:reward was previously unavailable. */
    planCheck?: PlanCheck;
}

/**
 * The last bar an analysis was generated from — "as of" which data the text
 * describes. Distinct from `analyzedAt` (when the LLM call ran): an analysis
 * produced before a session's close and reused after it keeps an old `barTime`.
 */
export interface AnalysisDataAsOf {
    /** Unix timestamp (seconds since epoch) of the start of the last bar the analysis used. */
    barTime: number;
    /** Close of that bar — the "current price" the analysis text is anchored to. */
    close: number;
}

/**
 * Final analysis result returned to consumers.
 *
 * Produced by {@link enrichAnalysisWithConfidence} from a worker raw
 * response. All array fields are normalized — no `null`
 * elements, every entry conforms to its schema. Localized text fields are in
 * Korean (해요체).
 */
export interface AnalysisResponse {
    /** Korean multi-topic summary; topics separated by `\n`. */
    summary: string;
    /**
     * Overall directional bias. Computed, not the model's pick: EMA20's 20-bar move in
     * ATR(14) and the close against EMA20 (see {@link TrendBasis}); the model's value stays
     * only when that cannot be measured (too little history, no usable ATR or close, misaligned
     * series; `trendBasis` absent).
     */
    trend: Trend;
    /** What `trend` was computed from. Absent when it was not measurable and on entries cached before the field existed. */
    trendBasis?: TrendBasis;
    /**
     * The higher timeframe's computed trend and alignment the prompt stated (a weekly reading on
     * a daily chart). Code-written after the model answers, never taken from the model. Absent on
     * entries cached before the field existed, on the empty fallback, and when the higher series
     * could not be built.
     */
    higherTimeframe?: HigherTimeframeReading;
    /** The computed market backdrop the prompt stated. Absent without a `benchmark` option, on the empty fallback, and when the benchmark's bars could not be read. */
    marketBackdrop?: MarketBackdropReading;
    /**
     * The product warning to show with the analysis, set by code from the `instrument` option and
     * never by the model; `null` for a stock, a crypto asset or no `instrument`. Every result of a
     * run, a cache hit or a handoff carries it; it is optional for results stored before it existed.
     */
    instrumentNotice?: InstrumentNotice | null;
    /** Per-skill indicator guide interpretations. */
    indicatorResults: IndicatorGuideResult[];
    /** Volatility grade (how far price typically moves; see {@link RiskLevel}). */
    riskLevel: RiskLevel;
    /** Support / resistance levels with explanations. */
    keyLevels: KeyLevels;
    /** Bullish + bearish scenario price targets. */
    priceTargets: PriceTargets;
    /** Detected chart patterns with confidence-weighted output. */
    patternSummaries: PatternResult[];
    /** Strategy skill verdicts. */
    strategyResults: StrategyResult[];
    /** Detected single- and multi-bar candle patterns. */
    candlePatterns: CandlePatternSummary[];
    /** Diagonal trendlines visible on the full chart. */
    trendlines: Trendline[];
    /** Logic-drawn overlays the model referenced. Absent on pre-p19 cache entries. */
    chartOverlays?: ChartOverlay[];
    /** Long-position trading recommendation. */
    actionRecommendation?: ActionRecommendation;
    /** ISO 8601 timestamp of when this analysis was performed. */
    analyzedAt?: string;
    /** Last bar the analysis used. Absent on entries cached before the field existed, so read it as optional. */
    dataAsOf?: AnalysisDataAsOf;
}

/**
 * Analysis response after tier-based info-depth filtering: every field
 * unavailable to the caller's tier is replaced with `null` (see
 * {@link filterAnalysisResult}), so consumers can render locked paywall
 * states without receiving hidden analysis content.
 */
export interface FilteredAnalysisResponse {
    /** Korean multi-topic summary, or `null` when the summary fragment is locked. */
    summary: string | null;
    /** Overall directional bias, or `null` when the direction fragment is locked. */
    trend: Trend | null;
    /** What `trend` was computed from, or `null` when the direction fragment is locked. Absent when it was not measurable. */
    trendBasis?: TrendBasis | null;
    /** The higher-timeframe reading, or `null` when the direction fragment is locked. Absent when none was computed. */
    higherTimeframe?: HigherTimeframeReading | null;
    /** The market backdrop reading, or `null` when the direction fragment is locked. Absent when none was computed. */
    marketBackdrop?: MarketBackdropReading | null;
    /** See {@link AnalysisResponse.instrumentNotice}. Never locked: `null` means there is no warning to show. */
    instrumentNotice?: InstrumentNotice | null;
    /** Per-skill indicator guide interpretations. */
    indicatorResults: IndicatorGuideResult[] | null;
    /** Volatility grade (see {@link RiskLevel}), or `null` when locked. */
    riskLevel: RiskLevel | null;
    /** Support / resistance levels with explanations. */
    keyLevels: KeyLevels | null;
    /** Bullish + bearish scenario price targets. */
    priceTargets: PriceTargets | null;
    /** Detected chart patterns with confidence-weighted output. */
    patternSummaries: PatternResult[] | null;
    /** Strategy skill verdicts. */
    strategyResults: StrategyResult[] | null;
    /** Detected single- and multi-bar candle patterns. */
    candlePatterns: CandlePatternSummary[] | null;
    /** Diagonal trendlines visible on the full chart. */
    trendlines: Trendline[] | null;
    /** Logic-drawn overlays the model referenced. Absent on pre-p19 cache entries. */
    chartOverlays?: ChartOverlay[];
    /** Long-position trading recommendation with gated subfields. */
    actionRecommendation: FilteredActionRecommendation | null;
    /** ISO 8601 timestamp of when this analysis was performed. */
    analyzedAt?: string;
    /** Last bar the analysis used. Absent on entries cached before the field existed, so read it as optional. */
    dataAsOf?: AnalysisDataAsOf;
}

/**
 * Tier-filtered analysis payload plus fragments that should render as locked.
 * Returned by {@link filterAnalysisResult} and by cache-read paths
 * (`peekAnalysisCache`, the cache-hit branch of `runAnalysis`) that apply the same
 * tier gate.
 */
export interface FilteredAnalysisResult {
    /** Filtered analysis data safe to expose to the current tier. */
    result: AnalysisResponse | FilteredAnalysisResponse;
    /** Info-depth fragments hidden from the current tier. */
    lockedInfoDepth: readonly TierInfoDepth[];
}

/**
 * One past analysis of the same symbol + timeframe, supplied by the consumer
 * (the siglens web app or another consumer) from its own database.
 *
 * Deliberately a FLAT, language-neutral projection rather than a full
 * `AnalysisResponse`: core must not know the consumer's storage shape, and the
 * digest built from these values is rendered into prompts of every output
 * locale, so no prose field may appear here.
 */
export interface PriorAnalysis {
    /** When the analysis was produced (the original analysis time, not the row's insert time). */
    readonly generatedAt: Date;
    /** Directional bias the analysis concluded with. */
    readonly trend: Trend;
    /** Risk classification the analysis assigned. */
    readonly riskLevel: RiskLevel;
    /** Entry price range `[low, high]` or single `[price]`, when the analysis recommended one. */
    readonly entryPrices?: readonly number[];
    /** Stop-loss price the analysis set, when it recommended an entry. */
    readonly stopLoss?: number;
    /** Take-profit targets in ascending order. */
    readonly takeProfitPrices?: readonly number[];
}

/** Bars + computed indicator suite — see {@link fetchBarsWithIndicators}. */
export interface BarsData {
    /** OHLCV bars sorted oldest-first. */
    bars: Bar[];
    /** Aggregate indicator suite for the same bars. */
    indicators: IndicatorResult;
    /**
     * Longer daily history (oldest-first, ≈ `FEAR_GREED_LOOKBACK_DAYS`).
     * Present for `1Day` and `1Week` results from `fetchBarsWithIndicators`.
     * On `1Day`, `bars` is its most recent standard-window slice. On `1Week`,
     * `bars` is the **weekly** series and this is the daily source it was
     * aggregated from. Fear & Greed reads it through `fearGreedInputs`; a
     * weekly analysis also reads it for the unfinished week's session count
     * and for the risk grade (computed on the daily series). Server-side
     * data — consumers should not ship it to browsers.
     */
    fearGreedBars?: Bar[];
}

/**
 * @internal
 * Per-timeframe prompt sizing knobs (trend window, recent bars, squeeze lookback).
 */
export interface PromptConfig {
    trendSampleCount: number;
    recentBarsCount: number;
    squeezeZeroCrossLookback: number;
}

/**
 * Prompt-assembly output, split along the stable/dynamic caching boundary
 * — Design C ("skills-to-system split"):
 *
 * - `stable` — the `always_on` skill digests for this `(analysisType,
 *   catalog)` pair (technical analysis additionally leads with its fixed
 *   Analysis Intent + Guidelines blocks, see `buildAnalysisPrompt`). Never
 *   contains a symbol, job id, timestamp, or any other per-call value, but it
 *   is NOT one string per catalog: it varies with `locale` (Guidelines are
 *   localized). For one catalog and locale it is identical across symbols and
 *   tiers (the free-tier cap trims gated skills only, never `always_on` ones).
 *   Content-address it by its own hash, not by the catalog fingerprint. Non-empty for skill-bearing builders
 *   (technical, fundamental, financials, congress, news) whenever the loaded
 *   catalog has `always_on` skills for that context; `''` for builders that
 *   inject no skills at all (options, market/macro briefing, economic-event,
 *   indicator-translation — these never read the skill catalog and always
 *   return `stable: ''`).
 * - `dynamic` — everything else, in production order: the symbol/company
 *   framing, fetched market/news/financial data, gated skill digests chosen
 *   for this specific call, and the per-call request block.
 *
 * Dispatch (`application/*​/submit*.ts`) folds `stable` into the system
 * prompt rather than sending a combined user prompt: `system = origSystem +
 * stable`, `prompt = dynamic` — see `application/CLAUDE.md`'s
 * dispatch-contract note. `analysisSeed` is computed over `system + prompt`
 * so the seed still reflects the full assembled content.
 */
export interface AssembledPrompt {
    /**
     * The cacheable section folded into the system prompt — never per-call,
     * but it varies by `locale` and by the catalog's `always_on` skill set
     * (content-address it by its own hash).
     *
     * Non-empty for skill-bearing builders (technical/fundamental/financials/
     * congress/news) with the production catalog; `''` for no-skill builders
     * (options, market/macro briefing, economic-event, indicator-translation),
     * which never read the skill catalog.
     *
     * Exception: `buildAnalysisPrompt` (technical) never returns `''` — its
     * `stable` leads with the fixed Analysis Intent + Analysis Guidelines
     * blocks, then the `always_on` digests, so the fixed head precedes the
     * catalog-dependent digests. The other skill-bearing
     * builders (fundamental/financials/congress/news/marketNewsDigest) always
     * emit their skill-section wrapper header even with 0 skills.
     *
     * Folded into the system prompt by dispatch.
     */
    stable: string;
    /** Everything else, in production order: symbol/company framing, fetched data, gated skill digests, the request block. Sent as `prompt` by dispatch. */
    dynamic: string;
}

/** @internal {@link buildAnalysisPrompt}'s result: the prompt halves plus the overlay candidates (and printed pattern geometry) it offered, so the caller resolves the model's ids against the exact same list. */
export interface TechnicalAssembledPrompt extends AssembledPrompt {
    overlayCandidates: readonly OverlayCandidate[];
    /** Overlay builders that threw during this prompt build (their kinds offered nothing). */
    overlayBuildFailures: readonly OverlayKind[];
    /**
     * What the chart-pattern screener or qualifier threw during this prompt build (the stack when it was an `Error`), or `null`.
     * On a throw the prompt carries no patterns, exactly like a chart without any — this field is how the caller tells the two apart and logs it.
     */
    patternScreenFailure: string | null;
    /**
     * The names of the pattern skills this prompt lists under `### patternSummaries Writing
     * Rules` (always-on and fired, after the tier cap). The caller hands them to
     * `postProcessRawAnalysis` as `allowedPatternSkills`: a patternSummaries entry for any
     * other pattern is dropped, matching the prompt's "list only the patterns below" rule.
     * Empty when the prompt lists none (the block is then absent and the model writes `[]`).
     */
    patternSkillNames: readonly string[];
    /**
     * The chart-pattern overlap arbitration of this build: the ids drawn and
     * the patterns it dropped (with the id each lost to). For the caller to
     * log — a drawing that vanishes from a chart can be traced to this rule.
     */
    patternArbitration: {
        kept: readonly ChartPatternId[];
        dropped: readonly PatternArbitrationDrop[];
    };
    /**
     * Printed `## Chart Pattern Candidates` geometry per offered pattern overlay id — what a card resolved to that overlay carries as its `geometry`.
     * `null` for an undirected pattern (no prior trend): the block printed only its two boundaries, so a card resolved to it carries no geometry and no target.
     * In-process only: a `Map` serialises to `{}` with `JSON.stringify`, so do not put this on a cache entry or queue payload — convert to entries first.
     */
    patternGeometries: ReadonlyMap<string, PatternTargetGeometry | null>;
    /**
     * The computed trend this prompt printed in `### Trend (computed)`, or `null` when it could not be measured (the block says so).
     * Returned so the caller overwrites the model's `trend` with the value the prompt stated, from one computation.
     */
    trend: AnalysisTrendReading | null;
    /**
     * The reading this prompt printed in `### Higher Timeframe (computed)`, or `null` when no
     * higher-timeframe series was supplied (the block is then absent, unless the chart has an
     * hourly reading to carry: the daily half is then not measurable). A reading with a `null`
     * trend is the printed "Not measurable" form. Returned so the caller attaches the printed
     * values, from one computation.
     */
    higherTimeframe: HigherTimeframeReading | null;
    /** The reading this prompt printed in `### Market Backdrop (computed)`, or `null` when no benchmark series was supplied. */
    marketBackdrop: MarketBackdropReading | null;
    /**
     * The support prices this prompt printed beyond the at-price band (`### Stop & Target
     * Spacing` draws its stop candidates from the same list), nearest first, one per quoted
     * price. Handed to reconciliation as the stop-floor candidates, so a `level` stop is a
     * price the model was shown, not a recomputation.
     */
    printedSupportPrices: readonly number[];
    /**
     * The skills this prompt injects: every always-on skill plus the fired gated skills that
     * survived the tier cap (the SMC full guide is never injected, so it is absent). A cycle
     * strategy code builds a card for is among them although its digest is not rendered. The
     * caller enriches the model's output with exactly these, so a skill the cap left out of
     * the prompt never supplies a confidence weight.
     */
    injectedSkills: readonly Skill[];
    /**
     * @internal
     * The indicator cards core builds for this prompt: one per injected `indicator_guide` skill
     * that carries a `computed_card` tag (and whose source line is not `N/A`), in the prompt's
     * order (always-on name-sorted, then fired as `selectSkills` orders them). The caller
     * hands them to `postProcessRawAnalysis` as `computedIndicatorResults`; the model does not write them.
     */
    indicatorCards: readonly IndicatorGuideResult[];
    /**
     * @internal
     * The cycle cards (`ma-cycle`, `macd-cycle`) of the injected strategy skills that carry a
     * `computed_card` tag and whose stage line is not `N/A`. Their digests are not rendered and
     * they are not in the strategy list the model answers; the caller hands them to
     * `postProcessRawAnalysis` as `computedStrategyResults`.
     */
    cycleCards: readonly RawStrategyResult[];
}

/**
 * A verbatim copy of the prompt actually sent to the model for one fresh
 * generation, handed to the consumer via `SubmitAnalysisOptions.onPromptAssembled`
 * / `OverallDependencyInputs.onPromptAssembled` so it can persist the prompt
 * alongside the analysis it produced (offline evaluation, debugging).
 *
 * Only delivered on a cache miss — a cache hit has no freshly assembled
 * prompt to hand out. `system` already has `stable` folded into the base
 * system persona (Design C: `system = basePersona + stable`), so a consumer
 * that wants the exact provider-call arguments needs only `system` and
 * `dynamic`; `stable` is broken out separately because it repeats across
 * many calls — a consumer storing many of these rows should content-address
 * that half by its own hash (store it once, reference it by hash) rather than
 * copying it into every row. It is not one string per `(analysisType,
 * catalog)`: it also varies with `locale`.
 */
export interface AssembledPromptRecord {
    /** The system message actually sent, including the folded-in `stable` skill digest. */
    readonly system: string;
    /** The cacheable half folded into `system` (technical: Intent + Guidelines, then `always_on` digests) — repeats across calls; varies by locale and catalog. */
    readonly stable: string;
    /** Everything else: symbol framing, bar data, indicators, gated skills, prior analyses, output rules. */
    readonly dynamic: string;
    /** Prompt-template generation that produced this text, so stored prompts can be grouped by generation. */
    readonly promptVersion: string;
    /**
     * The indicator cards code built for this technical prompt (the `indicatorResults` of the
     * analysis, before any tier filtering); absent on every other analysis kind. For consumers
     * that check each card against the prompt text it was built from (the replay instrument).
     */
    readonly indicatorCards?: readonly IndicatorGuideResult[];
    /**
     * The MA / MACD cycle cards code built for this technical prompt, before `id` and
     * `confidenceWeight` are attached; absent on every other analysis kind.
     */
    readonly cycleCards?: readonly RawStrategyResult[];
}

/**
 * @internal
 * LLM이 반환하는 원시 분석 응답.
 *
 * 프롬프트에서는 모든 필드를 required로 요청하지만,
 * LLM 특성상 누락·null 반환뿐 아니라 잘못된 타입(예: string 필드에 객체)으로
 * 반환되는 케이스까지 관측된다. 따라서 모든 필드를 unknown으로 받아
 * {@link enrichAnalysisWithConfidence}에서 런타임 정규화한 뒤
 * {@link AnalysisResponse}로 변환한다.
 *
 * 외부 노출 금지 — 외부 LLM 응답 스키마와 직접 결합되므로 public API로 노출하지
 * 않는다. `enrichAnalysisWithConfidence`는 외부 경계에서 `unknown`을 받아 내부적으로
 * 이 타입으로 cast한다.
 */
export interface RawAnalysisResponse {
    summary?: unknown;
    trend?: unknown;
    trendBasis?: unknown;
    higherTimeframe?: unknown;
    marketBackdrop?: unknown;
    instrumentNotice?: unknown;
    indicatorResults?: unknown;
    riskLevel?: unknown;
    keyLevels?: unknown;
    priceTargets?: unknown;
    patternSummaries?: unknown;
    strategyResults?: unknown;
    candlePatterns?: unknown;
    trendlines?: unknown;
    trendlineIds?: unknown;
    chartOverlays?: unknown;
    actionRecommendation?: unknown;
    analyzedAt?: unknown;
    dataAsOf?: unknown;
}

/** @internal Raw LLM/news-card response before runtime normalization. */
export interface RawNewsCardAnalysis {
    titleKo?: unknown;
    bodyKo?: unknown;
    summaryKo?: unknown;
    sentiment?: unknown;
    category?: unknown;
    priceImpact?: unknown;
    scope?: unknown;
    topic?: unknown;
    eventKey?: unknown;
}

/** @internal Raw aggregate news response before runtime normalization. */
export interface RawNewsAnalysisResponse {
    currentDriverKo?: unknown;
    keyEventsKo?: unknown;
    upcomingEventsKo?: unknown;
    overallSentiment?: unknown;
}

/** @internal Raw fundamental category child before runtime normalization. */
export interface RawFundamentalCategoryAssessment {
    category?: unknown;
    sentiment?: unknown;
    rationaleKo?: unknown;
}

/** @internal Raw fundamental response before runtime normalization. */
export interface RawFundamentalAnalysisResponse {
    overallConclusionKo?: unknown;
    categoryAssessments?: unknown;
    riskFactorsKo?: unknown;
    overallSentiment?: unknown;
}

/** @internal Raw overall scenario child before runtime normalization. */
export interface RawOverallScenario {
    name?: unknown;
    triggerConditionKo?: unknown;
    priceRangeKo?: unknown;
}

/** @internal Raw overall response before runtime normalization. */
export interface RawOverallAnalysisResponse {
    headlineKo?: unknown;
    technicalBulletsKo?: unknown;
    fundamentalBulletsKo?: unknown;
    newsBulletsKo?: unknown;
    optionsBulletsKo?: unknown;
    financialsBulletsKo?: unknown;
    investorFlowsBulletsKo?: unknown;
    integratedConclusionKo?: unknown;
    scenarios?: unknown;
    riskFactorsKo?: unknown;
    /** Echoed straight through by {@link normalizeOverallAnalysisResponse} when a cached entry already carries it — never emitted by the LLM. */
    analyzedAt?: unknown;
}

// --- Job Result Types (submit + poll 패턴) ---

/** Outcome of the retired queued analysis poll step: still processing, finished, or errored. */
export type PollAnalysisResult =
    | { status: 'processing' }
    | {
          status: 'done';
          result: AnalysisResponse | FilteredAnalysisResponse;
          lockedInfoDepth: readonly TierInfoDepth[];
      }
    | { status: 'error'; error: string };

/** Definition of a sector-tracked stock (symbol + Korean name + parent sector). */
export interface SectorStock {
    symbol: string;
    koreanName: string;
    /** Parent sector ETF or virtual-theme symbol (`"XLK"`, `"QNTM"`, `"SPACE"`, ...). */
    sectorSymbol: string;
}

// ─── Sector Signal Discovery (Panel C) ───────────────────────────────────────

/** Signal direction (bullish / bearish). */
export type SignalDirection = 'bullish' | 'bearish';
/** Whether a signal is already confirmed or only anticipated. */
export type SignalPhase = 'confirmed' | 'expected';

/**
 * Signals detected after a confirming event has fired.
 */
export type ConfirmedSignalType =
    | 'rsi_oversold'
    | 'rsi_overbought'
    | 'golden_cross'
    | 'death_cross'
    | 'short_ma_bullish_cross'
    | 'short_ma_bearish_cross'
    | 'macd_bullish_cross'
    | 'macd_bearish_cross'
    | 'bollinger_lower_bounce'
    | 'bollinger_upper_breakout'
    | 'bollinger_percentb_oversold'
    | 'bollinger_percentb_overbought'
    | 'supertrend_bullish_flip'
    | 'parabolic_sar_flip'
    | 'ichimoku_cloud_breakout'
    | 'cci_bullish_cross'
    | 'dmi_bullish_cross'
    | 'cmf_bullish_flip'
    | 'mfi_oversold_bounce'
    | 'keltner_upper_breakout'
    | 'squeeze_momentum_bullish'
    | 'keltner_lower_breakout'
    | 'supertrend_bearish_flip'
    | 'ichimoku_cloud_breakdown'
    | 'cci_bearish_cross'
    | 'dmi_bearish_cross'
    | 'cmf_bearish_flip'
    | 'mfi_overbought_reversal'
    | 'parabolic_sar_bearish_flip'
    | 'squeeze_momentum_bearish'
    | 'new_52w_high'
    | 'new_52w_low'
    | 'gap_up'
    | 'gap_down';

/**
 * Anticipation signals — early warnings that may or may not develop.
 */
export type ExpectedSignalType =
    | 'rsi_bullish_divergence'
    | 'rsi_bearish_divergence'
    | 'macd_histogram_bullish_convergence'
    | 'macd_histogram_bearish_convergence'
    | 'bollinger_squeeze_bullish'
    | 'bollinger_squeeze_bearish'
    | 'support_proximity_bullish'
    | 'resistance_proximity_bearish';

/** Union of every detector output covered by {@link detectSignals}. */
export type SignalType = ConfirmedSignalType | ExpectedSignalType;

/** A single detected signal — direction + phase + bar timestamp. */
export interface Signal {
    /** Detector identifier (e.g. `'golden_cross'`). */
    readonly type: SignalType;
    /** Bullish or bearish bias of the signal. */
    readonly direction: SignalDirection;
    /** Whether this is a confirmed event or an early anticipation. */
    readonly phase: SignalPhase;
    /** Index of the triggering bar in `bars` (every detector returns the index, not a timestamp). */
    readonly detectedAt: number;
}

/**
 * Trend classification used by the dashboard sector grid.
 */
export type TrendState = 'uptrend' | 'downtrend' | 'sideways';

/** Per-stock signal entry shown in the dashboard sector grid. */
export interface StockSignalResult {
    /** U.S. equity ticker. */
    readonly symbol: string;
    /** Korean company name. */
    readonly koreanName: string;
    /** Parent sector ETF symbol. */
    readonly sectorSymbol: string;
    /** Latest price (live quote when available, last close otherwise). */
    readonly price: number;
    /** Day-over-day percent change. */
    readonly changePercent: number;
    /** Trend classification at the time of computation. */
    readonly trend: TrendState;
    /** Detected signals for this stock. */
    readonly signals: readonly Signal[];
}

/** Aggregated dashboard sector-signals payload. */
export interface SectorSignalsResult {
    /** ISO 8601 timestamp of when the result was computed. */
    readonly computedAt: string;
    /** One entry per stock with at least one signal. */
    readonly stocks: readonly StockSignalResult[];
}

/** Counts of bullish vs bearish signals for a single stock. */
export interface ConflictInfo {
    readonly bullishCount: number;
    readonly bearishCount: number;
}

/** A stock signal optionally annotated with conflict counts. */
export interface StockWithConflict extends StockSignalResult {
    readonly conflict?: ConflictInfo;
}

/** Resolved + mixed buckets of stocks after conflict assessment. */
export interface ConflictResolution {
    readonly resolved: readonly StockWithConflict[];
    readonly mixed: readonly StockWithConflict[];
}

/** Bar resolution accepted by the dashboard endpoints (subset of {@link Timeframe}). */
export type DashboardTimeframe = '15Min' | '1Hour' | '1Day';

// ─── Chat ─────────────────────────────────────────────────────────────────────

/** A single chat turn used in the chat prompt. */
export interface ChatMessage {
    /** Speaker — `'user'` for end users, `'model'` for AI replies. */
    role: 'user' | 'model';
    /** Message text. */
    content: string;
}

/** Internal: chat-loading UI phase. */
export type ChatLoadingPhase = 'analyzing' | 'generating';

/** Internal: persisted chat session (history + timestamp). */
export interface ChatSession {
    messages: ChatMessage[];
    savedAt: number; // Unix timestamp (ms)
}

/**
 * Chat prompt payload returned by {@link buildChatPrompt}.
 */
export interface ChatPromptPayload {
    /** System instruction grounding the AI to the analysis. */
    systemPrompt: string;
    /** Conversation history with the latest user turn appended. */
    messages: ChatMessage[];
}

// ─── Tier Gating ──────────────────────────────────────────────────────────────

/** User subscription tier used for feature gating. */
export type Tier = 'free' | 'member' | 'pro';

/**
 * How a model is paid for and who may reach it.
 *
 * Orthogonal to {@link Tier}: a tier describes the *caller*, an access class
 * describes the *model*. Resolved by `getModelAccess` in `domain/tier.ts`.
 *
 * - `'free'` — server key, reachable by anonymous callers.
 * - `'member'` — server key, requires sign-in.
 * - `'byok'` — requires sign-in plus the caller's own provider key. Pro tier
 *   is exempt from the key requirement, so this is also the set a pro
 *   licence would unlock on the server key.
 */
export type ModelAccess = 'free' | 'member' | 'byok';

/**
 * Daily usage-limited feature identifiers.
 */
export type TierLimitedFeature = 'analysisPerDay' | 'chatbotPerDay';

/**
 * Analysis detail fragments exposed per tier.
 *
 * Values use the serialized AI response field names, so multi-word fragments
 * intentionally remain snake_case.
 */
export type TierInfoDepth =
    | 'direction'
    | 'summary'
    // Visibility of the catalogue skills' detection output: chart pattern
    // summaries (patternSummaries) and strategy results (strategyResults).
    // Granted to free so a non-member sees the skills their analysis already
    // ran with (every always-on skill plus at most
    // FREE_TIER_GATED_SKILLS_PER_GROUP fired gated skills per group). Excludes
    // candlePatterns, which come from a deterministic bar-level detector (not
    // the skill catalogue) and so stay partial_detail/member-only, alongside the deeper
    // full_detail fragments (trendlines, position analysis).
    | 'skill_detection'
    | 'partial_detail'
    | 'full_detail'
    | 'entry'
    | 'stoploss'
    | 'target'
    | 'confidence';

/** AI provider that hosts a model. */
export type AIProvider = 'claude' | 'gemini' | 'chatgpt' | 'deepseek';

/**
 * Adaptive-thinking effort levels accepted by Claude models.
 *
 * Claude has no "off" effort — thinking is disabled through
 * `thinking: {type:'disabled'}` rather than an effort value. See
 * {@link ClaudeAdaptiveReasoningConfig}.
 */
export type ClaudeEffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * Reasoning effort levels accepted by ChatGPT models on the Responses API.
 *
 * Unlike Claude, GPT expresses "no reasoning" as an effort value (`'none'`),
 * so the unions intentionally differ. Not every GPT model accepts `'none'` —
 * the vendor docs say the Responses API rejects it for `gpt-6.2-astra` and
 * `gpt-6.2-sol` (per vendor docs; `'none'` was not sent), so their floor is
 * `'low'`, which the spec records via {@link ReasoningModes.hardOff}.
 * `'low'` and `'high'` were measured on `/v1/responses` on 2026-11-21 02:57 KST
 * for both models (`status: completed`, strict `json_schema` output). The
 * default effort is not stated in the docs, so effort is always sent.
 *
 * `'max'` is deliberately absent: the OpenAI API documents it, but the
 * installed SDK's `ReasoningEffort` type does not yet include it, and no spec
 * needs it. Add it here once the SDK catches up.
 */
export type ChatGptEffortLevel =
    'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/**
 * Effort level shared by Claude adaptive thinking and ChatGPT reasoning.
 *
 * @deprecated Use {@link ClaudeEffortLevel} or {@link ChatGptEffortLevel}.
 * The shared union cannot express GPT's `'none'`, and widening it would let
 * Claude specs hold a value the Anthropic API rejects.
 * Will be removed in the next major version.
 */
export type EffortLevel = 'low' | 'medium' | 'high';

/**
 * Gemini thinking levels (`thinkingConfig.thinkingLevel`).
 *
 * Generation-3 Gemini models control thinking with this string rather than a
 * numeric budget. Support is per-model and does NOT follow the version number:
 * `gemini-3.5-flash-lite` accepts `'minimal'` (measured
 * `thoughtsTokenCount === 0`), while `gemini-3.8-flash` and `gemini-4-argon`
 * reject it with a 400 and bottom out at `'low'`. Never infer support from the
 * model name — measure it.
 */
export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

/** Gemini reasoning configuration for one toggle state. */
export interface GeminiReasoningConfig {
    /** Thinking level sent as `thinkingConfig.thinkingLevel`. */
    level: GeminiThinkingLevel;
}

/**
 * Claude adaptive-thinking configuration for one toggle state.
 *
 * `{mode:'disabled'}` maps to `thinking: {type:'disabled'}`; `{mode:'adaptive'}`
 * maps to `thinking: {type:'adaptive'}` plus `output_config.effort`.
 *
 * `{mode:'between_tools'}` maps to `thinking: {type:'between_tools'}` and is
 * the lowest strength of models that reject `{type:'disabled'}` with a 400
 * pointing at it (`claude-sonnet-5-5`). Measured live 2026-10-15: the API
 * treats it as thinking disabled — a structured-output call with the schema
 * tool returned no `thinking` block; `display` alongside it is a 400 ("Extra
 * inputs are not permitted"); effort `xhigh` with it is a 400 ("not supported
 * when thinking is disabled ... use effort 'high' or below"), while no effort
 * and effort `high` both succeed. So this variant deliberately carries no
 * `effort` and the adapter sends no `output_config` for it.
 */
export type ClaudeAdaptiveReasoningConfig =
    | { mode: 'disabled' }
    | { mode: 'between_tools' }
    | { mode: 'adaptive'; effort: ClaudeEffortLevel };

/**
 * Claude extended-thinking configuration for one toggle state, used by
 * pre-4.6 models that still take a numeric `budget_tokens`.
 *
 * `0` disables thinking entirely.
 */
export interface ClaudeBudgetReasoningConfig {
    /** Maps to `thinking: {type:'enabled', budget_tokens}`; `0` means disabled. */
    budgetTokens: number;
}

/** ChatGPT reasoning configuration for one toggle state. */
export interface ChatGptReasoningConfig {
    /** Maps to `reasoning.effort` on the Responses API. */
    effort: ChatGptEffortLevel;
}

/** DeepSeek reasoning configuration for one toggle state. */
export interface DeepSeekReasoningConfig {
    /** Maps to `thinking: {type: 'enabled' | 'disabled'}`. */
    thinking: boolean;
}

/**
 * Both toggle states of a model's reasoning configuration, plus which one
 * applies when the caller expresses no preference.
 *
 * Holding both states as data (rather than translating a `reasoning` boolean
 * per provider at the call site) is deliberate. Every provider expresses
 * "off" differently — `thinkingLevel:'minimal'`, `thinking:{type:'disabled'}`,
 * `effort:'none'`, `thinking:false` — and several models cannot honour "off"
 * at all. Encoding that per model keeps the knowledge next to the model it
 * describes instead of spreading it across provider branches, which is how
 * the previous `GEMINI_MODELS_SUPPORTING_DISABLED_THINKING` set drifted out of
 * sync with reality.
 *
 * @typeParam TConfig - Provider-specific configuration shape.
 */
export interface ReasoningModes<TConfig> {
    /** Configuration applied when reasoning is off. */
    off: TConfig;
    /** Configuration applied when reasoning is on. */
    on: TConfig;
    /**
     * Which state applies when the caller passes no `reasoning` preference.
     *
     * Free- and member-tier models default to `'off'` so server-key spend
     * stays predictable; BYOK models keep their provider default (`'on'`).
     */
    default: 'off' | 'on';
    /**
     * Whether {@link ReasoningModes.off} removes reasoning entirely. Defaults
     * to `true` when omitted.
     *
     * `false` means `off` is merely the lowest strength the model accepts and
     * the model still spends thinking tokens. Consumers must not report such a
     * model as "reasoning disabled".
     */
    hardOff?: boolean;
    /**
     * Whether the reasoning toggle changes anything for this model. Defaults
     * to `true` when omitted.
     *
     * `false` means {@link ReasoningModes.off} and {@link ReasoningModes.on}
     * are identical, so consumer UIs must disable the toggle rather than let a
     * user flip a control that cannot affect the request.
     */
    toggleable?: boolean;
}

export interface BaseModelSpec {
    /**
     * Actual model identifier sent to the provider API.
     *
     * May differ from the internal `ActiveModelId` key (e.g. `deepseek-v4.1-flash`
     * maps to `deepseek-flash` on the DeepSeek API). SDK callers
     * must use this value — never the raw `ActiveModelId` key — when building
     * the provider request payload.
     */
    apiModelId: string;
    /** Provider-side max output tokens cap. */
    maxOutputTokens: number;
}

/**
 * Claude model on the pre-4.6 extended-thinking API, which takes a numeric
 * `budget_tokens` rather than adaptive thinking. No registry row uses it since
 * the last Claude 4.x haiku row was retired; the variant stays for the type contract.
 */
export interface ClaudeBudgetModelSpec extends BaseModelSpec {
    /** Provider that hosts the model (drives SDK selection). */
    provider: 'claude';
    /** Discriminant separating the two Claude thinking APIs. */
    thinkingApi: 'budget';
    /** Per-toggle-state thinking budgets. */
    reasoning: ReasoningModes<ClaudeBudgetReasoningConfig>;
    /**
     * Sampling temperature.
     *
     * @deprecated Not sent: API version 2026-10-21 (`@anthropic-ai/sdk` 1.x)
     *   rejects `temperature`, `top_p` and `top_k` with a 400 even at their
     *   defaults. Kept for type compatibility; removed in the next major.
     */
    temperature: number;
}

/**
 * Claude model on the adaptive-thinking API (4.6 generation and later).
 *
 * These models reject sampling parameters, so `temperature` is absent.
 */
export interface ClaudeAdaptiveModelSpec extends BaseModelSpec {
    /** Provider that hosts the model (drives SDK selection). */
    provider: 'claude';
    /** Discriminant separating the two Claude thinking APIs. */
    thinkingApi: 'adaptive';
    /** Per-toggle-state thinking configuration. */
    reasoning: ReasoningModes<ClaudeAdaptiveReasoningConfig>;
    /** Adaptive-thinking Claude models do not accept sampling temperature. */
    temperature?: undefined;
}

/**
 * Gemini model using `thinkingLevel` controls.
 */
export interface GeminiModelSpec extends BaseModelSpec {
    /** Provider that hosts the model (drives SDK selection). */
    provider: 'gemini';
    /** Per-toggle-state thinking levels. */
    reasoning: ReasoningModes<GeminiReasoningConfig>;
    /**
     * Gemini takes no sampling parameters. From 3.6 Flash on, custom
     * `temperature` / `top_p` / `top_k` have no effect, and Google announced
     * that upcoming models reject them with a 400.
     */
    temperature?: undefined;
}

/**
 * ChatGPT Responses API reasoning model.
 */
export interface ChatGPTModelSpec extends BaseModelSpec {
    /** Provider that hosts the model (drives SDK selection). */
    provider: 'chatgpt';
    /** Per-toggle-state reasoning efforts. */
    reasoning: ReasoningModes<ChatGptReasoningConfig>;
    /** GPT reasoning models do not accept sampling temperature. */
    temperature?: undefined;
    /**
     * Where the system prompt is sent on the Responses API. Omitted means the
     * top-level `instructions` field. `'developer_message'` sends it as the first
     * `input` item with role `developer`: from GPT-6.2 on, OpenAI appends
     * `instructions` after `input`, outside the cacheable prefix, and bills them
     * uncached on every request (per vendor docs). The system text itself is
     * identical in both placements. Measured on `/v1/responses` on 2026-11-21
     * 02:57 KST for `gpt-6.2-sol`: with the `developer` placement, three calls
     * with the same prefix reported 0, 3,669 and 3,669 cached input tokens of
     * 3,672, so the prefix is cacheable. In a single sample, a `high` call right
     * after a `low` call wrote the cache again instead of reading it, so the
     * cache entry appears to depend on the effort as well as the text. The
     * `instructions` placement was not measured.
     */
    systemPlacement?: 'instructions' | 'developer_message';
}

/**
 * DeepSeek V4.1 model, called on `/chat/completions` (no schema) or on the
 * Responses API `/responses` (when a response schema is given).
 *
 * DeepSeek V4.1 models toggle reasoning via a boolean rather than a numeric
 * budget or an effort level; {@link DeepSeekModelSpec.reasoning} holds the
 * off/on states. The resolved `thinking` flag maps to
 * `thinking: { type: 'disabled' | 'enabled' }` on `/chat/completions` and to
 * `reasoning.effort: 'none' | 'high'` on `/responses`. `temperature` is sent
 * only with thinking off, on both endpoints.
 */
export interface DeepSeekModelSpec extends BaseModelSpec {
    /** Provider that hosts the model (drives SDK selection). */
    provider: 'deepseek';
    /**
     * Per-toggle-state thinking switches. `true` maps to
     * `thinking: { type: 'enabled', reasoning_effort: 'high' }`; `false` maps
     * to `thinking: { type: 'disabled' }`.
     */
    reasoning: ReasoningModes<DeepSeekReasoningConfig>;
    /**
     * Sampling temperature. The SDK caller applies it ONLY in non-thinking mode,
     * on both `/chat/completions` and the schema path (`/responses`);
     * DeepSeek ignores temperature when reasoning is enabled, so callers must
     * gate on the resolved {@link DeepSeekReasoningConfig.thinking} value.
     * `seed` is never sent.
     */
    temperature: number;
}

/**
 * Per-model SDK call parameters.
 *
 * Single source of truth for everything an AI SDK caller (workers, server
 * actions, UI) needs to invoke the model — provider routing, output limits,
 * thinking budget, reasoning effort, and sampling parameters. New model
 * additions add a row to the spec map and downstream callers pick them up
 * automatically.
 */
export type ModelSpec =
    | ClaudeBudgetModelSpec
    | ClaudeAdaptiveModelSpec
    | GeminiModelSpec
    | ChatGPTModelSpec
    | DeepSeekModelSpec;

/** Any Claude spec, regardless of which thinking API it uses. */
export type ClaudeModelSpec = ClaudeBudgetModelSpec | ClaudeAdaptiveModelSpec;

/**
 * Narrows a `ModelSpec` to any Claude variant.
 *
 * @param spec - The model spec to narrow.
 * @returns `true` when `spec` is a {@link ClaudeModelSpec}.
 */
export function isClaudeModelSpec(spec: ModelSpec): spec is ClaudeModelSpec {
    return spec.provider === 'claude';
}

/**
 * Narrows a `ModelSpec` to `ClaudeAdaptiveModelSpec` — the 4.6-generation and
 * later models driven by `thinking: {type:'adaptive'}` plus `output_config.effort`.
 * These reject sampling parameters.
 *
 * @param spec - The model spec to narrow.
 * @returns `true` when `spec` is a `ClaudeAdaptiveModelSpec`.
 */
export function isClaudeAdaptiveModelSpec(
    spec: ModelSpec
): spec is ClaudeAdaptiveModelSpec {
    return spec.provider === 'claude' && spec.thinkingApi === 'adaptive';
}

/**
 * Narrows a `ModelSpec` to `ClaudeBudgetModelSpec` — the pre-4.6 models driven
 * by a numeric `budget_tokens`, which do accept a sampling temperature.
 *
 * @param spec - The model spec to narrow.
 * @returns `true` when `spec` is a `ClaudeBudgetModelSpec`.
 */
export function isClaudeBudgetModelSpec(
    spec: ModelSpec
): spec is ClaudeBudgetModelSpec {
    return spec.provider === 'claude' && spec.thinkingApi === 'budget';
}

/**
 * Narrows a `ModelSpec` to the variants that carry a numeric `temperature`.
 *
 * ⚠️ Carrying a temperature is not the same as applying one. DeepSeek ignores
 * `temperature` whenever reasoning is enabled, so a caller that reads
 * `spec.temperature` after this guard MUST additionally check the resolved
 * reasoning config (`spec.provider === 'deepseek'` → the active
 * {@link DeepSeekReasoningConfig.thinking}) before sending it. Claude never
 * applies one: API version 2026-10-21 rejects sampling parameters, so the
 * Claude adapter does not send {@link ClaudeBudgetModelSpec.temperature}.
 *
 * @param spec - The model spec to narrow.
 * @returns `true` when `spec` is a `ClaudeBudgetModelSpec` or
 *   `DeepSeekModelSpec`.
 */
export function isTemperatureModelSpec(
    spec: ModelSpec
): spec is ClaudeBudgetModelSpec | DeepSeekModelSpec {
    return isClaudeBudgetModelSpec(spec) || spec.provider === 'deepseek';
}

/**
 * Resolves which reasoning configuration applies for a given toggle value.
 *
 * Central helper so every caller resolves the toggle the same way: an explicit
 * `true`/`false` wins, and `undefined` falls back to the spec's own default.
 * This is what makes `reasoning === true` override the spec on every provider
 * — previously only DeepSeek did so, which meant turning the toggle on was a
 * no-op once a spec defaulted to off.
 *
 * @typeParam TModes - The spec's `ReasoningModes` type. Written over the
 *   modes object rather than the config so a union of provider spec types
 *   (e.g. both Claude variants) still resolves — inferring `TConfig` from a
 *   union argument fails.
 * @param modes - The spec's reasoning modes.
 * @param reasoning - Caller preference; `undefined` defers to `modes.default`.
 * @returns The configuration to send to the provider.
 */
export function resolveReasoningConfig<TModes extends ReasoningModes<unknown>>(
    modes: TModes,
    reasoning: boolean | undefined
): TModes['off'] | TModes['on'] {
    const enabled = reasoning ?? modes.default === 'on';
    return enabled ? modes.on : modes.off;
}

/**
 * AI model identifiers allowed by tier gating.
 */
export type TierModel =
    | 'gemini-3.5-flash-lite'
    | 'gemini-3.8-flash'
    | 'gemini-4-argon'
    | 'gemini-4-carbon'
    | 'gemini-4-neon'
    | 'gemini-4-hydrogen'
    | 'claude-haiku-5-5'
    | 'claude-sonnet-5-5'
    | 'claude-opus-5-5'
    | 'claude-fable-5-2'
    | 'gpt-6-luna'
    | 'gpt-6.2-astra'
    | 'gpt-6.2-sol'
    | 'deepseek-v4.1-flash'
    | 'deepseek-v4.1-pro';

/**
 * Active AI model identifiers — every model AI SDK callers may invoke.
 *
 * Identical to {@link TierModel}: the deprecated `claude-sonnet-4` /
 * `claude-opus-4` aliases were removed along with the models they pointed at,
 * so no identifier is gated out any more. Both names are kept because
 * consumers use them to express intent — "a tier-gated model" vs. "a model we
 * can call" — and they may diverge again if aliases return.
 *
 * Stored identifiers that are no longer in this union (older selections in
 * localStorage or analysis history) are rejected by consumer-side allowlist
 * validation and fall back to the default model.
 */
export type ActiveModelId = TierModel;

/** Public model identifier used by tier model access helpers. */
export type ModelId = TierModel;

/**
 * @internal
 * @deprecated Use {@link ModelId} instead. `ChatModel` was a subset of `ModelId` (Gemini models only).
 * Will be removed in the next major version.
 */
export type ChatModel = ModelId;

/**
 * Usage limits keyed by feature for every tier.
 */
export type TierFeatureLimits = Record<
    TierLimitedFeature,
    Record<Tier, number>
>;

/**
 * Toggle set controlling which tier gates are enforced at runtime.
 */
export interface TierFeatureFlags {
    enableTierRestrictions: boolean;
    /** Enables tier-specific timeframe access. Falls back to the legacy global flag when omitted. */
    enableTimeframeRestrictions?: boolean;
    /** Enables tier-specific report information depth. Falls back to the legacy global flag when omitted. */
    enableInfoDepthRestrictions?: boolean;
    /** Enables the daily metered full reveal ({@link TierConfig.meteredReveal}). Treated as `false` when omitted. */
    enableMeteredReveal?: boolean;
}

/**
 * Daily metered reveal policy for one tier: the first `dailySymbols` distinct
 * symbols a visitor opens in a day are shown at the `revealAs` tier's
 * information depth. Timeframe and model gates are not affected.
 *
 * The policy only says *how much* is revealed; counting which symbols a
 * visitor has already opened is the consumer's job (request identity and
 * storage are I/O concerns).
 */
export interface MeteredRevealPolicy {
    /** Distinct symbols per day that are fully revealed. `0` or less disables the policy. */
    readonly dailySymbols: number;
    /** Tier whose information depth a revealed analysis receives. */
    readonly revealAs: Tier;
}

/**
 * Centralized tier configuration consumed by domain and application gates.
 */
export interface TierConfig {
    limits: TierFeatureLimits;
    timeframes: Record<Tier, readonly Timeframe[]>;
    infoDepth: Record<Tier, readonly TierInfoDepth[]>;
    models: Record<Tier, readonly TierModel[]>;
    featureFlags: TierFeatureFlags;
    /** Per-tier daily metered reveal policy. Omitted tiers have no meter. */
    meteredReveal?: Readonly<Partial<Record<Tier, MeteredRevealPolicy>>>;
}

/** Request-scoped user tier data for server middleware and handlers. */
export interface UserTierContext {
    /** Authenticated user UUID, or null for anonymous requests. */
    userId: string | null;
    /** Resolved subscription tier for this request. */
    tier: Tier;
}

// ─── Usage Tracking ───────────────────────────────────────────────────────────

/**
 * Action type recorded in usage logs.
 *
 * Defined as a hand-written union so the core library can describe the usage
 * accounting contract without depending on any database schema definition.
 *
 * @remarks
 * If a siglens consumer adds new action types to its
 * `USAGE_ACTION_TYPE_VALUES` (or equivalent schema enum), this union must be
 * extended in a corresponding core PR so callers see the new variant in
 * `RecordUsageInput` / `CreateUsageLogInput`.
 */
export type UsageActionType = 'analysis' | 'chatbot' | 'premium_model';

/**
 * Daily usage counts grouped by action type.
 *
 * Only the action types that participate in the daily rate-limit aggregation
 * are surfaced here. `premium_model` is intentionally omitted because those
 * events are tracked separately through `UsageLogRepository` for billing
 * purposes and do not contribute to the per-IP daily quota.
 */
export interface UsageCounts {
    /** Number of analysis requests recorded for the UTC day. */
    analysis: number;
    /** Number of chatbot requests recorded for the UTC day. */
    chatbot: number;
}

/**
 * Persisted usage log record returned after insertion.
 */
export interface UsageLogRecord {
    /** Unique usage log identifier. */
    id: string;
    /** User UUID when authenticated, otherwise null. */
    userId: string | null;
    /** SHA-256 hash of IP plus UTC daily salt. */
    ipHash: string;
    /** Usage action that was recorded. */
    actionType: UsageActionType;
    /** AI model or backend path used by the request. */
    modelUsed: string;
    /** UTC date bucket used for daily resets. */
    date: string;
    /** Timestamp when the row was created. */
    createdAt: Date;
}

// ─── Backtesting ──────────────────────────────────────────────────────────────

/** Internal: how a backtest trade was entered. */
export type BacktestEntryType = 'enter_close' | 'enter_selloff' | 'wait_limit';

/** Internal: why one half (leg) of a split-exit backtest trade was closed. */
export type BacktestLegExitReason =
    | 'tp1'
    | 'tp_final'
    | 'sl1'
    | 'sl2'
    | 'breakeven'
    | 'selloff_ma5'
    | 'selloff_time'
    | 'selloff_stop'
    | 'max_hold'
    | 'open';

/** Internal: one half of a split-exit backtest trade. */
export interface BacktestTradeLeg {
    name: 'A' | 'B';
    /** Fraction of the position this leg carries (0.5 each). */
    size: number;
    exitDate: string;
    exitPrice: number;
    reason: BacktestLegExitReason;
    returnPct: number;
}

/** Internal: exit plan taken from the AI response that opened the trade. */
export interface BacktestTradePlan {
    tp1: number;
    tpFinal: number;
    sl1: number;
    sl2: number;
    source: 'ai' | 'fallback';
}

/**
 * Internal: a single simulated trade. `returnPct` is the size-weighted mean of
 * the two legs; `exitDate` is the later leg's exit.
 */
export interface BacktestTrade {
    ticker: string;
    entryType: BacktestEntryType;
    decisionDate: string;
    entryDate: string;
    entryPrice: number;
    exitDate: string;
    holdingDays: number;
    returnPct: number;
    legs: readonly [BacktestTradeLeg, BacktestTradeLeg];
    initialPlan: BacktestTradePlan;
    holdingReviews: number;
    /** AI summary from the analysis that opened the trade. */
    summary: string;
    /** Path of the opening prompt inside the published prompt archive. */
    promptFile?: string;
    /** Path of the opening response inside the published prompt archive. */
    responseFile?: string;
}

/** Internal: buy-and-hold baseline for one ticker over the run period. */
export interface BacktestTickerBaseline {
    ticker: string;
    buyHoldPct: number;
    buyHoldMaxDrawdownPct: number;
    /** Trading days in the run period (denominator for time in market). */
    tradingDays: number;
    /**
     * Return in percent of holding the ticker for the strategy's share of the
     * period (`exposure x buyHoldPct`) and cash for the rest, valued on daily
     * closes. Same basis as `BacktestBenchmarks.exposureMatchedHold`.
     */
    exposureMatchedHoldPct?: number;
    /**
     * Worst peak-to-trough fall in percent of the strategy's account for this
     * ticker with every open position valued at the day's close (the
     * `strategyMaxDrawdownPct` of a stats view values closed trades only).
     */
    markToMarketMaxDrawdownPct?: number;
}

/** Internal: provenance of a backtest run. */
export interface BacktestRunInfo {
    runId: string;
    periodStart: string;
    periodEnd: string;
    tickers: readonly string[];
    model: string;
    coreVersion: string;
    promptVersion: string;
    siglensVersion: string;
    generatedAt: string;
    resultsUrl: string;
    releaseUrl: string;
}

/** Internal: how one trend label lined up with the move that preceded it. */
export interface BacktestTrendLabelStat {
    calls: number;
    /** Mean return over the `windowDays` trading days before the call. */
    priorMeanPct: number;
    /** Share of calls whose preceding `windowDays` move was up. */
    priorUpRatePct: number;
}

/**
 * Internal: how well the analysis' `trend` described the move so far. A
 * bullish/bearish call "matches" when the preceding `windowDays` move had the
 * same sign. This measures trend recognition, not a forecast.
 */
export interface BacktestTrendRecognition {
    windowDays: number;
    /** Bullish + bearish calls (neutral states no direction). */
    directionalCalls: number;
    matchRatePct: number;
    byTrend: Readonly<Record<Trend, BacktestTrendLabelStat>>;
}

/** Internal: 5th, 50th and 95th percentile of a simulated outcome. */
export interface BacktestDistribution {
    readonly p5: number;
    readonly median: number;
    readonly p95: number;
}

/**
 * Internal: timing and exposure benchmarks of one backtest run, generated by
 * `scripts/replay/backtestBenchmarks.ts` from the stored daily bars and the run's
 * trades. Every figure covers the whole run period, every ticker and every trade
 * (never a sub-period, never a selection), is a simulated past result without fees
 * or slippage, and is a measurement with its basis, not a forecast. Returns and
 * drawdowns are percents; shares are fractions in `0..1`; drawdowns are negative.
 * Definitions are pre-registered in the generator header; changing one bumps
 * `version`. A trade's length is the bar span between its entry and exit dates (equal
 * to its `holdingDays`): a 0-day trade has 0 exposure days, a same-length drift of 0
 * and a 0-day placebo hold.
 */
export interface BacktestBenchmarks {
    readonly version: 1;
    /**
     * SHA-256 (hex) of `canonicalJson(trades)`, the exported serializer (sorted keys,
     * no whitespace), over the run's `trades` array. Pairs this benchmark with exactly
     * those trades; a different key order of the same trades gives the same hash.
     */
    readonly tradesSha256: string;
    /** SHA-256 (hex) over the run tickers' stored bars files the figures were computed from. */
    readonly barsFingerprint: string;
    /** Commit of the generator checkout (`<sha>+dirty` for an uncommitted one). */
    readonly coreSha: string;
    /** Equal-weight, no rebalancing, valued on daily closes. */
    readonly holdPortfolio: {
        readonly returnPct: number;
        readonly maxDrawdownPct: number;
    };
    /**
     * Each ticker held for its own share of the period (`exposure`) and cash for
     * the rest, equal-weight, daily valued; `exposurePct` is the mean exposure.
     */
    readonly exposureMatchedHold: {
        readonly exposurePct: number;
        readonly returnPct: number;
        readonly maxDrawdownPct: number;
    };
    /** The strategy's portfolio drawdown with open positions valued at each day's close. */
    readonly strategyMarkToMarketMaxDrawdownPct: number;
    /**
     * Trade return minus the mean return of holding the same ticker for the same
     * number of days from every day of the period. `ci95` is a week-cluster
     * bootstrap interval of `meanPct` (clusters are entry weeks).
     */
    readonly perTradeExcess: {
        readonly basis: 'same_length_drift';
        readonly n: number;
        readonly meanPct: number;
        /**
         * Mean, in percent, of the baseline each trade is measured against: the mean
         * return of holding the same ticker for the same number of days (the trade's
         * stored `holdingDays`) from every day of the period. Taken over all `n`
         * trades, each counted once. A trade whose holding length does not fit the
         * period has no baseline and the generator refuses to run, so no trade is
         * left out. `meanPct` equals the mean trade return minus this value.
         */
        readonly baselineMeanPct: number;
        readonly ci95: {
            readonly low: number;
            readonly high: number;
        };
        readonly clusters: 'week';
    };
    /**
     * The same holding lengths placed at random non-overlapping dates of each
     * ticker (the same exposure), close to close. The shares compare the draws with
     * the strategy's closed-trade return and mark-to-market drawdown.
     */
    readonly randomEntry: {
        readonly draws: number;
        readonly seed: number;
        readonly returnPct: BacktestDistribution;
        readonly maxDrawdownPct: BacktestDistribution;
        /** Share of draws whose portfolio return is above the strategy's. */
        readonly shareAboveStrategyReturn: number;
        /** Share of draws whose drawdown is shallower than the strategy's mark-to-market one. */
        readonly shareWithSmallerDrawdown: number;
    };
    /**
     * The bracket check covers only the trades whose first half ended at the first
     * target (`tp1`) or the first stop (`sl1`): `n` of them, not every trade. Every
     * share below has the races that resolved within the holding limit
     * (`BENCHMARK_CONSTANTS.holdLimitBars`, 60 bars, in the generator) as its
     * denominator; races that never touch a level are left out.
     *
     * Which figures are comparable:
     *
     * - `initialPlan.targetFirstShare` and `placebo.targetFirstShare` are the
     *   COMPARABLE pair. Both come from the same race rule (the simulator's: a gap fills
     *   at the open, a same-bar touch of both levels counts as the stop) applied to FIXED
     *   levels: the trade's initial `tp1` and `sl1` from its real entry, and the same
     *   relative distances from the close of random dates of the same ticker. The pair
     *   differs by one bar: a real limit fill tests its entry bar by range, a placebo
     *   enters at the close and starts on the next bar.
     * - `storedTargetFirstShare` is the share of the trades' stored first-half exits.
     *   It includes the AI's plan updates during holding reviews (which can move the
     *   levels), so it is NOT comparable to the placebo. Show it only on its own, never
     *   next to `placebo`.
     */
    readonly bracket: {
        /** Trades whose first half ended at `tp1` or `sl1`. */
        readonly n: number;
        /** Re-race of every bracket trade on its fixed initial levels from its real entry. */
        readonly initialPlan: {
            /** Races that resolved (the share's denominator). */
            readonly resolvedRaces: number;
            /** Share of resolved races that reached the initial target first. */
            readonly targetFirstShare: number;
        };
        /** Same-distance fixed brackets on 3 random dates of the same ticker per bracket trade. */
        readonly placebo: {
            /** Placebo races that resolved (the share's denominator), at most 3 per bracket trade. */
            readonly resolvedRaces: number;
            /** Share of resolved races that reached the target first. */
            readonly targetFirstShare: number;
        };
        /** Stored first halves that ended at `tp1`, over `n` (unresolved races do not exist here). Includes holding-review plan updates; not comparable to `placebo`. */
        readonly storedTargetFirstShare: number;
    };
}

/**
 * Internal: one backtest run — provenance, buy-and-hold baselines and the
 * trades. Strategy statistics are derived from `trades` by the consumer, so a
 * hand-written summary can never drift from the data it describes.
 */
export interface BacktestRunData {
    run: BacktestRunInfo;
    baselines: readonly BacktestTickerBaseline[];
    spy: BacktestTickerBaseline;
    trendRecognition: BacktestTrendRecognition;
    trades: readonly BacktestTrade[];
    /** Present on runs measured with `backtestBenchmarks.ts`; older data omits it. */
    benchmarks?: BacktestBenchmarks;
}

// ─── Backtesting (deprecated v7 format) ───────────────────────────────────────

/**
 * Risk classification used in backtest reports.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export type BacktestRiskLevel = 'low' | 'moderate' | 'high' | 'extreme';

/**
 * Internal: backtest signal outcome.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export type BacktestSignalResult = 'win' | 'loss';
/**
 * Internal: backtest AI outcome.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export type BacktestAiResult = 'win' | 'loss' | 'neutral';
/**
 * Internal: reason a backtest case exited the position.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export type BacktestExitReason = 'take_profit' | 'stop_loss' | 'time';

/**
 * Internal: AI-suggested price target stored in a backtest case.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export interface BacktestAiPriceTarget {
    price: number;
    basis: string;
}

/**
 * Internal: AI entry recommendation stored in a backtest case.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export type BacktestAiEntryRecommendation = 'enter' | 'wait' | 'avoid';

/**
 * Internal: AI analysis snapshot stored alongside a backtest case.
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export interface BacktestAiAnalysis {
    summary: string;
    tags: string[];
    entryRecommendation: BacktestAiEntryRecommendation;
    // 방향성 예측: bullish priceTargets[0] 만 저장 (UI는 첫 목표가만 표시)
    bullishTargets: BacktestAiPriceTarget[];
    // 실행 레벨: AI가 제시한 SL/TP (무효값은 제거 — 유효한 것만 저장)
    stopLoss?: number;
    takeProfit?: number;
    riskLevel?: BacktestRiskLevel;
}

/**
 * Internal: a single backtest case (entry/exit + outcome + AI snapshot).
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export interface BacktestCase {
    ticker: string;
    entryDate: string;
    entryPrice: number;
    exitDate: string;
    exitPrice: number;
    holdingDays: number;
    returnPct: number;
    signalType: 'buy';
    result: BacktestSignalResult;
    exitReason: BacktestExitReason;
    aiResult: BacktestAiResult;
    aiTrendHit: boolean;
    aiAnalysis: BacktestAiAnalysis;
}

/**
 * Internal: aggregate backtest meta (period, totals, rates).
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export interface BacktestMeta {
    period: string;
    totalCases: number;
    winRate: number;
    aiWinRate: number;
    aiTrendHitRate: number;
    tickerCount: number;
}

/**
 * Internal: backtest dataset (meta + cases).
 *
 * @deprecated v7 백테스트 형식. siglens `/backtesting`이 `BacktestRunData`로 옮긴 뒤 다음 major에서 제거한다.
 */
export interface BacktestData {
    meta: BacktestMeta;
    cases: BacktestCase[];
}

/** Internal: 2x2 backtest result quadrant key. */
export type QuadrantKey =
    | 'bullishConfirmed'
    | 'bullishExpected'
    | 'bearishExpected'
    | 'bearishConfirmed';

/**
 * Fire-and-forget dispatcher. On Vercel serverless, pass `waitUntil` from
 * `@vercel/functions` so the runtime keeps the promise alive past the response.
 * On long-lived runtimes (Cloud Run worker), the default is sufficient.
 */
export type WaitUntil = (promise: Promise<unknown>) => void;

// ─── LLM ──────────────────────────────────────────────────────────────────────

/** Canonical API key provider identifier. Single source of truth for key storage routing. */
export type LlmProvider = 'anthropic' | 'google' | 'openai' | 'deepseek';

// ─────────────────────────────────────────
// Fundamental analysis
// ─────────────────────────────────────────

/** Sentiment label for a single fundamental analysis category or summary. Equivalent shape to {@link Trend} and {@link NewsSentiment}; kept separate for domain clarity. */
export type FundamentalSentiment = 'bullish' | 'neutral' | 'bearish';

/** Named union for the five fundamental analysis categories. */
export type FundamentalCategory =
    'valuation' | 'profitability' | 'growth' | 'health' | 'futureDirection';

/**
 * Per-category assessment summary used by the fundamental analysis response.
 */
export interface FundamentalCategoryAssessment {
    category: FundamentalCategory;
    sentiment: FundamentalSentiment;
    /** Per-category rationale paragraph (Korean output). */
    rationaleKo: string;
}

/** LLM-generated fundamental analysis result returned to the caller. */
export interface FundamentalAnalysisResponse {
    /** Overall conclusion paragraph (Korean output). */
    overallConclusionKo: string;
    /** Per-category assessment list. */
    categoryAssessments: FundamentalCategoryAssessment[];
    /** Risk factor bullet points (Korean output). */
    riskFactorsKo: string[];
    /** Aggregate sentiment (bullish / neutral / bearish). */
    overallSentiment: FundamentalSentiment;
}

/** Company profile fields included in the fundamental snapshot. */
export interface FundamentalProfile {
    symbol: string;
    companyName: string;
    sector: string;
    industry: string;
    marketCap: number;
    ceo: string | null;
    website: string | null;
    description: string | null;
}

/**
 * @internal
 * Valuation multiples.
 */
export interface FundamentalValuation {
    per: number | null;
    psr: number | null;
    pbr: number | null;
    peg: number | null;
    evToEbitda: number | null;
    eps: number | null;
}

/**
 * @internal
 * Single peer entry for relative valuation context.
 */
export interface FundamentalPeer {
    symbol: string;
    companyName: string;
    marketCap: number;
    /** Trailing-twelve-month price/earnings ratio; null when unavailable. */
    per: number | null;
    /** Trailing-twelve-month price/sales ratio; null when unavailable. */
    psr: number | null;
}

/**
 * @internal
 * Profitability metrics.
 */
export interface FundamentalProfitability {
    roe: number | null;
    roa: number | null;
    operatingMargin: number | null;
    netMargin: number | null;
}

/**
 * @internal
 * Revenue and EPS year-over-year growth rates.
 */
export interface FundamentalGrowth {
    revenueYoy: number | null;
    epsYoy: number | null;
}

/**
 * @internal
 * Financial health and solvency metrics.
 */
export interface FundamentalHealth {
    debtRatio: number | null;
    currentRatio: number | null;
    operatingCashFlow: number | null;
    altmanZScore: number | null;
    piotroskiScore: number | null;
}

/**
 * @internal
 * Analyst grade breakdown (buy/hold/sell counts).
 */
export interface GradesConsensus {
    strongBuy: number;
    buy: number;
    hold: number;
    sell: number;
    strongSell: number;
}

/**
 * @internal
 * Analyst price target consensus range.
 */
export interface PriceTargetConsensus {
    high: number | null;
    low: number | null;
    median: number | null;
    consensus: number | null;
}

/**
 * @internal
 * Rolling average price targets over recent months and year.
 */
export interface PriceTargetSummary {
    month1Avg: number | null;
    month3Avg: number | null;
    year1Avg: number | null;
}

/**
 * @internal
 * Forward-looking metrics: earnings estimate, analyst grades, and price targets.
 */
export interface FundamentalFutureDirection {
    nextEarningsAt: string | null; // ISO date
    analystEstimateEps: number | null;
    analystEstimateRevenue: number | null;
    gradesConsensus: GradesConsensus | null;
    priceTargetConsensus: PriceTargetConsensus | null;
    priceTargetSummary: PriceTargetSummary | null;
}

/**
 * @internal
 * Single historical data point for sector performance.
 */
export interface SectorHistoricalPoint {
    date: string;
    changePct: number;
}

/**
 * @internal
 * Sector-level price direction including recent history.
 */
export interface FundamentalSectorDirection {
    todayChangePct: number | null;
    historical: SectorHistoricalPoint[];
}

/**
 * @internal
 * Normalized fundamental data fed into the analysis prompt.
 */
export interface FundamentalSnapshot {
    profile: FundamentalProfile;
    valuation: FundamentalValuation;
    peers: FundamentalPeer[];
    profitability: FundamentalProfitability;
    growth: FundamentalGrowth;
    health: FundamentalHealth;
    futureDirection: FundamentalFutureDirection;
    sectorDirection: FundamentalSectorDirection;
    /**
     * ISO currency of the filer's statements (see
     * {@link FundamentalCashFlowInput.reportedCurrency}); absent when the provider did not
     * say. Statement and per-share figures are labelled with it, listing-market figures
     * (market cap, price targets) with the listing currency.
     */
    reportedCurrency?: string;
    /**
     * Current price in the listing's quote currency, filled by the consumer
     * (siglens). Optional so existing callers keep compiling; without it,
     * every price-relative derived metric (target upside, etc.) renders
     * `N/A` rather than guessing.
     */
    currentPrice?: number | null;
}

// ─────────────────────────────────────────
// Fundamental snapshot input shapes
// ─────────────────────────────────────────

/**
 * Domain-neutral input shapes consumed by `normalizeFundamentalSnapshot`.
 *
 * These interfaces describe the _domain role_ of each input to the pure
 * normalization function — not the wire format of any concrete HTTP provider.
 * Infrastructure adapters (e.g. FMP) return objects that structurally satisfy
 * these interfaces; domain never imports from infrastructure.
 *
 * Naming convention: `Fundamental<Role>Input` — describes what the field
 * represents in the business domain, not which API it comes from.
 */

/** Valuation multiples and per-share earnings metrics (trailing-twelve-month). */
export interface FundamentalValuationMetrics {
    peRatioTTM: number | null;
    priceToSalesRatioTTM: number | null;
    pbRatioTTM: number | null;
    pegRatioTTM: number | null;
    enterpriseValueOverEBITDATTM: number | null;
    epsTTM: number | null;
}

/** Profitability and financial health ratios (trailing-twelve-month). */
export interface FundamentalRatiosInput {
    returnOnEquityTTM: number | null;
    returnOnAssetsTTM: number | null;
    operatingProfitMarginTTM: number | null;
    netProfitMarginTTM: number | null;
    debtRatioTTM: number | null;
    currentRatioTTM: number | null;
}

/** Year-over-year income statement growth rates. */
export interface FundamentalGrowthInput {
    growthRevenue: number | null;
    growthEPS: number | null;
}

/** Composite financial health scores (Altman Z-score + Piotroski F-score). */
export interface FundamentalFinancialScoresInput {
    altmanZScore: number | null;
    piotroskiScore: number | null;
}

/** Peer company entry used for the peer comparison table. */
export interface FundamentalPeerInput {
    symbol: string;
    companyName: string;
    marketCap: number;
    /** Trailing-twelve-month price/earnings ratio; omitted or null when unavailable. */
    per?: number | null;
    /** Trailing-twelve-month price/sales ratio; omitted or null when unavailable. */
    psr?: number | null;
}

/**
 * Consensus analyst estimate for the next reporting quarter.
 * `estimatedEpsAvg` and `estimatedRevenueAvg` are the mean values.
 */
export interface FundamentalAnalystEstimateInput {
    estimatedEpsAvg: number | null;
    estimatedRevenueAvg: number | null;
}

/** Buy/hold/sell grade consensus breakdown from analyst ratings. */
export interface FundamentalGradesConsensusInput {
    strongBuy: number;
    buy: number;
    hold: number;
    sell: number;
    strongSell: number;
}

/**
 * Analyst price target consensus (high / low / median / mean).
 * Maps to domain {@link PriceTargetConsensus} via `normalizeFundamentalSnapshot`.
 */
export interface FundamentalPriceTargetConsensusInput {
    targetHigh: number | null;
    targetLow: number | null;
    targetMedian: number | null;
    targetConsensus: number | null;
}

/**
 * Single average price target bucket (1-month, 3-month, or 12-month window).
 */
export interface PriceTargetAvg {
    avgPriceTarget: number | null;
}

/**
 * Rolling average price targets grouped by lookback window.
 * `lastMonth` → 1-month avg, `lastQuarter` → 3-month avg, `lastYear` → 12-month avg.
 * Maps to domain {@link PriceTargetSummary} via `normalizeFundamentalSnapshot`.
 */
export interface FundamentalPriceTargetSummaryInput {
    lastMonth: PriceTargetAvg;
    lastQuarter: PriceTargetAvg;
    lastYear: PriceTargetAvg;
}

/** Sector performance snapshot entry for a single trading date. */
export interface FundamentalSectorPerformanceInput {
    sector: string;
    changesPercentage: number;
}

/** Historical daily sector performance entry (one row per date per sector). */
export interface FundamentalSectorHistoricalInput {
    date: string;
    sector: string;
    changesPercentage: number;
}

/** Cash flow statement input (subset — operating cash flow only). */
export interface FundamentalCashFlowInput {
    operatingCashFlow: number | null;
    /**
     * ISO currency the filer reports its statements in (FMP `reportedCurrency`), when the
     * provider exposes it. For an ADR this differs from the listing currency — TSM files in
     * TWD — so it labels statement and per-share figures in the prompt. Omit when unknown.
     */
    reportedCurrency?: string | null;
}

/**
 * @internal
 * Input bundle for {@link normalizeFundamentalSnapshot}. Each field corresponds to a single FMP-style fetch result, normalized to domain shapes.
 */
export interface NormalizeFundamentalSnapshotInput {
    profile: FundamentalProfile;
    keyMetricsTtm: FundamentalValuationMetrics | null;
    ratiosTtm: FundamentalRatiosInput | null;
    cashFlow: FundamentalCashFlowInput | null;
    incomeGrowth: FundamentalGrowthInput | null;
    financialScores: FundamentalFinancialScoresInput | null;
    peers: FundamentalPeerInput[];
    analystEstimate: FundamentalAnalystEstimateInput | null;
    gradesConsensus: FundamentalGradesConsensusInput | null;
    priceTargetConsensus: FundamentalPriceTargetConsensusInput | null;
    priceTargetSummary: FundamentalPriceTargetSummaryInput | null;
    nextEarningsAt: string | null;
    sectorTodayChangePct: number | null;
    sectorHistorical: SectorHistoricalPoint[];
}

// ─────────────────────────────────────────
// News analysis
// ─────────────────────────────────────────

/** Sentiment label for an individual news article or aggregate news flow. Equivalent shape to {@link Trend} and {@link FundamentalSentiment}; kept separate for domain clarity. */
export type NewsSentiment = 'bullish' | 'neutral' | 'bearish';

/** Dominant theme of a news article. Used for filtering and prompt context grouping (e.g. earnings results vs M&A vs regulatory action). */
export type NewsCategory =
    | 'earnings'
    | 'm_and_a'
    | 'guidance'
    | 'regulation'
    | 'macro'
    | 'product'
    | 'other';

/**
 * Source feed a market-news article belongs to. Distinct from {@link NewsCategory}
 * (the LLM content-classification): this is the news hub page bucket derived
 * from the FMP feed the article came from, not from its content.
 */
export type NewsFeedCategory =
    'general' | 'stock' | 'crypto' | 'forex' | 'articles';

/**
 * Language the article body is written in.
 *
 * Drives whether the news-card prompt asks for a Korean translation. Feeds that
 * already deliver Korean text (e.g. domestic KRX coverage) must not be
 * re-translated — see {@link NewsItem.sourceLanguage}.
 */
export type NewsSourceLanguage = 'en' | 'ko';

/** Raw news article fetched from the data provider before translation or analysis. */
export interface NewsItem {
    id: string;
    symbol: string;
    source: string;
    url: string;
    publishedAt: string; // ISO
    /**
     * Article title in its original language.
     *
     * The `En` suffix is historical — the field held English text back when every
     * feed was English. It now carries whatever language {@link NewsItem.sourceLanguage}
     * declares. Renaming it would ripple through the consumer's DB schema, so the
     * name stays and this note carries the meaning.
     */
    titleEn: string;
    /** Article body in its original language; `null` when the feed provides none. */
    bodyEn: string | null;
    /**
     * `true` when {@link NewsItem.bodyEn} is a cut-off excerpt rather than the full article.
     *
     * News feeds routinely deliver a lead fragment instead of the whole piece — measured
     * 2026-08-17: FMP `news/stock` returned 207–351 characters with 8 of 10 ending
     * mid-sentence (`"…during the quarter. Apple makes"`), and Naver's `description`
     * is a fixed ~120-character slice that always ends in an ellipsis.
     *
     * Without this flag the model reads a fragment as a complete article. That matters
     * because the prompt asks it to preserve reported figures, growth rates, and
     * guidance — information the cut removed. Being told to surface facts that are not
     * there is exactly the setup that invites invention. Flagging the truncation lets
     * the prompt ask for restraint instead. For a Korean article
     * ({@link NewsItem.sourceLanguage} `'ko'`) the news-card prompt also leaves out the
     * sentences the cut broke off, because their verb, and so their meaning, is gone.
     *
     * Omitted means "not known to be truncated", which preserves the behaviour of every
     * feed that predates this field.
     */
    bodyTruncated?: boolean;
    /**
     * Original language of the article. Defaults to `'en'` when omitted, which
     * preserves the behaviour of every feed that existed before this field.
     *
     * Set `'ko'` for domestic Korean feeds. For Korean output the news card then
     * skips the translation step and code reuses the original text verbatim — asking a model to
     * "translate Korean to Korean" wastes tokens and, worse, invites it to
     * silently rewrite headlines that were already correct.
     */
    sourceLanguage?: NewsSourceLanguage;
}

/**
 * Estimated magnitude of price impact for the named symbol.
 *
 * - `high`       — likely to move price by a material amount (earnings miss/beat, regulatory action, M&A announcement)
 * - `medium`     — noticeable but contained impact (guidance update, analyst upgrade/downgrade)
 * - `low`        — minor relevance, unlikely to drive meaningful movement
 * - `negligible` — background noise; no actionable price implication
 */
export type NewsImpact = 'high' | 'medium' | 'low' | 'negligible';

/**
 * One market-moving news event, projected for prompt injection.
 *
 * Deliberately a FLAT projection rather than a full {@link NewsItem}: core must
 * not know the consumer's storage shape. The model is told *that* an event
 * happened, how it was classified and, when the consumer supplies it, its
 * one-line headline — never the body. Reading the article is the news and
 * overall axes' job; this axis only needs the fact to explain a bar move.
 */
export interface MarketEvent {
    /** When the article was published. */
    readonly publishedAt: Date;
    /** Event classification (earnings, regulation, …). */
    readonly category: NewsCategory;
    /** Directional read the news analysis assigned. */
    readonly sentiment: NewsSentiment;
    /** Expected price impact the news analysis assigned. */
    readonly impact: NewsImpact;
    /**
     * One line that says what happened: the article's original title, in any language. Printed
     * in quotes as data, on one line and cut to 140 characters. Not part of the cache key.
     */
    readonly headline?: string;
}

/** Input of `pullbackEventCaveat`. */
export interface PullbackEventCaveatInput {
    /** Market events for this symbol, any order. */
    events: readonly MarketEvent[];
    /** `YYYY-MM-DD` report dates of this company, past and upcoming. */
    earningsDates?: readonly string[];
    /** Daily bars, oldest first. */
    bars: readonly Bar[];
    /**
     * The listing's session schedule and the current instant. With it the caveat covers what the
     * analysis prompt's own check covers: news from the close before the third-last bar up to
     * `now`, after the last bar included. Without it: the third-last bar's stamp to a day past
     * the last one.
     */
    marketClock?: MarketReferenceClock;
}

/** @internal Input of `computeRiskLevel`: market data only, never model output. */
export interface RiskLevelInputs {
    /** OHLCV history, oldest first. The last bar is the one being assessed. */
    bars: readonly Bar[];
    timeframe: Timeframe;
    /** Market events for this symbol, any order. */
    events?: readonly MarketEvent[];
    /** `YYYY-MM-DD` report dates of this company, past and upcoming. */
    earningsDates?: readonly string[];
}

/** Per-card translation and sentiment result produced by the news-card model. */
export interface NewsCardAnalysis {
    titleKo: string;
    bodyKo: string | null;
    summaryKo: string; // single-line summary
    sentiment: NewsSentiment;
    category: NewsCategory;
    /** Estimated magnitude of price impact for the named symbol. */
    priceImpact: NewsImpact;
    /**
     * How far the story reaches: the whole market or economy, one sector, or a
     * single company or product. Always set by `normalizeNewsCardAnalysis`
     * (`single` when the model gave none); absent on cards stored before it existed.
     */
    scope?: NewsCardScope;
    /**
     * The market-wide theme of the story, or `other`. Always set by
     * `normalizeNewsCardAnalysis`; absent on cards stored before it existed.
     */
    topic?: NewsCardTopic;
    /**
     * Kebab-case English name of the event (not of the article), shared by every
     * article about it, in the form `<region>-<event-type>[-<qualifier>]-<YYYY-MM>`
     * (e.g. `us-cpi-2026-11`, `crypto-selloff-2026-12`). Only for `scope: 'market'`;
     * `null` otherwise or when the model's key is not in that form (a year-only `-YYYY` tail is accepted for `shutdown`, `war` and `sanctions` events: `us-government-shutdown-2026`). Absent on older cards.
     */
    eventKey?: string | null;
}

/** How far a news card's story reaches. */
export type NewsCardScope = 'market' | 'sector' | 'single';

/**
 * Theme of a news card: the nine market-wide categories a major market issue
 * can fall in (`crypto` is a move of the whole crypto market), or `other` for
 * everything else.
 */
export type NewsCardTopic =
    | 'monetary_policy'
    | 'macro_surprise'
    | 'fiscal'
    | 'trade_sanctions'
    | 'war_conflict'
    | 'financial_system'
    | 'market_structure'
    | 'megacap'
    | 'crypto'
    | 'other';

/**
 * News item paired with its LLM-analyzed card metadata (translation, sentiment, summary).
 * Used as input to {@link buildNewsAnalysisPrompt} and downstream consumers that need
 * pre-analyzed news flow.
 */
export type EnrichedNewsItem = NewsItem & { card: NewsCardAnalysis };

/**
 * An article of the news analysis prompt. Without `card` it is one no model has labelled
 * yet: the prompt prints its original title and text and leaves the judgment to the model
 * that writes the analysis.
 */
export type NewsPromptItem = NewsItem & { card?: NewsCardAnalysis };

/** LLM-generated aggregate news analysis result returned to the caller. */
export interface NewsAnalysisResponse {
    /** Opening paragraph explaining the news driver behind the current price action (Korean output). */
    currentDriverKo: string;
    /** Key event bullet points, 3–5 items (Korean output). */
    keyEventsKo: string[];
    /** Upcoming events to watch, as bullet points (Korean output). */
    upcomingEventsKo: string[];
    overallSentiment: NewsSentiment;
}

/** Scheduled or reported earnings event with actual vs. estimated figures. */
export interface EarningsCalendarItem {
    symbol: string;
    earningsDate: string; // ISO date
    epsActual: number | null;
    epsEstimated: number | null;
    revenueActual: number | null;
    revenueEstimated: number | null;
    lastUpdated: string; // ISO date
    /**
     * `false` when the provider marks `earningsDate` as its own estimate (not
     * yet announced by the company, e.g. yahoo `isEarningsDateEstimate`).
     * Omitted when unknown or confirmed. The news prompt labels a `false` row
     * so the model calls it an expected date instead of stating it as fact.
     */
    dateConfirmed?: boolean;
}

/** Raw earnings report payload as returned by the data provider. */
export interface EarningsReport {
    symbol: string;
    earningsDate: string;
}

/** Named union for the action type on an analyst grade change event. */
export type GradesAction =
    'upgrade' | 'downgrade' | 'maintained' | 'initiated' | 'other';

/** Single analyst grade change event for a symbol. */
export interface GradesEvent {
    symbol: string;
    date: string;
    gradingCompany: string;
    previousGrade: string | null;
    newGrade: string;
    action: GradesAction;
}

// ─────────────────────────────────────────
// Overall analysis
// ─────────────────────────────────────────

/** Scenario name for the three-axis overall analysis. Equivalent shape to {@link FundamentalSentiment} and {@link NewsSentiment}; kept separate for domain clarity (scenario direction vs. sentiment label). */
export type OverallScenarioName = 'bullish' | 'neutral' | 'bearish';

/** Single bullish/neutral/bearish scenario with trigger condition and price range. */
export interface OverallScenario {
    name: OverallScenarioName;
    triggerConditionKo: string;
    priceRangeKo: string;
}

/** LLM-generated 4-axis (technical + fundamental + news + options) overall analysis result. */
export interface OverallAnalysisResponse {
    /** One-line definition followed by a current-state paragraph (Korean output). */
    headlineKo: string;
    /** Technical analysis summary bullet points (Korean output). */
    technicalBulletsKo: string[];
    /** Fundamental analysis summary bullet points (Korean output). */
    fundamentalBulletsKo: string[];
    /** News analysis summary bullet points (Korean output). */
    newsBulletsKo: string[];
    /** Options analysis summary bullet points (Korean output). */
    optionsBulletsKo: string[];
    /** Financials scorecard summary bullet points (Korean output). Empty array when no financials data was injected. */
    financialsBulletsKo: string[];
    /**
     * Investor flows (수급: institutional / insider / short) summary bullets (Korean
     * output). Present only when the caller injected an investor flows (수급) scorecard (or
     * `null` for "no data"); omitted otherwise, so entries cached before this
     * field existed stay valid.
     */
    investorFlowsBulletsKo?: string[];
    /**
     * 4-axis synthesis conclusion. Entries from template `p14` on hold three paragraphs split by
     * a blank line: the verdict, where the axes agree or conflict, and what would change it.
     * Older entries hold one or two, and a model can still miss the shape, so split defensively.
     */
    integratedConclusionKo: string;
    /** Scenario analysis (bullish / neutral / bearish). */
    scenarios: OverallScenario[];
    /** Risk factor bullet points (Korean output). */
    riskFactorsKo: string[];
    /** OI snapshot staleness marker echoed from caller input. */
    optionsOiStale?: boolean;
    /**
     * ISO datetime this result was produced, set where the result is
     * produced/cached (`runOverallAnalysis`). Optional so existing cache
     * entries written before this field existed stay valid — consumers that
     * read `analyzedAt` from an old entry get `undefined`, not a wrong time.
     */
    analyzedAt?: string;
}

/**
 * Discriminates which analysis produced a dispatched worker job. Sent on the
 * `/analyze` dispatch body so the worker can apply per-analysis behavior
 * (system prompt, response schema, seed, thinking). Optional on the wire for
 * backward compatibility with older workers. The `/briefing` endpoint is not
 * yet part of this contract; its variant is added when that endpoint adopts it.
 */
export type AnalysisType =
    | 'technical'
    | 'overall'
    | 'news'
    | 'newsCard'
    | 'fundamental'
    | 'options'
    | 'financials'
    | 'congress';

/**
 * @internal
 * Minimal JSON-Schema object shape for dispatched structured-output schemas.
 *
 * Authored to be accepted directly by OpenAI strict `json_schema` mode: every
 * key of `properties` must also appear in `required`, and `additionalProperties`
 * must be `false`. The worker translates this canonical form into the
 * provider-specific shape (Gemini `responseSchema`, OpenAI `json_schema`).
 */
export type ResponseJsonSchema = {
    type: 'object';
    properties: Record<string, unknown>;
    required: readonly string[];
    additionalProperties: false;
};

/**
 * Tagged union representing the analysis result currently in view by the chatbot.
 * Injected as context into the chat system prompt so the assistant can reference
 * live numbers from the user's current page.
 *
 * Asset-class framing is controlled by the independent `assetClass` parameter on
 * `buildChatPrompt` — it is NOT carried per-variant here. The two concerns are
 * decoupled: a caller can provide a context without specifying `assetClass` and
 * vice versa.
 */
export type CurrentAnalysisContext =
    | {
          kind: 'technical';
          payload: AnalysisResponse;
      }
    | {
          kind: 'fundamental';
          payload: FundamentalAnalysisResponse;
      }
    | {
          kind: 'news';
          payload: NewsAnalysisResponse;
      }
    | {
          kind: 'overall';
          payload: OverallAnalysisResponse;
      }
    | {
          kind: 'options';
          payload: OptionsAnalysisResponse;
      }
    | {
          kind: 'financials';
          payload: FinancialsAnalysisResponse;
      }
    | {
          kind: 'congress';
          payload: CongressTrendResponse;
      };

// --- Options Analysis Types ---
// 15+ options domain types live in ./options/types and are re-exported here
// so consumers can keep using the canonical `@/domain/types` import path.
// Defining them inline would push this barrel well past 2,200 lines; the
// subdirectory split keeps the options feature cohesive without changing the
// import contract for callers.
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
} from './options/types';

/**
 * @internal
 * Aggregate of directional forward returns over a set of bar indices.
 * `meanReturn` is a fraction (0.012 = +1.2%); `hitRate` is the fraction of
 * samples whose directional return was positive (moved as the signal predicts).
 */
export interface ForwardReturnStats {
    count: number;
    hitRate: number;
    meanReturn: number;
}

/**
 * @internal
 * Forward-edge of a signal's trigger set vs the unconditional baseline.
 * `excess*` fields are signal − baseline; `tStat` tests whether the signal's
 * mean directional return exceeds the baseline mean (one-sample t over the
 * signal's returns). Positive excess + |tStat| ≥ 2 ⇒ provisional "signal".
 */
export interface ForwardEdgeResult {
    horizon: number;
    direction: ForwardDirection;
    triggerCount: number;
    signal: ForwardReturnStats;
    baseline: ForwardReturnStats;
    excessHitRate: number;
    excessMeanReturn: number;
    tStat: number;
}

/**
 * @internal
 * Implementation-correctness check for an indicator series: finite non-null
 * values, values within optional [min,max], and a leading-null warmup count.
 */
export interface SanityResult {
    pass: boolean;
    issues: string[];
}

/**
 * @internal
 * Options for {@link checkSanity}: optional `[min,max]` value bounds, an
 * expected leading-null warmup count, and a `label` used in issue messages.
 */
export interface SanityOptions {
    min?: number;
    max?: number;
    /** Expected number of leading `null` warmup entries. */
    expectedWarmup?: number;
    label?: string;
}

/**
 * @internal
 * Direction a forward-edge signal predicts: `'up'` (price expected to rise) or
 * `'down'` (price expected to fall). Used across the validation harness in
 * place of an inline `'up' | 'down'` union. Distinct from {@link SignalDirection}
 * (`'bullish' | 'bearish'`), which labels a detected signal's bias.
 */
export type ForwardDirection = 'up' | 'down';

// ─── Financials (재무제표) domain ───────────────────────────────

/** Reporting cadence of a financial statement series: full-year or quarterly. */
export type StatementPeriod = 'annual' | 'quarter';
/** Directional verdict assigned by the financials AI analyst to an axis or the whole company. */
export type FinancialsSentiment = 'bullish' | 'neutral' | 'bearish';
/** The four deterministic scorecard axes: growth, quality, solvency, cash. */
export type FinancialsAxis = 'growth' | 'quality' | 'solvency' | 'cash';
/** Letter grade derived from a 0–100 score (A ≥ 80 … F < 35). */
export type FinancialsGrade = 'A' | 'B' | 'C' | 'D' | 'F';

/** A single income statement row (domain-neutral core fields shared by analysis and display). */
export interface IncomeStatementRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** Statement date in ISO `YYYY-MM-DD` form. */
    date: string;
    /**
     * ISO currency the statement is reported in (FMP `reportedCurrency`), when known. An
     * ADR's statements are not in its listing currency (TSM reports TWD), so the prompt
     * labels amounts with this and leaves them unlabelled when it is absent.
     */
    reportedCurrency?: string | null;
    /** Total revenue for the period; `null` when unavailable. */
    revenue: number | null;
    /** Gross profit (revenue − COGS); `null` when unavailable. */
    grossProfit: number | null;
    /** Operating income (EBIT); `null` when unavailable. */
    operatingIncome: number | null;
    /** Net income (bottom-line earnings); `null` when unavailable. */
    netIncome: number | null;
    /** Earnings before interest, taxes, depreciation, and amortization; `null` when unavailable. */
    ebitda: number | null;
    /** Basic earnings per share; `null` when unavailable. */
    eps: number | null;
    /** Diluted earnings per share; `null` when unavailable. */
    epsDiluted: number | null;
    /** Gross margin as a percent (e.g. `45` for 45%); `null` when unavailable. */
    grossMargin: number | null;
    /** Operating margin as a percent; `null` when unavailable. */
    operatingMargin: number | null;
    /** Net margin as a percent; `null` when unavailable. */
    netMargin: number | null;
}

/** A single balance sheet row. */
export interface BalanceSheetRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** Statement date in ISO `YYYY-MM-DD` form. */
    date: string;
    /** ISO reporting currency, when known — see {@link IncomeStatementRow.reportedCurrency}. */
    reportedCurrency?: string | null;
    /** Total assets; `null` when unavailable. */
    totalAssets: number | null;
    /** Total current assets; `null` when unavailable. */
    totalCurrentAssets: number | null;
    /** Total liabilities; `null` when unavailable. */
    totalLiabilities: number | null;
    /** Total current liabilities; `null` when unavailable. */
    totalCurrentLiabilities: number | null;
    /** Cash plus short-term investments; `null` when unavailable. */
    cashAndShortTermInvestments: number | null;
    /** Total debt (short + long term); `null` when unavailable. */
    totalDebt: number | null;
    /**
     * Net debt as the provider reports it (total debt − cash); negative means net cash; `null` when
     * unavailable. Providers differ on whether short-term investments count as cash, so read a row
     * through `readNetDebt` instead of testing this field.
     */
    netDebt: number | null;
    /** Total stockholders' equity; `null` when unavailable. */
    totalStockholdersEquity: number | null;
    /** Current ratio (current assets / current liabilities); `null` when unavailable. */
    currentRatio: number | null;
}

/**
 * A single cash flow statement row.
 *
 * `fcfMargin` requires `income.revenue`, so it is populated during snapshot
 * normalization rather than by the raw provider adapter.
 */
export interface CashFlowRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** Statement date in ISO `YYYY-MM-DD` form. */
    date: string;
    /** ISO reporting currency, when known — see {@link IncomeStatementRow.reportedCurrency}. */
    reportedCurrency?: string | null;
    /** Cash generated by operations; `null` when unavailable. */
    operatingCashFlow: number | null;
    /** Capital expenditure (typically negative); `null` when unavailable. */
    capitalExpenditure: number | null;
    /** Free cash flow (operating cash flow − capex); `null` when unavailable. */
    freeCashFlow: number | null;
    /** Dividends paid (typically negative); `null` when unavailable. */
    dividendsPaid: number | null;
    /** Free cash flow margin as a percent (FCF / revenue × 100); populated during snapshot normalization; `null` when unavailable. */
    fcfMargin: number | null;
}

/** A single income-growth row: year-over-year growth rates as fractions (0.2 = +20%). */
export interface IncomeGrowthRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** YoY revenue growth as a fraction; `null` when unavailable. */
    growthRevenue: number | null;
    /** YoY net income growth as a fraction; `null` when unavailable. */
    growthNetIncome: number | null;
    /** YoY EPS growth as a fraction; `null` when unavailable. */
    growthEPS: number | null;
    /** YoY operating income growth as a fraction; `null` when unavailable. */
    growthOperatingIncome: number | null;
}

/** A single financial-growth row: YoY and multi-year growth rates as fractions (0.2 = +20%). */
export interface FinancialGrowthRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** YoY revenue growth as a fraction; `null` when unavailable. */
    revenueGrowth: number | null;
    /** YoY net income growth as a fraction; `null` when unavailable. */
    netIncomeGrowth: number | null;
    /** YoY EPS growth as a fraction; `null` when unavailable. */
    epsGrowth: number | null;
    /** YoY free cash flow growth as a fraction; `null` when unavailable. */
    freeCashFlowGrowth: number | null;
    /** YoY operating cash flow growth as a fraction; `null` when unavailable. */
    operatingCashFlowGrowth: number | null;
    /** YoY total asset growth as a fraction; `null` when unavailable. */
    assetGrowth: number | null;
    /** YoY total debt growth as a fraction; `null` when unavailable. */
    debtGrowth: number | null;
    /** 3-year revenue-per-share growth as a fraction; `null` when unavailable. */
    threeYRevenueGrowthPerShare: number | null;
    /** 5-year revenue-per-share growth as a fraction; `null` when unavailable. */
    fiveYRevenueGrowthPerShare: number | null;
    /** 10-year revenue-per-share growth as a fraction; `null` when unavailable. */
    tenYRevenueGrowthPerShare: number | null;
}

/** A single cash-flow-growth row: YoY growth rates as fractions (0.2 = +20%). */
export interface CashFlowGrowthRow {
    /** Fiscal year label (e.g. `"2024"`). */
    fiscalYear: string;
    /** Reporting period label (e.g. `"FY"`, `"Q3"`). */
    period: string;
    /** YoY operating cash flow growth as a fraction; `null` when unavailable. */
    growthOperatingCashFlow: number | null;
    /** YoY free cash flow growth as a fraction; `null` when unavailable. */
    growthFreeCashFlow: number | null;
    /** YoY capital expenditure growth as a fraction; `null` when unavailable. */
    growthCapitalExpenditure: number | null;
}

/**
 * Input to `computeFinancialsScorecard`.
 *
 * Each series is sorted newest→oldest (index 0 = latest fiscal period).
 */
export interface FinancialsSnapshot {
    /** Income statement rows, newest→oldest. */
    income: IncomeStatementRow[];
    /** Balance sheet rows, newest→oldest. */
    balance: BalanceSheetRow[];
    /** Cash flow statement rows, newest→oldest. */
    cashFlow: CashFlowRow[];
    /** Income-growth rows, newest→oldest. */
    incomeGrowth: IncomeGrowthRow[];
    /** Financial-growth rows, newest→oldest. */
    financialGrowth: FinancialGrowthRow[];
    /** Cash-flow-growth rows, newest→oldest. */
    cashFlowGrowth: CashFlowGrowthRow[];
}

/**
 * All signal type strings emitted by `computeFinancialsScorecard`.
 *
 * Each literal corresponds to a qualitative finding on one of the four
 * scorecard axes (growth / quality / solvency / cash). The union is kept
 * hand-written (not auto-derived) so consumers get discriminated-union
 * narrowing at the type level without depending on implementation internals.
 */
export type FinancialSignalType =
    // Growth axis
    | 'revenue_accel'
    | 'operating_leverage'
    | 'growth_decline'
    | 'operating_income_growth'
    // Quality axis (the first two are read only when net income is positive)
    | 'earnings_quality_good'
    | 'accrual_warning'
    | 'margin_expansion'
    | 'margin_contraction'
    // Solvency axis
    | 'net_cash'
    | 'debt_rising'
    // Cash axis
    | 'fcf_solid'
    | 'fcf_negative'
    | 'capex_heavy'
    | 'fcf_growth';

/** Whether a {@link FinancialSignal} reads as favorable, unfavorable, or informational. */
export type FinancialSignalDirection = 'positive' | 'negative' | 'neutral';

/** Unit a {@link ScoreMetric} value is expressed in: percent, raw ratio, USD amount, or 0–100 score. */
export type ScoreMetricUnit = 'pct' | 'ratio' | 'usd' | 'score';

/** A qualitative finding emitted by `computeFinancialsScorecard` for one axis. */
export interface FinancialSignal {
    /** Stable signal identifier (one of the {@link FinancialSignalType} literals). */
    type: FinancialSignalType;
    /** Whether the finding is favorable, unfavorable, or informational. */
    direction: FinancialSignalDirection;
    /** Korean display label for the signal. */
    labelKo: string;
}

/**
 * Stable identifier of a scorecard metric. Consumers key their own display labels (any locale) on this
 * instead of the Korean `labelKo`. `fcfGrowth` appears on both the growth and the cash axis.
 */
export type ScoreMetricId =
    | 'revenueGrowth'
    | 'netIncomeGrowth'
    | 'epsGrowth'
    | 'fcfGrowth'
    | 'operatingIncomeGrowth'
    | 'netMargin'
    | 'operatingMargin'
    /** Operating cash flow ÷ net income; `null` unless net income is positive. */
    | 'accrualRatio'
    | 'currentRatio'
    | 'debtRatio'
    /** The value of `readNetDebt` for the latest balance row; negative means net cash. */
    | 'netDebt'
    | 'fcfMargin'
    | 'fcfConversion'
    | 'capexIntensity'
    | 'operatingCashFlowGrowth';

/** A single labelled metric shown alongside an axis score. */
export interface ScoreMetric {
    /** Stable metric identifier (locale-independent). */
    id: ScoreMetricId;
    /** Korean display label for the metric. */
    labelKo: string;
    /** Metric value in the declared `unit`; `null` when not computable. */
    value: number | null;
    /** Unit the value is expressed in (percent, ratio, USD, or score). */
    unit: ScoreMetricUnit;
}

/** Score, grade, signals, and metrics for one of the four scorecard axes. */
export interface AxisScore {
    /** Axis score from 0 (worst) to 100 (best). */
    score: number;
    /** Letter grade derived from `score`. */
    grade: FinancialsGrade;
    /** Qualitative findings for this axis. */
    signals: FinancialSignal[];
    /** Labelled metrics backing this axis's score. */
    metrics: ScoreMetric[];
    /**
     * Present (`true`) only when no metric that sets the base score was
     * available. `score` 0 and `grade` 'F' are then placeholders that must not
     * be shown or averaged.
     */
    insufficientData?: true;
}

/** Composite roll-up across all four axes plus a Korean summary. */
export interface FinancialsCompositeScore {
    /** Composite score (mean of the scored axes), 0–100. */
    score: number;
    /** Letter grade derived from the composite `score`. */
    grade: FinancialsGrade;
    /** Korean one-line summary naming the strongest and weakest axis. */
    summaryKo: string;
    /**
     * Axis named as strongest in `summaryKo` (highest score; stable axis order breaks ties).
     * With no scored axis it names one with `insufficientData`: check that before printing
     * a verdict or a grade.
     */
    strongestAxis: FinancialsAxis;
    /**
     * Axis named as weakest in `summaryKo`; never equal to `strongestAxis`. With fewer than
     * two scored axes it names one with `insufficientData`: check that before printing a
     * verdict or a grade.
     */
    weakestAxis: FinancialsAxis;
    /**
     * Present (`true`) only when no axis had data. `score` 0 and `grade` 'F'
     * are then placeholders that must not be shown or averaged.
     */
    insufficientData?: true;
}

/** The deterministic 4-axis financials scorecard produced by `computeFinancialsScorecard`. */
export interface FinancialsScorecard {
    /** Growth axis score. */
    growth: AxisScore;
    /** Quality (profitability) axis score. */
    quality: AxisScore;
    /** Solvency (balance-sheet strength) axis score. */
    solvency: AxisScore;
    /** Cash-generation axis score. */
    cash: AxisScore;
    /** Composite roll-up across all four axes. */
    composite: FinancialsCompositeScore;
}

/** AI verdict for a single scorecard axis. */
export interface FinancialsAxisAssessment {
    /** Which axis this assessment covers. */
    axis: FinancialsAxis;
    /** Directional verdict for the axis. */
    sentiment: FinancialsSentiment;
    /** Korean rationale supporting the verdict. */
    rationaleKo: string;
}

/** Normalized AI financials analysis returned to consumers. */
export interface FinancialsAnalysisResponse {
    /** Korean overall conclusion across all axes. */
    overallConclusionKo: string;
    /** Per-axis AI verdicts. */
    axisAssessments: FinancialsAxisAssessment[];
    /** Korean risk-factor bullet points. */
    riskFactorsKo: string[];
    /** Overall directional verdict for the company. */
    overallSentiment: FinancialsSentiment;
}

/** @internal Loose pre-normalization shape of a single axis assessment from the LLM. */
export interface RawFinancialsAxisAssessment {
    axis?: unknown;
    sentiment?: unknown;
    rationaleKo?: unknown;
}
/** @internal Loose pre-normalization shape of the financials LLM response. */
export interface RawFinancialsAnalysisResponse {
    overallConclusionKo?: unknown;
    axisAssessments?: unknown;
    riskFactorsKo?: unknown;
    overallSentiment?: unknown;
}

/** Input to `normalizeFinancialsSnapshot` (domain-neutral bundle assembled by the provider adapter). */
export interface NormalizeFinancialsSnapshotInput {
    /** Raw income statement rows from the provider adapter. */
    income: IncomeStatementRow[];
    /** Raw balance sheet rows from the provider adapter. */
    balance: BalanceSheetRow[];
    /** Raw cash flow statement rows from the provider adapter. */
    cashFlow: CashFlowRow[];
    /** Raw income-growth rows from the provider adapter. */
    incomeGrowth: IncomeGrowthRow[];
    /** Raw financial-growth rows from the provider adapter. */
    financialGrowth: FinancialGrowthRow[];
    /** Raw cash-flow-growth rows from the provider adapter. */
    cashFlowGrowth: CashFlowGrowthRow[];
}

// ─── Congress trades ─────────────────────────────────
/** Legislative chamber that recorded the trade. */
export type Chamber = 'senate' | 'house';
/** Normalized side classification for a congressional trade. */
export type CongressTradeSide = 'buy' | 'sell' | 'unknown';
/** Beneficial owner of a disclosed trade (self, spouse, joint, child, or unknown). */
export type CongressOwner = 'self' | 'spouse' | 'joint' | 'child' | 'unknown';
/** Overall AI verdict on aggregate congressional activity for a symbol. */
export type CongressSentiment = 'bullish' | 'neutral' | 'bearish';
/** Net flow direction derived from buy vs sell counts across all disclosed trades. */
export type CongressTrendDirection =
    'net_buying' | 'net_selling' | 'balanced' | 'no_trades';

/** USD range disclosed under the STOCK Act bands. */
export interface CongressAmountRange {
    /** Lower bound in USD; null when the label has no parseable amount. */
    min: number | null;
    /** Upper bound in USD; null for open-ended ranges (e.g. "$50M+"). */
    max: number | null;
    /** Original FMP amount string (e.g. "$1,001 - $15,000"). */
    label: string;
}

/** Domain-normalized congressional trade record. */
export interface CongressTrade {
    /** Legislative chamber. */
    chamber: Chamber;
    /** Member first name. */
    firstName: string;
    /** Member last name. */
    lastName: string;
    /** Display name (FMP "office" field). */
    office: string;
    /** State abbreviation for senate (e.g. "WV"); may be empty for house rows. */
    district: string;
    /** Beneficial owner of the trade. */
    owner: CongressOwner;
    /** Normalized side classification. */
    side: CongressTradeSide;
    /** Preserved FMP "type" value (e.g. "Sale (Partial)"). */
    rawType: string;
    /** Parsed USD range with the original label preserved. */
    amount: CongressAmountRange;
    /** Asset type label (e.g. "Stock", "Stock Option"). */
    assetType: string;
    /** Asset description as disclosed by the member. */
    assetDescription: string;
    /** Transaction date (yyyy-mm-dd). */
    transactionDate: string;
    /** Disclosure date (yyyy-mm-dd). */
    disclosureDate: string;
    /** Source disclosure document URL. */
    link: string;
    /** Whether capital gains exceeded $200 USD on this disclosure. */
    capitalGainsOver200USD: boolean;
}

/**
 * Single FMP wire row (loose `unknown` fields — adapter / normalization input).
 *
 * Public Tier-4 API: the {@link CongressTradesProvider.getTrades} port returns
 * `Promise<RawCongressTrade[]>`, so consumers implementing an adapter must
 * import this type. Exported from the package index.
 */
export interface RawCongressTrade {
    senateID?: unknown;
    disclosureDate?: unknown;
    transactionDate?: unknown;
    firstName?: unknown;
    lastName?: unknown;
    office?: unknown;
    district?: unknown;
    owner?: unknown;
    assetDescription?: unknown;
    assetType?: unknown;
    type?: unknown;
    amount?: unknown;
    capitalGainsOver200USD?: unknown;
    link?: unknown;
}

/** Count-based statistics summarizing a normalized congress trade set. */
export interface CongressTradeStats {
    /** Count of trades classified as buy. */
    buyCount: number;
    /** Count of trades classified as sell. */
    sellCount: number;
    /** Count of trades whose side could not be classified. */
    unknownCount: number;
    /** Net flow direction derived from buy vs sell counts. */
    direction: CongressTrendDirection;
    /** Number of distinct member offices represented. */
    uniqueMembers: number;
    /** Count of senate-chamber trades. */
    senateCount: number;
    /** Count of house-chamber trades. */
    houseCount: number;
}

/** Normalized AI summary of a symbol's congressional trade activity. */
export interface CongressTrendResponse {
    /** Korean one-paragraph summary of net activity. */
    summaryKo: string;
    /** Korean labels for members worth highlighting. */
    notableMembersKo: string[];
    /** Korean note on risks or caveats (e.g. disclosure lag). */
    riskNoteKo: string;
    /** Overall AI sentiment verdict. */
    overallSentiment: CongressSentiment;
}

/** @internal Raw LLM response (before normalization). */
export interface RawCongressTrendResponse {
    summaryKo?: unknown;
    notableMembersKo?: unknown;
    riskNoteKo?: unknown;
    overallSentiment?: unknown;
}

// =============================================================================
// Economy (macro) feature-local types — re-exported here so consumers continue
// to use the canonical `@/domain/types` import path (domain/CLAUDE.md §
// "Subdirectory `types.ts` exception", mirroring the options pattern above).
// =============================================================================
export type {
    CalendarImpact,
    EconomicIndicatorPoint,
    EconomicIndicatorSeries,
    TreasuryRateSnapshot,
    EconomicCalendarEvent,
    EconomySnapshot,
    MacroRegime,
    MacroBriefingResponse,
    SelectCalendarEventsOptions,
    CalendarSelection,
} from './economy/types';

// =============================================================================
// Investor flows (수급) (13F / Form 4 / Form 144 / 13D-G / FINRA / SEC FTD / DART) — 60+ cohesive types live in
// ./investorFlows/types and are re-exported here (see the options note above).
// =============================================================================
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
    InvestorFlowsAxisInterpretation,
    InvestorFlowsAnalysisResponse,
    RawInvestorFlowsAnalysisResponse,
    RawInvestorFlowsAxisInterpretation,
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
} from './investorFlows/types';

// =============================================================================
// Chart-pattern screener and qualification types. Defined directly here rather
// than in a feature-local `domain/patterns/types.ts` (domain/CLAUDE.md §
// "Subdirectory `types.ts` exception" permits but does not require one): the
// public screener types (`ChartPatternId`, `PatternCandidate`, `PivotPoint`)
// have always lived here, and the internal qualification types extend them.
// =============================================================================

/** 스크리너가 식별 가능한 차트 패턴 ID — skills/patterns/*.md 파일명과 1:1. */
export type ChartPatternId =
    | 'head_and_shoulders'
    | 'inverse_head_and_shoulders'
    | 'double_top'
    | 'double_bottom'
    | 'triple_top'
    | 'triple_bottom'
    | 'ascending_triangle'
    | 'descending_triangle'
    | 'symmetrical_triangle'
    | 'ascending_wedge'
    | 'descending_wedge'
    | 'ascending_channel'
    | 'descending_channel'
    | 'broadening_formation'
    | 'bull_flag'
    | 'bear_flag'
    | 'pennant'
    | 'high_tight_flag'
    | 'rectangle'
    | 'cup_and_handle'
    | 'rounding_bottom'
    | 'rounding_top';

/** Swing direction of a confirmed pivot extreme (public: reachable via {@link PatternCandidate.pivots}). */
export type PivotKind = 'high' | 'low';

/** A confirmed zigzag extreme — a local high or low that survived the ATR-relative reversal threshold (public: reachable via {@link PatternCandidate.pivots}). */
export interface PivotPoint {
    /** bars 배열 인덱스. */
    index: number;
    price: number;
    kind: PivotKind;
}

/** A pre-screener candidate hit — a coarse, recall-biased match for one pattern ID over a bar range. */
export interface PatternCandidate {
    id: ChartPatternId;
    /** 판정에 사용된 피벗들의 bar 인덱스 범위. */
    startIndex: number;
    endIndex: number;
    /**
     * The exact pivots the classifier matched on, ascending by index —
     * present whenever a `classifiers.ts` shape matcher produced this
     * candidate (for `high_tight_flag`, the pole's base low and top high,
     * which are bar extremes rather than zigzag pivots). A pre-screener hit
     * may include the still-forming (provisional) extreme; computed geometry
     * is no longer derived from these but from a qualified pattern's
     * confirmed pivots. Absent for a hand-built candidate
     * (e.g. a test fixture).
     */
    pivots?: readonly PivotPoint[];
}

/**
 * @internal
 * A named price anchor in a pattern's geometry (peak, trough, neckline,
 * flagpole end, rim, …). `index`/`time` are the source bar's array index and
 * Unix-seconds timestamp, so a renderer can cite the bar date without
 * re-indexing into `bars`.
 */
export interface PatternKeyPoint {
    /** Human-readable role, e.g. `"head"`, `"neckline"`, `"left shoulder"`. */
    label: string;
    price: number;
    index: number;
    time: number;
}

/**
 * Breakout direction implied by a pattern's textbook resolution. Reachable
 * from the public API via {@link PatternTargetGeometry.direction}.
 */
export type PatternBreakoutDirection = 'up' | 'down';

/**
 * @internal
 * Deterministic measured-move geometry for one {@link PatternCandidate} —
 * computed by `domain/patterns/patternGeometry.ts` from the exact bars/ATR
 * the candidate was matched on. Consumers render this
 * instead of asking the model to compute a measured move itself.
 */
export interface PatternGeometry {
    keyPoints: PatternKeyPoint[];
    /**
     * Neckline / boundary / handle resistance / rim / flag channel edge the pattern breaks through. Always > 0
     * and on the pattern's side of {@link invalidationLevel}; a sloped line is read at the shape's `breakoutIndex`.
     */
    breakoutLevel: number;
    /** Textbook measured-move height (head→neckline, flagpole length, cup depth, …). Always > 0. */
    height: number;
    /** `breakoutLevel ± height` in the breakout direction. Always > 0: a measured move that reaches zero is not offered. */
    measuredTarget: number;
    /** `breakoutLevel ± height / 2` — the 50% partial target. */
    conservativeTarget: number;
    /** Right-shoulder high / highest peak / opposite boundary's last touch / handle low, per pattern. */
    invalidationLevel: number;
    /**
     * Bar index of the anchor that set {@link invalidationLevel} (the right
     * shoulder, the highest peak, the last opposite-boundary touch, …). A close
     * only counts against the invalidation from this bar on — earlier bars of
     * the pattern legitimately sit beyond it (a rising support's earlier lows).
     */
    invalidationIndex: number;
    direction: PatternBreakoutDirection;
}

/**
 * @internal
 * Geometry of a qualified pattern whose breakout side is not known yet — a
 * rectangle, channel, broadening formation or symmetrical triangle with no
 * prior trend. Both boundaries are reported as they
 * stand and no target is derived: picking "the side price is closer to"
 * flipped the direction from one day to the next.
 */
export interface UndirectedPatternGeometry {
    keyPoints: PatternKeyPoint[];
    /** Boundary width the measured move would use once a side breaks. Always > 0. */
    height: number;
    /** Upper boundary read at the shape's `breakoutIndex` (the break bar, or the last bar while nothing has closed beyond a line). Always > 0. */
    upperLevel: number;
    /** Lower boundary read at the shape's `breakoutIndex` (the break bar, or the last bar while nothing has closed beyond a line). Always > 0. */
    lowerLevel: number;
    direction: null;
}

/** @internal What `computeCandidateGeometry` returns for a qualified pattern. */
export type QualifiedPatternGeometry =
    PatternGeometry | UndirectedPatternGeometry;

/** @internal A bar-index / price pair on a pattern's drawing (a boundary touch, an arc sample). */
export interface PatternPoint {
    index: number;
    price: number;
}

/**
 * @internal
 * A straight pattern boundary through its touches —
 * never a regression line. `start`/`end` are the line's values at its first
 * and last touch — the solid drawn extent; the overlay continues it dashed
 * only to the bar its printed value is read at. The line's value at any
 * other bar is the straight-line extension through those two points.
 */
export interface PatternLine {
    start: PatternPoint;
    end: PatternPoint;
    /** The points within the touch tolerance of the line, ascending by index (at least 2). */
    touches: readonly PatternPoint[];
}

/** @internal Double/triple top or bottom: the extremes are the candidate's same-kind pivots. */
export interface ExtremePatternShape {
    kind: 'extreme';
    /** The trough (tops) or peak (bottoms) between the extremes that the neckline sits on. */
    neckline: PivotPoint;
}

/** @internal Head & shoulders (regular or inverse): the five pivots are the candidate's `pivots`. */
export interface HeadAndShouldersPatternShape {
    kind: 'head_and_shoulders';
    /** Boundary through the two troughs (peaks, inverse). */
    neckline: PatternLine;
    /** First bar after the right shoulder that closed through the neckline, else the last bar. */
    breakoutIndex: number;
}

/** @internal Triangle, wedge, channel, broadening formation or rectangle. */
export interface TrendlinePatternShape {
    kind: 'trendline';
    upper: PatternLine;
    lower: PatternLine;
    /** `null` when the breakout side is undetermined (no prior trend). */
    direction: PatternBreakoutDirection | null;
    /**
     * First bar after the pattern's last touch that closed beyond the breakout
     * side's line (strictly, no slack), else the last bar. An undirected pair
     * takes the earlier of the first close above the upper line and the first
     * close below the lower one. Breakout and boundary levels, the status and
     * the drawing all read the lines at this bar, so a level never slides
     * after the break — the same freeze as the head and shoulders neckline.
     */
    breakoutIndex: number;
}

/** @internal Bull/bear flag or pennant: a pole of two confirmed pivots, then a channel fitted on bar highs/lows. */
export interface FlagPatternShape {
    kind: 'flag';
    direction: PatternBreakoutDirection;
    poleBase: PivotPoint;
    poleTop: PivotPoint;
    upper: PatternLine;
    lower: PatternLine;
    /**
     * Lowest low (bull) / highest high (bear) of the flag bars up to the
     * fitted end — the invalidation anchor. The one per-family level that is
     * not fixed by confirmed pivots: a flag is read from its own bars, so this extreme follows the flag down (up) until the channel no
     * longer fits, and a close beyond it then reads as a failure only once
     * the flag has stopped extending.
     */
    flagExtreme: PatternPoint;
    /**
     * First bar after the flag's fitted end that closed beyond the breakout-side
     * channel line (strictly, no slack), else the last bar. The breakout level
     * and its drawing are read there, so they stop moving once price breaks out.
     */
    breakoutIndex: number;
}

/** @internal High tight flag: pole base/top and the lowest low after the top. */
export interface HighTightFlagPatternShape {
    kind: 'high_tight_flag';
    poleBase: PivotPoint;
    poleTop: PivotPoint;
    flagLow: PatternPoint;
}

/** @internal Cup & handle: two confirmed rim highs, the cup bottom and the handle low. */
export interface CupPatternShape {
    kind: 'cup';
    leftRim: PivotPoint;
    rightRim: PivotPoint;
    bottom: PatternPoint;
    handleLow: PatternPoint;
}

/** @internal Rounding bottom/top: two rims and a quadratic fitted on the closes between them. */
export interface RoundingPatternShape {
    kind: 'rounding';
    leftRim: PivotPoint;
    rightRim: PivotPoint;
    /** Lowest low (bottom) / highest high (top) between the rims. */
    extreme: PatternPoint;
    /** The most recent confirmed opposite-side swing after the extreme, else the extreme itself. */
    invalidation: PatternPoint;
    /** The drawn arc, rim to rim through the extreme (it passes the printed rims and extreme), ascending by index. */
    arc: readonly PatternPoint[];
}

/** @internal The fixed geometry inputs a qualified pattern carries. */
export type PatternShape =
    | ExtremePatternShape
    | HeadAndShouldersPatternShape
    | TrendlinePatternShape
    | FlagPatternShape
    | HighTightFlagPatternShape
    | CupPatternShape
    | RoundingPatternShape;

/**
 * @internal
 * A pattern that passed the strict drawing checks of `qualifyPatterns`: confirmed pivots only, boundaries through touches, a slope dead
 * band, minimum size and duration, per-family levels fixed by confirmed
 * pivots (flags excepted — see {@link FlagPatternShape.flagExtreme}) and
 * overlap arbitration. The only input to computed geometry, the prompt's Candidate id
 * lines, the pattern overlays and the spent check. `startIndex` is the
 * pattern's first structural point, so the overlay id stays the same until a
 * new pivot is confirmed.
 */
export interface QualifiedPattern extends PatternCandidate {
    /** The structural pivots (confirmed only), ascending by index. */
    pivots: readonly PivotPoint[];
    shape: PatternShape;
    /** Boundary touches (line families) or structural points — the arbitration tie-break. */
    touches: number;
}

/** @internal `qualifyPatterns` output. */
export interface PatternQualification {
    /** Patterns that may be drawn and printed with numbers, sorted by id then start. */
    qualified: QualifiedPattern[];
    /**
     * Ids of pre-screener hits with no qualified pattern of the same id (and
     * not already spent). Informational (the engine evaluation reads them): they
     * select no skill doc and the prompt does not name them (a named resemblance
     * list was retold in user-facing text).
     */
    shapeHints: ChartPatternId[];
    /**
     * Live (not spent) hits the overlap arbitration dropped, each with
     * the kept pattern it lost to — for logging only, never drawn or printed.
     */
    arbitrationDropped: PatternArbitrationLoss[];
}

/** @internal One pattern the overlap arbitration dropped, and the pattern it lost to. */
export interface PatternArbitrationLoss {
    id: ChartPatternId;
    startIndex: number;
    endIndex: number;
    lostTo: ChartPatternId;
}

/**
 * @internal {@link PatternArbitrationLoss} as the prompt build reports it:
 * bar times instead of indices, so a log line names the bars.
 */
export interface PatternArbitrationDrop {
    id: ChartPatternId;
    startTime: number;
    endTime: number;
    lostTo: ChartPatternId;
}

// ─────────────────────────────────────────
// LLM usage (provider-neutral)
// ─────────────────────────────────────────

/**
 * Normalized per-call token counts. The three input buckets are disjoint:
 * `promptTokens + cachedTokens + cacheWriteTokens` = provider-reported input.
 * Field names are shared verbatim with siglens' `entities/llm-provider/lib/usage.ts`
 * so a single CloudWatch query aggregates both.
 *
 * - `promptTokens`: standard-price, non-cached billable input tokens (1x).
 * - `cachedTokens`: cache **reads** — input served from a prior cache write
 *   (billed at ~0.1x by Anthropic).
 * - `cacheWriteTokens`: cache **writes** — input persisted into the cache on
 *   this call (billed at ~1.25x by Anthropic). Claude and the OpenAI Responses
 *   API (`input_tokens_details.cache_write_tokens`) report a separate
 *   cache-write metric; Gemini and DeepSeek have none, so this is always 0 for
 *   them. Kept out of `promptTokens` so the standard-price bucket is not
 *   distorted by the write premium.
 */
export interface NormalizedUsage {
    /** Standard-price, non-cached input tokens. */
    promptTokens: number;
    /** Cache read tokens (~0.1x price). */
    cachedTokens: number;
    /** Cache write tokens (Claude only; others report 0). */
    cacheWriteTokens: number;
    /** Output tokens. */
    outputTokens: number;
}

// =============================================================================
// Chart overlays — logic-drawn coordinates the model only
// selects by id. Times are bar Unix seconds, never array indices, so a stored
// overlay stays put when newer bars arrive.
// =============================================================================

export type OverlayKind =
    'pattern' | 'trendline' | 'divergence' | 'fibonacci' | 'elliott';

/** The overlay kinds a strategy card may draw — declared per strategy skill via `overlay_kind` frontmatter ({@link Skill.overlayKind}). */
export type StrategyOverlayKind = Extract<
    OverlayKind,
    'divergence' | 'fibonacci' | 'elliott'
>;

/** Which chart pane a segment belongs to — only a divergence's oscillator line is off the price pane. */
export type OverlayPane = 'price' | 'rsi';

export type OverlayLineStyle = 'solid' | 'dashed';

export type OverlayLabelPosition = 'above' | 'below';

/** `alternate` only for an elliott count the model listed second. */
export type OverlayVariant = 'primary' | 'alternate';

export interface OverlayPoint {
    /** Bar Unix seconds. */
    time: number;
    price: number;
}

export interface OverlaySegment {
    from: OverlayPoint;
    to: OverlayPoint;
    /** e.g. `pattern`, `boundary_upper`, `pole`, `support`, `anchor`, `wave_3`, `price`, `rsi`. */
    role: string;
    style: OverlayLineStyle;
    pane: OverlayPane;
}

/** Horizontal line from `fromTime` to the chart's right edge. */
export interface OverlayLevel {
    price: number;
    fromTime: number;
    label: string;
}

export interface OverlayLabel {
    at: OverlayPoint;
    text: string;
    position: OverlayLabelPosition;
}

/** A drawable candidate offered to the model in the prompt. */
export interface OverlayCandidate {
    /** Deterministic id, e.g. `pattern:double_bottom:1714521600`. */
    id: string;
    kind: OverlayKind;
    /** Skill this candidate illustrates (skill file stem, `ChartPatternId`, or `trendline`). */
    skill: string;
    /** One prompt line describing the candidate (dates, prices, score). */
    promptLine: string;
    segments: OverlaySegment[];
    levels: OverlayLevel[];
    labels: OverlayLabel[];
}

/**
 * @internal
 * Elliott structure an `elliott` overlay candidate counts:
 * `impulse` 1–5 (with an A–B–C attached when one follows), `diagonal` 1–5
 * wedge whose wave 4 overlaps wave 1, `triangle` A–B–C–D–E, `combination`
 * W–X–Y(–X–Z), and a standalone `abc` correction.
 */
export type ElliottStructure =
    'impulse' | 'diagonal' | 'triangle' | 'combination' | 'abc';

/**
 * @internal
 * An ElliottLevel label: an OVERLAY_LEVEL_LABELS value (types.ts stays
 * type-only, so they are spelled out) or a ratio-qualified target.
 */
export type ElliottLevelLabel =
    'invalidation' | 'target' | 'wave5_cap' | `target ${string}%`;

/**
 * @internal
 * A price an Elliott count computes and cites as a prompt fact
 * (invalidation, target, cap), also drawn as a horizontal level. `label` is
 * an OVERLAY_LEVEL_LABELS value, a target optionally qualified by its ratio
 * (`target 161.8%`). `breach` is the way price moves to pass an invalidation
 * or reach a target — known when the count is built, so it never has to be
 * guessed from where the level sits against the last pivot (a diagonal's
 * cap can sit below a wave 5 that edged past it within tolerance).
 */
export interface ElliottLevel {
    label: ElliottLevelLabel;
    price: number;
    breach: 'up' | 'down';
}

/** @internal An elliott candidate with its structure and score, before the per-structure selection. */
export interface ElliottScoredCandidate {
    structure: ElliottStructure;
    /** 0–1; ranks candidates within and across structures. */
    score: number;
    candidate: OverlayCandidate;
    /** The candidate's levels with their breach directions (`isSpentCount`). */
    levels: readonly ElliottLevel[];
}

/** A candidate the model referenced, ready to render. */
export interface ChartOverlay extends Omit<OverlayCandidate, 'promptLine'> {
    /**
     * Who the drawing belongs to: `patternSummaries[].id`, `strategyResults[].id`,
     * `'trendlines'`, or a `STRATEGY_KIND_SOURCE_REF` value (`'kind:fibonacci'`,
     * `'kind:divergence'`, `'kind:elliott'`) — a strategy-kind drawing that no
     * card of the analysis owns. Those match no card id: label them by kind.
     */
    sourceRef: string;
    variant: OverlayVariant;
}

/** @internal Formatting context for candidate prompt lines. */
export interface OverlayFormat {
    timeframe: Timeframe;
    quoting: PriceQuoting;
}

/** @internal Both pivots of a regular RSI divergence, as bars indices (first < second). */
export interface RsiDivergencePair {
    first: number;
    second: number;
}

/**
 * Side of a regular RSI divergence: `'bullish'` is a lower price low on a higher RSI low,
 * `'bearish'` a higher price high on a lower RSI high.
 */
export type RsiDivergenceKind = 'bullish' | 'bearish';

/** One of the two swings of an {@link RsiDivergence}. */
export interface RsiDivergenceSwing {
    /** Unix seconds: the `time` of the swing's bar. */
    time: number;
    /** The bar's low for a bullish divergence, its high for a bearish one. */
    price: number;
    /** RSI at the swing's bar, unrounded. */
    rsi: number;
}

/** A regular RSI divergence with the two swings it is read from. */
export interface RsiDivergence {
    /** Which side the divergence is on. */
    kind: RsiDivergenceKind;
    /** The earlier swing. */
    first: RsiDivergenceSwing;
    /** The later swing. */
    second: RsiDivergenceSwing;
}

/** @internal {@link buildOverlayCandidates} output: the candidates plus the kinds whose builder threw. */
export interface OverlayCandidateBuild {
    candidates: OverlayCandidate[];
    failedBuilders: OverlayKind[];
}

/** @internal An offered candidate id cited from a slot that does not accept it. */
export interface MisplacedOverlayId {
    id: string;
    /** The citing card (`patternSummaries[].id`, `strategyResults[].id`) or `'trendlines'`. */
    sourceRef: string;
}

/** @internal {@link resolveChartOverlays} output. */
export interface ResolvedChartOverlays {
    chartOverlays: ChartOverlay[];
    /** Trendlines derived from resolved trendline overlays (legacy `trendlines` field). */
    trendlines: Trendline[];
    /** Referenced ids no offered candidate matches (the model invented them). */
    unknownIds: string[];
    /**
     * Referenced ids that ARE offered candidates but were cited from a slot
     * that does not accept them — the wrong kind for that card, or a pattern
     * card citing another pattern's candidate. Not unknown: the same id may
     * well be drawn from the slot that does accept it (a strategy card citing
     * trendline ids that also arrived in `trendlineIds`).
     */
    misplacedIds: MisplacedOverlayId[];
}

/** @internal Inputs {@link buildAnalysisPrompt} already has in scope, passed to {@link buildOverlayCandidates}. */
export interface OverlayCandidateInput {
    bars: readonly Bar[];
    atr: number | null;
    rsi: readonly (number | null)[];
    patternCandidates: readonly QualifiedPattern[];
    marketReference: MarketReference;
    fmt: OverlayFormat;
}
