import { describe, expect, it } from 'vitest';
import { matchIssueCluster } from '@/domain/marketIssue/matchIssueCluster';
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
