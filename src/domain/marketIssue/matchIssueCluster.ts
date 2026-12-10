import { MARKET_ISSUE_THRESHOLDS } from '@/domain/marketIssue/constants';
import type {
    IssueClusterCandidate,
    OpenMarketIssue,
} from '@/domain/marketIssue/types';

const GRAM_SIZE = 3;

/** Letters and digits of any script; spaces, punctuation and symbols drop out. */
const NON_WORD_RE = /[^\p{L}\p{N}]+/gu;

/** Character 3-grams of a title; a title shorter than three characters is one gram. */
function trigrams(title: string): Set<string> {
    const chars = [...title.toLowerCase().replace(NON_WORD_RE, '')];
    if (chars.length === 0) return new Set();
    if (chars.length < GRAM_SIZE) return new Set([chars.join('')]);
    return new Set(
        Array.from({ length: chars.length - GRAM_SIZE + 1 }, (_, i) =>
            chars.slice(i, i + GRAM_SIZE).join('')
        )
    );
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    const shared = [...a].filter(gram => b.has(gram)).length;
    return shared / (a.size + b.size - shared);
}

/**
 * Finds the open issue a cluster belongs to, so one event never opens a second one.
 *
 * Same `eventKey` wins (the first open issue carrying it). Otherwise the open
 * issue whose Korean title has the highest character 3-gram Jaccard similarity
 * with the cluster's, at or above `MARKET_ISSUE_THRESHOLDS.clusterTitleJaccard`.
 * Spaces and punctuation are ignored; a tie goes to the earlier issue in `open`.
 *
 * @param candidate - The cluster's event key and Korean title.
 * @param open - The issues already open.
 * @returns The matching issue's id, or `null` when none matches.
 */
export function matchIssueCluster(
    candidate: IssueClusterCandidate,
    open: readonly OpenMarketIssue[]
): string | null {
    const { eventKey } = candidate;
    if (eventKey !== null && eventKey !== '') {
        const byKey = open.find(issue => issue.eventKey === eventKey);
        if (byKey !== undefined) return byKey.id;
    }
    const grams = trigrams(candidate.titleKo);
    let bestId: string | null = null;
    let best = 0;
    for (const issue of open) {
        const score = jaccard(grams, trigrams(issue.titleKo));
        if (
            score >= MARKET_ISSUE_THRESHOLDS.clusterTitleJaccard &&
            score > best
        ) {
            best = score;
            bestId = issue.id;
        }
    }
    return bestId;
}
