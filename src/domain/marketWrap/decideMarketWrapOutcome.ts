import type {
    MarketWrapCheck,
    MarketWrapOutcome,
    MarketWrapReview,
} from '@/domain/marketWrap/types';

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
    check: MarketWrapCheck,
    review: MarketWrapReview
): MarketWrapOutcome {
    if (check.ok && review.verdict === 'pass' && review.issues.length === 0) {
        return 'publish';
    }
    return check.issues.length > 0 || review.issues.length > 0
        ? 'rewrite'
        : 'data_only';
}
