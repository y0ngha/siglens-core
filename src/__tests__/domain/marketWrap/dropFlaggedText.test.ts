import { describe, expect, it } from 'vitest';
import {
    bestTrimmedDraft,
    dropFlaggedText,
} from '@/domain/marketWrap/dropFlaggedText';
import type {
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapNarrative,
} from '@/domain/marketWrap/types';
import { GOOD_NARRATIVE, WRAP_INPUT } from './marketWrapFixtures';

function issue(
    where: MarketWrapIssue['where'],
    excerpt: string,
    kind: MarketWrapIssue['kind'] = 'unsupported_fact'
): MarketWrapIssue {
    return { where, kind, excerpt, reason: 'reason' };
}

function withBody(body: string, sourceIds: string[] = []): MarketWrapNarrative {
    return {
        summary: '지수가 올랐어요.',
        paragraphs: [{ topic: 'drivers', body, sourceIds }],
    };
}

const INPUT: MarketWrapInput = {
    ...WRAP_INPUT,
    articles: [
        { id: 'a1', publisher: '로이터', title: 't', summary: 's' },
        { id: 'a2', publisher: '연합뉴스', title: 't', summary: 's' },
    ],
    remarks: [
        {
            speaker: '홍길동',
            role: '총재',
            event: null,
            items: [{ summary: 's', outlet: 'CNBC', sourceId: 'r1' }],
        },
    ],
};

describe('dropFlaggedText', () => {
    const bodyAfter = (body: string, ...excerpts: string[]) =>
        dropFlaggedText(
            withBody(body),
            excerpts.map(excerpt => issue(0, excerpt)),
            INPUT
        );

    it('지적받은 문장만 빼고 나머지는 그대로 둔다', () => {
        const trimmed = bodyAfter(
            '지수가 올랐어요. 금리는 내렸어요.\n환율은 올랐어요.',
            '금리는 내렸'
        );

        expect(trimmed?.narrative.paragraphs[0].body).toBe(
            '지수가 올랐어요.\n환율은 올랐어요.'
        );
        expect(trimmed?.removed).toEqual(['금리는 내렸어요.']);
    });

    it('같은 줄에서 뒤따르는 문장은 앞 문장에 기대므로 함께 뺀다', () => {
        const trimmed = bodyAfter(
            '방산이 올랐어요. 반면 바이오는 내렸어요.\n환율은 올랐어요.',
            '방산이 올랐어요'
        );

        expect(trimmed?.narrative.paragraphs[0].body).toBe('환율은 올랐어요.');
        expect(trimmed?.removed).toEqual([
            '방산이 올랐어요.',
            '반면 바이오는 내렸어요.',
        ]);
    });

    it('줄을 넘는 발췌는 걸친 문장을 모두 뺀다', () => {
        const trimmed = bodyAfter(
            '지수가 올랐어요.\n금리는 내렸어요.\n환율은 올랐어요.',
            '지수가 올랐어요.\n금리는'
        );

        expect(trimmed?.narrative.paragraphs[0].body).toBe('환율은 올랐어요.');
    });

    it('발췌가 여러 문장에 나오면 모두 뺀다', () => {
        const trimmed = bodyAfter(
            '코스피는 0.3% 올랐어요.\n코스닥은 0.3% 올랐어요.\n환율은 내렸어요.',
            '0.3% 올랐어요'
        );

        expect(trimmed?.narrative.paragraphs[0].body).toBe('환율은 내렸어요.');
    });

    it('검토자가 단락을 잘못 짚으면 문장이 실제로 있는 곳에서 뺀다', () => {
        const narrative: MarketWrapNarrative = {
            summary: '지수가 올랐어요.',
            paragraphs: [
                {
                    topic: 'drivers',
                    body: '금리는 내렸어요.\n환율은 올랐어요.',
                    sourceIds: [],
                },
                { topic: 'macro', body: '유가는 내렸어요.', sourceIds: [] },
            ],
        };

        for (const where of ['summary', 1, 7] as const) {
            const trimmed = dropFlaggedText(
                narrative,
                [issue(where, '금리는')],
                INPUT
            );
            expect(
                trimmed?.narrative.paragraphs.map(({ body }) => body)
            ).toEqual(['환율은 올랐어요.', '유가는 내렸어요.']);
            expect(trimmed?.narrative.summary).toBe('지수가 올랐어요.');
        }
    });

    it('짚은 단락에 발췌가 있으면 다른 곳의 같은 말은 두고 그 단락에서만 뺀다', () => {
        const trimmed = dropFlaggedText(
            {
                summary: '코스피는 올랐어요. 코스닥도 올랐어요.',
                paragraphs: [
                    {
                        topic: 'drivers',
                        body: '환율은 내렸어요.\n금리도 올랐어요.',
                        sourceIds: [],
                    },
                ],
            },
            [issue(0, '올랐어요')],
            INPUT
        );

        expect(trimmed?.removed).toEqual(['금리도 올랐어요.']);
    });

    it('뺀 문장을 거의 그대로 되풀이한 문장은 다른 곳에서도 뺀다', () => {
        const trimmed = dropFlaggedText(
            {
                summary:
                    '지수가 올랐어요.\n외국인 매수에 힘입어 코스피가 크게 올랐어요.',
                paragraphs: [
                    {
                        topic: 'drivers',
                        body: '외국인 매수에 힘입어 코스피가 크게 올랐어요.\n환율은 내렸어요.',
                        sourceIds: [],
                    },
                ],
            },
            [issue(0, '매수에 힘입어')],
            INPUT
        );

        expect(trimmed?.narrative.summary).toBe('지수가 올랐어요.');
        expect(trimmed?.removed).toHaveLength(2);
    });

    it('어느 문장인지 알 수 없는 지적이 있으면 null이다', () => {
        const body = '지수가 올랐어요. 금리는 내렸어요.';

        expect(bodyAfter(body, '없는 문장')).toBeNull();
        expect(bodyAfter(body, '')).toBeNull();
        expect(bodyAfter(body, '금리는', '없는 문장')).toBeNull();
    });

    it('남는 문장이 없는 단락은 뺀다', () => {
        expect(
            bodyAfter('금리는 내렸어요.', '금리는')?.narrative.paragraphs
        ).toEqual([]);
    });

    it('뺄 문장이 없는 글은 빈 줄까지 그대로 둔다', () => {
        const trimmed = dropFlaggedText(
            {
                ...withBody('금리는 내렸어요.\n환율은 올랐어요.'),
                summary: '지수가 올랐어요.\n\n유가는 내렸어요.',
            },
            [issue(0, '금리는')],
            INPUT
        );

        expect(trimmed?.narrative.summary).toBe(
            '지수가 올랐어요.\n\n유가는 내렸어요.'
        );
    });

    it('요약에 남는 문장이 없으면 null이다', () => {
        expect(
            dropFlaggedText(
                withBody('금리는 내렸어요.'),
                [issue('summary', '지수가')],
                INPUT
            )
        ).toBeNull();
    });

    it('지적이 없으면 초안을 그대로 돌려준다', () => {
        expect(dropFlaggedText(GOOD_NARRATIVE, [], INPUT)).toEqual({
            narrative: GOOD_NARRATIVE,
            removed: [],
        });
    });

    it('뺀 문장에만 이름이 나온 매체의 출처는 뺀다', () => {
        const trimmed = dropFlaggedText(
            withBody(
                '로이터는 수요가 늘었다고 전했어요.\n연합뉴스는 수출이 늘었다고 전했어요.',
                ['a1', 'a2', 'unknown']
            ),
            [issue(0, '로이터는 수요가')],
            INPUT
        );

        expect(trimmed?.narrative.paragraphs[0].sourceIds).toEqual([
            'a2',
            'unknown',
        ]);
    });

    it('남은 문장도 같은 매체를 부르면 출처를 남긴다', () => {
        const trimmed = dropFlaggedText(
            withBody('로이터는 갑을 전했어요.\n로이터는 을을 전했어요.', [
                'a1',
            ]),
            [issue(0, '갑을')],
            INPUT
        );

        expect(trimmed?.narrative.paragraphs[0].sourceIds).toEqual(['a1']);
    });
});

describe('dropFlaggedText의 출처', () => {
    const idsAfter = (body: string, sourceIds: string[], excerpt: string) =>
        dropFlaggedText(withBody(body, sourceIds), [issue(0, excerpt)], INPUT)
            ?.narrative.paragraphs[0].sourceIds;

    it('발언의 출처도 그 매체를 부른 문장과 함께 뺀다', () => {
        expect(
            idsAfter(
                'CNBC는 총재가 말했다고 전했어요.\n환율은 내렸어요.',
                ['r1'],
                '총재가'
            )
        ).toEqual([]);
    });

    it('이름 없이 보도라고만 쓴 문장이 남으면 출처를 모두 남긴다', () => {
        expect(
            idsAfter(
                '로이터는 갑을 전했어요.\n보도에 따르면 을도 늘었어요.',
                ['a1'],
                '갑을'
            )
        ).toEqual(['a1']);
    });
});

describe('bestTrimmedDraft', () => {
    const OK = { ok: true, issues: [] };
    const reviewed = (...issues: MarketWrapIssue[]) => ({
        narrative: GOOD_NARRATIVE,
        check: OK,
        review: { verdict: 'fail' as const, issues },
    });
    const oneSentence = issue(1, '러셀 2000은');
    const twoSentences = [oneSentence, issue(2, '오라클은')];

    it('빼는 문장이 가장 적은 초안을 고른다', () => {
        const best = bestTrimmedDraft(
            [
                reviewed(...twoSentences),
                reviewed(oneSentence),
                reviewed(...twoSentences),
            ],
            WRAP_INPUT
        );

        expect(best?.attempt).toBe(1);
        expect(best?.removed).toEqual(['러셀 2000은 1.2% 올랐어요.']);
        expect(best?.narrative.paragraphs[1].body).toBe(
            '기술 업종이 올랐고 에너지 업종은 내렸어요.'
        );
    });

    it('같으면 더 고쳐 쓴 뒤의 초안을 고른다', () => {
        expect(
            bestTrimmedDraft(
                [reviewed(oneSentence), reviewed(oneSentence)],
                WRAP_INPUT
            )?.attempt
        ).toBe(1);
    });

    it('빼는 문장 수가 같으면 코드 검사의 가벼운 지적이 적은 초안을 고른다', () => {
        const wordy = {
            ...reviewed(oneSentence),
            narrative: {
                ...GOOD_NARRATIVE,
                summary: `${GOOD_NARRATIVE.summary}\n다양한 소식이 있었어요.`,
            },
        };

        expect(
            bestTrimmedDraft([reviewed(oneSentence), wordy], WRAP_INPUT)
                ?.attempt
        ).toBe(0);
    });

    it('가벼운 지적이 있어도 덜 빼는 초안이 먼저다', () => {
        const wordy = {
            ...reviewed(oneSentence),
            narrative: {
                ...GOOD_NARRATIVE,
                summary: `${GOOD_NARRATIVE.summary}\n다양한 소식이 있었어요.`,
            },
        };

        expect(
            bestTrimmedDraft([wordy, reviewed(...twoSentences)], WRAP_INPUT)
                ?.attempt
        ).toBe(0);
    });

    it('가벼운 지적(writing)은 문장을 빼지 않는다', () => {
        expect(
            bestTrimmedDraft(
                [reviewed(issue(1, '러셀 2000은', 'writing'))],
                WRAP_INPUT
            )
        ).toEqual({ attempt: 0, narrative: GOOD_NARRATIVE, removed: [] });
    });

    it('코드 검사가 짚은 문장도 뺀다', () => {
        const best = bestTrimmedDraft(
            [
                {
                    narrative: GOOD_NARRATIVE,
                    check: { ok: false, issues: [oneSentence] },
                    review: { verdict: 'pass', issues: [] },
                },
            ],
            WRAP_INPUT
        );

        expect(best?.removed).toEqual(['러셀 2000은 1.2% 올랐어요.']);
    });

    it.each([
        [
            '읽을 수 없는 검토',
            {
                narrative: GOOD_NARRATIVE,
                check: OK,
                review: { verdict: 'fail' as const, issues: [] },
            },
        ],
        [
            '지적 목록이 온전하지 않은 검토',
            {
                narrative: GOOD_NARRATIVE,
                check: OK,
                review: {
                    verdict: 'fail' as const,
                    issues: [issue(1, '러셀 2000은', 'writing')],
                    incomplete: true,
                },
            },
        ],
        ['초안이 없는 시도', { narrative: null, check: null, review: null }],
        ['빼고 나면 단락이 모자란 초안', reviewed(issue(1, '기술 업종이'))],
    ])('%s은 쓰지 않는다', (_, attempt) => {
        expect(bestTrimmedDraft([attempt], WRAP_INPUT)).toBeNull();
    });
});
