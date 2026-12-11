import type {
    MarketIssueBrief,
    MarketIssueBriefCheck,
    MarketIssueBriefIssue,
    MarketIssueBriefReview,
} from '@/domain/marketIssue/briefTypes';
import type { ActiveModelId } from '@/domain/types';

/** Options of `runMarketIssueBrief`. */
export interface RunMarketIssueBriefOptions {
    /** Aborts the in-flight model call. */
    readonly signal?: AbortSignal;
}

/** One write-check-review round. */
export interface MarketIssueBriefAttempt {
    /** The normalized draft, or `null` when the reply had no usable brief. */
    readonly brief: MarketIssueBrief | null;
    /** Deterministic check, or `null` when there was no draft to check. */
    readonly check: MarketIssueBriefCheck | null;
    /** Review, or `null` when there was no draft to review. An unreadable reply is a `fail` with no issues. */
    readonly review: MarketIssueBriefReview | null;
    /**
     * Set when the draft's `koreaImplication` was dropped: the field was
     * removed from {@link MarketIssueBriefAttempt.brief}, and `check` and
     * `review` no longer list its issues. Absent otherwise.
     */
    readonly droppedKoreaImplication?: {
        readonly text: string;
        readonly issues: readonly MarketIssueBriefIssue[];
    };
}

/** What was checked, for the consumer to store as the brief's verification record. */
export interface MarketIssueBriefVerification {
    /** One entry per round: one, or two when the first draft was rewritten. */
    readonly attempts: readonly MarketIssueBriefAttempt[];
}

/** Prompt versions the brief was produced with. */
export interface MarketIssueBriefPromptVersions {
    readonly write: string;
    readonly review: string;
}

/** Result of `runMarketIssueBrief`. */
export interface RunMarketIssueBriefResult {
    /** `published`: the brief passed the check and the review. `rejected`: no draft passed; show the issue without a brief or not at all. */
    readonly status: 'published' | 'rejected';
    /** The approved brief, or `null` for `rejected`. */
    readonly brief: MarketIssueBrief | null;
    readonly verification: MarketIssueBriefVerification;
    /** Model that wrote and reviewed. */
    readonly model: ActiveModelId;
    readonly promptVersions: MarketIssueBriefPromptVersions;
}
