import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenReviewPrompt } from '@/domain/marketWrap/marketPreopenReviewPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    REVIEW_NEWS_PARAGRAPH,
    WRITER_NEWS_PARAGRAPH,
} from '@/domain/marketWrap/marketWrapSharedRules';
import { normalizeMarketWrap } from '@/domain/marketWrap/normalizeMarketWrap';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import type {
    MarketWrapInput,
    MarketWrapNarrative,
    MarketWrapPreopenInput,
} from '@/domain/marketWrap/types';
import {
    GOOD_NARRATIVE,
    GOOD_KR_NARRATIVE,
    GOOD_KR_PREOPEN_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const WEEKEND_WINDOW = {
    sinceLabel: '12월 12일(금) 장 마감',
    spansBreak: true,
} as const;

const WRAP_WITH_WINDOW: MarketWrapInput = {
    ...WRAP_INPUT,
    newsWindow: WEEKEND_WINDOW,
    articles: WRAP_INPUT.articles.map((article, index) => ({
        ...article,
        publishedLabel:
            index === 0 ? '12월 13일(토) 09:10' : '12월 14일(일) 18:30',
    })),
};

const PREOPEN_WITH_WINDOW: MarketWrapPreopenInput = {
    ...PREOPEN_INPUT,
    newsWindow: { sinceLabel: '12월 11일 장 마감', spansBreak: false },
};

describe('news paragraph rules', () => {
    it('every writer and reviewer system prompt carries the news rules', () => {
        const writers = [
            buildMarketWrapPrompt(WRAP_INPUT).system,
            buildMarketWrapPrompt(KR_WRAP_INPUT).system,
            buildMarketPreopenPrompt(PREOPEN_INPUT).system,
            buildMarketPreopenPrompt(KR_PREOPEN_INPUT).system,
        ];
        const reviewers = [
            buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).system,
            buildMarketWrapReviewPrompt(KR_WRAP_INPUT, GOOD_KR_NARRATIVE)
                .system,
            buildMarketPreopenReviewPrompt(
                PREOPEN_INPUT,
                GOOD_PREOPEN_NARRATIVE
            ).system,
            buildMarketPreopenReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system,
        ];

        expect({
            writers: writers.map(
                system =>
                    system.includes(WRITER_NEWS_PARAGRAPH) &&
                    system.includes('  - news:')
            ),
            reviewers: reviewers.map(system =>
                system.includes(REVIEW_NEWS_PARAGRAPH)
            ),
        }).toEqual({
            writers: [true, true, true, true],
            reviewers: [true, true, true, true],
        });
    });

    it('does not report attributed items on different subjects as a list of headlines', () => {
        expect(REVIEW_NEWS_PARAGRAPH).toContain(
            'items on different subjects need no connective'
        );
    });

    it('keeps the news window in the data, not in the system prompt', () => {
        const prompt = buildMarketWrapPrompt(WRAP_WITH_WINDOW);

        expect({
            system: prompt.system.includes('12월 12일(금)'),
            dynamic: prompt.dynamic.includes('12월 12일(금) 장 마감'),
        }).toEqual({ system: false, dynamic: true });
    });
});

describe('news window and published labels in the data block', () => {
    it('prints the window, the weekend rule and each published label', () => {
        const rendered = renderMarketWrapInput(WRAP_WITH_WINDOW);

        expect({
            window: rendered.includes(
                '## News window\nThe articles cover the news since 12월 12일(금) 장 마감.\nThis window spans a weekend or a market holiday'
            ),
            published: rendered.includes(
                '[id: a1] outlet: 로이터, published: 12월 13일(토) 09:10'
            ),
            beforeArticles:
                rendered.indexOf('## News window') <
                rendered.indexOf('## Articles'),
        }).toEqual({ window: true, published: true, beforeArticles: true });
    });

    it('prints no weekend rule when the window spans no break', () => {
        const rendered = renderMarketWrapPreopenInput(PREOPEN_WITH_WINDOW);

        expect({
            window: rendered.includes(
                'The articles cover the news since 12월 11일 장 마감.'
            ),
            weekend: rendered.includes('spans a weekend'),
        }).toEqual({ window: true, weekend: false });
    });

    it('prints nothing new for an input without a window or labels', () => {
        expect(renderMarketWrapInput(WRAP_INPUT)).not.toContain('News window');
        expect(renderMarketWrapInput(WRAP_INPUT)).not.toContain('published:');
    });
});

describe('checkMarketWrapDraft on a news paragraph', () => {
    function withNews(sourceIds: readonly string[]): MarketWrapNarrative {
        return {
            ...GOOD_NARRATIVE,
            paragraphs: [
                ...GOOD_NARRATIVE.paragraphs.slice(0, 2),
                {
                    topic: 'news',
                    body: '블룸버그는 공급 우려가 줄며 유가가 내렸다고 보도했어요.',
                    sourceIds,
                },
                ...GOOD_NARRATIVE.paragraphs.slice(2),
            ],
        };
    }

    it('accepts a news paragraph that cites its article', () => {
        expect(checkMarketWrapDraft(withNews(['a2']), WRAP_INPUT).ok).toBe(
            true
        );
    });

    it('reports a news paragraph without a source id', () => {
        expect(
            checkMarketWrapDraft(withNews([]), WRAP_INPUT).issues.filter(
                issue =>
                    issue.where === 2 &&
                    issue.kind === 'unsourced_cause' &&
                    issue.reason.startsWith('A news paragraph')
            )
        ).toHaveLength(1);
    });
});

describe('normalizeMarketWrap keeps the news topic', () => {
    it('in a close reply and in a pre-open reply', () => {
        const paragraph = {
            topic: 'news',
            body: '소식이에요.',
            sourceIds: ['a1'],
        };

        expect({
            close: normalizeMarketWrap({
                summary: '요약이에요.',
                paragraphs: [paragraph],
            })?.paragraphs.map(p => p.topic),
            preopen: normalizeMarketWrap(
                { summary: '요약이에요.', paragraphs: [paragraph] },
                'preopen'
            )?.paragraphs.map(p => p.topic),
        }).toEqual({ close: ['news'], preopen: ['news'] });
    });
});
