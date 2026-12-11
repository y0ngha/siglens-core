import { describe, expect, it } from 'vitest';
import { mergeIssueClusters } from '@/domain/marketIssue/mergeIssueClusters';
import type { MergeableIssueCluster } from '@/domain/marketIssue/types';
import type { NewsCardTopic } from '@/domain/types';

const cluster = (
    id: string,
    titles: readonly string[],
    firstSeenAt: string,
    lastSeenAt: string,
    topic: NewsCardTopic = 'market_structure',
    eventKeys?: readonly string[]
): MergeableIssueCluster => ({
    id,
    articles: titles.map(titleKo => ({ titleKo, topic })),
    firstSeenAt,
    lastSeenAt,
    ...(eventKeys === undefined ? {} : { eventKeys }),
});

const A = cluster(
    'a',
    ['코스피 4%대 급등…매수 사이드카 발동'],
    '2026-11-30T03:00:00.000Z',
    '2026-11-30T05:00:00.000Z'
);
const B = cluster(
    'b',
    ['증안펀드 기대에 코스피 급등…매수 사이드카 발동'],
    '2026-11-30T04:00:00.000Z',
    '2026-11-30T10:00:00.000Z'
);

describe('mergeIssueClusters', () => {
    it('merges clusters of one topic that overlap in time and share event words', () => {
        expect(mergeIssueClusters([B, A], 'kr')).toEqual([['a', 'b']]);
    });

    it('returns nothing when no cluster merges', () => {
        expect(mergeIssueClusters([A], 'kr')).toEqual([]);
        expect(mergeIssueClusters([], 'kr')).toEqual([]);
    });

    it('does not merge on generic market words alone', () => {
        const x = cluster(
            'x',
            ['뉴욕증시 급락 마감'],
            A.firstSeenAt,
            A.lastSeenAt
        );
        const y = cluster(
            'y',
            ['[속보] 코스피 급락 마감, 증시 급락'],
            A.firstSeenAt,
            A.lastSeenAt
        );
        expect(mergeIssueClusters([x, y], 'kr')).toEqual([]);
    });

    it('does not merge clusters whose topics disagree', () => {
        const other = cluster(
            'c',
            [...B.articles.map(a => a.titleKo)],
            B.firstSeenAt,
            B.lastSeenAt,
            'fiscal'
        );
        expect(mergeIssueClusters([A, other], 'kr')).toEqual([]);
    });

    it('merges when the majority topic of one is a topic of the other', () => {
        const mixed: MergeableIssueCluster = {
            ...B,
            articles: [
                ...B.articles,
                { titleKo: '다른 기사', topic: 'fiscal' },
                { titleKo: '또 다른 기사', topic: 'fiscal' },
            ],
        };
        expect(mergeIssueClusters([A, mixed], 'kr')).toEqual([['a', 'b']]);
    });

    it('does not merge clusters more than 24 hours apart', () => {
        const later = cluster(
            'later',
            [...B.articles.map(a => a.titleKo)],
            '2026-12-01T06:00:01.000Z',
            '2026-12-01T08:00:00.000Z'
        );
        expect(mergeIssueClusters([A, later], 'kr')).toEqual([]);
    });

    it('never builds a group that spans more than 48 hours', () => {
        const title = ['코스피 매수 사이드카 발동'];
        const one = cluster(
            'one',
            title,
            '2026-12-01T00:00:00.000Z',
            '2026-12-02T00:00:00.000Z'
        );
        const two = cluster(
            'two',
            title,
            '2026-12-02T12:00:00.000Z',
            '2026-12-03T12:00:00.000Z'
        );
        expect(mergeIssueClusters([one, two], 'kr')).toEqual([]);
        expect(
            mergeIssueClusters([one, two], 'kr', { clusterMaxJoinHours: 72 })
        ).toEqual([['one', 'two']]);
    });

    it('is deterministic in the order of first article, not input order', () => {
        expect(mergeIssueClusters([A, B], 'kr')).toEqual(
            mergeIssueClusters([B, A], 'kr')
        );
    });

    it('skips clusters with an unreadable time', () => {
        const broken = cluster(
            'broken',
            [...B.articles.map(a => a.titleKo)],
            'soon',
            'later'
        );
        expect(mergeIssueClusters([A, broken], 'kr')).toEqual([]);
    });

    describe('event-key regions', () => {
        const titles = ['한은 기준금리 동결 발표 임박, 물가 전망 주목'];
        const at = [
            '2026-12-01T00:00:00.000Z',
            '2026-12-01T02:00:00.000Z',
        ] as const;

        it('never merges clusters of different regions (kr-cpi against us-cpi)', () => {
            const kr = cluster('kr', titles, ...at, 'macro_surprise', [
                'kr-cpi-2026-11',
            ]);
            const us = cluster('us', titles, ...at, 'macro_surprise', [
                'us-cpi-2026-11',
            ]);
            expect(mergeIssueClusters([kr, us], 'kr')).toEqual([]);
        });

        it('merges the same region and clusters whose keys carry no region', () => {
            const kr = cluster('kr', titles, ...at, 'macro_surprise', [
                'kr-cpi-2026-11',
            ]);
            const kr2 = cluster('kr2', titles, ...at, 'macro_surprise', [
                'kr-inflation-2026-11',
            ]);
            const bare = cluster('bare', titles, ...at, 'macro_surprise', [
                'cpi-2026-11',
            ]);
            const none = cluster('none', titles, ...at, 'macro_surprise');
            expect(mergeIssueClusters([kr, kr2], 'kr')).toEqual([
                ['kr', 'kr2'],
            ]);
            expect(mergeIssueClusters([kr, bare], 'kr')).toEqual([
                ['kr', 'bare'],
            ]);
            expect(mergeIssueClusters([kr, none], 'kr')).toEqual([
                ['kr', 'none'],
            ]);
        });
    });

    describe('opposite directions', () => {
        const at = [
            '2026-12-04T00:00:00.000Z',
            '2026-12-04T03:00:00.000Z',
        ] as const;

        it('never merges a 매도 sidecar with a 매수 sidecar within 24 hours', () => {
            const sell = cluster('sell', ['코스닥 매도 사이드카 발동'], ...at);
            const buy = cluster('buy', ['코스닥 매수 사이드카 발동'], ...at);
            expect(mergeIssueClusters([sell, buy], 'kr')).toEqual([]);
        });

        it.each([
            ['급등', '급락'],
            ['상승', '하락'],
            ['인상', '인하'],
        ])('never merges %s against %s on one subject', (up, down) => {
            const one = cluster(
                'one',
                [`기준금리 ${up} 전망 확대 코스닥`],
                ...at
            );
            const two = cluster(
                'two',
                [`기준금리 ${down} 전망 확대 코스닥`],
                ...at
            );
            expect(mergeIssueClusters([one, two], 'kr')).toEqual([]);
        });

        it('does not oppose a cluster that reports both sides', () => {
            const sell = cluster('sell', ['코스닥 매도 사이드카 발동'], ...at);
            const both = cluster(
                'both',
                ['코스닥 매도 사이드카 발동', '코스닥 매수 사이드카 발동'],
                ...at
            );
            expect(mergeIssueClusters([sell, both], 'kr')).toEqual([
                ['sell', 'both'],
            ]);
        });
    });

    describe('title pairs', () => {
        const at = [
            '2026-12-04T00:00:00.000Z',
            '2026-12-04T03:00:00.000Z',
        ] as const;
        const sidecar = [
            '코스닥 사이드카 발동 증안펀드 가동',
            '증안펀드 가동 코스닥 사이드카 발동 소식',
        ];

        it('does not let one outlier title carry a whole cluster', () => {
            const base = cluster('base', sidecar, ...at);
            const outlier = cluster(
                'outlier',
                [
                    '코스닥 사이드카 발동 증안펀드 가동',
                    '반도체 수출 호조 삼성전자 실적 개선',
                    '원달러 환율 외환당국 구두개입 경계',
                ],
                ...at
            );
            expect(mergeIssueClusters([base, outlier], 'kr')).toEqual([]);
        });

        it('merges when two titles of each side pair up', () => {
            const base = cluster('base', sidecar, ...at);
            const twin = cluster('twin', [...sidecar].reverse(), ...at);
            expect(mergeIssueClusters([base, twin], 'kr')).toEqual([
                ['base', 'twin'],
            ]);
        });

        it('lets a cluster of one title merge through that title', () => {
            const base = cluster('base', sidecar, ...at);
            const single = cluster('single', [sidecar[0]], ...at);
            expect(mergeIssueClusters([base, single], 'kr')).toEqual([
                ['base', 'single'],
            ]);
        });

        it('does not merge titles that share only numbers and units', () => {
            const one = cluster('one', ['코스닥 720선 5% 4%대'], ...at);
            const two = cluster('two', ['삼성전자 720선 5% 4%대'], ...at);
            expect(mergeIssueClusters([one, two], 'kr')).toEqual([]);
        });
    });

    describe('chains and boundaries', () => {
        const title = ['코스피 매수 사이드카 발동'];

        it('keeps a chain of clusters inside the 48 hour window', () => {
            const one = cluster(
                'one',
                title,
                '2026-12-01T00:00:00.000Z',
                '2026-12-01T01:00:00.000Z'
            );
            const two = cluster(
                'two',
                title,
                '2026-12-01T20:00:00.000Z',
                '2026-12-01T22:00:00.000Z'
            );
            const three = cluster(
                'three',
                title,
                '2026-12-02T20:00:00.000Z',
                '2026-12-03T10:00:00.000Z'
            );
            // `three` follows `two` within 24 hours but would stretch the group to 58 hours.
            expect(mergeIssueClusters([one, two, three], 'kr')).toEqual([
                ['one', 'two'],
            ]);
        });

        it('merges at exactly 24 hours between clusters and not a second later', () => {
            const one = cluster(
                'one',
                title,
                '2026-12-01T00:00:00.000Z',
                '2026-12-01T12:00:00.000Z'
            );
            const exact = cluster(
                'exact',
                title,
                '2026-12-02T12:00:00.000Z',
                '2026-12-02T13:00:00.000Z'
            );
            const late = cluster(
                'late',
                title,
                '2026-12-02T12:00:01.000Z',
                '2026-12-02T13:00:00.000Z'
            );
            expect(mergeIssueClusters([one, exact], 'kr')).toEqual([
                ['one', 'exact'],
            ]);
            expect(mergeIssueClusters([one, late], 'kr')).toEqual([]);
        });

        it('merges when the group spans exactly 48 hours and not a second more', () => {
            const one = cluster(
                'one',
                title,
                '2026-12-01T00:00:00.000Z',
                '2026-12-01T12:00:00.000Z'
            );
            const exact = cluster(
                'exact',
                title,
                '2026-12-02T00:00:00.000Z',
                '2026-12-03T00:00:00.000Z'
            );
            const over = cluster(
                'over',
                title,
                '2026-12-02T00:00:00.000Z',
                '2026-12-03T00:00:01.000Z'
            );
            expect(mergeIssueClusters([one, exact], 'kr')).toEqual([
                ['one', 'exact'],
            ]);
            expect(mergeIssueClusters([one, over], 'kr')).toEqual([]);
        });
    });

    describe('market generic words', () => {
        const at = [
            '2026-12-04T00:00:00.000Z',
            '2026-12-04T03:00:00.000Z',
        ] as const;

        it("removes 'us' generic words but keeps 코스피 as an event word there", () => {
            const nyse = [
                cluster('x', ['뉴욕증시 급락 마감'], ...at),
                cluster('y', ['[속보] 뉴욕증시 급락'], ...at),
            ];
            expect(mergeIssueClusters(nyse, 'us')).toEqual([]);
            const kospi = [
                cluster('x', ['코스피 급락 마감'], ...at),
                cluster('y', ['[속보] 코스피 급락'], ...at),
            ];
            expect(mergeIssueClusters(kospi, 'us')).toEqual([['x', 'y']]);
            expect(mergeIssueClusters(kospi, 'kr')).toEqual([]);
        });
    });
});
