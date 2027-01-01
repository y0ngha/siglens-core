import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/application/market/runAnalysis');
vi.mock('@/application/news/runNewsAnalysis');
vi.mock('@/application/fundamental/runFundamentalAnalysis');
vi.mock('@/application/options/runOptionsAnalysis');

import {
    emptyReply,
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import { minimalProvider, makeEnrichedNewsItem } from './fixtures';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runFundamentalAnalysis } from '@/application/fundamental/runFundamentalAnalysis';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { runAnalysisForOverall } from '@/application/market/runAnalysis';
import { runNewsAnalysis } from '@/application/news/runNewsAnalysis';
import { runOptionsAnalysis } from '@/application/options/runOptionsAnalysis';
import { prepareOverallHandoff } from '@/application/overall/overallHandoff';
import { runOverallAnalysis } from '@/application/overall/runOverallAnalysis';
import type { OverallHandoffOptions } from '@/application/overall/types';
import {
    OVERALL_RESPONSE_SCHEMA,
    OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
} from '@/domain/analysis/responseSchemas';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import { US_EQUITY_SESSION } from '@/domain/session';
import { TIER_CONFIG } from '@/domain/tier';
import type {
    AnalysisResponse,
    AxisScore,
    PriorAnalysis,
    TierConfig,
} from '@/domain/types';
import { OVERALL_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';

const mockCallAnalysisAi = callAnalysisAi as Mock;

const DAY_MS = 86_400_000;
const marketDataProvider: MarketDataProvider = {
    getBars: vi.fn(async () =>
        Array.from({ length: 300 }, (_, i) => {
            const close = 100 + i * 0.3 + Math.sin(i / 7) * 8;
            return {
                time: (Date.UTC(2026, 11, 21) - (299 - i) * DAY_MS) / 1000,
                open: close - 1,
                high: close + 2,
                low: close - 2,
                close,
                volume: 1_000_000 + (i % 5) * 10_000,
            };
        })
    ),
    getQuote: vi.fn(async () => null),
};

const technical: AnalysisResponse = {
    summary: '상승 추세예요.',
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
const fundamental = {
    overallConclusionKo: '탄탄해요.',
    categoryAssessments: [],
    riskFactorsKo: [],
    overallSentiment: 'bullish' as const,
};
const news = {
    currentDriverKo: '신제품 기대예요.',
    keyEventsKo: [],
    upcomingEventsKo: [],
    overallSentiment: 'bullish' as const,
};
const options = {
    summary: '콜 우위예요.',
    perExpiration: [],
    signals: [],
    analyzedAt: '2026-12-22T14:00:00.000Z',
};
const priorAnalyses: PriorAnalysis[] = [
    {
        generatedAt: new Date('2026-12-18T15:00:00Z'),
        trend: 'bullish',
        riskLevel: 'medium',
    },
];

const OPTIONS: OverallHandoffOptions = {
    symbol: 'AAPL',
    companyName: 'Apple Inc.',
    timeframe: '1Day',
    tier: 'member',
    technical,
    fundamental,
    news,
    options,
    marketDataProvider,
    session: US_EQUITY_SESSION,
    priorAnalyses,
};

const REPLY = {
    headlineKo: '상승 흐름이에요.',
    technicalBulletsKo: ['추세가 위예요.'],
    fundamentalBulletsKo: [],
    newsBulletsKo: [],
    optionsBulletsKo: [],
    financialsBulletsKo: [],
    integratedConclusionKo: '지켜볼 만해요.',
    scenarios: [
        { name: 'bullish', triggerConditionKo: '돌파', priceRangeKo: '200' },
    ],
    riskFactorsKo: [],
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(overrides: Partial<OverallHandoffOptions> = {}) {
    const handoff = await prepareOverallHandoff({ ...OPTIONS, ...overrides });
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

/** `runOverallAnalysis` given every option of a handoff input. */
async function run_(input: OverallHandoffOptions) {
    return runOverallAnalysis({
        symbol: input.symbol,
        companyName: input.companyName,
        timeframe: input.timeframe,
        tier: input.tier,
        tierConfig: input.tierConfig,
        locale: input.locale,
        currency: input.currency,
        krxTickTable: input.krxTickTable,
        assetClass: input.assetClass,
        skipFundamental: input.skipFundamental,
        priorAnalyses: input.priorAnalyses,
        marketContext: input.marketContext,
        financialsScorecard: input.financialsScorecard,
        investorFlowsScorecard: input.investorFlowsScorecard,
        optionsOiStale: input.optionsOiStale,
        now: input.now,
        modelId: 'gemini-3.5-flash-lite',
        cache: null,
        marketDataProvider,
        fundamentalProvider: minimalProvider,
        technical: { session: input.session, fmpSymbol: input.fmpSymbol },
        newsItems: [makeEnrichedNewsItem('a')],
        upcomingCalendar: [],
        optionsSnapshot: {
            symbol: 'AAPL',
            underlyingPrice: 200,
            capturedAt: '2026-12-22T14:00:00Z',
            chains: [
                {
                    expirationDate: '2027-01-15',
                    daysToExpiration: 24,
                    calls: [],
                    puts: [],
                },
            ],
        },
    });
}

/** `runOverallAnalysis` with its four axes resolved to the same results. */
async function run(overrides: Partial<OverallHandoffOptions> = {}) {
    const input = { ...OPTIONS, ...overrides };
    return runOverallAnalysis({
        symbol: input.symbol,
        companyName: input.companyName,
        timeframe: input.timeframe,
        tier: input.tier,
        modelId: 'gemini-3.5-flash-lite',
        marketDataProvider,
        fundamentalProvider: minimalProvider,
        technical: { session: input.session },
        newsItems: [makeEnrichedNewsItem('a')],
        upcomingCalendar: [],
        optionsSnapshot: {
            symbol: 'AAPL',
            underlyingPrice: 200,
            capturedAt: '2026-12-22T14:00:00Z',
            chains: [
                {
                    expirationDate: '2027-01-15',
                    daysToExpiration: 24,
                    calls: [],
                    puts: [],
                },
            ],
        },
        priorAnalyses: input.priorAnalyses,
        optionsOiStale: input.optionsOiStale,
        investorFlowsScorecard: input.investorFlowsScorecard,
        cache: null,
    });
}

describe('overall handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
        vi.mocked(runAnalysisForOverall).mockResolvedValue({
            status: 'done',
            result: technical,
        });
        vi.mocked(runFundamentalAnalysis).mockResolvedValue({
            status: 'done',
            result: fundamental,
        });
        vi.mocked(runNewsAnalysis).mockResolvedValue({
            status: 'done',
            result: news,
        });
        vi.mocked(runOptionsAnalysis).mockResolvedValue({
            status: 'done',
            result: options,
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ['no extra input', {}],
        [
            'stale open interest and no investor flows data',
            { optionsOiStale: true, investorFlowsScorecard: null },
        ],
    ])(
        'with %s hands out the messages runOverallAnalysis sends and finishes the reply the same way',
        async (_name, override) => {
            const generated = await run(override);
            const handoff = await prepare(override);

            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.prompt);
            expect(handoff.responseSchema).toBe(sent.responseSchema);
            expect(handoff.promptVersion).toBe(OVERALL_PROMPT_TEMPLATE_VERSION);
            const reply = JSON.stringify({
                ...REPLY,
                investorFlowsBulletsKo: [],
            });
            mockCallAnalysisAi.mockResolvedValue(reply);
            const expected = await run(override);
            const completed = completeAnalysisHandoff(handoff.state, reply);
            if (generated.status !== 'done' || expected.status !== 'done')
                throw new Error('expected done');
            expect(completed).toEqual({
                status: 'done',
                kind: 'overall',
                result: expected.result,
            });
            expect(JSON.stringify(completed)).toContain(
                JSON.stringify(expected.result)
            );
        }
    );

    it.each([null, fundamental])(
        'with skipFundamental hands out the prompt runOverallAnalysis sends for a fund (fundamental: %o)',
        async given => {
            const input: OverallHandoffOptions = {
                ...OPTIONS,
                fundamental: given,
                skipFundamental: true,
            };
            await run_(input);
            expect(runFundamentalAnalysis).not.toHaveBeenCalled();
            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            const { prompt, system } = await prepare(input);
            expect(prompt).toBe(sent.prompt);
            expect(system).toBe(sent.system);
            expect(system).toContain(
                'synthesize technical, news, and options signals'
            );
            expect(prompt).toContain(
                'The fundamental analysis axis does not apply to this instrument'
            );
        }
    );

    it('ja: exempts amounts in Japanese units from the $1.2B rule', async () => {
        const handoff = await prepare({ locale: 'ja' });
        // The reminder and the system contract would otherwise ask for $1.2B.
        const exempt =
            'with one of the units 兆, 億, 万, or with a currency name (ドル, ';
        expect(handoff.system).toContain(exempt);
        expect(handoff.prompt).toContain(exempt);
    });

    it('runs none of the axes and calls no model', async () => {
        await prepare();
        expect(runAnalysisForOverall).not.toHaveBeenCalled();
        expect(runFundamentalAnalysis).not.toHaveBeenCalled();
        expect(runNewsAnalysis).not.toHaveBeenCalled();
        expect(runOptionsAnalysis).not.toHaveBeenCalled();
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('takes absent axes', async () => {
        const { prompt } = await prepare({
            fundamental: null,
            news: null,
            options: null,
        });
        expect(prompt).not.toContain(news.currentDriverKo);
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('refuses a timeframe the tier may not use before reading any bars', async () => {
        const handoff = await prepareOverallHandoff({
            ...OPTIONS,
            tier: 'free',
            timeframe: '5Min',
        });
        expect(handoff).toMatchObject({
            status: 'error',
            axis: 'technical',
            error: { code: 'timeframe_not_allowed' },
        });
        expect(marketDataProvider.getBars).not.toHaveBeenCalled();
    });

    it('stores only what finishing needs: a change needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 3, kind: 'overall' });
        expect(stored.completion).toEqual({
            optionsOiStale: false,
            hasInvestorFlows: false,
            fundamentalSkipped: false,
        });
    });

    it.each([
        ['a company', {}, ['매출이 늘어요.']],
        ['a fund', { skipFundamental: true }, []],
        ['a crypto asset', { assetClass: 'crypto' as const }, []],
    ])(
        'finishes the fundamental bullets of %s as runOverallAnalysis does',
        async (_name, override, expected) => {
            const reply = JSON.stringify({
                ...REPLY,
                fundamentalBulletsKo: ['매출이 늘어요.'],
            });
            mockCallAnalysisAi.mockResolvedValue(reply);
            const input = { ...OPTIONS, ...override };
            const generated = await run_(input);
            const { state } = await prepare(input);
            const completed = completeAnalysisHandoff(state, reply);
            expect(generated).toMatchObject({
                status: 'done',
                result: { fundamentalBulletsKo: expected },
            });
            expect(completed).toMatchObject({
                status: 'done',
                result: { fundamentalBulletsKo: expected },
            });
        }
    );

    it('checks the reply against the schema the prompt was made with', async () => {
        const { state, responseSchema } = await prepare({
            investorFlowsScorecard: null,
        });
        expect(responseSchema).toBe(
            OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA
        );
        expect(completeAnalysisHandoff(state, REPLY_TEXT)).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('investorFlowsBulletsKo'),
        });
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expect(emptyReply(OVERALL_RESPONSE_SCHEMA)).toHaveProperty(
            'headlineKo',
            ''
        );
        expectRejectedReplies(
            state,
            OVERALL_RESPONSE_SCHEMA,
            REPLY,
            'headlineKo'
        );
    });

    it('refuses a state it cannot finish', async () => {
        const { state } = await prepare();
        expectStaleStates(state, REPLY_TEXT, {
            kind: 'options',
            completion: {},
        });
        const stored = parseStored(state);
        // Each case is refused by one check only.
        for (const key of [
            'optionsOiStale',
            'hasInvestorFlows',
            'fundamentalSkipped',
        ]) {
            expect(
                completeAnalysisHandoff(
                    JSON.stringify({
                        ...stored,
                        completion: { ...stored.completion, [key]: undefined },
                    }),
                    REPLY_TEXT
                )
            ).toEqual({ status: 'stale_state' });
        }
    });

    it('names the symbol when there is no company name, as runOverallAnalysis does', async () => {
        await run({ companyName: undefined });
        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect((await prepare({ companyName: undefined })).prompt).toBe(
            sent.prompt
        );
    });

    it('keeps backticks inside a string field', async () => {
        const { state } = await prepare();
        const text = '앞 ``` x ``` 뒤';
        const completed = completeAnalysisHandoff(
            state,
            JSON.stringify({ ...REPLY, headlineKo: text })
        );
        expect(completed).toMatchObject({
            status: 'done',
            result: { headlineKo: text },
        });
    });

    it.each([
        ['only empty scenario entries', { headlineKo: '', scenarios: [{}] }],
        [
            'only blank texts',
            {
                headlineKo: ' ',
                scenarios: [{ name: 'bullish', triggerConditionKo: ' ' }],
            },
        ],
    ])('refuses a reply with %s', async (_name, override) => {
        const { state } = await prepare();
        expect(
            completeAnalysisHandoff(
                state,
                JSON.stringify({ ...REPLY, ...override })
            )
        ).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('holds no analysis'),
        });
    });

    it.each([
        ['an equity', 'equity' as const],
        ['a crypto asset', 'crypto' as const],
    ])(
        'forwards every option that shapes the prompt of %s',
        async (_name, assetClass) => {
            // The equity case is allowed only by the override; the crypto case only
            // by the member tier of the default configuration.
            const tierConfig: TierConfig = {
                ...TIER_CONFIG,
                timeframes: { ...TIER_CONFIG.timeframes, free: ['5Min'] },
            };
            const axis: AxisScore = {
                score: 74,
                grade: 'B',
                signals: [],
                metrics: [],
            };
            const input: OverallHandoffOptions = {
                ...OPTIONS,
                companyName: 'Apple Computer',
                timeframe: '5Min',
                technical: {
                    ...technical,
                    keyLevels: {
                        support: [{ price: 151_237, reason: '저점' }],
                        resistance: [{ price: 172_963, reason: '고점' }],
                    },
                },
                fmpSymbol: 'AAPL.US',
                now: new Date('2026-12-29T15:30:00Z'),
                locale: 'en',
                currency: 'KRW',
                krxTickTable: 'etp',
                priorAnalyses: [
                    {
                        // Inside the window only when the session sets its start.
                        generatedAt: new Date('2026-12-28T20:30:00Z'),
                        trend: 'bearish',
                        riskLevel: 'high',
                        entryPrices: [151_237],
                        stopLoss: 140_113,
                        takeProfitPrices: [170_449],
                    },
                    // Older than the window only for the `now` given here.
                    {
                        generatedAt: new Date('2026-12-23T18:00:00Z'),
                        trend: 'neutral',
                        riskLevel: 'low',
                    },
                ],
                marketContext: {
                    events: [
                        {
                            label: 'FOMC 금리 결정',
                            at: '2026-12-29T19:00:00Z',
                            sourceKind: 'futures',
                            outcomes: [{ name: '동결', prob: 0.25 }],
                        },
                    ],
                    optionsImpliedMovePct: 3.5,
                    crypto: { dvol: 55, fundingRatePct: 0.01 },
                },
                financialsScorecard: {
                    growth: axis,
                    quality: axis,
                    solvency: axis,
                    cash: axis,
                    composite: {
                        score: 74,
                        grade: 'B',
                        summaryKo: '성장이 강하고 현금이 약해요.',
                        strongestAxis: 'growth',
                        weakestAxis: 'cash',
                    },
                },
                investorFlowsScorecard: null,
                optionsOiStale: true,
                ...(assetClass === 'crypto'
                    ? { assetClass, tier: 'member' as const }
                    : { tier: 'free' as const, tierConfig }),
            };
            vi.mocked(runAnalysisForOverall).mockResolvedValue({
                status: 'done',
                result: input.technical,
            });
            vi.mocked(runFundamentalAnalysis).mockResolvedValue({
                status: 'done',
                result: fundamental,
            });
            vi.mocked(runNewsAnalysis).mockResolvedValue({
                status: 'done',
                result: news,
            });
            vi.mocked(runOptionsAnalysis).mockResolvedValue({
                status: 'done',
                result: options,
            });
            const reply = JSON.stringify({
                ...REPLY,
                investorFlowsBulletsKo: [],
            });
            mockCallAnalysisAi.mockResolvedValue(reply);
            const axisAbsent =
                input.assetClass === 'crypto'
                    ? { fundamental: null, options: null }
                    : {};

            const expected = await run_(input);
            const barRequests = vi.mocked(marketDataProvider.getBars).mock.calls
                .length;
            const handoff = await prepare({ ...input, ...axisAbsent });

            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.prompt);
            expect(handoff.responseSchema).toBe(sent.responseSchema);
            const requests = vi.mocked(marketDataProvider.getBars).mock.calls;
            expect(requests.slice(barRequests)).toEqual(
                requests.slice(0, barRequests)
            );
            if (expected.status !== 'done') throw new Error('expected done');
            expect(completeAnalysisHandoff(handoff.state, reply)).toEqual({
                status: 'done',
                kind: 'overall',
                result: expected.result,
            });
        }
    );
});
