/**
 * Types of the market-expectations helpers: the fed funds path implied by
 * futures prices, how much of an outcome the market already reflects, and the
 * track record of past expectations. Every helper is a pure function over
 * numbers the caller already fetched; none of them reads a clock or a feed.
 */

/** One fed funds futures contract: the settlement month and its price. */
export interface FedFundsContract {
    /** Contract month, `YYYY-MM`. */
    readonly month: string;
    /** Price as quoted, e.g. `95.84` (the monthly average rate is `100 - price`). */
    readonly price: number;
}

/** A target range of the policy rate, in percent. 25bp wide. */
export interface FedTargetRange {
    /** Lower bound in percent, e.g. `4`. */
    readonly lower: number;
    /** Upper bound in percent, e.g. `4.25`. */
    readonly upper: number;
}

/** Input of `impliedFedPath`. */
export interface ImpliedFedPathInput {
    /** Futures contracts; any order, months may be missing. */
    readonly contracts: readonly FedFundsContract[];
    /**
     * Decision dates (`YYYY-MM-DD`) of the meetings that have **not** been decided
     * yet, at most one per month. A meeting decided already is not passed.
     */
    readonly meetings: readonly string[];
    /** The target range in force today. */
    readonly currentTarget: FedTargetRange;
    /** Effective fed funds rate in percent, or `null` when unknown. */
    readonly effr: number | null;
}

/** One possible target range after a meeting and its probability. */
export interface FedPathOutcome {
    readonly lower: number;
    readonly upper: number;
    /** Probability in `[0, 1]`; the outcomes of one meeting sum to 1. */
    readonly prob: number;
}

/** What the futures imply for one meeting. */
export interface FedPathMeeting {
    /** Decision date, `YYYY-MM-DD`. */
    readonly meeting: string;
    /** Possible target ranges after the meeting, lowest first. */
    readonly outcomes: readonly FedPathOutcome[];
    /** Expected effective rate in percent after the meeting, not rounded. */
    readonly expectedRate: number;
}

/** How much of an outcome the market already reflects. */
export type ExpectationReflection = 'mostly' | 'largely' | 'mixed';

/** Where the market-implied value sits against the consensus estimate. */
export type ConsensusComparison = 'above' | 'below' | 'in_line';

/** Input of `compareToConsensus`. */
export interface CompareToConsensusInput {
    /** Market-implied value. */
    readonly center: number;
    /** Consensus estimate, in the same unit. */
    readonly estimate: number;
    /** Largest gap, in the same unit, that still counts as in line. */
    readonly tolerance: number;
}

/** One past expectation with how it resolved; `null` means not measured. */
export interface ExpectationTrackRecord {
    /** Whether the actual value fell inside the expected bucket. */
    readonly hitBucket: boolean | null;
    /** Whether the market reacted strongly to the release. */
    readonly bigReaction: boolean | null;
}

/** Counts of {@link ExpectationTrackRecord}s, for the consumer to phrase. */
export interface ExpectationTrackSummary {
    /** Records whose `hitBucket` was measured. */
    readonly total: number;
    /** Measured records inside the expected range. */
    readonly withinExpected: number;
    /** Measured records outside the expected range. */
    readonly outside: number;
    /** Outside records whose reaction was measured too. */
    readonly outsideReactionMeasured: number;
    /** Outside records with a big reaction. */
    readonly outsideWithBigReaction: number;
}

/**
 * Where an expectation comes from. Only `'futures'` prices a view in, so only it
 * may be called priced in; the others are what participants expect or what the
 * data shows.
 */
export type ExpectationSourceKind =
    'futures' | 'prediction_market' | 'bond_market' | 'cftc' | 'derivatives';

/** One outcome of an event and its probability. */
export interface AnalysisMarketContextOutcome {
    readonly name: string;
    /** Probability in `[0, 1]`. */
    readonly prob: number;
}

/** One scheduled event with what the market expects of it, for an analysis prompt. */
export interface AnalysisMarketContextEvent {
    /** Name of the event, e.g. `FOMC 금리 결정`. One line; line breaks are folded. */
    readonly label: string;
    /** When it happens, ISO 8601 (`2026-12-17T19:00:00Z`). An unparseable value drops the event. */
    readonly at: string;
    /**
     * Outcomes with their probabilities in `[0, 1]`. Each probability is
     * rounded to 5 points when printed (`동결 25%, 25bp 인상 75%`); a name is only
     * folded to one line, so a figure inside it (`3.5% 인상`) is printed as given.
     * Empty or absent: the event is printed without probabilities.
     */
    readonly outcomes?: readonly AnalysisMarketContextOutcome[];
    readonly sourceKind: ExpectationSourceKind;
}

/** A market issue that is still active, for the overall analysis. */
export interface AnalysisMarketContextIssue {
    readonly title: string;
    readonly topic: string;
}

/** Crypto-only readings. */
export interface AnalysisMarketContextCrypto {
    /** Deribit-style implied volatility index of the asset; `null` or absent when unknown. */
    readonly dvol?: number | null;
    /** Perpetual funding rate in percent (`0.01` = 0.01%); `null` or absent when unknown. */
    readonly fundingRatePct?: number | null;
}

/** The options-implied move together with the expiry it is priced to. */
export interface AnalysisMarketContextOptionsMove {
    /** Implied move in percent (`3.5` = ±3.5%). Not positive or not finite: nothing is printed. */
    readonly impliedMovePct: number;
    /** Expiry date of the option the move comes from, `YYYY-MM-DD`. Not a valid calendar date: the move prints without its expiry. */
    readonly expiry: string;
}

/**
 * What the market expects around one analysis, as optional input of the chart,
 * overall, crypto and news analyses. Each analysis prints only its own slice
 * (see `renderAnalysisMarketContext`); omitted, its prompt is unchanged.
 */
export interface AnalysisMarketContext {
    /** Scheduled events with their outcomes. */
    readonly events?: readonly AnalysisMarketContextEvent[];
    /** The symbol's options-implied move in percent (`3.5` = ±3.5%); `null` or absent when unknown. Equity overall analysis only. */
    readonly optionsImpliedMovePct?: number | null;
    /**
     * The options-implied move with its expiry date, so the model can say
     * which expiry the move is priced to instead of borrowing a date from the options axis.
     * Takes precedence over `optionsImpliedMovePct` when both are given; a value whose figure
     * is unusable falls back to `optionsImpliedMovePct`. Equity overall analysis only.
     */
    readonly optionsImpliedMove?: AnalysisMarketContextOptionsMove | null;
    /** Active issues related to the symbol's sector. Overall analysis only. */
    readonly activeIssues?: readonly AnalysisMarketContextIssue[];
    /** Crypto readings. Crypto analyses only. */
    readonly crypto?: AnalysisMarketContextCrypto;
}

/** Which analysis a market-context block is written for. */
export type AnalysisMarketContextKind =
    'chart' | 'overall' | 'news' | 'briefing';
