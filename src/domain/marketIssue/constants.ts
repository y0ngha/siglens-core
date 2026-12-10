import type {
    MarketIssueThresholds,
    MarketIssueTopic,
} from '@/domain/marketIssue/types';

/** Topics that can make a market issue: the nine market-wide categories. */
export const MARKET_ISSUE_TOPICS: readonly MarketIssueTopic[] = [
    'monetary_policy',
    'macro_surprise',
    'fiscal',
    'trade_sanctions',
    'war_conflict',
    'financial_system',
    'market_structure',
    'megacap',
    'crypto',
];

/**
 * Starting values of the major-issue gates. They are meant to be tuned against
 * past news; callers should read them from here, never copy the numbers.
 *
 * - `minOutlets` distinct outlets must report within the sliding window of the
 *   last `outletWindowHours` before the evaluation time.
 * - `reaction`: the size of a move that counts, in percent (basis points for
 *   `us10y`). Every metric counts in both directions except `vix`, where only a
 *   rise counts.
 * - `cryptoBtcReaction`: a `crypto` topic issue reads only the BTC move, and it
 *   counts at this many percent within the hour (5, a notch above the generic
 *   `reaction.btc` of 4: the one clean event of the 2026-11/12 replay, a 10% fall
 *   on quantum-encryption fears, clears it twice over, and ordinary 4% days do not).
 * - `surprise`: how far a released value must be from the consensus, in
 *   percentage points (`cpi_mom`, `unemployment`) or thousands of jobs (`nfp`).
 * - `escalateRatio` / `easeRatio`: the strength against the previous peak at
 *   which an issue escalates or eases.
 * - `clusterTitleJaccard`: the Jaccard similarity of two titles' character
 *   3-grams at which they are the same issue.
 * - `eventKeyTokenJaccard` / `eventKeyMaxAgeHours`: two event keys that share
 *   this much of their words (dates, months, `us` and plurals removed) are one
 *   event when the topics agree and the issue's first article is at most this
 *   many hours old (calibrated by the 2026-11/12 replay).
 */
export const MARKET_ISSUE_THRESHOLDS: MarketIssueThresholds = {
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
    },
    cryptoBtcReaction: 5,
    surprise: {
        cpi_mom: 0.2,
        nfp: 75,
        unemployment: 0.2,
    },
    escalateRatio: 1.5,
    easeRatio: 0.5,
    clusterTitleJaccard: 0.5,
    eventKeyTokenJaccard: 0.34,
    eventKeyMaxAgeHours: 24,
};
