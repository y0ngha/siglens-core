import type {
    MarketIssueReactionMetric,
    MarketIssueSurpriseIndicator,
    MarketIssueTopic,
} from '@/domain/marketIssue/types';

/** Topics that can make a market issue: the eight market-wide categories. */
export const MARKET_ISSUE_TOPICS: readonly MarketIssueTopic[] = [
    'monetary_policy',
    'macro_surprise',
    'fiscal',
    'trade_sanctions',
    'war_conflict',
    'financial_system',
    'market_structure',
    'megacap',
];

/**
 * Starting values of the major-issue gates. They are meant to be tuned against
 * past news; callers should read them from here, never copy the numbers.
 *
 * - `minOutlets` distinct outlets must report within `outletWindowHours` of the
 *   first article.
 * - `reaction`: the size of a move that counts, in percent (basis points for
 *   `us10y`). Every metric counts in both directions except `vix`, where only a
 *   rise counts.
 * - `surprise`: how far a released value must be from the consensus, in
 *   percentage points (`cpi_mom`, `unemployment`) or thousands of jobs (`nfp`).
 * - `escalateRatio` / `easeRatio`: the strength against the previous peak at
 *   which an issue escalates or eases.
 * - `clusterTitleJaccard`: the Jaccard similarity of two titles' character
 *   3-grams at which they are the same issue.
 */
export const MARKET_ISSUE_THRESHOLDS = {
    minOutlets: 3,
    outletWindowHours: 6,
    reaction: {
        index_futures: 0.7,
        vix: 10,
        us10y: 8,
        dxy: 0.5,
        wti: 3,
        gold: 1.5,
        btc: 4,
        usdkrw: 0.7,
    } satisfies Record<MarketIssueReactionMetric, number>,
    surprise: {
        cpi_mom: 0.2,
        nfp: 75,
        unemployment: 0.2,
    } satisfies Record<MarketIssueSurpriseIndicator, number>,
    escalateRatio: 1.5,
    easeRatio: 0.5,
    clusterTitleJaccard: 0.5,
} as const;
