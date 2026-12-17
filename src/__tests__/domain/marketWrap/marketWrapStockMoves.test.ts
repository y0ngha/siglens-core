import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapKrReviewPrompt } from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import type {
    MarketWrapNarrative,
    MarketWrapRow,
} from '@/domain/marketWrap/types';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import {
    GOOD_KR_NARRATIVE,
    GOOD_NARRATIVE,
    KR_WRAP_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const US_STOCKS: MarketWrapRow[] = [
    {
        label: '엔비디아',
        value: '182.40달러',
        changePct: '+3.85%',
        note: '기술',
    },
    { label: '애플', value: '251.30달러', changePct: '-0.42%', note: null },
];

const KR_STOCKS: MarketWrapRow[] = [
    { label: '삼성전자', value: '71,300원', changePct: '+2.15%', note: null },
];

const HEADING =
    '## Large-cap stocks (closing price and day change; not articles)';

describe('large-cap stock moves', () => {
    it('prints the block with its rule under the sector flow, only when given', () => {
        const rendered = renderMarketWrapInput({
            ...WRAP_INPUT,
            stockMoves: US_STOCKS,
        });

        expect(rendered).toContain(
            `${HEADING}\nRule: these are the closing prices and day changes`
        );
        expect(rendered).toContain('- 엔비디아: 182.40달러 (+3.85%) [기술]');
        expect(rendered).toContain('- 애플: 251.30달러 (-0.42%)');
        expect(rendered.indexOf(HEADING)).toBeGreaterThan(
            rendered.indexOf('## Sectors')
        );
        expect(rendered.indexOf(HEADING)).toBeLessThan(
            rendered.indexOf('## Other assets')
        );
        expect(renderMarketWrapInput(WRAP_INPUT)).not.toContain(HEADING);
        expect(renderMarketWrapInput({ ...WRAP_INPUT, stockMoves: [] })).toBe(
            renderMarketWrapInput(WRAP_INPUT)
        );
    });

    it.each([
        [
            'US close',
            () =>
                buildMarketWrapPrompt({ ...WRAP_INPUT, stockMoves: US_STOCKS }),
        ],
        [
            'US review',
            () =>
                buildMarketWrapReviewPrompt(
                    { ...WRAP_INPUT, stockMoves: US_STOCKS },
                    GOOD_NARRATIVE
                ),
        ],
        [
            'KR close',
            () =>
                buildMarketWrapKrPrompt({
                    ...KR_WRAP_INPUT,
                    stockMoves: KR_STOCKS,
                }),
        ],
        [
            'KR review',
            () =>
                buildMarketWrapKrReviewPrompt(
                    { ...KR_WRAP_INPUT, stockMoves: KR_STOCKS },
                    GOOD_KR_NARRATIVE
                ),
        ],
    ])('%s prints the block and its reviewer rule', (_name, build) => {
        const { dynamic } = build();
        expect(dynamic).toContain(HEADING);
        expect(dynamic).toContain('In the sectors_stocks paragraph');
        expect(dynamic).toContain(
            "a reason for a stock's move that no article states as unsourced_cause"
        );
    });

    it('leaves every system prompt unchanged', () => {
        expect(
            buildMarketWrapPrompt({ ...WRAP_INPUT, stockMoves: US_STOCKS })
                .system
        ).toBe(buildMarketWrapPrompt(WRAP_INPUT).system);
        expect(
            buildMarketWrapKrPrompt({ ...KR_WRAP_INPUT, stockMoves: KR_STOCKS })
                .system
        ).toBe(buildMarketWrapKrPrompt(KR_WRAP_INPUT).system);
    });

    it('grounds the printed price and change and rejects other numbers', () => {
        const input = { ...WRAP_INPUT, stockMoves: US_STOCKS };
        const withBody = (body: string): MarketWrapNarrative => ({
            ...GOOD_NARRATIVE,
            paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
                i === 1 ? { ...p, body } : p
            ),
        });

        expect(
            checkMarketWrapDraft(
                withBody('엔비디아는 3.85% 올라 182.40달러에 마감했어요.'),
                input
            ).issues
        ).toEqual([]);
        expect(
            checkMarketWrapDraft(withBody('애플은 0.42% 내렸어요.'), input)
                .issues
        ).toEqual([]);
        expect(
            checkMarketWrapDraft(
                withBody('엔비디아는 4.75% 올랐어요.'),
                input
            ).issues.map(issue => issue.kind)
        ).toEqual(['number']);
    });

    it('accepts the rows and rejects a blank name or price as invalid input', () => {
        expect(
            validateMarketWrapInput({ ...WRAP_INPUT, stockMoves: US_STOCKS })
        ).toEqual([]);
        expect(
            validateMarketWrapInput({ ...KR_WRAP_INPUT, stockMoves: KR_STOCKS })
        ).toEqual([]);
        expect(
            validateMarketWrapInput({
                ...WRAP_INPUT,
                stockMoves: [
                    { label: ' ', value: '1달러', changePct: null, note: null },
                    { label: '애플', value: '', changePct: null, note: null },
                ],
            }).map(problem => [problem.field, problem.kind])
        ).toEqual([
            ['stockMoves[0]', 'invalid_input'],
            ['stockMoves[1]', 'invalid_input'],
        ]);
    });
});
