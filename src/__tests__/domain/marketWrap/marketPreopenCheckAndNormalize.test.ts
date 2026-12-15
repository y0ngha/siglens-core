import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { normalizeMarketWrap } from '@/domain/marketWrap/normalizeMarketWrap';
import type {
    MarketWrapAnyNarrative,
    MarketWrapAnyParagraph,
} from '@/domain/marketWrap/types';
import {
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    PREOPEN_INPUT,
    PREOPEN_INPUT_WITH_EXPECTATIONS,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

function withParagraph(
    index: number,
    patch: Partial<MarketWrapAnyParagraph>
): MarketWrapAnyNarrative {
    return {
        ...GOOD_PREOPEN_NARRATIVE,
        paragraphs: GOOD_PREOPEN_NARRATIVE.paragraphs.map((p, i) =>
            i === index ? { ...p, ...patch } : p
        ),
    };
}

function kindsOf(body: string): string[] {
    return checkMarketWrapDraft(
        withParagraph(0, { body }),
        PREOPEN_INPUT
    ).issues.map(issue => issue.kind);
}

describe('checkMarketWrapDraft for a pre-open input', () => {
    it('passes a draft whose numbers, sources and tone are fine', () => {
        expect(
            checkMarketWrapDraft(GOOD_PREOPEN_NARRATIVE, PREOPEN_INPUT)
        ).toEqual({ ok: true, issues: [] });
    });

    it('accepts two paragraphs, the pre-open minimum', () => {
        const narrative: MarketWrapAnyNarrative = {
            ...GOOD_PREOPEN_NARRATIVE,
            paragraphs: [
                GOOD_PREOPEN_NARRATIVE.paragraphs[0],
                GOOD_PREOPEN_NARRATIVE.paragraphs[2],
            ],
        };
        expect(checkMarketWrapDraft(narrative, PREOPEN_INPUT).ok).toBe(true);
    });

    it('rejects a single paragraph', () => {
        const narrative: MarketWrapAnyNarrative = {
            ...GOOD_PREOPEN_NARRATIVE,
            paragraphs: [GOOD_PREOPEN_NARRATIVE.paragraphs[0]],
        };
        expect(checkMarketWrapDraft(narrative, PREOPEN_INPUT).issues).toEqual([
            expect.objectContaining({
                kind: 'other',
                reason: expect.stringContaining('at least 2'),
            }),
        ]);
    });

    it('rejects a close topic in a pre-open article', () => {
        const result = checkMarketWrapDraft(
            withParagraph(1, { topic: 'sectors_stocks' }),
            PREOPEN_INPUT
        );
        expect(result.ok).toBe(false);
        expect(result.issues).toEqual([
            expect.objectContaining({
                where: 1,
                kind: 'other',
                excerpt: 'sectors_stocks',
                reason: expect.stringContaining(
                    'overnight_futures, news, premarket, today_schedule, expectations'
                ),
            }),
        ]);
    });

    it('rejects a pre-open topic in a close article', () => {
        const narrative: MarketWrapAnyNarrative = {
            ...GOOD_NARRATIVE,
            paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
                i === 2 ? { ...p, topic: 'today_schedule' } : p
            ),
        };
        expect(checkMarketWrapDraft(narrative, WRAP_INPUT).issues).toEqual([
            expect.objectContaining({
                where: 2,
                kind: 'other',
                excerpt: 'today_schedule',
            }),
        ]);
    });

    it('reports a repeated topic as soft writing', () => {
        const result = checkMarketWrapDraft(
            withParagraph(2, { topic: 'premarket' }),
            PREOPEN_INPUT
        );
        expect(result.issues.map(issue => issue.kind)).toEqual(['writing']);
    });

    it('reports a number the input does not print', () => {
        const result = checkMarketWrapDraft(
            withParagraph(0, {
                body: 'S&P 500 선물은 전날 종가보다 0.27% 높게 거래되고 있어요.',
            }),
            PREOPEN_INPUT
        );
        expect(result.issues).toEqual([
            expect.objectContaining({
                where: 0,
                kind: 'number',
                excerpt: '0.27%',
            }),
        ]);
    });

    it('does not ground a number on the recap link', () => {
        const result = checkMarketWrapDraft(
            withParagraph(0, {
                body: 'S&P 500 선물은 전날 종가보다 2026% 높게 거래되고 있어요.',
            }),
            PREOPEN_INPUT
        );
        expect(result.issues.map(issue => issue.kind)).toContain('number');
    });

    it('reports an attribution without a source id and an unknown id', () => {
        expect(
            checkMarketWrapDraft(
                withParagraph(1, { sourceIds: [] }),
                PREOPEN_INPUT
            ).issues
        ).toEqual([
            expect.objectContaining({ where: 1, kind: 'unsourced_cause' }),
        ]);
        expect(
            checkMarketWrapDraft(
                withParagraph(1, { sourceIds: ['a1', 'zz'] }),
                PREOPEN_INPUT
            ).issues
        ).toEqual([
            expect.objectContaining({ kind: 'unsourced_cause', excerpt: 'zz' }),
        ]);
    });

    it('knows no article when the input has none', () => {
        const { articles: _articles, ...withoutArticles } = PREOPEN_INPUT;
        expect(
            checkMarketWrapDraft(GOOD_PREOPEN_NARRATIVE, withoutArticles).issues
        ).toEqual([
            expect.objectContaining({
                where: 1,
                kind: 'unsourced_cause',
                excerpt: 'a1',
            }),
        ]);
    });

    it('reports predictions, 합니다체 and quotation marks like the close check', () => {
        expect(kindsOf('선물이 올라서 오늘은 오를 거예요.')).toContain(
            'advice_or_prediction'
        );
        expect(kindsOf('선물은 높게 거래됩니다.')).toContain('tone');
        expect(kindsOf('선물은 "높게" 거래되고 있어요.')).toContain('other');
    });

    it('grounds the probabilities of the expectations section', () => {
        const narrative: MarketWrapAnyNarrative = {
            ...GOOD_PREOPEN_NARRATIVE,
            paragraphs: [
                ...GOOD_PREOPEN_NARRATIVE.paragraphs,
                {
                    topic: 'expectations',
                    body: '1월 FOMC 기준금리는 선물 가격에 동결 25%, 25bp 인상 75%로 반영돼 있어요.',
                    sourceIds: [],
                },
            ],
        };
        expect(
            checkMarketWrapDraft(narrative, PREOPEN_INPUT_WITH_EXPECTATIONS)
                .issues
        ).toEqual([]);
    });
});

describe('normalizeMarketWrap for a pre-open reply', () => {
    it('reads a well-formed pre-open reply', () => {
        expect(normalizeMarketWrap(GOOD_PREOPEN_NARRATIVE, 'preopen')).toEqual(
            GOOD_PREOPEN_NARRATIVE
        );
    });

    it('drops a close topic and keeps the pre-open paragraphs', () => {
        const result = normalizeMarketWrap(
            {
                ...GOOD_PREOPEN_NARRATIVE,
                paragraphs: [
                    {
                        topic: 'drivers',
                        body: '무엇이 움직였어요.',
                        sourceIds: [],
                    },
                    ...GOOD_PREOPEN_NARRATIVE.paragraphs,
                ],
            },
            'preopen'
        );
        expect(result?.paragraphs.map(p => p.topic)).toEqual([
            'overnight_futures',
            'premarket',
            'today_schedule',
        ]);
    });

    it('returns null when no paragraph has a pre-open topic', () => {
        expect(normalizeMarketWrap(GOOD_NARRATIVE, 'preopen')).toBeNull();
    });

    it('drops pre-open topics from a close reply, so none is left', () => {
        expect(normalizeMarketWrap(GOOD_PREOPEN_NARRATIVE)).toBeNull();
    });

    it('keeps at most 5 paragraphs', () => {
        const paragraphs = Array.from({ length: 7 }, (_, i) => ({
            topic: i % 2 === 0 ? 'premarket' : 'today_schedule',
            body: `본문 ${i}이에요.`,
            sourceIds: [],
        }));
        const result = normalizeMarketWrap(
            { summary: '요약이에요.', paragraphs },
            'preopen'
        );
        expect(result?.paragraphs).toHaveLength(5);
    });

    it('still keeps up to 6 paragraphs for a close reply', () => {
        const paragraphs = Array.from({ length: 8 }, (_, i) => ({
            topic: 'drivers',
            body: `본문 ${i}이에요.`,
            sourceIds: [],
        }));
        const result = normalizeMarketWrap({
            summary: '요약이에요.',
            paragraphs,
        });
        expect(result?.paragraphs).toHaveLength(6);
    });
});
