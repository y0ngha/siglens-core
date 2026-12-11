import {
    EVENT_KEY_REGIONS,
    regionsConflict,
    regionsOf,
} from '@/domain/marketIssue/eventKeyRegion';
import {
    directionsOppose,
    directionWords,
    eventGrams,
    GRAM_SIZE,
    hasGenericWord,
    jaccard,
    NON_WORD_RE,
} from '@/domain/marketIssue/titleGrams';
import { resolveMarketIssueThresholds } from '@/domain/marketIssue/resolveThresholds';
import type { MarketWrapMarket } from '@/domain/marketWrap/types';
import type {
    IssueClusterCandidate,
    MarketIssueThresholdOverrides,
    MarketIssueThresholds,
    OpenMarketIssue,
} from '@/domain/marketIssue/types';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Words of an event key that say nothing about which event it is: months,
 * quarters and the region words the model adds or drops at will.
 */
const EVENT_KEY_NOISE: ReadonlySet<string> = new Set([
    'jan',
    'january',
    'feb',
    'february',
    'mar',
    'march',
    'apr',
    'april',
    'may',
    'jun',
    'june',
    'jul',
    'july',
    'aug',
    'august',
    'sep',
    'sept',
    'september',
    'oct',
    'october',
    'nov',
    'november',
    'dec',
    'december',
    'q1',
    'q2',
    'q3',
    'q4',
    'us',
    'usa',
    'global',
]);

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

interface ParsedEventKey {
    /** The leading region token, or `null` when the key does not start with one. */
    readonly region: string | null;
    readonly words: ReadonlySet<string>;
}

/**
 * Splits an event key into its leading region and its scored words (dates,
 * months, `us` and a plural `s` removed): `us-ppi-october-2026` and
 * `ppi-us-2026-10` both score `{ppi}`, but only the first has a region.
 * Only a leading region token is stripped from the words, so `eu` in
 * `us-tariff-eu` still tells that tariff from `us-tariff-china`.
 */
function parseEventKey(key: string): ParsedEventKey {
    const parts = key
        .toLowerCase()
        .split('-')
        .filter(word => word !== '');
    const region =
        parts.length > 0 && EVENT_KEY_REGIONS.has(parts[0]) ? parts[0] : null;
    const rest = region === null ? parts : parts.slice(1);
    const words = new Set(
        rest
            .filter(word => !/^\d+$/.test(word) && !EVENT_KEY_NOISE.has(word))
            .map(word =>
                word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
            )
    );
    return { region, words };
}

/**
 * The best Jaccard of the candidate key's words against any of the issue's
 * keys. A key pair whose regions are both set and differ scores 0: `kr-cpi`
 * and `us-cpi` are two events.
 */
function bestKeyWordScore(
    candidate: ParsedEventKey,
    issue: OpenMarketIssue
): number {
    const keys = [issue.eventKey, ...(issue.eventKeys ?? [])];
    return keys.reduce((best, key) => {
        if (key === null || key === '') return best;
        const other = parseEventKey(key);
        if (
            candidate.region !== null &&
            other.region !== null &&
            candidate.region !== other.region
        ) {
            return best;
        }
        return Math.max(best, jaccard(candidate.words, other.words));
    }, 0);
}

/**
 * Whether the issue may take the candidate: not when the issue's first article
 * is more than `clusterMaxJoinHours` older. Unknown times never block, so a
 * caller that passes none keeps the old behaviour.
 */
function isJoinable(
    candidate: IssueClusterCandidate,
    issue: OpenMarketIssue,
    thresholds: MarketIssueThresholds
): boolean {
    const at = Date.parse(candidate.publishedAt ?? '');
    const firstSeen = Date.parse(issue.firstSeenAt ?? '');
    if (!Number.isFinite(at) || !Number.isFinite(firstSeen)) return true;
    return at - firstSeen <= thresholds.clusterMaxJoinHours * HOUR_MS;
}

/**
 * Step 3's guard: two titles that carry a generic word join only through an
 * event word they share. Titles without any generic word are compared as before.
 */
function sharesEventWord(
    candidateTitle: string,
    candidateWords: ReadonlySet<string>,
    issue: OpenMarketIssue,
    market: MarketWrapMarket
): boolean {
    if (
        !hasGenericWord(candidateTitle, market) &&
        !hasGenericWord(issue.titleKo, market)
    ) {
        return true;
    }
    const other = eventGrams(issue.titleKo, market);
    return [...candidateWords].some(gram => other.has(gram));
}

/** Step 4 of {@link matchIssueCluster}: the same event headlined in other words. */
function matchByEventTitle(
    candidate: IssueClusterCandidate,
    market: MarketWrapMarket,
    open: readonly OpenMarketIssue[],
    thresholds: MarketIssueThresholds
): string | null {
    const { topic, publishedAt } = candidate;
    const at = Date.parse(publishedAt ?? '');
    if (topic === undefined || !Number.isFinite(at)) return null;
    const grams = eventGrams(candidate.titleKo, market);
    if (grams.size === 0) return null;
    const regions = regionsOf([candidate.eventKey]);
    const direction = directionWords(candidate.titleKo);
    let bestId: string | null = null;
    let best = 0;
    for (const issue of open) {
        if (issue.topic !== topic) continue;
        const latest = Date.parse(issue.lastSeenAt ?? issue.firstSeenAt ?? '');
        if (
            !Number.isFinite(latest) ||
            Math.abs(at - latest) >
                thresholds.clusterMergeOverlapHours * HOUR_MS
        ) {
            continue;
        }
        if (
            regionsConflict(
                regions,
                regionsOf([issue.eventKey, ...(issue.eventKeys ?? [])])
            ) ||
            directionsOppose(direction, directionWords(issue.titleKo))
        ) {
            continue;
        }
        const score = jaccard(grams, eventGrams(issue.titleKo, market));
        if (score >= thresholds.clusterMergeTitleJaccard && score > best) {
            best = score;
            bestId = issue.id;
        }
    }
    return bestId;
}

/** Step 2 of {@link matchIssueCluster}: the same event named in other words. */
function matchByKeyWords(
    candidate: IssueClusterCandidate,
    eventKey: string,
    open: readonly OpenMarketIssue[],
    thresholds: MarketIssueThresholds
): string | null {
    const { topic, publishedAt } = candidate;
    if (topic === undefined || publishedAt === undefined) return null;
    const at = Date.parse(publishedAt);
    if (!Number.isFinite(at)) return null;
    const parsed = parseEventKey(eventKey);
    let bestId: string | null = null;
    let best = 0;
    for (const issue of open) {
        if (issue.topic !== topic || issue.firstSeenAt === undefined) continue;
        const firstSeen = Date.parse(issue.firstSeenAt);
        if (
            !Number.isFinite(firstSeen) ||
            at - firstSeen > thresholds.eventKeyMaxAgeHours * HOUR_MS
        ) {
            continue;
        }
        const score = bestKeyWordScore(parsed, issue);
        if (score >= thresholds.eventKeyTokenJaccard && score > best) {
            best = score;
            bestId = issue.id;
        }
    }
    return bestId;
}

/**
 * Finds the open issue a cluster belongs to, so one event never opens a second one.
 *
 * 1. Same `eventKey` wins (the first open issue carrying it, as `eventKey` or in
 *    `eventKeys`).
 * 2. Otherwise the same event worded differently (the model names one event
 *    `ppi-us-2026-10`, `us-ppi-october-2026`, ...): the open issue with the
 *    highest word overlap of the event keys, at or above `eventKeyTokenJaccard`
 *    (0.34), when the topics agree and the issue's first article is at most
 *    `eventKeyMaxAgeHours` (24) older than the candidate. The leading region
 *    (`us`, `kr`, `eu`, `jp`, `cn`, `uk`, `global`, `crypto`) gates instead of
 *    scoring: two keys that both have one and differ never match
 *    (`kr-cpi-2026-11` vs `us-cpi-2026-11`), and a key without one may match
 *    any region. Dates, months, `us` and a plural `s` are dropped from the
 *    words. A qualifier that is missing on one side still merges
 *    (`us-cpi` with `us-core-cpi`: one event named at two levels of detail,
 *    the merge is the safer error); `us-fomc-decision` and `us-fomc-minutes`
 *    or `us-tariff-china` and `us-tariff-eu` stay apart. It needs `topic` and
 *    `publishedAt` on the candidate and `topic` and `firstSeenAt` on the issue;
 *    without them this step is skipped.
 * 3. Otherwise the open issue whose Korean title has the highest character
 *    3-gram Jaccard similarity with the cluster's, at or above
 *    `thresholds.clusterTitleJaccard`.
 * 4. Otherwise (`market` given only) an issue of the same topic whose latest
 *    article (`lastSeenAt`, else `firstSeenAt`) is at most
 *    `clusterMergeOverlapHours` (24) from the candidate and whose title shares at
 *    least `clusterMergeTitleJaccard` (0.3) of the character 2/3-grams of the
 *    candidate's, bracket tags and the market's generic words
 *    (`MARKET_ISSUE_GENERIC_TITLE_WORDS`) removed. It needs `topic` and
 *    `publishedAt` on the candidate. Never across regions (the leading region of
 *    the candidate's event key against those of the issue's keys: `kr-cpi` and
 *    `us-cpi` are two events; a key without a region conflicts with none) and
 *    never across opposite directions (one title only 매수, the other only 매도;
 *    likewise 급등/급락, 상승/하락, 인상/인하).
 *
 * When `candidate.market` is given (`'kr'` or `'us'`) three rules are added; a
 * caller that leaves it out keeps the behaviour described above, unchanged:
 * an issue whose `firstSeenAt` is more than `clusterMaxJoinHours` (48) before
 * `candidate.publishedAt` takes no article in any step (skipped when either
 * time is missing); step 3 joins two titles that carry a generic word only when
 * they also share an event word, so "뉴욕증시 급락" alone never joins; step 4
 * runs.
 *
 * Spaces and punctuation are ignored in titles; a tie goes to the earlier issue
 * in `open` in every step.
 *
 * @param candidate - The cluster's event key, Korean title, topic, publish time and market.
 * @param open - The issues already open.
 * @param thresholdOverrides - Optional override of `MARKET_ISSUE_THRESHOLDS`.
 * @returns The matching issue's id, or `null` when none matches.
 */
export function matchIssueCluster(
    candidate: IssueClusterCandidate,
    open: readonly OpenMarketIssue[],
    thresholdOverrides?: MarketIssueThresholdOverrides
): string | null {
    const thresholds = resolveMarketIssueThresholds(thresholdOverrides);
    const { market, eventKey } = candidate;
    const joinable =
        market === undefined
            ? open
            : open.filter(issue => isJoinable(candidate, issue, thresholds));
    if (eventKey !== null && eventKey !== '') {
        const byKey = joinable.find(
            issue =>
                issue.eventKey === eventKey ||
                (issue.eventKeys ?? []).includes(eventKey)
        );
        if (byKey !== undefined) return byKey.id;
        const byWords = matchByKeyWords(
            candidate,
            eventKey,
            joinable,
            thresholds
        );
        if (byWords !== null) return byWords;
    }
    const grams = trigrams(candidate.titleKo);
    const eventWords =
        market === undefined
            ? new Set<string>()
            : eventGrams(candidate.titleKo, market);
    let bestId: string | null = null;
    let best = 0;
    for (const issue of joinable) {
        const score = jaccard(grams, trigrams(issue.titleKo));
        if (
            score >= thresholds.clusterTitleJaccard &&
            score > best &&
            (market === undefined ||
                sharesEventWord(candidate.titleKo, eventWords, issue, market))
        ) {
            best = score;
            bestId = issue.id;
        }
    }
    if (bestId !== null || market === undefined) return bestId;
    return matchByEventTitle(candidate, market, joinable, thresholds);
}
