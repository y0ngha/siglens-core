import {
    asArray,
    asObject,
    asOptionalEnum,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import { downgradeSentenceCountKind } from '@/domain/articleWriting/writingRules';
import {
    MARKET_WRAP_ISSUE_KINDS,
    MARKET_WRAP_MAX_ISSUE_TEXT_LENGTH,
    MARKET_WRAP_MAX_REVIEW_ISSUES,
    MARKET_WRAP_WITHDRAWN_KIND,
} from '@/domain/marketWrap/constants';
import type {
    MarketWrapIssue,
    MarketWrapReview,
} from '@/domain/marketWrap/types';

/** What a reply that cannot be read counts as: not approved. */
const FAIL_CLOSED: MarketWrapReview = { verdict: 'fail', issues: [] };

function normalizeWhere(raw: unknown): 'summary' | number {
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
        return raw;
    }
    if (typeof raw === 'string') {
        const text = raw.trim();
        if (/^\d+$/.test(text)) return Number(text);
    }
    return 'summary';
}

function normalizeIssue(raw: unknown): MarketWrapIssue | null {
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

/** Whether the reviewer took this entry back ({@link MARKET_WRAP_WITHDRAWN_KIND}). */
function isWithdrawn(raw: unknown): boolean {
    return asObject(raw)?.kind === MARKET_WRAP_WITHDRAWN_KIND;
}

/**
 * @internal
 * Normalizes a raw reviewer reply into a {@link MarketWrapReview}, failing closed.
 *
 * Entries the reviewer took back are dropped first. A draft is then approved only when the reply is
 * readable, lists no issue (an entry too broken to keep still counts as listed) and says `pass`, or
 * says `fail` about nothing but entries it took back: the verdict sums up the list, so with every entry
 * withdrawn there is nothing left to fail on. Anything else is `fail`: an unparseable reply, a
 * missing or unknown verdict, a `pass` that still lists issues, or a `fail` that lists nothing. A reply
 * that says `fail` keeps its readable issues (at most {@link MARKET_WRAP_MAX_REVIEW_ISSUES}); an unknown
 * `kind` becomes `other` and an unreadable `where` becomes `summary`. `incomplete` marks a list that
 * lost an entry, either unreadable or past the cap.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @returns A review. Never throws.
 */
export function normalizeMarketWrapReview(raw: unknown): MarketWrapReview {
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return FAIL_CLOSED;
        const listed = asArray(o.issues);
        const rawIssues = listed.filter(issue => !isWithdrawn(issue));
        const issues = rawIssues
            .map(normalizeIssue)
            .filter((i): i is MarketWrapIssue => i !== null)
            .slice(0, MARKET_WRAP_MAX_REVIEW_ISSUES);
        const incomplete = issues.length < rawIssues.length;
        const passed =
            Array.isArray(o.issues) &&
            rawIssues.length === 0 &&
            (o.verdict === 'pass' ||
                (o.verdict === 'fail' && listed.length > 0));
        return {
            verdict: passed ? 'pass' : 'fail',
            issues,
            ...(incomplete ? { incomplete } : {}),
        };
    } catch {
        return FAIL_CLOSED;
    }
}
