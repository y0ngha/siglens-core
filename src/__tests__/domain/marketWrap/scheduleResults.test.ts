import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenKrPrompt } from '@/domain/marketWrap/marketPreopenKrPrompt';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import type {
    MarketWrapEarningsResult,
    MarketWrapNarrative,
    MarketWrapRemark,
} from '@/domain/marketWrap/types';
import {
    GOOD_KR_NARRATIVE,
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const EARNINGS: MarketWrapEarningsResult[] = [
    {
        label: '엔비디아',
        detail: '주당순이익 1.23달러(예상 1.10달러), 매출 123억 달러(예상 120억 달러), 정규장 +3.2%',
    },
];

const REMARKS: MarketWrapRemark[] = [
    {
        speaker: '제롬 파월',
        role: '연준 의장',
        event: '의회 증언',
        items: [
            {
                summary:
                    '금리 결정은 앞으로 나올 지표를 보고 판단하겠다고 했다.',
                outlet: '로이터',
                sourceId: 'r1',
            },
        ],
    },
];

const WITH = { todayEarnings: EARNINGS, remarks: REMARKS };

describe('schedule results in the prompts', () => {
    it.each([
        ['US close', () => buildMarketWrapPrompt({ ...WRAP_INPUT, ...WITH })],
        [
            'KR close',
            () => buildMarketWrapKrPrompt({ ...KR_WRAP_INPUT, ...WITH }),
        ],
        [
            'US review',
            () =>
                buildMarketWrapReviewPrompt(
                    { ...WRAP_INPUT, ...WITH },
                    GOOD_NARRATIVE
                ),
        ],
    ])('%s prints the close blocks with their rules and ids', (_n, build) => {
        const { dynamic } = build();
        expect(dynamic).toContain(
            '## Earnings reported during the session (not articles)'
        );
        expect(dynamic).toContain(
            '- 엔비디아: 주당순이익 1.23달러(예상 1.10달러)'
        );
        expect(dynamic).toContain('<outlet>에 따르면 <person>은');
        expect(dynamic).toContain('- 제롬 파월 (연준 의장), at: 의회 증언');
        expect(dynamic).toContain('  [id: r1] outlet: 로이터');
        expect(dynamic).toContain('Reviewer: report a remark written without');
        expect(dynamic).toContain('sectors_stocks');
    });

    it.each([
        [
            'US pre-open',
            () => buildMarketPreopenPrompt({ ...PREOPEN_INPUT, ...WITH }),
        ],
        [
            'KR pre-open',
            () => buildMarketPreopenKrPrompt({ ...KR_PREOPEN_INPUT, ...WITH }),
        ],
    ])('%s prints the overnight blocks', (_n, build) => {
        const { dynamic } = build();
        expect(dynamic).toContain(
            '## Earnings reported overnight, after the previous close (not articles)'
        );
        expect(dynamic).toContain('## What officials said overnight');
        expect(dynamic).toContain('간밤에 발표된 실적');
        expect(dynamic).toContain('간밤에 나온 발언');
        expect(dynamic).toContain('  [id: r1] outlet: 로이터');
    });

    it('leaves the blocks out when absent, empty, or when no remark has items', () => {
        const base = buildMarketWrapPrompt(WRAP_INPUT).dynamic;
        const empty = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            todayEarnings: [],
            remarks: [{ ...REMARKS[0], items: [] }],
        }).dynamic;
        expect(empty).toBe(base);
        expect(base).not.toContain('officials said');
    });

    it('prints only the block that has content', () => {
        const dynamic = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            remarks: REMARKS,
        }).dynamic;
        expect(dynamic).not.toContain('## Earnings reported');
        expect(dynamic).toContain('## What officials said during the session');
    });

    it('omits the event clause when the remark has no event', () => {
        const dynamic = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            remarks: [{ ...REMARKS[0], event: null }],
        }).dynamic;
        expect(dynamic).toContain('- 제롬 파월 (연준 의장)\n');
    });
});

describe('checkMarketWrapDraft with remarks and earnings', () => {
    const input = { ...WRAP_INPUT, ...WITH };
    const withBody = (
        body: string,
        sourceIds: string[]
    ): MarketWrapNarrative => ({
        ...GOOD_NARRATIVE,
        paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
            i === 1 ? { ...p, body, sourceIds } : p
        ),
    });

    it('accepts a remark cited with its item id', () => {
        const result = checkMarketWrapDraft(
            withBody(
                '로이터에 따르면 제롬 파월 의장은 금리 결정을 지표를 보고 판단하겠다고 말했어요.',
                ['r1']
            ),
            input
        );
        expect(result.issues).toEqual([]);
    });

    it('reports a remark sentence with no sourceIds', () => {
        const result = checkMarketWrapDraft(
            withBody(
                '파월 의장은 금리 결정을 지표를 보고 판단하겠다고 말했어요.',
                []
            ),
            input
        );
        expect(result.issues.map(i => i.kind)).toEqual(['unsourced_cause']);
        expect(result.issues[0].reason).toContain('제롬 파월');
    });

    it('reports a remark sentence that cites only another article', () => {
        const result = checkMarketWrapDraft(
            withBody(
                '파월 의장은 금리 결정을 지표를 보고 판단하겠다고 말했어요.',
                ['a1']
            ),
            input
        );
        expect(result.issues.map(i => i.kind)).toEqual(['unsourced_cause']);
    });

    it('does not flag a speaker named without a speech verb', () => {
        const result = checkMarketWrapDraft(
            withBody('파월 의장 증언이 있었어요.', []),
            input
        );
        expect(result.issues).toEqual([]);
    });

    it('still rejects an id that is neither an article nor a remark item', () => {
        const result = checkMarketWrapDraft(
            withBody('기술 업종이 올랐어요.', ['zz']),
            input
        );
        expect(result.issues.map(i => i.kind)).toEqual(['unsourced_cause']);
    });

    it('grounds numbers printed in an earnings detail and rejects others', () => {
        const ok = checkMarketWrapDraft(
            withBody(
                '엔비디아는 주당순이익 1.23달러로 예상 1.10달러보다 높았고 정규장에서 3.2% 올랐어요.',
                []
            ),
            input
        );
        expect(ok.issues).toEqual([]);
        const bad = checkMarketWrapDraft(
            withBody('엔비디아는 주당순이익 1.45달러로 예상보다 높았어요.', []),
            input
        );
        expect(bad.issues.map(i => i.kind)).toEqual(['number']);
        const without = checkMarketWrapDraft(
            withBody('엔비디아는 주당순이익 1.23달러였어요.', []),
            WRAP_INPUT
        );
        expect(without.issues.map(i => i.kind)).toEqual(['number']);
    });

    it('applies to the Korean close and the pre-open note', () => {
        const kr = { ...KR_WRAP_INPUT, remarks: REMARKS };
        const krDraft: MarketWrapNarrative = {
            ...GOOD_KR_NARRATIVE,
            paragraphs: GOOD_KR_NARRATIVE.paragraphs.map((p, i) =>
                i === 0
                    ? {
                          ...p,
                          body: '파월 의장은 신중하게 보겠다고 말했어요.',
                          sourceIds: [],
                      }
                    : p
            ),
        };
        expect(
            checkMarketWrapDraft(krDraft, kr).issues.map(i => i.kind)
        ).toContain('unsourced_cause');
        const pre = { ...PREOPEN_INPUT, remarks: REMARKS };
        const draft: MarketWrapNarrative<'overnight_futures'> = {
            ...GOOD_PREOPEN_NARRATIVE,
            paragraphs: GOOD_PREOPEN_NARRATIVE.paragraphs.map((p, i) =>
                i === 0
                    ? {
                          ...p,
                          body: '로이터에 따르면 파월 의장은 신중하게 보겠다고 말했어요.',
                          sourceIds: ['r1'],
                      }
                    : p
            ),
        } as never;
        expect(checkMarketWrapDraft(draft, pre).issues).toEqual([]);
    });
});

describe('validateMarketWrapInput with schedule results', () => {
    it('accepts the new fields', () => {
        expect(validateMarketWrapInput({ ...WRAP_INPUT, ...WITH })).toEqual([]);
        expect(
            validateMarketWrapInput({ ...KR_WRAP_INPUT, remarks: REMARKS })
        ).toEqual([]);
    });

    it('rejects blank entries as invalid_input', () => {
        const problems = validateMarketWrapInput({
            ...WRAP_INPUT,
            todayEarnings: [{ label: ' ', detail: 'x' }],
            remarks: [
                {
                    speaker: 'a',
                    role: '',
                    event: null,
                    items: [{ summary: 's', outlet: '', sourceId: 'r1' }],
                },
            ],
        });
        expect(problems.map(p => [p.field, p.kind])).toEqual([
            ['todayEarnings[0]', 'invalid_input'],
            ['remarks[0]', 'invalid_input'],
            ['remarks[0].items[0]', 'invalid_input'],
        ]);
    });
});
