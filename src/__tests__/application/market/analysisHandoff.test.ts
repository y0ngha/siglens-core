import doubleTop from '@/__tests__/domain/patterns/fixtures/double-top.json';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import {
    completeAnalysisHandoff,
    prepareAnalysisHandoff,
} from '@/application/market/analysisHandoff';
import { runAnalysis } from '@/application/market/runAnalysis';
import type {
    AnalysisHandoff,
    AnalysisHandoffOptions,
} from '@/application/market/types';
import { TECHNICAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import { US_EQUITY_SESSION } from '@/domain/session';
import { TIER_CONFIG } from '@/domain/tier';
import type {
    AssembledPromptRecord,
    Bar,
    Skill,
    TierConfig,
    Timeframe,
    UserTierContext,
} from '@/domain/types';
import { normalizeJsonResponse } from '@/infrastructure/ai/normalizeJsonResponse';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');
// The real parser behind a spy, so one test can make it fail in an unexpected way.
vi.mock('@/infrastructure/ai/normalizeJsonResponse', { spy: true });

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;
const mockNormalizeJsonResponse = vi.mocked(normalizeJsonResponse);

const DAY_MS = 86_400_000;
const BAR_COUNT = 420;
const NOW = new Date('2026-12-22T15:00:00Z');
const FIRST_BAR_MS = Date.UTC(2026, 11, 21) - (BAR_COUNT - 1) * DAY_MS;

/** A slow wave on a rising base: enough swings for levels, patterns and a measurable trend. */
const makeBars = (base: number): Bar[] =>
    Array.from({ length: BAR_COUNT }, (_, i) => {
        const close = base + i * 0.2 + Math.sin(i / 9) * 12;
        return {
            time: (FIRST_BAR_MS + i * DAY_MS) / 1000,
            open: close - Math.cos(i / 5),
            high: close + 2,
            low: close - 2,
            close,
            volume: 1_000_000 + (i % 7) * 50_000,
        };
    });

const provider: MarketDataProvider = {
    getBars: vi.fn(async ({ symbol }) =>
        makeBars(symbol === 'SPY' ? 500 : 100)
    ),
    getQuote: vi.fn(async () => null),
};

const SKILL_TEXT = 'Read RSI together with the trend.';
const skill: Skill = {
    name: 'RSI Guide',
    description: 'How to read RSI',
    type: 'indicator_guide',
    indicators: ['rsi'],
    confidenceWeight: 0.7,
    content: SKILL_TEXT,
    gating: { tier: 'always_on' },
};

const doubleTopSkill: Skill = {
    name: 'Double Top Guide',
    description: 'How to read a double top',
    type: 'pattern',
    pattern: 'double_top',
    indicators: [],
    confidenceWeight: 0.8,
    content: 'Two highs at one level.',
    gating: { tier: 'gated', signalKind: 'event', triggers: ['double_top'] },
};

const MEMBER: UserTierContext = { userId: 'u1', tier: 'member' };

const handoffOptions: AnalysisHandoffOptions = {
    marketDataProvider: provider,
    tierContext: MEMBER,
    session: US_EQUITY_SESSION,
    benchmark: { symbol: 'SPY', label: 'S&P 500 (SPY)' },
    marketEvents: [],
};

const answer = {
    summary: '상승 추세가 이어지고 있습니다.',
    trend: 'bearish',
    riskLevel: 'high',
    keyLevels: {
        support: [{ price: 170, reason: '최근 저점' }],
        resistance: [{ price: 200, reason: '최근 고점' }],
    },
    priceTargets: {
        bullish: { targets: [], condition: '' },
        bearish: { targets: [], condition: '' },
    },
    patternSummaries: [],
    strategyResults: [],
    candlePatterns: [],
    trendlines: [],
};
/** The emptiest value of a schema property that still has the property's type. */
const emptyOf = (type: string | readonly string[]): unknown => {
    if (type.includes('null')) return null;
    if (type === 'array') return [];
    return type === 'object' ? {} : '';
};
/** The reply with every required schema key present, so only its content varies per test. */
const completeAnswer = {
    ...Object.fromEntries(
        Object.entries(TECHNICAL_RESPONSE_SCHEMA.properties).map(
            ([key, { type }]) => [key, emptyOf(type)]
        )
    ),
    ...answer,
};
const ANSWER_TEXT = JSON.stringify(completeAnswer);

async function prepare({
    timeframe = '1Day',
    ...options
}: Partial<AnalysisHandoffOptions> & {
    timeframe?: Timeframe;
} = {}): Promise<AnalysisHandoff> {
    const handoff = await prepareAnalysisHandoff(
        'AAPL',
        'Apple Inc.',
        timeframe,
        undefined,
        { ...handoffOptions, ...options }
    );
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('analysis handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        mockLoadSkillsCached.mockResolvedValue({
            skills: [skill],
            skillsDegraded: false,
        });
        mockCallAnalysisAi.mockResolvedValue(ANSWER_TEXT);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['1Day', '1Week'] as const)(
        '%s: hands out the messages runAnalysis sends and finishes the same reply into the same analysis',
        async timeframe => {
            const onPromptAssembled =
                vi.fn<(record: AssembledPromptRecord) => void>();
            const generated = await runAnalysis(
                'AAPL',
                'Apple Inc.',
                timeframe,
                false,
                undefined,
                { ...handoffOptions, cache: null, onPromptAssembled }
            );
            const handoff = await prepareAnalysisHandoff(
                'AAPL',
                'Apple Inc.',
                timeframe,
                undefined,
                handoffOptions
            );

            if (handoff.status !== 'ready')
                throw new Error('expected a handoff');
            const sent = onPromptAssembled.mock.calls[0][0];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.dynamic);
            expect(handoff.promptVersion).toBe(sent.promptVersion);
            expect(
                completeAnalysisHandoff(handoff.state, ANSWER_TEXT, {
                    tierContext: MEMBER,
                })
            ).toEqual({ ...generated, kind: 'technical' });
        }
    );

    it('carries the measured pattern geometry through the stored state', async () => {
        const bars = doubleTop.bars;
        const patternProvider: MarketDataProvider = {
            getBars: async () => bars,
            getQuote: async () => null,
        };
        const lastBar = bars[bars.length - 1];
        vi.setSystemTime(new Date(lastBar.time * 1000 + DAY_MS));
        mockLoadSkillsCached.mockResolvedValue({
            skills: [skill, doubleTopSkill],
            skillsDegraded: false,
        });
        const options = {
            marketDataProvider: patternProvider,
            tierContext: MEMBER,
        };
        const { prompt, state } = await prepare({
            ...options,
            session: undefined,
            benchmark: undefined,
            marketEvents: undefined,
        });
        const candidateId = prompt.match(/pattern:double_top:\d+/)?.[0];
        expect(candidateId).toBeDefined();
        const reply = JSON.stringify({
            ...completeAnswer,
            patternSummaries: [
                {
                    id: 'double_top',
                    patternName: 'double_top',
                    skillName: doubleTopSkill.name,
                    candidateId,
                    detected: true,
                    trend: 'bearish',
                    summary: '두 고점이 같은 자리에서 막혔습니다.',
                    keyPrices: [],
                    // Not what the chart measures: code replaces it.
                    geometry: {
                        breakoutLevel: 1,
                        extremeLevel: 2,
                        direction: 'down',
                    },
                },
            ],
        });
        mockCallAnalysisAi.mockResolvedValue(reply);
        const generated = await runAnalysis(
            'AAPL',
            'Apple Inc.',
            '1Day',
            false,
            undefined,
            { ...options, cache: null }
        );

        const completed = completeAnalysisHandoff(state, reply, {
            tierContext: MEMBER,
        });
        expect(completed).toEqual({ ...generated, kind: 'technical' });
        if (completed.status !== 'done' || completed.kind !== 'technical')
            throw new Error('expected done');
        const [pattern] = completed.unfilteredResult.patternSummaries;
        expect(pattern.geometry?.breakoutLevel).toBeGreaterThan(2);
    });

    it('overwrites the trend and the risk level the model wrote', async () => {
        const { state } = await prepare();
        const completed = completeAnalysisHandoff(state, ANSWER_TEXT);
        if (completed.status !== 'done' || completed.kind !== 'technical')
            throw new Error('expected done');
        const { trend, trendBasis, riskLevel, dataAsOf, marketBackdrop } =
            completed.unfilteredResult;
        expect(trend).not.toBe(answer.trend);
        expect(trendBasis).toBeDefined();
        expect(riskLevel).not.toBe(answer.riskLevel);
        expect(dataAsOf?.barTime).toBe(makeBars(100).at(-1)?.time);
        expect(marketBackdrop).toBeDefined();
    });

    it('carries the product warning of the instrument through the stored state', async () => {
        const instrument = {
            kind: 'leveraged_etf',
            leverage: 3,
            tracks: 'the Nasdaq-100',
        } as const;
        const { prompt, state } = await prepare({ instrument });
        expect(prompt).toContain('It resets daily to 3× the daily move of');
        const completed = completeAnalysisHandoff(state, ANSWER_TEXT);
        if (completed.status !== 'done' || completed.kind !== 'technical')
            throw new Error('expected done');
        expect(completed.result.instrumentNotice).toBe('leveraged_etf');
        expect(completed.unfilteredResult.instrumentNotice).toBe(
            'leveraged_etf'
        );
    });

    it('calls no model and needs no AI key', async () => {
        await prepare();
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('returns the schema the reply is checked against', async () => {
        const { responseSchema } = await prepare();
        expect(responseSchema).toBe(TECHNICAL_RESPONSE_SCHEMA);
    });

    it('keeps the skill text out of the stored state', async () => {
        const { system, prompt, state } = await prepare();
        expect(`${system}${prompt}`).toContain(SKILL_TEXT);
        expect(state).not.toContain(SKILL_TEXT);
        expect(state).toContain(skill.name);
    });

    it('names the last bar it was built from, or null when there is no bar', async () => {
        const last = makeBars(100).at(-1);
        await expect(prepare()).resolves.toMatchObject({
            dataAsOf: { barTime: last?.time, close: last?.close },
        });
        const noBars: MarketDataProvider = {
            ...provider,
            getBars: async () => [],
        };
        await expect(
            prepare({ marketDataProvider: noBars })
        ).resolves.toMatchObject({ dataAsOf: null });
    });

    it('says so when the skill catalog failed to load', async () => {
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: true,
        });
        await expect(prepare()).resolves.toMatchObject({
            skillsDegraded: true,
        });
    });

    it('refuses a timeframe the tier may not use before reading any bars', async () => {
        const handoff = await prepareAnalysisHandoff(
            'AAPL',
            'Apple Inc.',
            '5Min',
            undefined,
            { marketDataProvider: provider }
        );
        expect(handoff).toMatchObject({
            status: 'error',
            error: { code: 'timeframe_not_allowed', tier: 'free' },
        });
        expect(provider.getBars).not.toHaveBeenCalled();
    });

    it('applies a tier configuration override on both ends', async () => {
        const freeSeesAll: TierConfig = {
            ...TIER_CONFIG,
            timeframes: { ...TIER_CONFIG.timeframes, free: ['5Min'] },
            infoDepth: {
                ...TIER_CONFIG.infoDepth,
                free: TIER_CONFIG.infoDepth.pro,
            },
        };
        const { state } = await prepare({
            tierContext: undefined,
            tierConfig: freeSeesAll,
            timeframe: '5Min',
        });
        const completed = completeAnalysisHandoff(state, ANSWER_TEXT, {
            tierConfig: freeSeesAll,
        });
        expect(completed).toMatchObject({
            status: 'done',
            lockedInfoDepth: [],
        });
    });

    it('refuses a reply nested so deeply that the stack overflows', async () => {
        const { state } = await prepare();
        // Real stack depth differs per Node version, so the overflow is injected.
        mockNormalizeJsonResponse.mockImplementationOnce(() => {
            throw new RangeError('Maximum call stack size exceeded');
        });
        expect(completeAnalysisHandoff(state, ANSWER_TEXT)).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('nested'),
        });
    });

    it('lets an unexpected parser failure surface instead of blaming the reply', async () => {
        const { state } = await prepare();
        mockNormalizeJsonResponse.mockImplementationOnce(() => {
            throw new TypeError('bug');
        });
        expect(() => completeAnalysisHandoff(state, ANSWER_TEXT)).toThrow(
            TypeError
        );
    });

    it('filters the result for the tier and keeps the full analysis beside it', async () => {
        const { state } = await prepare();
        const free = completeAnalysisHandoff(state, ANSWER_TEXT);
        const member = completeAnalysisHandoff(state, ANSWER_TEXT, {
            tierContext: MEMBER,
        });
        if (
            free.status !== 'done' ||
            free.kind !== 'technical' ||
            member.status !== 'done' ||
            member.kind !== 'technical'
        )
            throw new Error('expected done');
        expect(free.lockedInfoDepth.length).toBeGreaterThan(
            member.lockedInfoDepth.length
        );
        expect(free.unfilteredResult).toEqual(member.unfilteredResult);
    });

    it('accepts a reply inside a code fence', async () => {
        const { state } = await prepare();
        expect(
            completeAnalysisHandoff(state, `\`\`\`json\n${ANSWER_TEXT}\n\`\`\``)
                .status
        ).toBe('done');
    });

    it('names the missing field, and the same state then takes a corrected reply', async () => {
        const { state } = await prepare();
        const withoutSummary = { ...completeAnswer, summary: undefined };
        expect(
            completeAnalysisHandoff(state, JSON.stringify(withoutSummary))
        ).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('summary'),
        });
        expect(completeAnalysisHandoff(state, ANSWER_TEXT).status).toBe('done');
    });

    it.each([
        ['text that is not JSON', 'I could not analyse this chart.'],
        ['an empty reply', ''],
        ['a JSON array', '[]'],
        ['a bare null', 'null'],
        ['a fenced null', '```json\nnull\n```'],
        [
            'a reply whose fields are all empty',
            JSON.stringify({
                ...completeAnswer,
                summary: '',
                keyLevels: { support: [], resistance: [] },
            }),
        ],
    ])('refuses %s', async (_name, reply) => {
        const { state } = await prepare();
        expect(completeAnalysisHandoff(state, reply).status).toBe(
            'invalid_answer'
        );
    });

    it('names the fields whose type is wrong', async () => {
        const { state } = await prepare();
        const mistyped = { ...completeAnswer, keyLevels: null, summary: 3 };
        expect(
            completeAnalysisHandoff(state, JSON.stringify(mistyped))
        ).toEqual({
            status: 'invalid_answer',
            reason: expect.stringMatching(/: summary, keyLevels$/),
        });
    });

    it('bounds the length of a reply', async () => {
        const { state } = await prepare();
        const longest = ANSWER_TEXT.padEnd(100_000);
        expect(completeAnalysisHandoff(state, longest).status).toBe('done');
        expect(completeAnalysisHandoff(state, `${longest} `)).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('100000'),
        });
    });

    it('stores these fields: adding, dropping or renaming one needs a new HANDOFF_STATE_VERSION', async () => {
        // Every optional field is set, because JSON drops the undefined ones.
        const { state } = await prepare({
            currency: 'KRW',
            krxTickTable: 'share',
        });
        const stored = JSON.parse(state) as {
            stateVersion: number;
            completion: {
                postProcess: Record<string, unknown>;
                computed: Record<string, unknown>;
            };
        };
        expect({
            version: stored.stateVersion,
            top: Object.keys(stored.completion).sort(),
            postProcess: Object.keys(stored.completion.postProcess).sort(),
            computed: Object.keys(stored.completion.computed).sort(),
        }).toMatchInlineSnapshot(`
          {
            "computed": [
              "dataAsOf",
              "higherTimeframe",
              "instrumentNotice",
              "marketBackdrop",
              "riskLevel",
              "trend",
            ],
            "postProcess": [
              "allowedPatternSkills",
              "atr",
              "computedIndicatorResults",
              "computedStrategyResults",
              "currency",
              "krxTickTable",
              "lastClose",
              "locale",
              "overlayCandidates",
              "skills",
              "stopCandidates",
              "timeframe",
            ],
            "top": [
              "computed",
              "patternGeometries",
              "postProcess",
            ],
            "version": 3,
          }
        `);
    });

    it('refuses a state it cannot read or that another version wrote', async () => {
        const { state } = await prepare();
        const stored = JSON.parse(state) as {
            completion: Record<string, unknown>;
        };
        const stale = [
            'not json',
            'null',
            '{}',
            JSON.stringify({ ...stored, stateVersion: -1 }),
            JSON.stringify({ ...stored, promptVersion: 'older' }),
            JSON.stringify({ ...stored, completion: undefined }),
            ...['postProcess', 'computed', 'patternGeometries'].map(part =>
                JSON.stringify({
                    ...stored,
                    completion: { ...stored.completion, [part]: undefined },
                })
            ),
        ];
        expect(
            stale.map(value => completeAnalysisHandoff(value, ANSWER_TEXT))
        ).toEqual(stale.map(() => ({ status: 'stale_state' })));
    });

    it('forwards every option that shapes the prompt, with more gated skills than the free cap', async () => {
        // The fixture's bars are numbered, not dated: events and history need real times.
        const bars = doubleTop.bars.map((bar, i) => ({
            ...bar,
            time: (FIRST_BAR_MS + i * DAY_MS) / 1000,
        }));
        const getBars = vi.fn<MarketDataProvider['getBars']>(async () => bars);
        const lastBar = bars[bars.length - 1];
        const now = new Date(lastBar.time * 1000 + DAY_MS);
        vi.setSystemTime(now);
        mockLoadSkillsCached.mockResolvedValue({
            skills: [
                skill,
                ...['A', 'B', 'C', 'D'].map(letter => ({
                    ...doubleTopSkill,
                    name: `Double Top Guide ${letter}`,
                    content: `Rule ${letter}.`,
                })),
            ],
            skillsDegraded: false,
        });
        const options: AnalysisHandoffOptions = {
            marketDataProvider: { getBars, getQuote: async () => null },
            tierContext: MEMBER,
            session: US_EQUITY_SESSION,
            benchmark: { symbol: 'SPY', label: 'S&P 500 (SPY)' },
            locale: 'en',
            currency: 'KRW',
            krxTickTable: 'etp',
            assetClass: 'crypto',
            positionBucket: 'deep-loss',
            includesExtendedHours: true,
            // One beside the event, which it labels, and one ahead, which raises the risk.
            earningsDates: [-5, 2].map(days =>
                new Date(now.getTime() + days * DAY_MS)
                    .toISOString()
                    .slice(0, 10)
            ),
            priorAnalyses: [
                {
                    generatedAt: new Date(now.getTime() - 5 * DAY_MS),
                    trend: 'bearish',
                    riskLevel: 'high',
                },
            ],
            marketEvents: [
                {
                    publishedAt: new Date(now.getTime() - 5 * DAY_MS),
                    category: 'earnings',
                    sentiment: 'bearish',
                    impact: 'high',
                },
            ],
            marketContext: {
                events: [
                    {
                        label: 'FOMC 금리 결정',
                        at: new Date(now.getTime() + DAY_MS).toISOString(),
                        sourceKind: 'futures',
                        outcomes: [{ name: '동결', prob: 0.25 }],
                    },
                ],
            },
        };
        const onPromptAssembled =
            vi.fn<(record: AssembledPromptRecord) => void>();
        const generated = await runAnalysis(
            'AAPL',
            'Apple Computer',
            '1Day',
            false,
            'AAPL.US',
            { ...options, cache: null, onPromptAssembled }
        );
        const barRequests = getBars.mock.calls.length;
        const handoff = await prepareAnalysisHandoff(
            'AAPL',
            'Apple Computer',
            '1Day',
            'AAPL.US',
            options
        );

        if (handoff.status !== 'ready') throw new Error('expected a handoff');
        const sent =
            onPromptAssembled.mock.calls[
                onPromptAssembled.mock.calls.length - 1
            ][0];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.dynamic);
        expect(getBars.mock.calls.slice(barRequests)).toEqual(
            getBars.mock.calls.slice(0, barRequests)
        );
        expect(`${handoff.system}${handoff.prompt}`).toContain('Rule D.');
        expect(handoff.prompt).toContain('## Market Events');
        expect(
            completeAnalysisHandoff(handoff.state, ANSWER_TEXT, {
                tierContext: MEMBER,
            })
        ).toEqual({ ...generated, kind: 'technical' });
    });

    it('keeps backticks inside a string field', async () => {
        const { state } = await prepare();
        const summary = '앞 ``` x ``` 뒤';
        const completed = completeAnalysisHandoff(
            state,
            JSON.stringify({ ...completeAnswer, summary }),
            { tierContext: MEMBER }
        );
        expect(completed).toMatchObject({
            status: 'done',
            unfilteredResult: { summary },
        });
    });

    it('refuses a reply whose arrays hold only empty entries', async () => {
        const { state } = await prepare();
        const reply = {
            ...completeAnswer,
            summary: ' ',
            keyLevels: { support: [{}], resistance: [{}] },
            priceTargets: {
                bullish: { targets: [{}], condition: '' },
                bearish: { targets: [{}], condition: '' },
            },
            patternSummaries: [{}],
            strategyResults: [{}],
            candlePatterns: [{}],
            trendlines: [{}],
        };
        expect(completeAnalysisHandoff(state, JSON.stringify(reply))).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('holds no analysis'),
        });
    });
});
