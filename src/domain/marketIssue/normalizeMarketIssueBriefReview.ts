import {
    asObject,
    asOptionalEnum,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import { downgradeSentenceCountKind } from '@/domain/articleWriting/writingRules';
import type {
    MarketIssueBriefIssue,
    MarketIssueBriefLocation,
    MarketIssueBriefReview,
} from '@/domain/marketIssue/briefTypes';
import {
    MARKET_WRAP_ISSUE_KINDS,
    MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH,
    MARKET_WRAP_MAX_REVIEW_ISSUES,
} from '@/domain/marketWrap/constants';
import { readReviewReply } from '@/domain/marketWrap/readReviewReply';

/** What a reply that cannot be read counts as: not approved. */
const FAIL_CLOSED: MarketIssueBriefReview = { verdict: 'fail', issues: [] };

function normalizeWhere(where: unknown): MarketIssueBriefLocation {
    return where === 'title' || where === 'koreaImplication'
        ? where
        : 'summary';
}

function normalizeIssue(raw: unknown): MarketIssueBriefIssue | null {
    const o = asObject(raw);
    if (o === null) return null;
    const excerpt = asString(o.excerpt)
        .trim()
        .slice(0, MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH);
    const reason = asString(o.reason)
        .trim()
        .slice(0, MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH);
    if (excerpt === '' && reason === '') return null;
    return {
        where: normalizeWhere(o.where),
        kind: downgradeSentenceCountKind(
            asOptionalEnum(o.kind, MARKET_WRAP_ISSUE_KINDS) ?? 'other',
            reason
        ),
        excerpt,
        reason,
    };
}

/**
 * @internal
 * Normalizes a raw reviewer reply into a {@link MarketIssueBriefReview}, failing
 * closed. {@link readReviewReply} says when a reply approves the brief; anything
 * else, an unparseable reply included, is `fail`. A `fail` keeps its readable issues (at most
 * {@link MARKET_WRAP_MAX_REVIEW_ISSUES}); an unknown `kind` becomes `other` and an
 * unreadable `where` becomes `summary`.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @returns A review. Never throws.
 */
export function normalizeMarketIssueBriefReview(
    raw: unknown
): MarketIssueBriefReview {
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return FAIL_CLOSED;
        const { entries, passed } = readReviewReply(o);
        const issues = entries
            .map(normalizeIssue)
            .filter((i): i is MarketIssueBriefIssue => i !== null)
            .slice(0, MARKET_WRAP_MAX_REVIEW_ISSUES);
        return { verdict: passed ? 'pass' : 'fail', issues };
    } catch {
        return FAIL_CLOSED;
    }
}
