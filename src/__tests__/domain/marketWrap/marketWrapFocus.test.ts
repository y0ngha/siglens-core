import { describe, expect, it } from 'vitest';
import { buildMarketPreopenKrPrompt } from '@/domain/marketWrap/marketPreopenKrPrompt';
import { buildMarketPreopenKrReviewPrompt } from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenReviewPrompt } from '@/domain/marketWrap/marketPreopenReviewPrompt';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapKrReviewPrompt } from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import { KR_DATA_NOTES } from '@/domain/marketWrap/marketWrapKrRules';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    REVIEW_ENTRIES,
    REVIEW_FOCUS_FIGURES,
    WRITER_ARTICLE_FIGURES,
    WRITER_FOCUS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import type { MarketWrapSectorFlow } from '@/domain/marketWrap/types';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import {
    GOOD_KR_NARRATIVE,
    GOOD_KR_PREOPEN_NARRATIVE,
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const WRITERS = [
    ['US close', () => buildMarketWrapPrompt(WRAP_INPUT).system],
    ['KR close', () => buildMarketWrapKrPrompt(KR_WRAP_INPUT).system],
    ['US pre-open', () => buildMarketPreopenPrompt(PREOPEN_INPUT).system],
    ['KR pre-open', () => buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system],
] as const;

const REVIEWERS = [
    [
        'US close',
        () => buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).system,
    ],
    [
        'KR close',
        () =>
            buildMarketWrapKrReviewPrompt(KR_WRAP_INPUT, GOOD_KR_NARRATIVE)
                .system,
    ],
    [
        'US pre-open',
        () =>
            buildMarketPreopenReviewPrompt(
                PREOPEN_INPUT,
                GOOD_PREOPEN_NARRATIVE
            ).system,
    ],
    [
        'KR pre-open',
        () =>
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system,
    ],
] as const;

describe('few figures, the standout move and article figures', () => {
    it.each(WRITERS)(
        '%s writer carries the focus and article-figure rules',
        (_name, build) => {
            const system = build();
            expect(system).toContain(WRITER_FOCUS);
            expect(system).toContain(WRITER_ARTICLE_FIGURES);
        }
    );

    it.each(REVIEWERS)(
        '%s reviewer reports restated tables and article-figure direction',
        (_name, build) => {
            expect(build()).toContain(REVIEW_FOCUS_FIGURES);
        }
    );

    it.each(REVIEWERS)(
        '%s reviewer looks every claim up and may take an entry back',
        (_name, build) => {
            expect(build()).toContain(REVIEW_ENTRIES);
        }
    );

    it.each(REVIEWERS)(
        '%s reviewer leaves the source ids to the code',
        (_name, build) => {
            expect(build()).not.toContain('sourceIds do not include');
        }
    );

    it('does not report the standout rows the writer is asked to name as a restated table', () => {
        expect(REVIEW_FOCUS_FIGURES).toContain(
            'Naming the rows that stood out with their figures'
        );
        expect(REVIEW_FOCUS_FIGURES).toContain('goes through 4 or more rows');
    });

    it('limits figures and expectation outcomes', () => {
        expect(WRITER_FOCUS).toContain(
            'The paragraphs print the figures, at most 3 in each'
        );
        expect(WRITER_FOCUS).toContain(
            'only the outcome with the highest printed probability'
        );
    });

    it.each(WRITERS)(
        '%s writer keeps figures out of the summary',
        (_name, build) => {
            const system = build();
            expect(system).toContain('in words, without figures');
            expect(system).toContain('leaves the outlet to the paragraph');
            expect(system).toContain(
                'It has no percentage, index level, price or amount'
            );
            expect(system).toContain(
                'each figure is written once in the whole article'
            );
        }
    );

    it('keeps an article figure in its article direction and never takes one from an earlier summary', () => {
        expect(WRITER_ARTICLE_FIGURES).toContain(
            "it keeps that article's direction"
        );
        expect(WRITER_ARTICLE_FIGURES).toContain(
            'Never take a price, a move or a level from them'
        );
    });

    it('no longer suggests explaining the won after an exchange-rate move', () => {
        expect(KR_DATA_NOTES).not.toContain('when it helps the reader');
        expect(KR_DATA_NOTES).toContain(
            'Write no sentence that only explains what the move means for the won'
        );
    });
});

describe('close input sections', () => {
    it('prints the released-results rule only when a release is there', () => {
        const withReleases = renderMarketWrapInput(WRAP_INPUT);
        expect(withReleases).toContain(
            '## Economic releases of the session\nRule: these releases came out during the session'
        );
        const without = renderMarketWrapInput({
            ...WRAP_INPUT,
            releasedEvents: [],
        });
        expect(without).toContain(
            '## Economic releases of the session\n- (none)'
        );
        expect(without).not.toContain('these releases came out');
    });

    it('marks the earlier summaries as written during the session and not a source for a figure', () => {
        expect(renderMarketWrapInput(KR_WRAP_INPUT)).toContain(
            '## Earlier summaries (written before or during the session; not sources for a cause or a figure)'
        );
    });
});

const FLOW: MarketWrapSectorFlow = {
    advancing: 8,
    declining: 3,
    unchanged: 0,
    groups: [
        {
            label: '성장',
            members: ['기술', '통신서비스', '경기소비재', '금융'],
            averageChangePct: '+1.12%',
        },
        {
            label: '방어',
            members: ['헬스케어', '필수소비재', '유틸리티', '부동산'],
            averageChangePct: '-0.40%',
        },
    ],
};

describe('sector flow', () => {
    it('prints breadth and group averages under the sector table with its rule, only when given', () => {
        const rendered = renderMarketWrapInput({
            ...WRAP_INPUT,
            sectorFlow: FLOW,
        });

        expect(rendered).toContain(
            '## Sector flow (computed from the sector table)\nRule: these lines count the sector table'
        );
        expect(rendered).toContain(
            '- Rising 8, falling 3, unchanged 0 of 11 sector rows'
        );
        expect(rendered).toContain(
            '- 성장 (기술, 통신서비스, 경기소비재, 금융): average +1.12%'
        );
        expect(rendered.indexOf('## Sector flow')).toBeGreaterThan(
            rendered.indexOf('## Sectors')
        );
        expect(renderMarketWrapInput(WRAP_INPUT)).not.toContain(
            '## Sector flow'
        );
        expect(
            renderMarketWrapInput({ ...KR_WRAP_INPUT, sectorFlow: FLOW })
        ).toContain('- Rising 8, falling 3');
    });

    it('keeps the group average out of the summary, which has no figures', () => {
        expect(
            renderMarketWrapInput({ ...WRAP_INPUT, sectorFlow: FLOW })
        ).toContain(
            'Copy a group average only when it is the point, never in the summary'
        );
    });

    it('rejects broken counts and blank groups as invalid input', () => {
        expect(
            validateMarketWrapInput({ ...WRAP_INPUT, sectorFlow: FLOW })
        ).toEqual([]);
        expect(
            validateMarketWrapInput({
                ...WRAP_INPUT,
                sectorFlow: {
                    ...FLOW,
                    advancing: 1.5,
                    groups: [{ label: ' ', members: [], averageChangePct: '' }],
                },
            }).map(problem => [problem.field, problem.kind])
        ).toEqual([
            ['sectorFlow', 'invalid_input'],
            ['sectorFlow.groups[0]', 'invalid_input'],
        ]);
    });
});

describe('Korean pre-open note', () => {
    it('leads overnight with the rows closest to Korean stocks, not a recap', () => {
        const { system } = buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT);
        expect(system).toContain(
            'lead with the rows closest to the Korean market'
        );
        expect(system).toContain('never as where KOSPI will open');
        expect(system).toContain('This is a note about today, not a recap');
    });
});
