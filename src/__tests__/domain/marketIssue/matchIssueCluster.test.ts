import { describe, expect, it } from 'vitest';
import { matchIssueCluster } from '@/domain/marketIssue/matchIssueCluster';
import type { NewsCardTopic } from '@/domain/types';
import type { OpenMarketIssue } from '@/domain/marketIssue/types';

const OPEN: readonly OpenMarketIssue[] = [
    {
        id: 'shutdown',
        eventKey: 'us-government-shutdown-2026',
        titleKo: '미국 연방정부 셧다운 장기화 우려',
    },
    {
        id: 'fomc',
        eventKey: null,
        titleKo: '연준 12월 기준금리 동결 결정',
    },
];

describe('matchIssueCluster', () => {
    it('matches the same eventKey whatever the titles say', () => {
        expect(
            matchIssueCluster(
                {
                    eventKey: 'us-government-shutdown-2026',
                    titleKo: '전혀 다른 제목',
                },
                OPEN
            )
        ).toBe('shutdown');
    });

    it('prefers the event key over a similar title of another issue', () => {
        expect(
            matchIssueCluster(
                {
                    eventKey: 'us-government-shutdown-2026',
                    titleKo: '연준 12월 기준금리 동결 결정',
                },
                OPEN
            )
        ).toBe('shutdown');
    });

    it('falls back to the title when the event key is unknown or null', () => {
        const titleKo = '미국 연방정부 셧다운 장기화 우려 확산';
        expect(
            matchIssueCluster({ eventKey: 'other-key', titleKo }, OPEN)
        ).toBe('shutdown');
        expect(matchIssueCluster({ eventKey: null, titleKo }, OPEN)).toBe(
            'shutdown'
        );
    });

    it('matches a title at a Jaccard of exactly 0.5 and not below it', () => {
        // 가나다라마 -> {가나다, 나다라, 다라마}
        const open = [{ id: 'a', eventKey: null, titleKo: '가나다라마' }];

        // 나다라마바 -> {나다라, 다라마, 라마바}: 2 shared of 4 = 0.5
        expect(
            matchIssueCluster({ eventKey: null, titleKo: '나다라마바' }, open)
        ).toBe('a');
        // 다라마바사 -> {다라마, 라마바, 마바사}: 1 shared of 5 = 0.2
        expect(
            matchIssueCluster({ eventKey: null, titleKo: '다라마바사' }, open)
        ).toBeNull();
    });

    it('ignores spaces and punctuation when comparing titles', () => {
        expect(
            matchIssueCluster(
                { eventKey: null, titleKo: '연준, 12월 기준금리 동결 결정!' },
                OPEN
            )
        ).toBe('fomc');
    });

    it('returns null when no issue is similar enough', () => {
        expect(
            matchIssueCluster(
                {
                    eventKey: null,
                    titleKo: '엔비디아 실적 발표 앞두고 변동성 확대',
                },
                OPEN
            )
        ).toBeNull();
    });

    it('picks the most similar issue and the earlier one on a tie', () => {
        const open: readonly OpenMarketIssue[] = [
            {
                id: 'weak',
                eventKey: null,
                titleKo: '관세 인상 발표 후 시장 하락',
            },
            { id: 'strong', eventKey: null, titleKo: '관세 인상 발표' },
            { id: 'twin', eventKey: null, titleKo: '관세 인상 발표' },
        ];

        expect(
            matchIssueCluster(
                { eventKey: null, titleKo: '관세 인상 발표' },
                open
            )
        ).toBe('strong');
    });

    it('returns null for an empty list, an empty title and a null key with no open issue', () => {
        expect(
            matchIssueCluster({ eventKey: 'x', titleKo: '제목' }, [])
        ).toBeNull();
        expect(
            matchIssueCluster({ eventKey: null, titleKo: '' }, OPEN)
        ).toBeNull();
        expect(
            matchIssueCluster({ eventKey: null, titleKo: '!!!' }, [
                { id: 'p', eventKey: null, titleKo: '???' },
            ])
        ).toBeNull();
    });

    it('does not match two null event keys as equal', () => {
        expect(
            matchIssueCluster(
                { eventKey: null, titleKo: '완전히 무관한 제목입니다' },
                [{ id: 'n', eventKey: null, titleKo: '다른 사건의 제목' }]
            )
        ).toBeNull();
    });

    it('compares a title shorter than three characters as one gram', () => {
        const open = [{ id: 's', eventKey: null, titleKo: '셧다' }];

        expect(
            matchIssueCluster({ eventKey: null, titleKo: '셧 다' }, open)
        ).toBe('s');
        expect(
            matchIssueCluster({ eventKey: null, titleKo: '셧' }, open)
        ).toBeNull();
    });
});

describe('matchIssueCluster: event-key words', () => {
    const FIRST_SEEN = '2026-11-13T22:31:00Z';
    const ppi: OpenMarketIssue = {
        id: 'ppi',
        eventKey: 'ppi-us-2026-10',
        titleKo: '미국 도매물가 예상 웃돌아',
        topic: 'macro_surprise',
        firstSeenAt: FIRST_SEEN,
    };
    const candidate = (
        eventKey: string | null,
        overrides: Partial<{
            topic: NewsCardTopic;
            publishedAt: string;
        }> = {}
    ) => ({
        eventKey,
        titleKo: '전혀 다른 제목 문구',
        topic: 'macro_surprise' as const,
        publishedAt: '2026-11-14T01:00:00Z',
        ...overrides,
    });

    it('merges ppi-us-2026-10 with us-ppi-october-2026', () => {
        expect(matchIssueCluster(candidate('us-ppi-october-2026'), [ppi])).toBe(
            'ppi'
        );
    });

    it('merges keys that differ only by date, month name, us and a plural s', () => {
        for (const key of [
            'us-ppi-2026-11',
            'ppis-us-nov-2026',
            'PPI',
            'us-ppi-q4-2026',
        ]) {
            expect(matchIssueCluster(candidate(key), [ppi])).toBe('ppi');
        }
    });

    it('does not merge keys about different events', () => {
        expect(
            matchIssueCluster(candidate('us-cpi-2026-11'), [ppi])
        ).toBeNull();
        expect(
            matchIssueCluster(candidate('us-pce-inflation-2026-10'), [ppi])
        ).toBeNull();
    });

    it('does not merge the same event of two regions', () => {
        const cpi: OpenMarketIssue = { ...ppi, eventKey: 'us-cpi-2026-11' };
        const rate: OpenMarketIssue = {
            ...ppi,
            eventKey: 'us-rate-decision-2026-12',
        };

        expect(
            matchIssueCluster(candidate('kr-cpi-2026-11'), [cpi])
        ).toBeNull();
        expect(
            matchIssueCluster(candidate('eu-rate-decision-2026-12'), [rate])
        ).toBeNull();
        expect(
            matchIssueCluster(candidate('global-cpi-2026-11'), [cpi])
        ).toBeNull();
    });

    it('still merges a worded-differently key of the same region', () => {
        const us: OpenMarketIssue = { ...ppi, eventKey: 'us-ppi-2026-10' };

        expect(matchIssueCluster(candidate('us-ppi-october-2026'), [us])).toBe(
            'ppi'
        );
    });

    it('lets a key without a leading region match any region', () => {
        expect(matchIssueCluster(candidate('us-ppi-2026-10'), [ppi])).toBe(
            'ppi'
        );
        expect(matchIssueCluster(candidate('ppi-2026-10'), [ppi])).toBe('ppi');
    });

    it('keeps a decision apart from its minutes and a tariff apart by country', () => {
        const fomc: OpenMarketIssue = {
            ...ppi,
            eventKey: 'us-fomc-decision-2026-12',
        };
        const tariff: OpenMarketIssue = {
            ...ppi,
            eventKey: 'us-tariff-china-2026-11',
        };

        expect(
            matchIssueCluster(candidate('us-fomc-minutes-2026-12'), [fomc])
        ).toBeNull();
        expect(
            matchIssueCluster(candidate('us-tariff-eu-2026-11'), [tariff])
        ).toBeNull();
    });

    it('merges us-cpi with us-core-cpi: one event named at two levels of detail', () => {
        const cpi: OpenMarketIssue = { ...ppi, eventKey: 'us-cpi-2026-11' };

        expect(matchIssueCluster(candidate('us-core-cpi-2026-11'), [cpi])).toBe(
            'ppi'
        );
    });

    it('needs 34 percent word overlap: 1 of 3 words joins, 1 of 4 does not', () => {
        const open: OpenMarketIssue = {
            ...ppi,
            eventKey: 'fomc-rate-decision',
        };

        // {fomc, rate, decision} vs {fomc, hike, cut}: 1 / 5 = 0.2 -> no
        expect(
            matchIssueCluster(candidate('fomc-hike-cut'), [open])
        ).toBeNull();
        // {fomc, rate, decision} vs {fomc, rate}: 2 / 3 -> yes
        expect(matchIssueCluster(candidate('fomc-rate'), [open])).toBe('ppi');
        // {fomc, rate, decision} vs {fomc, x, y}: 1 / 5 -> no; {fomc, decision}: 2/3 -> yes
        expect(matchIssueCluster(candidate('fomc-decision'), [open])).toBe(
            'ppi'
        );
        // {a, b} vs {a, c}: 1 / 3 = 0.333 < 0.34 -> no
        expect(
            matchIssueCluster(candidate('a-c'), [{ ...open, eventKey: 'a-b' }])
        ).toBeNull();
        // {a, b, c} vs {a, d}: 1 / 4 -> no; {a, b} vs {a, b, c}: 2 / 3 -> yes
        expect(
            matchIssueCluster(candidate('a-b-c'), [
                { ...open, eventKey: 'a-b' },
            ])
        ).toBe('ppi');
    });

    it('does not merge issues of different topics', () => {
        expect(
            matchIssueCluster(
                candidate('us-ppi-october-2026', { topic: 'fiscal' }),
                [ppi]
            )
        ).toBeNull();
    });

    it('does not merge an issue whose first article is more than 24 hours older, and merges at exactly 24', () => {
        const at = (ms: number) =>
            new Date(Date.parse(FIRST_SEEN) + ms).toISOString();
        const day = 24 * 60 * 60 * 1000;

        expect(
            matchIssueCluster(
                candidate('us-ppi-october-2026', { publishedAt: at(day) }),
                [ppi]
            )
        ).toBe('ppi');
        expect(
            matchIssueCluster(
                candidate('us-ppi-october-2026', { publishedAt: at(day + 1) }),
                [ppi]
            )
        ).toBeNull();
    });

    it('skips the word step without a topic or time on either side', () => {
        const { topic: _topic, ...noTopic } = candidate('us-ppi-october-2026');
        const { firstSeenAt: _first, ...noSeen } = ppi;

        expect(matchIssueCluster(noTopic, [ppi])).toBeNull();
        expect(
            matchIssueCluster(candidate('us-ppi-october-2026'), [noSeen])
        ).toBeNull();
        expect(
            matchIssueCluster(
                candidate('us-ppi-october-2026', { publishedAt: 'nope' }),
                [ppi]
            )
        ).toBeNull();
    });

    it('matches against every key seen on the issue, exactly and by words', () => {
        const open: OpenMarketIssue = {
            ...ppi,
            eventKey: 'wholesale-prices-2026-10',
            eventKeys: ['us-ppi-2026-10'],
        };

        expect(matchIssueCluster(candidate('us-ppi-2026-10'), [open])).toBe(
            'ppi'
        );
        expect(
            matchIssueCluster(candidate('ppi-us-october-2026'), [open])
        ).toBe('ppi');
        // an exact hit works without topic or time
        expect(
            matchIssueCluster({ eventKey: 'us-ppi-2026-10', titleKo: '무관' }, [
                {
                    id: 'x',
                    eventKey: null,
                    titleKo: '다름',
                    eventKeys: ['us-ppi-2026-10'],
                },
            ])
        ).toBe('x');
    });

    it('picks the issue with the highest word overlap, the earlier one on a tie', () => {
        const wide: OpenMarketIssue = {
            ...ppi,
            id: 'wide',
            eventKey: 'ppi-wholesale-prices-hot',
        };
        const exact: OpenMarketIssue = { ...ppi, id: 'exact' };

        expect(
            matchIssueCluster(candidate('us-ppi-2026-10'), [wide, exact])
        ).toBe('exact');
        expect(
            matchIssueCluster(candidate('us-ppi-2026-10'), [
                { ...ppi, id: 'first' },
                { ...ppi, id: 'second' },
            ])
        ).toBe('first');
    });

    it('prefers an exact event key over a word match of an earlier issue', () => {
        const exact: OpenMarketIssue = {
            ...ppi,
            id: 'exact',
            eventKey: 'us-ppi-2026-10',
        };

        expect(
            matchIssueCluster(candidate('us-ppi-2026-10'), [
                { ...ppi, id: 'words' },
                exact,
            ])
        ).toBe('exact');
    });

    it('keeps the title path when no key matches, for an issue of any age or topic', () => {
        const open: OpenMarketIssue = {
            ...ppi,
            topic: 'fiscal',
            firstSeenAt: '2026-01-01T00:00:00Z',
            titleKo: '미국 도매물가 예상 웃돌아',
        };

        expect(
            matchIssueCluster(
                {
                    ...candidate('us-cpi-2026-11'),
                    titleKo: '미국 도매물가 예상 웃돌아',
                },
                [open]
            )
        ).toBe('ppi');
    });

    it('lets a thresholds override change the word overlap and the age limit', () => {
        expect(
            matchIssueCluster(
                candidate('fomc-hike-cut'),
                [{ ...ppi, eventKey: 'fomc-rate-decision' }],
                { eventKeyTokenJaccard: 0.2 }
            )
        ).toBe('ppi');
        expect(
            matchIssueCluster(
                candidate('us-ppi-october-2026', {
                    publishedAt: '2026-11-20T00:00:00Z',
                }),
                [ppi],
                { eventKeyMaxAgeHours: 24 * 10 }
            )
        ).toBe('ppi');
    });
});
