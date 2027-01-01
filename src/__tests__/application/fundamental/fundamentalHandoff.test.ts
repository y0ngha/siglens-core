import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');

import {
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { prepareFundamentalHandoff } from '@/application/fundamental/fundamentalHandoff';
import { runFundamentalAnalysis } from '@/application/fundamental/runFundamentalAnalysis';
import type { FundamentalHandoffOptions } from '@/application/fundamental/types';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { FUNDAMENTAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { FundamentalDataProvider } from '@/domain/ports/fundamentalDataProvider';
import type { Skill } from '@/domain/types';
import { FUNDAMENTAL_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;

const dataProvider: FundamentalDataProvider = {
    getProfile: vi.fn(),
    getKeyMetricsTtm: vi.fn(async () => null),
    getRatiosTtm: vi.fn(async () => null),
    getCashFlowStatement: vi.fn(async () => null),
    getIncomeStatementGrowth: vi.fn(async () => null),
    getFinancialScores: vi.fn(async () => null),
    getStockPeers: vi.fn(async () => []),
    getAnalystEstimates: vi.fn(async () => null),
    getGradesConsensus: vi.fn(async () => null),
    getPriceTargetConsensus: vi.fn(async () => null),
    getPriceTargetSummary: vi.fn(async () => null),
    getSectorPerformanceSnapshot: vi.fn(async () => []),
    getHistoricalSectorPerformance: vi.fn(async () => []),
    getEarningsReport: vi.fn(async () => null),
};

const fundamentalSkill: Skill = {
    name: 'Valuation Guide',
    description: 'How to read valuation',
    category: 'fundamental',
    indicators: [],
    confidenceWeight: 0.8,
    content: 'Compare with peers.',
    gating: { tier: 'always_on' },
};

const OPTIONS: FundamentalHandoffOptions = {
    symbol: 'AAPL',
    dataProvider,
    currentPrice: async () => 210,
};

const REPLY = {
    overallConclusionKo: '수익성이 탄탄해요.',
    categoryAssessments: [
        {
            category: 'profitability',
            sentiment: 'bullish',
            rationaleKo: '마진이 높아요.',
        },
    ],
    riskFactorsKo: ['밸류에이션이 높아요.'],
    overallSentiment: 'bullish',
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: FundamentalHandoffOptions = OPTIONS) {
    const handoff = await prepareFundamentalHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('fundamental handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
        vi.mocked(dataProvider.getProfile).mockResolvedValue({
            symbol: 'AAPL',
            companyName: 'Apple Inc.',
            sector: 'Technology',
            industry: 'Consumer Electronics',
            marketCap: 3_000_000_000_000,
            ceo: 'Tim Cook',
            website: 'https://www.apple.com',
            description: null,
        });
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: false,
        });
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('ja: prints amounts in Japanese units and exempts them from the $1.2B rule', async () => {
        const handoff = await prepare({ ...OPTIONS, locale: 'ja' });
        expect(handoff.prompt).toContain('- Market Cap: 3兆ドル\n');
        // The reminder and the system contract would otherwise ask for $1.2B.
        const exempt =
            'with one of the units 兆, 億, 万, or with a currency name (ドル, ';
        expect(handoff.system).toContain(exempt);
        expect(handoff.prompt).toContain(exempt);
    });

    it('hands out the messages runFundamentalAnalysis sends and finishes the reply the same way', async () => {
        const run = await runFundamentalAnalysis({
            ...OPTIONS,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare();

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(handoff.responseSchema).toBe(sent.responseSchema);
        expect(handoff.promptVersion).toBe(FUNDAMENTAL_PROMPT_TEMPLATE_VERSION);
        const completed = completeAnalysisHandoff(handoff.state, REPLY_TEXT);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completed).toEqual({
            status: 'done',
            kind: 'fundamental',
            result: run.result,
        });
        expect(JSON.stringify(completed)).toContain(JSON.stringify(run.result));
    });

    it('calls no model and says when the skill catalog failed to load', async () => {
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: true,
        });
        await expect(prepare()).resolves.toMatchObject({
            skillsDegraded: true,
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('returns fetch_failed when there is no profile', async () => {
        vi.mocked(dataProvider.getProfile).mockResolvedValue(null);
        await expect(prepareFundamentalHandoff(OPTIONS)).resolves.toMatchObject(
            { status: 'error', code: 'fetch_failed' }
        );
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('stores no completion data: adding any needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 3, kind: 'fundamental' });
        expect(stored.completion).toEqual({});
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expectRejectedReplies(
            state,
            FUNDAMENTAL_RESPONSE_SCHEMA,
            REPLY,
            'overallConclusionKo'
        );
    });

    it('refuses a state it cannot finish', async () => {
        const { state } = await prepare();
        expectStaleStates(state, REPLY_TEXT, {
            kind: 'options',
            completion: { analyzedAt: '2026-12-22T15:00:00.000Z' },
        });
    });

    it('keeps backticks inside a string field', async () => {
        const { state } = await prepare();
        const text = '앞 ``` x ``` 뒤';
        const completed = completeAnalysisHandoff(
            state,
            JSON.stringify({ ...REPLY, overallConclusionKo: text })
        );
        expect(completed).toMatchObject({
            status: 'done',
            result: { overallConclusionKo: text },
        });
    });

    it.each([
        [
            'only empty category entries',
            { overallConclusionKo: '', categoryAssessments: [{}] },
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

    it('forwards every option that shapes the prompt', async () => {
        const options: FundamentalHandoffOptions = {
            ...OPTIONS,
            now: new Date('2026-11-03T01:00:00Z'),
            locale: 'en',
            currency: 'KRW',
        };
        vi.mocked(dataProvider.getPriceTargetConsensus).mockResolvedValue({
            targetHigh: 260,
            targetLow: 180,
            targetMedian: 230,
            targetConsensus: 232,
        });
        mockLoadSkillsCached.mockResolvedValue({
            skills: [fundamentalSkill],
            skillsDegraded: false,
        });
        const run = await runFundamentalAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare(options);

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(
            dataProvider.getSectorPerformanceSnapshot
        ).toHaveBeenLastCalledWith('2026-11-03');
        if (run.status !== 'done') throw new Error('expected done');
        expect(completeAnalysisHandoff(handoff.state, REPLY_TEXT)).toEqual({
            status: 'done',
            kind: 'fundamental',
            result: run.result,
        });
    });
});
