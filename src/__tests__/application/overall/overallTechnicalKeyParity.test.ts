import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

// The prompt builder, the cache-key builders, `runAnalysis` and `runOverallAnalysis` are the
// real thing: this file proves that the technical axis of an overall run and a standalone
// technical call build the same prompt and the same keys from the same inputs.
vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');
vi.mock('@/application/market/barsApi');
vi.mock('@/application/news/runNewsAnalysis');
vi.mock('@/application/fundamental/runFundamentalAnalysis');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runFundamentalAnalysis } from '@/application/fundamental/runFundamentalAnalysis';
import { fetchBarsWithIndicators } from '@/application/market/barsApi';
import { runAnalysis } from '@/application/market/runAnalysis';
import type { SubmitAnalysisOptions } from '@/application/market/types';
import { runNewsAnalysis } from '@/application/news/runNewsAnalysis';
import { runOverallAnalysis } from '@/application/overall/runOverallAnalysis';
import type { RunOverallAnalysisOptions } from '@/application/overall/types';
import { EXTENDED_HOURS_CONTEXT } from '@/domain/analysis/prompt';
import { equityListingContext } from '@/domain/analysis/promptFormat';
import {
    OVERALL_RESPONSE_SCHEMA,
    TECHNICAL_RESPONSE_SCHEMA,
} from '@/domain/analysis/responseSchemas';
import {
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
} from '@/domain/indicators/constants';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import type {
    AnalysisResponse,
    AssetClass,
    FundamentalAnalysisResponse,
    MarketBenchmark,
    NewsAnalysisResponse,
    OverallAnalysisResponse,
} from '@/domain/types';
import { PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';
import {
    skillCatalogKeyPart,
    tierCapKeyPart,
} from '@/infrastructure/skills/sampling';
import {
    createInMemoryCache,
    makeEnrichedNewsItem,
    minimalProvider,
} from './fixtures';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockFetchBars = fetchBarsWithIndicators as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;
const mockRunNewsAnalysis = runNewsAnalysis as Mock;
const mockRunFundamentalAnalysis = runFundamentalAnalysis as Mock;

const SYMBOL = 'TEST';
const COMPANY = 'Test Corp.';
const MODEL_ID = 'deepseek-v4.1-flash';
const NOW = new Date('2026-10-05T15:00:00.000Z');

const BENCHMARK: MarketBenchmark = { symbol: 'BENCH', label: 'Bench Index' };

const CRYPTO_CONTEXT: AnalysisMarketContext = {
    crypto: { dvol: 52, fundingRatePct: 0.01 },
};

/** The framing line of a crypto technical prompt; the equity one is `equityListingContext()`. */
const CRYPTO_FRAMING =
    'This is a cryptocurrency trading 24/7 with no market open/close.';

const EXACT_KEY_BASE = `analysis:${SYMBOL}:1Day:${MODEL_ID}:${PROMPT_TEMPLATE_VERSION}:${skillCatalogKeyPart('free', [])}`;
const PEEK_KEY_BASE = `analysis:peek:${SYMBOL}:1Day:${MODEL_ID}:${PROMPT_TEMPLATE_VERSION}:${tierCapKeyPart('free')}`;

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

const fundamentalResult: FundamentalAnalysisResponse = {
    overallConclusionKo: '펀더멘털 결론.',
    categoryAssessments: [],
    riskFactorsKo: [],
    overallSentiment: 'neutral',
};

const marketDataProvider = {} as MarketDataProvider;

type Cache = ReturnType<typeof createInMemoryCache>;

/** The inputs a consumer gives both calls. */
interface SharedInputs {
    readonly assetClass?: AssetClass;
    readonly technical?: Pick<
        SubmitAnalysisOptions & RunOverallAnalysisOptions['technical'],
        'benchmark' | 'includesExtendedHours' | 'marketContext'
    >;
}

function runStandalone(
    cache: Cache,
    { assetClass, technical }: SharedInputs = {}
) {
    return runAnalysis(SYMBOL, COMPANY, '1Day', false, undefined, {
        marketDataProvider,
        modelId: MODEL_ID,
        cache,
        assetClass,
        ...technical,
    });
}

function runOverall(
    cache: Cache,
    { assetClass, technical }: SharedInputs = {}
) {
    return runOverallAnalysis({
        symbol: SYMBOL,
        companyName: COMPANY,
        timeframe: '1Day',
        modelId: MODEL_ID,
        cache,
        assetClass,
        technical: { ...technical },
        newsItems: [makeEnrichedNewsItem('news-001')],
        upcomingCalendar: [],
        fundamentalProvider: minimalProvider,
        marketDataProvider,
    });
}

/** User prompts the model received for one response schema, in call order. */
function promptsFor(schema: unknown): string[] {
    return mockCallAnalysisAi.mock.calls
        .map(call => call[0] as { prompt: string; responseSchema: unknown })
        .filter(args => args.responseSchema === schema)
        .map(args => args.prompt);
}

/** The technical keys (exact and peek) a run wrote. */
function technicalKeys(cache: Cache): string[] {
    return [...cache.store.keys()]
        .filter(
            key =>
                key.startsWith(`analysis:${SYMBOL}:`) ||
                key.startsWith(`analysis:peek:${SYMBOL}:`)
        )
        .toSorted();
}

describe('the technical axis of an overall run matches the standalone technical call', () => {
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
        mockRunFundamentalAnalysis.mockResolvedValue({
            status: 'done',
            result: fundamentalResult,
        });
        // Each technical generation is numbered, so a test can tell which one was used.
        let technicalGenerations = 0;
        mockCallAnalysisAi.mockImplementation(
            async (args: { responseSchema: unknown }) => {
                if (args.responseSchema === OVERALL_RESPONSE_SCHEMA) {
                    return JSON.stringify(overallRaw);
                }
                technicalGenerations += 1;
                return JSON.stringify({
                    ...technicalRaw,
                    summary: `기술적 분석 생성물 ${technicalGenerations}.`,
                });
            }
        );
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('reuses the standalone analysis written with the same benchmark', async () => {
        const cache = createInMemoryCache();
        const standalone = await runStandalone(cache, {
            technical: { benchmark: BENCHMARK },
        });
        const overall = await runOverall(cache, {
            technical: { benchmark: BENCHMARK },
        });

        expect(standalone.status).toBe('done');
        expect(overall.status).toBe('done');
        expect(promptsFor(TECHNICAL_RESPONSE_SCHEMA)).toHaveLength(1);
        const overallPrompts = promptsFor(OVERALL_RESPONSE_SCHEMA);
        expect(overallPrompts).toHaveLength(1);
        expect(overallPrompts[0]).toContain('기술적 분석 생성물 1.');
    });

    it('generates a second technical analysis when the overall call omits the benchmark', async () => {
        const cache = createInMemoryCache();
        await runStandalone(cache, { technical: { benchmark: BENCHMARK } });
        const overall = await runOverall(cache);

        expect(overall.status).toBe('done');
        expect(promptsFor(TECHNICAL_RESPONSE_SCHEMA)).toHaveLength(2);
        expect(promptsFor(OVERALL_RESPONSE_SCHEMA)[0]).toContain(
            '기술적 분석 생성물 2.'
        );
    });

    it('reads the benchmark bars for the technical axis', async () => {
        await runOverall(createInMemoryCache(), {
            technical: { benchmark: BENCHMARK },
        });

        expect(
            mockFetchBars.mock.calls.filter(
                call => call[1] === BENCHMARK.symbol
            )
        ).toHaveLength(1);
    });

    it.each<{ name: string; inputs: SharedInputs; suffix: string }>([
        {
            name: 'without any of the options (the key shape callers read before them)',
            inputs: {},
            suffix: '',
        },
        {
            name: 'with a benchmark',
            inputs: { technical: { benchmark: BENCHMARK } },
            suffix: ':bm=BENCH',
        },
        {
            name: 'with extended-hours bars',
            inputs: { technical: { includesExtendedHours: true } },
            suffix: ':ext=1',
        },
        {
            name: 'for a crypto asset',
            inputs: { assetClass: 'crypto' },
            suffix: '',
        },
    ])(
        'writes the exact and peek keys of the standalone call $name',
        async ({ inputs, suffix }) => {
            const standaloneCache = createInMemoryCache();
            const overallCache = createInMemoryCache();
            await runStandalone(standaloneCache, inputs);
            await runOverall(overallCache, inputs);

            const expected = [
                `${EXACT_KEY_BASE}${suffix}`,
                `${PEEK_KEY_BASE}${suffix}`,
            ].toSorted();
            expect(technicalKeys(standaloneCache)).toEqual(expected);
            expect(technicalKeys(overallCache)).toEqual(expected);
        }
    );

    it('writes the standalone keys for a crypto asset whose market context prints crypto readings', async () => {
        const inputs: SharedInputs = {
            assetClass: 'crypto',
            technical: { marketContext: CRYPTO_CONTEXT },
        };
        const standaloneCache = createInMemoryCache();
        const overallCache = createInMemoryCache();
        await runStandalone(standaloneCache, inputs);
        await runOverall(overallCache, inputs);

        const keys = technicalKeys(overallCache);
        expect(keys).toHaveLength(2);
        expect(keys.every(key => key.includes(':mctx='))).toBe(true);
        expect(keys).toEqual(technicalKeys(standaloneCache));
    });

    it.each<{ name: string; inputs: SharedInputs; line: string }>([
        {
            name: 'crypto-framed for a crypto asset',
            inputs: { assetClass: 'crypto' },
            line: CRYPTO_FRAMING,
        },
        {
            name: 'equity-framed without an asset class',
            inputs: {},
            line: equityListingContext(),
        },
        {
            name: 'marked as extended-hours when the bars are',
            inputs: { technical: { includesExtendedHours: true } },
            line: EXTENDED_HOURS_CONTEXT,
        },
    ])(
        'sends the technical prompt of the standalone call, $name',
        async ({ inputs, line }) => {
            await runStandalone(createInMemoryCache(), inputs);
            await runOverall(createInMemoryCache(), inputs);

            const [standalonePrompt, overallPrompt, ...rest] = promptsFor(
                TECHNICAL_RESPONSE_SCHEMA
            );
            expect(rest).toEqual([]);
            expect(overallPrompt).toContain(line);
            expect(overallPrompt).toBe(standalonePrompt);
        }
    );

    it('does not frame a crypto technical prompt as a listed equity', async () => {
        await runOverall(createInMemoryCache(), { assetClass: 'crypto' });

        const [prompt] = promptsFor(TECHNICAL_RESPONSE_SCHEMA);
        expect(prompt).toContain(CRYPTO_FRAMING);
        expect(prompt).not.toContain(equityListingContext());
    });
});
