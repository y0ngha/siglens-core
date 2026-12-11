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
});
