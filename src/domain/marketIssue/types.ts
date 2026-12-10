import type { NewsCardTopic } from '@/domain/types';

/** Reaction instruments of a market issue. */
export type MarketIssueReactionMetric =
    | 'index_futures'
    | 'vix'
    | 'us10y'
    | 'dxy'
    | 'wti'
    | 'gold'
    | 'btc'
    | 'usdkrw';

/** Indicators whose released value is compared with the consensus. */
export type MarketIssueSurpriseIndicator = 'cpi_mom' | 'nfp' | 'unemployment';

/** Life-cycle stage of an issue. */
export type MarketIssueStage = 'start' | 'escalate' | 'ease' | 'end';

/** The eight market-wide topics an issue can have (a news-card topic other than `other`). */
export type MarketIssueTopic = Exclude<NewsCardTopic, 'other'>;

/** One article of the cluster. */
export interface MarketIssueArticle {
    /** Outlet that published it; distinct outlets are counted case-insensitively. */
    readonly outlet: string;
    /** ISO 8601 publish time. */
    readonly publishedAt: string;
}

/** A price reaction measured within an hour of the first report. */
export interface MarketIssueReaction {
    readonly metric: MarketIssueReactionMetric;
    /**
     * The move over the window. A percent change for every metric but `us10y`,
     * which is in basis points (8 = +8bp). Signed: a fall is negative.
     */
    readonly value: number;
}

/** Actual minus consensus of a scheduled release. */
export interface MarketIssueSurprise {
    readonly indicator: MarketIssueSurpriseIndicator;
    /**
     * `cpi_mom` and `unemployment`: percentage points. `nfp`: thousands of jobs
     * (75 = 75,000). Signed.
     */
    readonly diff: number;
}

/** State of the issue as the caller last stored it. */
export interface MarketIssuePrevious {
    readonly stage: MarketIssueStage;
    /**
     * Strongest reaction strength seen so far, as the `strength` of an earlier
     * evaluation (a multiple of the metric's threshold).
     */
    readonly peak: number;
}

/** Input of `evaluateMarketIssue`. */
export interface EvaluateMarketIssueInput {
    /** Card topic of the cluster; `other` never qualifies. */
    readonly topic: NewsCardTopic;
    /** A major scheduled event (FOMC, CPI, jobs report, BOK meeting): passes without a reaction. */
    readonly scheduled: boolean;
    /** An exchange or regulator confirmed it (only `market_structure` uses it). */
    readonly officialSource: boolean;
    readonly articles: readonly MarketIssueArticle[];
    /** Reactions measured within an hour of the first report. */
    readonly reactions: readonly MarketIssueReaction[];
    /** No market to measure is open (weekend, holiday): only `btc` counts. */
    readonly marketsClosed: boolean;
    readonly surprise?: MarketIssueSurprise;
    /** Present when the cluster already is an issue. */
    readonly previous?: MarketIssuePrevious;
    /** ISO 8601 evaluation time; articles published after it are ignored. */
    readonly now: string;
}

/** `candidate`: every gate but the reaction passed and no market is open to measure it. */
export type MarketIssueVerdict = 'pass' | 'candidate' | 'reject';

/** Result of `evaluateMarketIssue`. */
export interface MarketIssueEvaluation {
    readonly verdict: MarketIssueVerdict;
    /** Stage after this evaluation (the previous one, or `start`, when the verdict is not `pass`). */
    readonly stage: MarketIssueStage;
    /** `true` when {@link MarketIssueEvaluation.stage} differs from the previous stage (always for a first `pass`). */
    readonly stageChanged: boolean;
    /**
     * Strongest reaction as a multiple of its threshold (1 = exactly at the
     * threshold, 0 = none). Store it as the next `previous.peak` when it is higher.
     */
    readonly strength: number;
    /** Human-readable reason codes, in the order the gates ran. */
    readonly reasons: readonly string[];
}

/** An issue the caller already tracks, for `matchIssueCluster`. */
export interface OpenMarketIssue {
    readonly id: string;
    readonly eventKey: string | null;
    readonly titleKo: string;
}

/** The cluster to place, for `matchIssueCluster`. */
export interface IssueClusterCandidate {
    readonly eventKey: string | null;
    readonly titleKo: string;
}
