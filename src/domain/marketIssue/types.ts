import type { MarketWrapMarket } from '@/domain/marketWrap/types';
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
    | 'usdkrw'
    | 'kospi'
    | 'kosdaq';

/** Indicators whose released value is compared with the consensus. */
export type MarketIssueSurpriseIndicator = 'cpi_mom' | 'nfp' | 'unemployment';

/** Life-cycle stage of an issue. */
export type MarketIssueStage = 'start' | 'escalate' | 'ease' | 'end';

/** The nine market-wide topics an issue can have (a news-card topic other than `other`). */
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
     * `index_futures` is the market's own index future (S&P 500 or Nasdaq futures
     * for `'us'`, KOSPI 200 futures for `'kr'`); `kospi` and `kosdaq` are read for
     * `'kr'` only and ignored for `'us'`.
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
    /**
     * Whose thresholds apply. Absent or `'us'`: `MARKET_ISSUE_THRESHOLDS`.
     * `'kr'`: the same with the Korean reaction values (`MARKET_ISSUE_KR_REACTION_THRESHOLDS`
     * laid over them).
     */
    readonly market?: MarketWrapMarket;
    /** Card topic of the cluster; `other` never qualifies. */
    readonly topic: NewsCardTopic;
    /** A major scheduled event (FOMC, CPI, jobs report, BOK meeting): passes without a reaction. `isScheduledMarketEvent` names the calendar events that count. */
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
    /**
     * Every other `eventKey` seen on the issue's articles (the model words one
     * event several ways). Matched exactly, like `eventKey`.
     */
    readonly eventKeys?: readonly string[];
    /** Majority topic of the issue's articles. Event-key word matching needs it. */
    readonly topic?: NewsCardTopic;
    /**
     * ISO 8601 time of the issue's first article. Event-key word matching and
     * the join-age limit need it: an issue first seen more than
     * `clusterMaxJoinHours` before the candidate takes no new article.
     */
    readonly firstSeenAt?: string;
    /**
     * ISO 8601 time of the issue's latest article. The title-similarity merge
     * step measures its time overlap from here; without it `firstSeenAt` is used.
     */
    readonly lastSeenAt?: string;
}

/** One article of a cluster, for `mergeIssueClusters`. */
export interface MergeableIssueArticle {
    readonly titleKo: string;
    readonly topic: NewsCardTopic;
}

/** A finished cluster, for `mergeIssueClusters`. */
export interface MergeableIssueCluster {
    readonly id: string;
    readonly articles: readonly MergeableIssueArticle[];
    /** ISO 8601 time of the cluster's first article. */
    readonly firstSeenAt: string;
    /** ISO 8601 time of the cluster's latest article. */
    readonly lastSeenAt: string;
    /**
     * The event keys of the cluster's articles. Their leading regions gate the
     * merge: clusters whose regions differ (`kr-cpi`, `us-cpi`) never merge.
     * Absent or without a region, the cluster merges with any region.
     */
    readonly eventKeys?: readonly string[];
}

/** The cluster to place, for `matchIssueCluster`. */
export interface IssueClusterCandidate {
    readonly eventKey: string | null;
    readonly titleKo: string;
    /** Card topic of the article. Event-key word matching needs it. */
    readonly topic?: NewsCardTopic;
    /** ISO 8601 publish time of the article. Event-key word matching and the join-age limit need it. */
    readonly publishedAt?: string;
    /**
     * The market of the article. Giving it turns on the join-age limit, the
     * generic-word guard and the title-similarity merge step of `matchIssueCluster`,
     * and picks whose generic words are removed from titles. Absent: the matching
     * behaves as before these rules existed.
     */
    readonly market?: MarketWrapMarket;
}

/** The tunable gate values of the major-issue rules (`MARKET_ISSUE_THRESHOLDS`). */
export interface MarketIssueThresholds {
    readonly minOutlets: number;
    readonly outletWindowHours: number;
    readonly reaction: Readonly<Record<MarketIssueReactionMetric, number>>;
    /** The BTC move (percent) that counts for a `crypto` topic issue, which reads no other metric. */
    readonly cryptoBtcReaction: number;
    readonly surprise: Readonly<Record<MarketIssueSurpriseIndicator, number>>;
    readonly escalateRatio: number;
    readonly easeRatio: number;
    readonly clusterTitleJaccard: number;
    /** Word overlap (Jaccard) of two event keys, dates and `us` removed, at which they are one event. */
    readonly eventKeyTokenJaccard: number;
    /** An event-key word match only joins an issue whose first article is at most this old. */
    readonly eventKeyMaxAgeHours: number;
    /** An issue whose first article is more than this many hours older than the candidate takes no new article, by any matching step. */
    readonly clusterMaxJoinHours: number;
    /** The title-similarity merge joins an issue whose latest article is at most this many hours from the candidate. */
    readonly clusterMergeOverlapHours: number;
    /** Jaccard of the character 2/3-grams of two titles, generic market words removed, at which they are one event. */
    readonly clusterMergeTitleJaccard: number;
}

/** A partial override of {@link MarketIssueThresholds}; `reaction` and `surprise` may be partial too. */
export interface MarketIssueThresholdOverrides extends Partial<
    Omit<MarketIssueThresholds, 'reaction' | 'surprise'>
> {
    readonly reaction?: Partial<MarketIssueThresholds['reaction']>;
    readonly surprise?: Partial<MarketIssueThresholds['surprise']>;
}
