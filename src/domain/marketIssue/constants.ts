import type { MarketWrapMarket } from '@/domain/marketWrap/types';
import type {
    MarketIssueReactionMetric,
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
        // Read for `market: 'kr'` only; a U.S. evaluation ignores them.
        kospi: 1.5,
        kosdaq: 2,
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

/**
 * The reaction values a `market: 'kr'` evaluation lays over
 * {@link MARKET_ISSUE_THRESHOLDS}.`reaction` (percent). Starting values like the
 * rest, to be tuned against past Korean news:
 *
 * - `kospi` 1.0 and `kosdaq` 1.5: the move of the index within the hour of the
 *   first report. A KOSPI day is usually inside 1%, so 1% in an hour is a shock;
 *   KOSDAQ runs about half as volatile again.
 * - `index_futures` 0.8: KOSPI 200 futures, read when the cash market is shut
 *   (the night session) or as a cross-check of `kospi`.
 * - `usdkrw` 0.5: a Korean evaluation weighs the won harder than the U.S. one
 *   (0.7); a 0.5% move in an hour is an FX spike.
 *
 * Every other metric (VIX, 10-year yield, dollar index, oil, gold, BTC) keeps the
 * U.S. value: a global shock moves them the same way for a Korean issue.
 */
export const MARKET_ISSUE_KR_REACTION_THRESHOLDS: Readonly<
    Partial<Record<MarketIssueReactionMetric, number>>
> = {
    kospi: 1,
    kosdaq: 1.5,
    index_futures: 0.8,
    usdkrw: 0.5,
};

/**
 * Metrics a U.S. evaluation does not read: they measure the Korean cash market,
 * so a stray `kospi` reaction cannot confirm a U.S. issue.
 */
export const MARKET_ISSUE_KR_ONLY_METRICS: readonly MarketIssueReactionMetric[] =
    ['kospi', 'kosdaq'];

/**
 * Names of the calendar events that make a scheduled-event issue per market, matched
 * case-insensitively as substrings of the calendar's event name by
 * `isScheduledMarketEvent`. U.S.: FOMC, CPI and the jobs report. Korean: the Bank of
 * Korea rate decision (금통위) and FOMC, which moves Korea as much as the U.S.
 * A consumer whose calendar names events differently passes its own `scheduled` flag.
 */
export const MARKET_ISSUE_SCHEDULED_EVENT_NAMES: Readonly<
    Record<MarketWrapMarket, readonly string[]>
> = {
    us: ['fomc', 'fed interest rate', 'cpi', 'nonfarm payrolls'],
    kr: [
        '금융통화위원회',
        '금통위',
        '한국은행 기준금리',
        'bok interest rate',
        'fomc',
        'fed interest rate',
    ],
};
