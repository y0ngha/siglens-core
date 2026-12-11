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

/** What was checked, for the consumer to store as the article's verification record. */
export interface MarketWrapVerification<S extends MarketWrapSession = 'close'> {
    /** One entry per round: one, or two when the first draft was rewritten. */
    readonly attempts: readonly MarketWrapAttempt<S>[];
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
    /** `published`: the narrative passed the check and the review. `data_only`: no draft passed, publish the tables only. */
    readonly status: 'published' | 'data_only';
    /** The approved narrative, or `null` for `data_only`. */
    readonly narrative: MarketWrapNarrative<MarketWrapTopicOf<S>> | null;
    readonly verification: MarketWrapVerification<S>;
    /** Model that wrote and reviewed. */
    readonly model: ActiveModelId;
    readonly promptVersions: MarketWrapPromptVersions;
}
