import type {
    MarketIssueStage,
    MarketIssueTopic,
} from '@/domain/marketIssue/types';
import type { MarketWrapIssueKind } from '@/domain/marketWrap/types';

/**
 * Types of the major-issue brief: a title and a short summary (at most 2 sentences per line, 5 in all) about one event,
 * written from the cluster's articles and the measured market reaction. Every
 * number in the input is a finished display string, so the model copies numbers
 * and never computes any.
 */

/** A news article the writer may cite. */
export interface MarketIssueBriefArticle {
    /** Id the writer returns in `sourceIds`. */
    readonly id: string;
    /** Outlet name, as the writer should name it. */
    readonly publisher: string;
    readonly title: string;
    readonly summary: string;
}

/** Input of `runMarketIssueBrief`. */
export interface MarketIssueBriefInput {
    /**
     * Market the issue belongs to. Omitted means `'us'` (backward compatible).
     * Only a US-market `market_structure` issue may carry a `koreaImplication`
     * (see `wantsKoreaImplication`).
     */
    readonly market?: 'us' | 'kr';
    readonly topic: MarketIssueTopic;
    readonly stage: MarketIssueStage;
    /** Working title (the first article's or the previous brief's), or `null`. */
    readonly titleKo: string | null;
    /** Kebab-case event name from the news card, or `null`. */
    readonly eventKey: string | null;
    /** When the first article appeared, as a display label, e.g. `12월 10일 오전 9시`. */
    readonly firstSeenLabel: string;
    /**
     * Measured reactions, one display string per row, e.g.
     * `S&P 500 선물 -0.9% (보도 1시간 뒤)`. Empty when none was measured.
     */
    readonly reactions: readonly string[];
    /** The only sources a cause may come from. */
    readonly articles: readonly MarketIssueBriefArticle[];
}

/** What the model writes. */
export interface MarketIssueBrief {
    /** A short Korean noun phrase naming the event. */
    readonly title: string;
    /** At most 2 sentences per line and 5 in all, in 해요체. */
    readonly summary: string;
    /** Ids of the input articles the summary relies on. */
    readonly sourceIds: readonly string[];
    /**
     * What a US market rule or structure change means in practice for
     * investors in Korea who trade US stocks: one or two descriptive sentences
     * in 해요체, grounded in the input. Written only when `wantsKoreaImplication`
     * is true (a US `market_structure` issue); dropped for every other issue
     * whatever the model wrote. Absent when the input does not
     * support a grounded sentence, or when the check or the reviewer rejected it
     * (the field is dropped, never the brief). Older consumers ignore it.
     */
    readonly koreaImplication?: string;
}

/** Where in a brief a defect sits. */
export type MarketIssueBriefLocation = 'title' | 'summary' | 'koreaImplication';

/** One defect found in a brief, by the deterministic check or by the reviewer. */
export interface MarketIssueBriefIssue {
    readonly where: MarketIssueBriefLocation;
    readonly kind: MarketWrapIssueKind;
    /** The offending words. */
    readonly excerpt: string;
    /** What is wrong, in one sentence. */
    readonly reason: string;
}

/** Result of the deterministic check over a brief. */
export interface MarketIssueBriefCheck {
    /** `true` when {@link MarketIssueBriefCheck.issues} is empty. */
    readonly ok: boolean;
    readonly issues: readonly MarketIssueBriefIssue[];
}

/** Verdict of the reviewer pass over a brief. */
export interface MarketIssueBriefReview {
    readonly verdict: 'pass' | 'fail';
    readonly issues: readonly MarketIssueBriefIssue[];
}
