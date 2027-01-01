import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

// The prompt builder, the cache-key builder, `runFundamentalAnalysis` and `runOverallAnalysis`
// are the real thing: this file proves that the fundamental axis of an overall run and a
// standalone fundamental call build the same prompt and the same key from the same inputs.
vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');
vi.mock('@/application/market/barsApi');
vi.mock('@/application/news/runNewsAnalysis');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runFundamentalAnalysis } from '@/application/fundamental/runFundamentalAnalysis';
import type { SubmitFundamentalAnalysisOptions } from '@/application/fundamental/types';
import { fetchBarsWithIndicators } from '@/application/market/barsApi';
import { runNewsAnalysis } from '@/application/news/runNewsAnalysis';
import { runOverallAnalysis } from '@/application/overall/runOverallAnalysis';
import type { RunOverallAnalysisOptions } from '@/application/overall/types';
import {
    FUNDAMENTAL_RESPONSE_SCHEMA,
    OVERALL_RESPONSE_SCHEMA,
} from '@/domain/analysis/responseSchemas';
import {
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
} from '@/domain/indicators/constants';
import type { FundamentalDataProvider } from '@/domain/ports/fundamentalDataProvider';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import type {
    AnalysisResponse,
    FundamentalAnalysisResponse,
    NewsAnalysisResponse,
    OverallAnalysisResponse,
} from '@/domain/types';
import { buildFundamentalCacheKey } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';
import { skillCatalogKeyPart } from '@/infrastructure/skills/sampling';
import { createInMemoryCache, makeEnrichedNewsItem } from './fixtures';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockFetchBars = fetchBarsWithIndicators as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;
const mockRunNewsAnalysis = runNewsAnalysis as Mock;

const SYMBOL = 'TEST';
const MODEL_ID = 'deepseek-v4.1-flash';
const NOW = new Date('2026-10-05T15:00:00.000Z');

const PRICE = 200;
/** Consensus target 250 against a price of 200. */
const UPSIDE_LINE = '- Price Target Upside: +25.0% ';
const NO_UPSIDE_LINE = '- Price Target Upside: N/A ';

const FUNDAMENTAL_KEY = buildFundamentalCacheKey(
    SYMBOL,
    MODEL_ID,
    skillCatalogKeyPart('free', [])
);

const technicalRaw: AnalysisResponse = {
    summary: '기술적 강세 추세.',
    trend: 'bullish',
    riskLevel: 'medium',
    keyLevels: { support: [], resistance: [] },
    priceTargets: { bullish: null, bearish: null },
    patternSummaries: [],
    strategyResults: [],
    candlePatterns: [],
    trendlines: [],
    indicatorResults: [],
};

const fundamentalRaw: FundamentalAnalysisResponse = {
    overallConclusionKo: '펀더멘털 결론.',
    categoryAssessments: [],
    riskFactorsKo: [],
    overallSentiment: 'neutral',
};

const overallRaw: OverallAnalysisResponse = {
    headlineKo: '종합 분석 헤드라인.',
    technicalBulletsKo: [],
    fundamentalBulletsKo: [],
    newsBulletsKo: [],
    optionsBulletsKo: [],
    financialsBulletsKo: [],
    integratedConclusionKo: '통합 결론.',
    scenarios: [],
    riskFactorsKo: [],
};

const newsResult: NewsAnalysisResponse = {
    currentDriverKo: '뉴스 드라이버 요약.',
    keyEventsKo: [],
    upcomingEventsKo: [],
    overallSentiment: 'bullish',
};

const dataProvider: FundamentalDataProvider = {
    getProfile: async () => ({
        symbol: SYMBOL,
        companyName: 'Test Corp.',
        sector: 'Technology',
        industry: 'Software',
        marketCap: 1_000_000_000,
        ceo: null,
        website: null,
        description: null,
    }),
    getKeyMetricsTtm: async () => null,
    getRatiosTtm: async () => null,
    getCashFlowStatement: async () => null,
    getIncomeStatementGrowth: async () => null,
    getFinancialScores: async () => null,
    getStockPeers: async () => [],
    getAnalystEstimates: async () => null,
    getGradesConsensus: async () => null,
    getPriceTargetConsensus: async () => ({
        targetHigh: 300,
        targetLow: 180,
        targetMedian: 240,
        targetConsensus: 250,
    }),
    getPriceTargetSummary: async () => null,
    getSectorPerformanceSnapshot: async () => [],
    getHistoricalSectorPerformance: async () => [],
    getEarningsReport: async () => null,
};

const marketDataProvider = {} as MarketDataProvider;

type Cache = ReturnType<typeof createInMemoryCache>;
type PriceInput = Pick<SubmitFundamentalAnalysisOptions, 'currentPrice'>;

function runStandalone(cache: Cache, price: PriceInput = {}) {
    return runFundamentalAnalysis({
        symbol: SYMBOL,
        modelId: MODEL_ID,
        dataProvider,
        cache,
        ...price,
    });
}

function runOverall(
    cache: Cache,
    fundamental?: PriceInput,
    overrides: Partial<RunOverallAnalysisOptions> = {}
) {
    return runOverallAnalysis({
        symbol: SYMBOL,
        companyName: 'Test Corp.',
        timeframe: '1Day',
        modelId: MODEL_ID,
        cache,
        technical: {},
        fundamental,
        newsItems: [makeEnrichedNewsItem('news-001')],
        upcomingCalendar: [],
        fundamentalProvider: dataProvider,
        marketDataProvider,
        ...overrides,
    });
}

/** What the model received for the fundamental analyses, in call order. */
function fundamentalCalls(): { system: string; prompt: string }[] {
    return mockCallAnalysisAi.mock.calls
        .map(
            call =>
                call[0] as {
                    system: string;
                    prompt: string;
                    responseSchema: unknown;
                }
        )
        .filter(args => args.responseSchema === FUNDAMENTAL_RESPONSE_SCHEMA)
        .map(({ system, prompt }) => ({ system, prompt }));
}

describe('the fundamental axis of an overall run matches the standalone fundamental call', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: false,
        });
        mockFetchBars.mockResolvedValue({
            bars: [
                {
                    time: 1_791_172_800,
                    open: 100,
                    high: 105,
                    low: 99,
                    close: 103,
                    volume: 1_000_000,
                },
            ],
            indicators: { ...EMPTY_INDICATOR_RESULT, smc: EMPTY_SMC_RESULT },
        });
        mockRunNewsAnalysis.mockResolvedValue({
            status: 'done',
            result: newsResult,
        });
        mockCallAnalysisAi.mockImplementation(
            async (args: { responseSchema: unknown }) => {
                if (args.responseSchema === OVERALL_RESPONSE_SCHEMA) {
                    return JSON.stringify(overallRaw);
                }
                return JSON.stringify(
                    args.responseSchema === FUNDAMENTAL_RESPONSE_SCHEMA
                        ? fundamentalRaw
                        : technicalRaw
                );
            }
        );
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each<{ name: string; price: PriceInput; line: string }>([
        {
            name: 'a number',
            price: { currentPrice: PRICE },
            line: UPSIDE_LINE,
        },
        {
            name: 'a lazy getter',
            price: { currentPrice: async () => PRICE },
            line: UPSIDE_LINE,
        },
        { name: 'no price', price: {}, line: NO_UPSIDE_LINE },
        {
            name: 'null',
            price: { currentPrice: null },
            line: NO_UPSIDE_LINE,
        },
        {
            name: 'a getter that resolves null',
            price: { currentPrice: async () => null },
            line: NO_UPSIDE_LINE,
        },
        { name: 'zero', price: { currentPrice: 0 }, line: NO_UPSIDE_LINE },
        {
            name: 'a negative number',
            price: { currentPrice: -PRICE },
            line: NO_UPSIDE_LINE,
        },
        { name: 'NaN', price: { currentPrice: NaN }, line: NO_UPSIDE_LINE },
    ])(
        'sends the system and user prompt of the standalone call for $name',
        async ({ price, line }) => {
            await runStandalone(createInMemoryCache(), price);
            const overall = await runOverall(createInMemoryCache(), price);

            expect(overall.status).toBe('done');
            const [standaloneCall, overallCall, ...rest] = fundamentalCalls();
            expect(rest).toEqual([]);
            expect(overallCall?.prompt).toContain(line);
            expect(overallCall).toEqual(standaloneCall);
        }
    );

    it('sends the prompt of a standalone call without a price when the fundamental options are omitted', async () => {
        await runStandalone(createInMemoryCache());
        await runOverall(createInMemoryCache());

        const [standaloneCall, overallCall] = fundamentalCalls();
        expect(overallCall?.prompt).toContain(NO_UPSIDE_LINE);
        expect(overallCall).toEqual(standaloneCall);
    });

    it('writes the same keys with and without a price, the standalone fundamental key among them', async () => {
        const without = createInMemoryCache();
        const withPrice = createInMemoryCache();
        const standalone = createInMemoryCache();
        await runOverall(without);
        await runOverall(withPrice, { currentPrice: PRICE });
        await runStandalone(standalone, { currentPrice: PRICE });

        expect([...standalone.store.keys()]).toEqual([FUNDAMENTAL_KEY]);
        expect([...without.store.keys()]).toContain(FUNDAMENTAL_KEY);
        expect([...withPrice.store.keys()].toSorted()).toEqual(
            [...without.store.keys()].toSorted()
        );
    });

    it('calls the lazy getter once when the fundamental axis generates', async () => {
        const currentPrice = vi.fn(async () => PRICE);
        await runOverall(createInMemoryCache(), { currentPrice });

        expect(currentPrice).toHaveBeenCalledTimes(1);
    });

    it('does not call the lazy getter when the standalone analysis is cached', async () => {
        const cache = createInMemoryCache();
        await runStandalone(cache, { currentPrice: PRICE });
        const currentPrice = vi.fn(async () => PRICE);
        const overall = await runOverall(cache, { currentPrice });

        expect(overall.status).toBe('done');
        expect(fundamentalCalls()).toHaveLength(1);
        expect(currentPrice).not.toHaveBeenCalled();
    });

    it.each<{ name: string; overrides: Partial<RunOverallAnalysisOptions> }>([
        { name: 'skipFundamental', overrides: { skipFundamental: true } },
        { name: 'a crypto asset', overrides: { assetClass: 'crypto' } },
    ])(
        'does not read the price when the axis is skipped by $name',
        async ({ overrides }) => {
            const getter = vi.fn(async () => PRICE);
            const readPrice = vi.fn(() => getter);
            const fundamental: PriceInput = {
                get currentPrice() {
                    return readPrice();
                },
            };
            const overall = await runOverall(
                createInMemoryCache(),
                fundamental,
                overrides
            );

            expect(overall.status).toBe('done');
            expect(fundamentalCalls()).toEqual([]);
            expect(readPrice).not.toHaveBeenCalled();
            expect(getter).not.toHaveBeenCalled();
        }
    );
});
