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
