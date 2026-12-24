import type { MarketWrapOutcome } from '@/domain/marketWrap/types';

/** What the decision reads of an issue: its kind. */
interface IssueLike {
    readonly kind: string;
}

/** What the decision reads of a deterministic check. */
interface CheckLike {
    readonly ok: boolean;
    readonly issues: readonly IssueLike[];
}

/** What the decision reads of a review. */
interface ReviewLike {
    readonly verdict: 'pass' | 'fail';
    readonly issues: readonly IssueLike[];
}

/** Options of {@link decideMarketWrapOutcome}. */
interface DecideOptions {
    /** `true` on the last attempt, when a `rewrite` is no longer possible. */
    readonly finalAttempt?: boolean;
}

/** The soft kind: a style problem that never blocks the last attempt. */
const SOFT_KIND = 'writing';

/** @internal Whether text with this issue must not be published. */
export function isBlockingIssue(issue: IssueLike): boolean {
    return issue.kind !== SOFT_KIND;
}

/**
 * Decides what to do with a draft from the deterministic check and the review.
 *
 * - `publish`: the check found nothing and the review passed with no issue.
 * - `rewrite`: something was found (by either), so a rewrite has issues to fix.
 * - `publish` also on the final attempt when every issue found (by either) is
 *   `writing` (soft) and the review was readable: the draft is kept and the issues stay in the verification
 *   record. Any other kind still blocks.
 * - `data_only`: the review did not pass but named nothing to fix (an unreadable
 *   reply fails closed this way), so this draft cannot be used.
 *
 * The caller owns the attempt budget and decides what a `rewrite` on the last attempt becomes.
 *
 * @param check - Result of `checkMarketWrapDraft`.
 * @param review - Result of the review pass.
 * @param options - `finalAttempt` lets a draft with only `writing` issues publish.
 * @returns The outcome.
 */
export function decideMarketWrapOutcome(
    check: CheckLike,
    review: ReviewLike,
    options: DecideOptions = {}
): MarketWrapOutcome {
    const issues = [...check.issues, ...review.issues];
    if (check.ok && review.verdict === 'pass' && issues.length === 0) {
        return 'publish';
    }
    if (issues.length === 0) return 'data_only';
    const onlySoft = !issues.some(isBlockingIssue);
    // A review that failed without naming anything (an unreadable reply) never approves.
    const reviewApproved =
        review.verdict === 'pass' || review.issues.length > 0;
    return options.finalAttempt === true && onlySoft && reviewApproved
        ? 'publish'
        : 'rewrite';
}
