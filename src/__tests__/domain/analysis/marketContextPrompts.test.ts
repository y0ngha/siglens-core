import { describe, expect, it } from 'vitest';
import {
    buildAnalysisPrompt,
    EXTENDED_HOURS_CONTEXT,
} from '@/domain/analysis/prompt';
import { buildNewsAnalysisPrompt } from '@/domain/analysis/newsPrompt';
import { buildOverallAnalysisPrompt } from '@/domain/analysis/overallPrompt';
import {
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
} from '@/domain/indicators/constants';
import type { AnalysisResponse, EnrichedNewsItem } from '@/domain/types';

const BLOCK = '## Market Context (test)\n- an event line';

const technical: AnalysisResponse = {
    summary: '요약',
    trend: 'neutral',
    indicatorResults: [],
    riskLevel: 'medium',
    keyLevels: { support: [], resistance: [] },
    priceTargets: {
        bullish: { targets: [], condition: '' },
        bearish: { targets: [], condition: '' },
    },
    patternSummaries: [],
    strategyResults: [],
    candlePatterns: [],
    trendlines: [],
};

const newsItem: EnrichedNewsItem = {
    id: 'n1',
    symbol: 'AAPL',
    source: 'Reuters',
    url: 'https://example.com/n1',
    publishedAt: '2026-12-10T12:00:00Z',
    titleEn: 'Fed holds rates',
    bodyEn: 'The Fed held rates.',
    card: {
        titleKo: '연준 동결',
        bodyKo: '연준이 금리를 동결했습니다.',
        summaryKo: '동결',
        sentiment: 'neutral',
        category: 'macro',
        priceImpact: 'medium',
    },
};

const chart = (marketContextBlock?: string, includesExtendedHours?: boolean) =>
    buildAnalysisPrompt({
        symbol: 'AAPL',
        companyName: 'Apple Inc.',
        bars: [],
        indicators: { ...EMPTY_INDICATOR_RESULT, smc: EMPTY_SMC_RESULT },
        skills: [],
        timeframe: '1Day',
        marketContextBlock,
        includesExtendedHours,
    });

const overall = (marketContextBlock?: string) =>
    buildOverallAnalysisPrompt(
        'AAPL',
        'Apple Inc.',
        technical,
        null,
        null,
        '1Day',
        undefined,
        null,
        false,
        undefined,
        'equity',
        'ko',
        undefined,
        undefined,
        'USD',
        undefined,
        'share',
        marketContextBlock
    );

const news = (marketContextBlock?: string) =>
    buildNewsAnalysisPrompt(
        'AAPL',
        'Apple Inc.',
        [newsItem],
        [],
        [],
        'equity',
        'ko',
        'USD',
        new Date('2026-12-11T00:00:00Z'),
        [],
        'company',
        null,
        marketContextBlock
    );

describe.each([
    ['chart', chart, 'Analysis Request'],
    ['overall', overall, '## Output Schema'],
    ['news', news, '## Output Schema'],
] as const)('%s prompt market-context block', (_name, build, tailMarker) => {
    it('is byte-identical without a block, with undefined and with an empty one', () => {
        const base = build();
        expect(build(undefined)).toEqual(base);
        expect(build('')).toEqual(base);
        expect(base.dynamic).not.toContain(BLOCK);
    });

    it('prints the block once in `dynamic`, never in `stable`, before the output rules', () => {
        const base = build();
        const withBlock = build(BLOCK);
        expect(withBlock.stable).toBe(base.stable);
        expect(withBlock.dynamic.split(BLOCK)).toHaveLength(2);
        const blockAt = withBlock.dynamic.indexOf(BLOCK);
        expect(blockAt).toBeGreaterThan(0);
        expect(withBlock.dynamic.indexOf(tailMarker, blockAt)).toBeGreaterThan(
            blockAt
        );
        expect(withBlock.dynamic.replace(`${BLOCK}\n\n`, '')).toBe(
            base.dynamic
        );
    });
});

describe('extended-hours bars', () => {
    it('adds one line under the timeframe, and leaves every other byte as it was', () => {
        const regular = chart();
        const extended = chart(undefined, true);

        expect(extended.dynamic).toMatch(
            /Timeframe interpretation: .*\nSession coverage: these bars include extended hours\./
        );
        expect(
            extended.dynamic.replace(`\n${EXTENDED_HOURS_CONTEXT}`, '')
        ).toBe(regular.dynamic);
        expect(extended.stable).toBe(regular.stable);
        expect(regular.dynamic).not.toContain('Session coverage');
        expect(chart(undefined, false).dynamic).toBe(regular.dynamic);
    });
});
