import { describe, expect, it } from 'vitest';
import {
    EXPLAINER_INPUT,
    GOOD_DRAFT,
} from '@/__tests__/domain/macroExplainer/macroExplainerFixtures';
import { checkMacroExplainerDraft } from '@/domain/macroExplainer/checkMacroExplainerDraft';
import type { MacroExplainerDraft } from '@/domain/macroExplainer/types';

function withBody(body: string, index = 0): MacroExplainerDraft {
    return {
        ...GOOD_DRAFT,
        sections: GOOD_DRAFT.sections.map((section, i) =>
            i === index ? { ...section, body } : section
        ),
    };
}

function kindsOf(draft: MacroExplainerDraft): string[] {
    return checkMacroExplainerDraft(draft, EXPLAINER_INPUT).issues.map(
        issue => issue.kind
    );
}

describe('checkMacroExplainerDraft', () => {
    it('passes a draft whose numbers sit in the documents and the computed values', () => {
        expect(checkMacroExplainerDraft(GOOD_DRAFT, EXPLAINER_INPUT)).toEqual({
            ok: true,
            issues: [],
        });
    });

    it('reports a number that neither the documents nor the computed values print', () => {
        const result = checkMacroExplainerDraft(
            withBody('한국은행은 기준금리를 연 3.75%로 유지했다고 밝혔어요.'),
            EXPLAINER_INPUT
        );

        expect(result.ok).toBe(false);
        expect(result.issues).toContainEqual(
            expect.objectContaining({
                where: 'section',
                sectionIndex: 0,
                kind: 'ungrounded_number',
                excerpt: '3.75%',
            })
        );
    });

    it('does not ground a number on the related issue', () => {
        const input = {
            ...EXPLAINER_INPUT,
            relatedIssue: {
                title: '금리 이슈',
                summary: '금리가 연 3.75%예요.',
            },
        };

        const result = checkMacroExplainerDraft(
            withBody('한국은행은 기준금리를 연 3.75%로 유지했다고 밝혔어요.'),
            input
        );

        expect(result.issues.map(i => i.kind)).toContain('ungrounded_number');
    });

    it.each([
        ['사세요', '기준금리가 내려가면 주식을 사세요.'],
        ['예측', '금리가 오를 것으로 예상돼요.'],
        ['의견', '이번 결정은 좋은 신호예요.'],
        ['지켜보기', '다음 회의를 지켜보세요.'],
        ['보장', '반드시 대출금리가 따라 내려요.'],
    ])('blocks advice or forecast wording (%s)', (_name, body) => {
        const result = checkMacroExplainerDraft(
            withBody(body),
            EXPLAINER_INPUT
        );

        expect(result.ok).toBe(false);
        expect(result.issues.map(i => i.kind)).toContain(
            'advice_or_prediction'
        );
    });

    it('blocks an advice or forecast sentence in the "what it means" section of an issue draft', () => {
        const input = { ...EXPLAINER_INPUT, kind: 'issue' as const };
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            sections: [
                GOOD_DRAFT.sections[0],
                {
                    heading: '시장에 어떤 뜻인가요',
                    body: '금리가 내릴 것으로 보여 주식 투자에 유리해요.\n다음 회의를 지켜보세요.',
                    sourceIds: ['s1'],
                },
            ],
        };

        const issues = checkMacroExplainerDraft(draft, input).issues.filter(
            issue =>
                issue.sectionIndex === 1 &&
                issue.kind === 'advice_or_prediction'
        );

        expect(issues.map(issue => issue.excerpt)).toEqual(
            expect.arrayContaining(['내릴 것', '유리해요', '지켜보세요'])
        );
    });

    it('does not flag a scheduled date as a forecast', () => {
        expect(kindsOf(GOOD_DRAFT)).toEqual([]);
    });

    it('blocks 합니다체 and quotation marks', () => {
        expect(kindsOf(withBody('금리를 유지했습니다.'))).toContain('tone');
        expect(kindsOf(withBody('한국은행은 "유지"라고 밝혔어요.'))).toContain(
            'other'
        );
    });

    it('requires at least one source id in every section', () => {
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            sections: [
                GOOD_DRAFT.sections[0],
                { ...GOOD_DRAFT.sections[1], sourceIds: [] },
            ],
        };

        expect(
            checkMacroExplainerDraft(draft, EXPLAINER_INPUT).issues
        ).toContainEqual(
            expect.objectContaining({
                kind: 'missing_source',
                sectionIndex: 1,
            })
        );
    });

    it('reports a section source id and a sourcesUsed id that are not input documents', () => {
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            sections: [
                { ...GOOD_DRAFT.sections[0], sourceIds: ['s9'] },
                GOOD_DRAFT.sections[1],
            ],
            sourcesUsed: ['s1', 'zz'],
        };

        const issues = checkMacroExplainerDraft(draft, EXPLAINER_INPUT).issues;

        expect(issues.filter(i => i.kind === 'unknown_source')).toEqual([
            expect.objectContaining({ excerpt: 'zz', sectionIndex: null }),
            expect.objectContaining({ excerpt: 's9', sectionIndex: 0 }),
        ]);
    });

    it('reports a long title, a long heading and a section count out of range', () => {
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            titleKo: '가'.repeat(41),
            sections: [{ ...GOOD_DRAFT.sections[0], heading: '나'.repeat(25) }],
        };

        const issues = checkMacroExplainerDraft(draft, EXPLAINER_INPUT).issues;

        expect(issues.map(i => [i.where, i.kind])).toEqual([
            ['title', 'structure'],
            ['section', 'structure'],
            ['heading', 'structure'],
        ]);
    });

    it('keeps a soft writing issue from blocking', () => {
        const result = checkMacroExplainerDraft(
            withBody(
                '기준금리는 기준이 돼요. 금리를 유지했어요. 회의를 열어요.'
            ),
            EXPLAINER_INPUT
        );

        expect(result.issues.map(i => i.kind)).toEqual(['writing']);
        expect(result.ok).toBe(true);
    });

    describe('term article evergreen check', () => {
        const stale = (body: string) =>
            checkMacroExplainerDraft(withBody(body), EXPLAINER_INPUT);

        it.each([
            [
                'Korean year and month with day',
                '미국 경제분석국은 현재 발표일이 2026년 12월 8일이고, 다음 발표일이 2027년 1월 7일이라고 안내했어요.',
                ['2026년 12월 8일', '2027년 1월 7일', '다음 발표일'],
            ],
            [
                'Korean year and month',
                '2023년 10월은 4.03, 2023년 11월은 3.77로 표시돼요.',
                ['2023년 10월', '2023년 11월'],
            ],
            [
                'ISO date and update fields',
                'e-나라지표는 최근 갱신일을 2026-12-03으로, 입력예정일을 2026-12-31로 표시해요.',
                ['최근 갱신일', '2026-12-03', '입력예정일', '2026-12-31'],
            ],
            [
                'English month with a year',
                '미국 인구조사국은 January 2027 New Residential Construction 발표가 February 18, 2027에 있다고 안내해요.',
                ['January 2027', 'February 18, 2027'],
            ],
            [
                'US slash date',
                '12/08/2026 보도자료에서는 비농업 부문 생산성이 증가했다고 밝혔어요.',
                ['12/08/2026'],
            ],
            [
                'preliminary and revised flags',
                '구인율은 4.6%(p), 단위노동비용이 -2.0%(r)라고 제시했어요.',
                ['(p)', '(r)'],
            ],
            [
                'English amounts',
                '재화와 서비스 무역적자가 $120.3 billion이었고 0.8 percent 올랐어요.',
                ['$120.3 billion', 'percent'],
            ],
            [
                'a quarter of a year',
                '2026년 3/4분기 수치가 나왔어요.',
                ['2026년 3/4분기'],
            ],
        ])('rejects stale wording: %s', (_name, body, excerpts) => {
            const result = stale(body);
            const found = result.issues
                .filter(issue => issue.reason.includes('stay true'))
                .map(issue => issue.excerpt);

            expect(result.ok).toBe(false);
            expect(found).toEqual(expect.arrayContaining(excerpts));
        });

        it('still blocks an English unit word outside parentheses and a dollar amount inside them', () => {
            const found = stale(
                '0.8 percent 올랐고 (약 $5 billion)이었어요.'
            ).issues.map(issue => issue.excerpt);

            expect(found).toEqual(
                expect.arrayContaining(['percent', '$5 billion'])
            );
        });

        it('blocks 다음 발표일 and 다음 발표 예정', () => {
            const found = stale(
                '다음 발표일이 있어요. 다음 발표 예정도 있어요.'
            ).issues.map(issue => issue.excerpt);

            expect(found).toEqual(
                expect.arrayContaining(['다음 발표일', '다음 발표 예정'])
            );
        });

        it('checks the title, summary and headings too', () => {
            const draft: MacroExplainerDraft = {
                ...GOOD_DRAFT,
                titleKo: '2026년 12월 기준금리',
                summaryKo: '최근 갱신일이 있어요.',
                sections: [
                    { ...GOOD_DRAFT.sections[0], heading: '다음 발표일' },
                    GOOD_DRAFT.sections[1],
                ],
            };
            const wheres = checkMacroExplainerDraft(draft, EXPLAINER_INPUT)
                .issues.filter(issue => issue.reason.includes('stay true'))
                .map(issue => issue.where);

            expect(wheres).toEqual(
                expect.arrayContaining(['title', 'summary', 'heading'])
            );
        });

        it.each([
            '미국 재무부는 2004년부터 장기 실질 금리 평균을 발표하기 시작했어요.',
            '이 지표는 2000년대 초부터 발표돼요.',
            '통계청은 이 지표를 매월 초에 발표해요.',
            '이 지수는 50보다 크면 경기 확장, 작으면 위축을 뜻해요.',
            '계절조정 지수는 계절에 따른 변동을 덜어낸 값이에요.',
            '속보치는 이후 수정될 수 있어요.',
            '다음 금융통화위원회는 1월 15일 오전 10시예요.',
            '연방공개시장위원회(FOMC)는 1년에 8번 정기 회의를 열어요.',
            '증가율(Percent Change from Preceding Period)을 함께 보여줘요.',
            '금액은 백만 달러(Million Dollars) 단위로 나와요.',
            '속보치는 다음 발표에서 수정돼요.',
            '수정된 값은 다음 발표 때 반영돼요.',
            '매월 둘째 주 금요일에 발표해요.',
            '2015년=100 기준으로 계산해요.',
            '1월과 7월에 기준연도를 바꿔요.',
            '전년동월비는 1년 전 같은 달과 비교한 변화율이에요.',
        ])('lets an evergreen sentence through: %s', body => {
            const result = stale(body);

            expect(
                result.issues.filter(issue =>
                    issue.reason.includes('stay true')
                )
            ).toEqual([]);
        });

        it('does not apply to an issue article', () => {
            const input = { ...EXPLAINER_INPUT, kind: 'issue' as const };
            const result = checkMacroExplainerDraft(
                withBody(
                    '미국 노동통계국은 2026년 12월 고용 상황을 2027-01-08에 발표한다고 안내해요.'
                ),
                input
            );

            expect(
                result.issues.filter(issue =>
                    issue.reason.includes('stay true')
                )
            ).toEqual([]);
        });
    });
});

describe('English glosses in parentheses', () => {
    const glossed = (first: string, second: string): MacroExplainerDraft =>
        withBody(`${first}\n${second}`);

    it('allows one gloss and does not block on a second', () => {
        const result = checkMacroExplainerDraft(
            glossed(
                '한국은행은 기준금리(base rate)를 연 2.50%로 유지했다고 밝혔어요.',
                '금융통화위원회(Monetary Policy Board)는 연 8회 회의를 열어요.'
            ),
            EXPLAINER_INPUT
        );
        const glosses = result.issues.filter(issue =>
            issue.reason.startsWith('English originals')
        );
        expect(glosses).toEqual([
            expect.objectContaining({
                where: 'section',
                sectionIndex: 0,
                kind: 'writing',
                excerpt: '(Monetary Policy Board)',
            }),
        ]);
        expect(result.ok).toBe(true);
    });

    it('counts glosses across the title, summary and sections', () => {
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            summaryKo: '기준금리(base rate)는 기준이 되는 금리예요.',
            sections: GOOD_DRAFT.sections.map((section, i) =>
                i === 1
                    ? {
                          ...section,
                          body: '다음 금융통화위원회(Monetary Policy Board)는 1월 15일 오전 10시예요.',
                      }
                    : section
            ),
        };
        const issues = checkMacroExplainerDraft(draft, EXPLAINER_INPUT).issues;
        expect(issues).toEqual([
            expect.objectContaining({
                where: 'section',
                sectionIndex: 1,
                kind: 'writing',
            }),
        ]);
    });

    it('reports the section of each repeated gloss, not the first section with that text', () => {
        const gloss = '(Monetary Policy Board)';
        const draft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            sections: [
                {
                    ...GOOD_DRAFT.sections[0],
                    body: `금융통화위원회${gloss}는 회의를 열어요.`,
                },
                GOOD_DRAFT.sections[1],
                {
                    ...GOOD_DRAFT.sections[1],
                    body: `금융통화위원회${gloss}는 연 8회 열려요.`,
                },
            ],
        };
        const glosses = checkMacroExplainerDraft(
            draft,
            EXPLAINER_INPUT
        ).issues.filter(issue => issue.reason.startsWith('English originals'));
        expect(glosses).toEqual([
            expect.objectContaining({
                where: 'section',
                sectionIndex: 2,
                excerpt: gloss,
            }),
        ]);
    });

    it('does not count abbreviations', () => {
        expect(
            kindsOf(
                glossed(
                    '한국은행(BOK)은 기준금리를 연 2.50%로 유지했다고 밝혔어요.',
                    '금융통화위원회(MPB)는 연 8회 회의를 열어요.'
                )
            )
        ).toEqual([]);
    });
});
