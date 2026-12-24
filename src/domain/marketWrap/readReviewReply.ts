import { asArray, asObject } from '@/domain/analysis/normalizePrimitives';
import { MARKET_WRAP_WITHDRAWN_KIND } from '@/domain/marketWrap/constants';

/** What a reviewer reply says once the entries it took back are gone. */
interface ReviewReply {
    /** The raw entries that stand, readable or not. */
    readonly entries: readonly unknown[];
    /** Whether the reply approves the draft. */
    readonly passed: boolean;
}

/** Whether the reviewer took this entry back ({@link MARKET_WRAP_WITHDRAWN_KIND}). */
function isWithdrawn(entry: unknown): boolean {
    return asObject(entry)?.kind === MARKET_WRAP_WITHDRAWN_KIND;
}

/**
 * @internal
 * Reads the list and the verdict of a reviewer reply, failing closed. The market wrap and the issue brief
 * share it, so the two reviewers cannot come to approve a draft on different terms.
 *
 * Entries the reviewer took back are dropped first. A draft is then approved only when the reply lists no
 * issue (an entry too broken to keep still counts as listed) and says `pass`, or says `fail` about nothing
 * but entries it took back: the verdict sums up the list, so with every entry withdrawn there is nothing
 * left to fail on. Anything else is not approved: a missing or unknown verdict, a missing list, a `pass`
 * that still lists issues, or a `fail` that lists nothing.
 *
 * @param reply - The parsed reply object.
 * @returns The entries that stand and whether the draft is approved.
 */
export function readReviewReply(reply: Record<string, unknown>): ReviewReply {
    const listed = asArray(reply.issues);
    const entries = listed.filter(entry => !isWithdrawn(entry));
    const passed =
        Array.isArray(reply.issues) &&
        entries.length === 0 &&
        (reply.verdict === 'pass' ||
            (reply.verdict === 'fail' && listed.length > 0));
    return { entries, passed };
}
