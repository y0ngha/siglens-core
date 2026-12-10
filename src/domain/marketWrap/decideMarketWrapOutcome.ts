import type { MarketWrapOutcome } from '@/domain/marketWrap/types';

/** What the decision reads of a deterministic check; the issue type does not matter. */
interface CheckLike {
    readonly ok: boolean;
    readonly issues: readonly unknown[];
}

/** What the decision reads of a review; the issue type does not matter. */
interface ReviewLike {
    readonly verdict: 'pass' | 'fail';
    readonly issues: readonly unknown[];
}

/**
 * Decides what to do with a draft from the deterministic check and the review.
 *
 * - `publish`: the check found nothing and the review passed with no issue.
 * - `rewrite`: something was found (by either), so a rewrite has issues to fix.
 * - `data_only`: the review did not pass but named nothing to fix (an unreadable
 *   reply fails closed this way); a rewrite would have nothing to act on.
 *
 * The caller owns the attempt budget: a `rewrite` on the last attempt is
 * `data_only`.
 *
 * @param check - Result of `checkMarketWrapDraft`.
 * @param review - Result of the review pass.
 * @returns The outcome.
 */
export function decideMarketWrapOutcome(
    check: CheckLike,
    review: ReviewLike
): MarketWrapOutcome {
    if (check.ok && review.verdict === 'pass' && review.issues.length === 0) {
        return 'publish';
    }
    return check.issues.length > 0 || review.issues.length > 0
        ? 'rewrite'
        : 'data_only';
}
