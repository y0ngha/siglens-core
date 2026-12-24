import type {
    MarketWrapCheck,
    MarketWrapInput,
    MarketWrapMarket,
    MarketWrapPreopenInput,
    MarketWrapNarrative,
    MarketWrapReview,
    MarketWrapSession,
    MarketWrapTopicOf,
} from '@/domain/marketWrap/types';
import type { ActiveModelId } from '@/domain/types';

/** Options of `runMarketWrap`. */
export interface RunMarketWrapOptions {
    /** Aborts the in-flight model call. */
    readonly signal?: AbortSignal;
}

/** One write-check-review round. */
export interface MarketWrapAttempt<S extends MarketWrapSession = 'close'> {
    /** The normalized draft, or `null` when the reply had no usable article. */
    readonly narrative: MarketWrapNarrative<MarketWrapTopicOf<S>> | null;
    /** Deterministic check, or `null` when there was no draft to check. */
    readonly check: MarketWrapCheck | null;
    /** Review, or `null` when there was no draft to review. An unreadable reply is a `fail` with no issues. */
    readonly review: MarketWrapReview | null;
}

/** Which draft was published although none passed, and what was taken out of it. */
export interface MarketWrapTrimming {
    /** Zero-based index into {@link MarketWrapVerification.attempts}. */
    readonly attempt: number;
    /** The sentences taken out, in reading order; empty when only `writing` issues were left. */
    readonly removed: readonly string[];
}

/** What was checked, for the consumer to store as the article's verification record. */
export interface MarketWrapVerification<S extends MarketWrapSession = 'close'> {
    /** One entry per round, four at most. */
    readonly attempts: readonly MarketWrapAttempt<S>[];
    /** Set when no draft passed and one was published without its flagged sentences. */
    readonly trimmed?: MarketWrapTrimming;
}

/** Prompt versions the article was produced with. */
export interface MarketWrapPromptVersions {
    readonly write: string;
    readonly review: string;
}

/** Result of `runMarketWrap`. */
export interface RunMarketWrapResult<S extends MarketWrapSession = 'close'> {
    /** Which article was written: `'close'` for a {@link MarketWrapInput}, `'preopen'` for a {@link MarketWrapPreopenInput}. */
    readonly session: S;
    /** Which market was written: `'kr'` for an input with `market: 'kr'`, otherwise `'us'`. */
    readonly market: MarketWrapMarket;
    /**
     * `published`: the narrative passed the check and the review, or is a draft without the sentences they
     * flagged (`verification.trimmed`). `data_only`: no draft stands even so, publish the tables only.
     */
    readonly status: 'published' | 'data_only';
    /** The approved narrative, or `null` for `data_only`. */
    readonly narrative: MarketWrapNarrative<MarketWrapTopicOf<S>> | null;
    readonly verification: MarketWrapVerification<S>;
    /** Model that wrote and reviewed. */
    readonly model: ActiveModelId;
    readonly promptVersions: MarketWrapPromptVersions;
}
