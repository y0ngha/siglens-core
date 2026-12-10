import type {
    MarketWrapIssueKind,
    MarketWrapPreopenTopic,
    MarketWrapTopic,
} from '@/domain/marketWrap/types';

/** Fewest paragraphs an article may have. */
export const MARKET_WRAP_MIN_PARAGRAPHS = 3;

/** Most paragraphs an article may have; the normalizer drops the rest. */
export const MARKET_WRAP_MAX_PARAGRAPHS = 6;

/** Most issues a review may carry; the normalizer drops the rest. */
export const MARKET_WRAP_MAX_REVIEW_ISSUES = 12;

/** Longest excerpt or reason kept from a review issue, in characters. */
export const MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH = 300;

/** Paragraph topics in the order the article presents them. */
export const MARKET_WRAP_TOPICS: readonly MarketWrapTopic[] = [
    'drivers',
    'sectors_stocks',
    'macro',
    'expectations',
    'next_session',
];

/** Fewest paragraphs a pre-open article may have. */
export const MARKET_PREOPEN_MIN_PARAGRAPHS = 2;

/** Most paragraphs a pre-open article may have; the normalizer drops the rest. */
export const MARKET_PREOPEN_MAX_PARAGRAPHS = 4;

/** Pre-open paragraph topics in the order the article presents them. */
export const MARKET_PREOPEN_TOPICS: readonly MarketWrapPreopenTopic[] = [
    'overnight_futures',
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
