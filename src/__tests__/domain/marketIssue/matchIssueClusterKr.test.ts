import { describe, expect, it } from 'vitest';
import { MARKET_ISSUE_THRESHOLDS } from '@/domain/marketIssue/constants';
import { matchIssueCluster } from '@/domain/marketIssue/matchIssueCluster';
import type {
    IssueClusterCandidate,
    OpenMarketIssue,
} from '@/domain/marketIssue/types';
import {
    clusterKrArticles,
    KR_ARTICLES,
    type KrArticle,
    type KrCluster,
} from './krIssueClusterFixture';

const HOUR_MS = 60 * 60 * 1000;

const clusterOf = (
    clusters: readonly KrCluster[],
    article: KrArticle
): KrCluster | undefined =>
    clusters.find(cluster => cluster.articles.includes(article));

const articleAt = (id: number): KrArticle => {
    const article = KR_ARTICLES[id];
    if (article === undefined) throw new Error(`no fixture article ${id}`);
    return article;
};

const spanHours = (cluster: KrCluster): number =>
    (Date.parse(cluster.articles[cluster.articles.length - 1].publishedAt) -
        Date.parse(cluster.articles[0].publishedAt)) /
    HOUR_MS;

describe('Korean replay fixture', () => {
    const clusters = clusterKrArticles();

    it('keeps every article in exactly one cluster', () => {
        expect(
            clusters.reduce((sum, cluster) => sum + cluster.articles.length, 0)
        ).toBe(KR_ARTICLES.length);
    });

    it('puts the three 증안펀드 issues of 11-29/11-30 into one cluster', () => {
        // The replay opened three issues for this story, one per event-key
        // family: kr-*-stabilization-fund (11-29), kr-*-sidecar and
        // kr-*-rally (11-30). Every article of those keys from 11-29 09:00Z
        // to 11-30 16:00Z, the 매수 사이드카 flash (id 71) included, now
        // belongs to one cluster.
        const keys = new Set([
            'kr-market-stabilization-fund-2026-11',
            'kr-stabilization-fund-2026-11',
            'kr-buy-sidecar-2026-11',
            'kr-sidecar-2026-11',
            'kr-market-rally-2026-11',
            'kr-rally-2026-11',
        ]);
        const story = KR_ARTICLES.filter(
            article =>
                article.eventKey !== null &&
                keys.has(article.eventKey) &&
                article.publishedAt >= '2026-11-29T09:00:00.000Z' &&
                article.publishedAt <= '2026-11-30T16:00:00.000Z'
        );
        expect(story.length).toBeGreaterThanOrEqual(50);
        const owner = clusterOf(clusters, articleAt(71));
        expect(owner).toBeDefined();
        expect(
            story.filter(article => clusterOf(clusters, article) !== owner)
        ).toEqual([]);
    });

    it('puts the two 코스닥 매도 사이드카 issues of 12-04 into one cluster', () => {
        const [first, second] = [155, 161].map(articleAt);
        expect(clusterOf(clusters, first)).toBeDefined();
        expect(clusterOf(clusters, first)).toBe(clusterOf(clusters, second));
    });

    it('splits the 뉴욕증시 급락 key by day instead of one six-day cluster', () => {
        const key = 'us-fomc-decision-2026-12';
        const owners = new Map<KrCluster, number>();
        for (const article of KR_ARTICLES.filter(a => a.eventKey === key)) {
            const owner = clusterOf(clusters, article);
            expect(owner).toBeDefined();
            owners.set(
                owner as KrCluster,
                (owners.get(owner as KrCluster) ?? 0) + 1
            );
        }
        const byStart = [...owners].sort(
            ([a], [b]) =>
                Date.parse(a.articles[0].publishedAt) -
                Date.parse(b.articles[0].publishedAt)
        );
        // The 102 articles of the key fall into five clusters, each opened on
        // the day of its first article and none longer than the join window.
        expect(
            byStart.map(([owner]) => owner.articles[0].publishedAt.slice(0, 10))
        ).toEqual([
            '2026-11-30',
            '2026-12-03',
            '2026-12-05',
            '2026-12-07',
            '2026-12-09',
        ]);
        expect(byStart.map(([, count]) => count)).toEqual([2, 8, 26, 39, 27]);
        for (const [owner] of byStart) {
            expect(spanHours(owner)).toBeLessThanOrEqual(
                MARKET_ISSUE_THRESHOLDS.clusterMaxJoinHours
            );
        }
    });

    it('merges fewer clusters than the matching step leaves, never more articles apart', () => {
        const unmerged = clusterKrArticles(KR_ARTICLES, { merge: false });
        expect(clusters.length).toBeLessThan(unmerged.length);
    });

    it('lets no cluster of the replay span more than the join window', () => {
        for (const cluster of clusters) {
            expect(spanHours(cluster)).toBeLessThanOrEqual(
                MARKET_ISSUE_THRESHOLDS.clusterMaxJoinHours
            );
        }
    });
});

describe('matchIssueCluster: join age limit', () => {
    const issue = (over: Partial<OpenMarketIssue> = {}): OpenMarketIssue => ({
        id: 'old',
        eventKey: 'kr-selloff-2026-12',
        titleKo: '코스닥 매도 사이드카 발동',
        topic: 'market_structure',
        firstSeenAt: '2026-12-04T00:00:00.000Z',
        ...over,
    });
    const candidate = (publishedAt?: string) => ({
        eventKey: 'kr-selloff-2026-12',
        titleKo: '코스닥 매도 사이드카 발동',
        topic: 'market_structure' as const,
        publishedAt,
        market: 'kr' as const,
    });

    it('joins by event key at exactly 48 hours and not a minute later', () => {
        expect(
            matchIssueCluster(candidate('2026-12-06T00:00:00.000Z'), [issue()])
        ).toBe('old');
        expect(
            matchIssueCluster(candidate('2026-12-06T00:01:00.000Z'), [issue()])
        ).toBeNull();
    });

    it('applies to the title step too', () => {
        expect(
            matchIssueCluster(
                { ...candidate('2026-12-07T00:00:00.000Z'), eventKey: null },
                [issue()]
            )
        ).toBeNull();
    });

    it('does not block when either time is missing', () => {
        expect(matchIssueCluster(candidate(undefined), [issue()])).toBe('old');
        expect(
            matchIssueCluster(candidate('2026-12-20T00:00:00.000Z'), [
                issue({ firstSeenAt: undefined }),
            ])
        ).toBe('old');
    });

    it('lets a thresholds override change the join window', () => {
        expect(
            matchIssueCluster(
                candidate('2026-12-06T12:00:00.000Z'),
                [issue()],
                { clusterMaxJoinHours: 72 }
            )
        ).toBe('old');
    });
});

describe('matchIssueCluster: generic words and the merge step', () => {
    const open = (titleKo: string, over: Partial<OpenMarketIssue> = {}) => [
        {
            id: 'a',
            eventKey: null,
            titleKo,
            topic: 'market_structure' as const,
            firstSeenAt: '2026-12-04T00:00:00.000Z',
            lastSeenAt: '2026-12-04T03:00:00.000Z',
            ...over,
        },
    ];
    const candidate = (
        titleKo: string,
        publishedAt = '2026-12-04T05:00:00.000Z'
    ) => ({
        eventKey: null,
        titleKo,
        topic: 'market_structure' as const,
        publishedAt,
        market: 'kr' as const,
    });

    it('never joins on generic words alone', () => {
        expect(
            matchIssueCluster(
                candidate('뉴욕증시 급락 마감'),
                open('뉴욕증시 급락 마감 코스피 장중')
            )
        ).toBeNull();
        expect(
            matchIssueCluster(
                candidate('[속보] 코스피 급락'),
                open('코스피 급락 마감')
            )
        ).toBeNull();
    });

    it('joins different wording of one event through its event words', () => {
        expect(
            matchIssueCluster(
                candidate('코스닥 매도 사이드카 발동…장중 5% 급락'),
                open('매도 사이드카 발동, 코스닥 720선 반납')
            )
        ).toBe('a');
    });

    it('does not merge different topics or a latest article more than 24 hours away', () => {
        const title = '매도 사이드카 발동, 코스닥 720선 반납';
        const text = '코스닥 매도 사이드카 발동…장중 5% 급락';
        expect(
            matchIssueCluster(candidate(text), open(title, { topic: 'fiscal' }))
        ).toBeNull();
        expect(
            matchIssueCluster(
                candidate(text, '2026-12-05T04:00:00.000Z'),
                open(title)
            )
        ).toBeNull();
    });

    it('measures the overlap from the latest article, then from the first', () => {
        const title = '매도 사이드카 발동, 코스닥 720선 반납';
        const text = '코스닥 매도 사이드카 발동…장중 5% 급락';
        expect(
            matchIssueCluster(
                candidate(text, '2026-12-05T02:00:00.000Z'),
                open(title)
            )
        ).toBe('a');
        expect(
            matchIssueCluster(
                candidate(text, '2026-12-05T02:00:00.000Z'),
                open(title, { lastSeenAt: undefined })
            )
        ).toBeNull();
    });
});

describe('matchIssueCluster: step 4 gates', () => {
    const issue = (over: Partial<OpenMarketIssue> = {}): OpenMarketIssue => ({
        id: 'a',
        eventKey: null,
        titleKo: '매도 사이드카 발동, 코스닥 720선 반납',
        topic: 'market_structure',
        firstSeenAt: '2026-12-04T00:00:00.000Z',
        lastSeenAt: '2026-12-04T03:00:00.000Z',
        ...over,
    });
    const candidate = (
        titleKo: string,
        over: Partial<IssueClusterCandidate> = {}
    ): IssueClusterCandidate => ({
        eventKey: null,
        titleKo,
        topic: 'market_structure',
        publishedAt: '2026-12-04T05:00:00.000Z',
        market: 'kr',
        ...over,
    });
    const text = '코스닥 매도 사이드카 발동…장중 5% 급락';

    it('never merges across event-key regions', () => {
        expect(
            matchIssueCluster(candidate(text, { eventKey: 'kr-cpi-2026-12' }), [
                issue({ eventKey: 'us-cpi-2026-12' }),
            ])
        ).toBeNull();
        expect(
            matchIssueCluster(candidate(text, { eventKey: 'kr-cpi-2026-12' }), [
                issue({
                    eventKey: 'us-cpi-2026-12',
                    eventKeys: ['kr-cpi-2026-12'],
                }),
            ])
        ).toBe('a');
        expect(
            matchIssueCluster(candidate(text, { eventKey: 'kr-cpi-2026-12' }), [
                issue({ eventKey: 'cpi-2026-12' }),
            ])
        ).toBe('a');
        expect(
            matchIssueCluster(candidate(text, { eventKey: 'cpi-2026-12' }), [
                issue({ eventKey: 'us-cpi-2026-12' }),
            ])
        ).toBe('a');
    });

    it('never merges opposite directions of one subject within 24 hours', () => {
        expect(
            matchIssueCluster(
                candidate('코스닥 매수 사이드카 발동…장중 5% 급등'),
                [issue()]
            )
        ).toBeNull();
        expect(matchIssueCluster(candidate(text), [issue()])).toBe('a');
    });

    it('merges at exactly 24 hours from the latest article and not a second later', () => {
        expect(
            matchIssueCluster(
                candidate(text, { publishedAt: '2026-12-05T03:00:00.000Z' }),
                [issue()]
            )
        ).toBe('a');
        expect(
            matchIssueCluster(
                candidate(text, { publishedAt: '2026-12-05T03:00:01.000Z' }),
                [issue()]
            )
        ).toBeNull();
    });
});
