import {
    asArray,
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
 * closed: a brief is approved only when the reply is readable, says `pass`, and
 * lists no issue. An unparseable reply, a missing or unknown verdict, or a `pass`
 * that still lists issues is `fail`. A `fail` keeps its readable issues (at most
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
        const rawIssues = asArray(o.issues);
        const issues = rawIssues
            .map(normalizeIssue)
            .filter((i): i is MarketIssueBriefIssue => i !== null)
            .slice(0, MARKET_WRAP_MAX_REVIEW_ISSUES);
        const passed =
            o.verdict === 'pass' &&
            Array.isArray(o.issues) &&
            rawIssues.length === 0;
        return { verdict: passed ? 'pass' : 'fail', issues };
    } catch {
        return FAIL_CLOSED;
    }
}
