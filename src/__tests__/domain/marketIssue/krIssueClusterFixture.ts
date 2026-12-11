import fixture from '@/__tests__/fixtures/krIssueClusterArticles.json';
import { matchIssueCluster } from '@/domain/marketIssue/matchIssueCluster';
import { mergeIssueClusters } from '@/domain/marketIssue/mergeIssueClusters';
import type { OpenMarketIssue } from '@/domain/marketIssue/types';
import type { NewsCardTopic } from '@/domain/types';

/**
 * Provenance of `krIssueClusterArticles.json`: the 417 Korean market articles
 * (2026-11-27 .. 2026-12-11) of an offline replay of the major-issue stage,
 * kept for regression testing of the clustering. Only what the clustering reads
 * is stored: the public headline (Korean title as the news outlet published it
 * or as the card analysis rendered it), the outlet's domain, the publish time,
 * the card topic and the model's event key. No article body, URL or other
 * outlet content is kept.
 *
 * File format: `{ columns, articles }`; `columns` names the tab-separated
 * fields of each `articles` row, in order:
 * `publishedAt` (ISO 8601 UTC) `\t` `topic` (`NewsCardTopic`) `\t` `eventKey`
 * (empty when the model gave none) `\t` `outlet` `\t` `titleKo`.
 * Rows are sorted by `publishedAt`; the loader's `id` is the row index.
 *
 * One classified Korean market article of that replay.
 */
export interface KrArticle {
    readonly id: number;
    readonly publishedAt: string;
    readonly topic: NewsCardTopic;
    readonly eventKey: string | null;
    readonly outlet: string;
    readonly titleKo: string;
}

export const KR_ARTICLES: readonly KrArticle[] = fixture.articles.map(
    (row, id) => {
        const [publishedAt, topic, eventKey, outlet, titleKo] = row.split('\t');
        return {
            id,
            publishedAt,
            topic: topic as NewsCardTopic,
            eventKey: eventKey === '' ? null : eventKey,
            outlet,
            titleKo,
        };
    }
);

export interface KrCluster {
    readonly id: string;
    readonly articles: KrArticle[];
}

function mostCommon<T>(values: readonly T[]): T | null {
    const counts = new Map<T, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    let best: [T, number] | null = null;
    for (const entry of counts)
        if (best === null || entry[1] > best[1]) best = entry;
    return best?.[0] ?? null;
}

function toOpenIssue(cluster: KrCluster): OpenMarketIssue {
    const keys = cluster.articles.flatMap(a =>
        a.eventKey === null ? [] : [a.eventKey]
    );
    const primary = mostCommon(keys);
    const first = cluster.articles[0];
    const last = cluster.articles[cluster.articles.length - 1];
    return {
        id: cluster.id,
        eventKey: primary,
        eventKeys: [...new Set(keys.filter(key => key !== primary))],
        titleKo: first.titleKo,
        topic: mostCommon(cluster.articles.map(a => a.topic)) ?? undefined,
        firstSeenAt: first.publishedAt,
        lastSeenAt: last.publishedAt,
    };
}

/**
 * Clusters the articles the way the consumer does (oldest first, each article
 * to the open cluster `matchIssueCluster` names or a new one), then runs the
 * merge pass over the finished clusters (unless `merge` is false).
 */
export function clusterKrArticles(
    articles: readonly KrArticle[] = KR_ARTICLES,
    { merge = true }: { readonly merge?: boolean } = {}
): KrCluster[] {
    const clusters: KrCluster[] = [];
    for (const article of articles) {
        const id = matchIssueCluster(
            {
                eventKey: article.eventKey,
                titleKo: article.titleKo,
                topic: article.topic,
                publishedAt: article.publishedAt,
                market: 'kr',
            },
            clusters.map(toOpenIssue)
        );
        const target = clusters.find(cluster => cluster.id === id);
        if (target === undefined) {
            clusters.push({ id: `c${clusters.length}`, articles: [article] });
        } else {
            target.articles.push(article);
        }
    }
    if (!merge) return clusters;
    const merged = mergeIssueClusters(
        clusters.map(cluster => ({
            id: cluster.id,
            articles: cluster.articles,
            firstSeenAt: cluster.articles[0].publishedAt,
            lastSeenAt:
                cluster.articles[cluster.articles.length - 1].publishedAt,
            eventKeys: cluster.articles.flatMap(a =>
                a.eventKey === null ? [] : [a.eventKey]
            ),
        })),
        'kr'
    );
    for (const [keep, ...rest] of merged) {
        const target = clusters.find(cluster => cluster.id === keep);
        if (target === undefined) continue;
        for (const id of rest) {
            const index = clusters.findIndex(cluster => cluster.id === id);
            target.articles.push(...clusters[index].articles);
            clusters.splice(index, 1);
        }
        target.articles.sort((a, b) => a.id - b.id);
    }
    return clusters;
}
