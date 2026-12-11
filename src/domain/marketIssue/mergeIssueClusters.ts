import {
    regionsConflict,
    regionsOf,
} from '@/domain/marketIssue/eventKeyRegion';
import { resolveMarketIssueThresholds } from '@/domain/marketIssue/resolveThresholds';
import {
    combineDirections,
    directionsOppose,
    directionWords,
    eventGrams,
    jaccard,
} from '@/domain/marketIssue/titleGrams';
import type {
    MarketIssueThresholdOverrides,
    MergeableIssueCluster,
} from '@/domain/marketIssue/types';
import type { MarketWrapMarket } from '@/domain/marketWrap/types';
import type { NewsCardTopic } from '@/domain/types';

const HOUR_MS = 60 * 60 * 1000;

/** What the comparison needs of a cluster, or of a group of merged clusters. */
interface Profile {
    /** The event grams of each title that has any, computed once. */
    readonly titleGrams: readonly ReadonlySet<string>[];
    readonly topicCounts: ReadonlyMap<NewsCardTopic, number>;
    readonly regions: ReadonlySet<string>;
    readonly directions: ReadonlySet<string>;
    /** Per-title direction sets, kept to recombine a group's direction. */
    readonly titleDirections: readonly ReadonlySet<string>[];
    readonly firstMs: number;
    readonly lastMs: number;
}

interface Group extends Profile {
    readonly ids: readonly string[];
}

/** The most frequent topic (the first one on a tie); `null` when there is none. */
function majorityOf(
    counts: ReadonlyMap<NewsCardTopic, number>
): NewsCardTopic | null {
    return (
        [...counts].reduce<[NewsCardTopic, number] | null>(
            (best, entry) =>
                best === null || entry[1] > best[1] ? entry : best,
            null
        )?.[0] ?? null
    );
}

/** Whether the majority topic of either side appears among the other's articles. */
function topicsAgree(a: Profile, b: Profile): boolean {
    const majorityA = majorityOf(a.topicCounts);
    const majorityB = majorityOf(b.topicCounts);
    return (
        (majorityA !== null && b.topicCounts.has(majorityA)) ||
        (majorityB !== null && a.topicCounts.has(majorityB))
    );
}

function profileOf(
    cluster: MergeableIssueCluster,
    market: MarketWrapMarket,
    firstMs: number,
    lastMs: number
): Profile {
    const titleGrams: ReadonlySet<string>[] = [];
    const topicCounts = new Map<NewsCardTopic, number>();
    const titleDirections: ReadonlySet<string>[] = [];
    for (const { titleKo, topic } of cluster.articles) {
        const grams = eventGrams(titleKo, market);
        if (grams.size > 0) titleGrams.push(grams);
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
        titleDirections.push(directionWords(titleKo));
    }
    return {
        titleGrams,
        topicCounts,
        regions: regionsOf(cluster.eventKeys ?? []),
        directions: combineDirections(titleDirections),
        titleDirections,
        firstMs,
        lastMs,
    };
}

/** The best Jaccard of each title of `from` against the titles of `against`, kept when it reaches `min`. */
function matchedScores(
    from: readonly ReadonlySet<string>[],
    against: readonly ReadonlySet<string>[],
    min: number
): number[] {
    return from
        .map(grams =>
            against.reduce(
                (top, other) => Math.max(top, jaccard(grams, other)),
                0
            )
        )
        .filter(score => score >= min);
}

/**
 * How well two sets of titles say one event, or 0 when they do not. Titles pair
 * up by their 2/3-gram Jaccard (`min` or more); the sets match when at least
 * `min(2, titles of the smaller side)` titles of each side find a partner, so
 * one outlier title that resembles the other side cannot carry a whole cluster,
 * while a cluster of a single title still merges through that one title. The
 * score is the mean Jaccard of the matched titles of both sides.
 */
function titleScore(
    a: readonly ReadonlySet<string>[],
    b: readonly ReadonlySet<string>[],
    min: number
): number {
    const need = Math.min(2, a.length, b.length);
    if (need === 0) return 0;
    const fromA = matchedScores(a, b, min);
    const fromB = matchedScores(b, a, min);
    if (fromA.length < need || fromB.length < need) return 0;
    const all = [...fromA, ...fromB];
    return all.reduce((sum, score) => sum + score, 0) / all.length;
}

function absorb(group: Group, id: string, member: Profile): Group {
    const topicCounts = new Map(group.topicCounts);
    for (const [topic, count] of member.topicCounts) {
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + count);
    }
    const titleDirections = [
        ...group.titleDirections,
        ...member.titleDirections,
    ];
    return {
        ids: [...group.ids, id],
        titleGrams: [...group.titleGrams, ...member.titleGrams],
        topicCounts,
        regions: new Set([...group.regions, ...member.regions]),
        directions: combineDirections(titleDirections),
        titleDirections,
        firstMs: group.firstMs,
        lastMs: Math.max(group.lastMs, member.lastMs),
    };
}

/**
 * Merge pass over finished clusters: finds the clusters that are one event
 * although the per-article matching opened them apart (the model words one event
 * with unrelated event keys).
 *
 * A cluster joins a group when all of these hold, the group being the clusters
 * merged so far (its topics, regions, titles and times pooled):
 * - the topics agree (the majority topic of one is a topic of an article of the other);
 * - the cluster's first article is at most `clusterMergeOverlapHours` (24) after
 *   the group's latest article;
 * - the group would not span more than `clusterMaxJoinHours` (48) from its first
 *   article to its latest;
 * - their event keys do not name different regions (`kr-cpi` against `us-cpi`);
 * - their titles are not opposite (매수/매도, 급등/급락, 상승/하락, 인상/인하:
 *   a side counts only when no title of the cluster carries the other side);
 * - their titles pair up: a title of one finds a title of the other whose
 *   character 2/3-gram Jaccard (bracket tags, numbers with units and the
 *   market's generic words (`MARKET_ISSUE_GENERIC_TITLE_WORDS`) removed) is at
 *   least `clusterMergeTitleJaccard` (0.3), and at least two titles of each side
 *   do (one when a side holds a single title). One outlier title that
 *   resembles the other side does not carry a whole cluster, and a shared
 *   "뉴욕증시 급락" alone never merges. Titles are compared with the whole group
 *   merged so far, not with one member, so a chain of clusters each similar to
 *   the previous one only is held by the time and similarity gates of the group.
 *
 * Clusters are taken in order of `firstSeenAt` (then input order); each joins the
 * group it is most similar to, or starts one.
 *
 * @param clusters - The clusters, each with every title it holds.
 * @param market - Whose generic words are removed from titles.
 * @param thresholdOverrides - Optional override of `MARKET_ISSUE_THRESHOLDS`.
 * @returns The groups of at least two cluster ids to merge, each group's earliest
 *   cluster first (the one to keep); clusters that merge with nothing are absent.
 */
export function mergeIssueClusters(
    clusters: readonly MergeableIssueCluster[],
    market: MarketWrapMarket,
    thresholdOverrides?: MarketIssueThresholdOverrides
): readonly (readonly string[])[] {
    const thresholds = resolveMarketIssueThresholds(thresholdOverrides);
    const timed = clusters
        .map((cluster, index) => ({
            cluster,
            index,
            firstMs: Date.parse(cluster.firstSeenAt),
            lastMs: Date.parse(cluster.lastSeenAt),
        }))
        .filter(
            entry =>
                Number.isFinite(entry.firstMs) && Number.isFinite(entry.lastMs)
        )
        .sort((a, b) => a.firstMs - b.firstMs || a.index - b.index);
    const groups: Group[] = [];
    for (const entry of timed) {
        const member = profileOf(
            entry.cluster,
            market,
            entry.firstMs,
            entry.lastMs
        );
        let targetIndex = -1;
        let best = 0;
        groups.forEach((group, index) => {
            if (
                Math.max(group.lastMs, member.lastMs) - group.firstMs >
                    thresholds.clusterMaxJoinHours * HOUR_MS ||
                member.firstMs - group.lastMs >
                    thresholds.clusterMergeOverlapHours * HOUR_MS ||
                !topicsAgree(group, member) ||
                regionsConflict(group.regions, member.regions) ||
                directionsOppose(group.directions, member.directions)
            ) {
                return;
            }
            const score = titleScore(
                group.titleGrams,
                member.titleGrams,
                thresholds.clusterMergeTitleJaccard
            );
            if (score > best) {
                best = score;
                targetIndex = index;
            }
        });
        if (targetIndex < 0) {
            groups.push({ ids: [entry.cluster.id], ...member });
        } else {
            groups[targetIndex] = absorb(
                groups[targetIndex],
                entry.cluster.id,
                member
            );
        }
    }
    return groups.filter(group => group.ids.length > 1).map(group => group.ids);
}
