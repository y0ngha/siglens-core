import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenKrPrompt } from '@/domain/marketWrap/marketPreopenKrPrompt';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import type {
    MarketWrapArticle,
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

const KR_EARNINGS: MarketWrapEarningsResult[] = [
    {
        label: '삼성전자',
        detail: '연결 기준 잠정 실적: 매출 79조 원(전년 동기 대비 +8.2%), 영업이익 10조 원(전년 동기 대비 +40.1%), 정규장 +2.10%',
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
            '## Earnings reported during the session or after the previous close (not articles)'
        );
        expect(dynamic).toContain(
            '- 엔비디아: 주당순이익 1.23달러(예상 1.10달러)'
        );
        expect(dynamic).toContain('<outlet>에 따르면 <person>은');
        expect(dynamic).toContain('- 제롬 파월(연준 의장), at: 의회 증언');
        expect(dynamic).toContain('  [id: r1] outlet: 로이터');
        expect(dynamic).toContain(
            'Reviewer: report a remark written without its outlet as writing'
        );
        expect(dynamic).toContain('sectors_stocks');
    });

    it.each([
        [
            'US pre-open',
            () => buildMarketPreopenPrompt({ ...PREOPEN_INPUT, ...WITH }),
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

    it('KR close prints the provisional results block with the KR rule', () => {
        const { dynamic } = buildMarketWrapKrPrompt({
            ...KR_WRAP_INPUT,
            todayEarnings: KR_EARNINGS,
            remarks: REMARKS,
        });
        expect(dynamic).toContain(
            '## Provisional results filed on DART on the session date (not articles)'
        );
        expect(dynamic).toContain('- 삼성전자: 연결 기준 잠정 실적');
        expect(dynamic).toContain('잠정 실적을 공시했어요');
        expect(dynamic).toContain('The filing time is not known.');
        expect(dynamic).toContain('never as a reaction to the results');
        expect(dynamic).toContain('어닝 서프라이즈');
        expect(dynamic).toContain('sectors_stocks');
        expect(dynamic).not.toContain('## Earnings reported');
        expect(dynamic).not.toContain('예상보다 높았어요');
        expect(dynamic).toContain('## What officials said during the session');
    });

    it('KR pre-open prints the provisional results block in the premarket paragraph', () => {
        const { dynamic } = buildMarketPreopenKrPrompt({
            ...KR_PREOPEN_INPUT,
            todayEarnings: KR_EARNINGS,
            remarks: REMARKS,
        });
        expect(dynamic).toContain(
            '## Provisional results filed on DART since the previous session (not articles)'
        );
        expect(dynamic).toContain('전 거래일 이후 공시된 잠정 실적');
        expect(dynamic).toContain('even when the pre-market table is empty');
        expect(dynamic).not.toContain('간밤에 발표된 실적');
        expect(dynamic).not.toContain('never as a reaction to the results');
        expect(dynamic).toContain('간밤에 나온 발언');
    });

    it('KR pre-open prompt lets the premarket paragraph carry the results', () => {
        const { system } = buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT);
        expect(system).toContain(
            'or the input has the provisional results block'
        );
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

    it('prints the role next to the name and the role-naming rules', () => {
        const dynamic = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            remarks: [
                { ...REMARKS[0], speaker: '신현송', role: '한국은행 총재' },
            ],
        }).dynamic;
        expect(dynamic).toContain('- 신현송(한국은행 총재), at: 의회 증언');
        expect(dynamic).toContain('Name each speaker with the role printed');
        expect(dynamic).toContain('never replace a given role');
        expect(dynamic).toContain("is not the person's own statement");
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
        expect(dynamic).toContain('- 제롬 파월(연준 의장)\n');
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

    describe('when an article names the speaker', () => {
        const naming = (article: Partial<MarketWrapArticle>) => ({
            ...input,
            articles: input.articles.map(a =>
                a.id === 'a2' ? { ...a, ...article } : a
            ),
        });

        it.each([
            ['title', { title: '의회, 법안을 파월 의장에게 송부' }],
            ['summary', { summary: '의회가 법안을 파월 의장에게 보냈다.' }],
        ])('accepts its story when it is cited (%s)', (_name, article) => {
            const result = checkMarketWrapDraft(
                withBody('의회가 법안을 파월 의장에게 보냈다고 전했어요.', [
                    'a2',
                ]),
                naming(article)
            );
            expect(result.issues).toEqual([]);
        });

        it('still asks for the remark id when it is not cited', () => {
            const result = checkMarketWrapDraft(
                withBody('파월 의장은 지표를 보고 판단하겠다고 말했어요.', [
                    'a1',
                ]),
                naming({ title: '의회, 법안을 파월 의장에게 송부' })
            );
            expect(result.issues.map(i => i.kind)).toEqual(['unsourced_cause']);
        });
    });

    it.each([
        [
            'the cited article is from the outlet of the remark',
            '로이터에 따르면 파월 의장은 지표를 보고 판단하겠다고 말했어요.',
            ['a1'],
        ],
        [
            'the cited article does not name the speaker',
            '파월 의장은 블룸버그 행사에서 지표를 보고 판단하겠다고 말했어요.',
            ['a2'],
        ],
    ])('still asks for the remark id when %s', (_name, body, sourceIds) => {
        const result = checkMarketWrapDraft(withBody(body, sourceIds), input);
        expect(result.issues.map(i => i.kind)).toEqual(['unsourced_cause']);
    });

    it('reports a speaker called 인사 although the input gives a role', () => {
        const kr = {
            ...input,
            remarks: [
                { ...REMARKS[0], speaker: '신현송', role: '한국은행 총재' },
            ],
        };
        const bad = checkMarketWrapDraft(
            withBody('신현송 인사는 금리를 신중히 보겠다고 말했어요.', ['r1']),
            kr
        );
        expect(bad.issues.map(i => i.kind)).toEqual(['other']);
        expect(bad.issues[0].reason).toContain('한국은행 총재');
        const good = checkMarketWrapDraft(
            withBody(
                '신현송 한국은행 총재는 금리를 신중히 보겠다고 말했어요.',
                ['r1']
            ),
            kr
        );
        expect(good.issues).toEqual([]);
    });

    it('accepts 인사 when the given role is itself 인사 and ignores 인사말', () => {
        const fed = {
            ...input,
            remarks: [
                { ...REMARKS[0], speaker: '존 윌리엄스', role: '연준 인사' },
            ],
        };
        expect(
            checkMarketWrapDraft(
                withBody('윌리엄스 인사는 신중하게 보겠다고 말했어요.', ['r1']),
                fed
            ).issues
        ).toEqual([]);
        expect(
            checkMarketWrapDraft(
                withBody('파월 인사말이 이어졌어요.', ['r1']),
                input
            ).issues
        ).toEqual([]);
    });

    it.each([
        '워시 인사청문회가 이어졌어요.',
        '파월 인사이트가 이어졌어요.',
        '이창용 인사권을 말했어요.',
        '파월 인사말이 이어졌어요.',
        '파월 인사이동을 말했어요.',
        '파월 인사발령을 말했어요.',
        '파월 인사담당을 말했어요.',
    ])('does not flag the compound %s', body => {
        expect(
            checkMarketWrapDraft(withBody(body, ['r1']), input).issues
        ).toEqual([]);
    });

    it.each([
        '파월 인사가 금리를 말했어요.',
        '파월 인사 발언이 있었어요.',
        '파월 인사는 금리를 말했어요.',
        '파월 인사.',
    ])('flags a surname with a standalone 인사 in %s', body => {
        const result = checkMarketWrapDraft(withBody(body, ['r1']), input);
        expect(result.issues.map(i => i.kind)).toEqual(['other']);
    });

    it('flags only the speaker called 인사 among several remarks', () => {
        const multi = {
            ...input,
            remarks: [
                REMARKS[0],
                { ...REMARKS[0], speaker: '신현송', role: '한국은행 총재' },
            ],
        };
        const result = checkMarketWrapDraft(
            withBody('신현송 인사는 금리를 신중히 보겠다고 말했어요.', ['r1']),
            multi
        );
        expect(result.issues.map(i => i.kind)).toEqual(['other']);
        expect(result.issues[0].reason).toContain('신현송');
    });

    it('accepts a standalone 인사 when the role is 연준 인사', () => {
        const fed = {
            ...input,
            remarks: [{ ...REMARKS[0], role: '연준 인사' }],
        };
        expect(
            checkMarketWrapDraft(withBody('파월 인사가 말했어요.', ['r1']), fed)
                .issues
        ).toEqual([]);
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
