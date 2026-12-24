import type {
    MarketWrapIssueKind,
    MarketWrapMarket,
    MarketWrapPreopenTopic,
    MarketWrapTopic,
} from '@/domain/marketWrap/types';

/** Fewest paragraphs an article may have. */
export const MARKET_WRAP_MIN_PARAGRAPHS = 3;

/** Most paragraphs an article may have; the normalizer drops the rest. */
export const MARKET_WRAP_MAX_PARAGRAPHS = 6;

/** Most issues a review may carry, entries taken back not counted; the normalizer drops the rest. */
export const MARKET_WRAP_MAX_REVIEW_ISSUES = 12;

/** Longest excerpt or reason kept from a review issue, in characters. */
export const MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH = 300;

/** Paragraph topics in the order the article presents them. */
export const MARKET_WRAP_TOPICS: readonly MarketWrapTopic[] = [
    'drivers',
    'sectors_stocks',
    'news',
    'macro',
    'expectations',
    'next_session',
];

/** Fewest paragraphs a pre-open article may have. */
export const MARKET_PREOPEN_MIN_PARAGRAPHS = 2;

/** Most paragraphs a pre-open article may have; the normalizer drops the rest. */
export const MARKET_PREOPEN_MAX_PARAGRAPHS = 5;

/** Pre-open paragraph topics in the order the article presents them. */
export const MARKET_PREOPEN_TOPICS: readonly MarketWrapPreopenTopic[] = [
    'overnight_futures',
    'news',
    'premarket',
    'today_schedule',
    'expectations',
];

/** Every issue kind a review may report. */
export const MARKET_WRAP_ISSUE_KINDS: readonly MarketWrapIssueKind[] = [
    'unsupported_fact',
    'unsourced_cause',
    'number',
    'advice_or_prediction',
    'tone',
    'writing',
    'other',
];

/**
 * Kind of a review entry the reviewer takes back: writing its reason showed that the draft is right.
 * Only the reply schema knows it; `normalizeMarketWrapReview` drops such an entry.
 */
export const MARKET_WRAP_WITHDRAWN_KIND = 'none';

/** IANA zone of the Korean exchange (KRX); it has no daylight saving time. */
export const KR_MARKET_TIME_ZONE = 'Asia/Seoul';

/**
 * KRX regular-session open, minutes since midnight KST (09:00). Core carries no
 * KRX holiday calendar, so a consumer builds its own `MarketSessionSpec` from
 * these hours plus its holiday list and passes it to `getMarketWrapSessionGate`.
 */
export const KR_REGULAR_OPEN_MINUTE = 9 * 60;

/** KRX regular-session close, minutes since midnight KST (15:30). */
export const KR_REGULAR_CLOSE_MINUTE = 15 * 60 + 30;

/** When each market's articles are due, in minutes. */
export interface MarketWrapTiming {
    /** The close article is due this long after the regular close. */
    readonly closeDelayMinutes: number;
    /** The pre-open note is due this long before the regular open. */
    readonly preopenLeadMinutes: number;
}

/**
 * Article timing per market: the close article 20 minutes after the close (the
 * closing prices have settled), the U.S. pre-open note 90 minutes before the open
 * and the Korean one 60 minutes before it (about 08:00 KST).
 */
export const MARKET_WRAP_TIMING: Readonly<
    Record<MarketWrapMarket, MarketWrapTiming>
> = {
    us: { closeDelayMinutes: 20, preopenLeadMinutes: 90 },
    kr: { closeDelayMinutes: 20, preopenLeadMinutes: 60 },
};
