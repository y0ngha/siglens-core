import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');

import {
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { prepareFinancialsHandoff } from '@/application/financials/financialsHandoff';
import { runFinancialsAnalysis } from '@/application/financials/runFinancialsAnalysis';
import type { FinancialsHandoffOptions } from '@/application/financials/types';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { FINANCIALS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { FinancialStatementsProvider } from '@/domain/ports/financialStatementsProvider';
import type { Skill } from '@/domain/types';
import { FINANCIALS_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;

const dataProvider: FinancialStatementsProvider = {
    getIncomeStatements: vi.fn(async () => []),
    getBalanceSheets: vi.fn(async () => []),
    getCashFlowStatements: vi.fn(async () => []),
    getIncomeStatementGrowths: vi.fn(async () => []),
    getFinancialGrowths: vi.fn(async () => []),
    getCashFlowGrowths: vi.fn(async () => []),
};

const financialsSkill: Skill = {
    name: 'financials guide',
    description: 'How to read it',
    category: 'fundamental',
    indicators: [],
    confidenceWeight: 0.8,
    content: 'Compare periods.',
    gating: { tier: 'always_on' },
};

const OPTIONS: FinancialsHandoffOptions = { symbol: 'AAPL', dataProvider };

const REPLY = {
    overallConclusionKo: '재무가 안정적이에요.',
    axisAssessments: [
        { axis: 'growth', sentiment: 'neutral', rationaleKo: '정체예요.' },
    ],
    riskFactorsKo: [],
    overallSentiment: 'neutral',
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: FinancialsHandoffOptions = OPTIONS) {
    const handoff = await prepareFinancialsHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('financials handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: false,
        });
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
    });

    it('ja: exempts amounts in Japanese units from the $1.2B rule', async () => {
        const handoff = await prepare({ ...OPTIONS, locale: 'ja' });
        // The reminder and the system contract would otherwise ask for $1.2B.
        const exempt =
            'with one of the units 兆, 億, 万, or with a currency name (ドル, ';
        expect(handoff.system).toContain(exempt);
        expect(handoff.prompt).toContain(exempt);
    });

    it('hands out the messages runFinancialsAnalysis sends and finishes the reply the same way', async () => {
        const run = await runFinancialsAnalysis({
            ...OPTIONS,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare();

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(handoff.responseSchema).toBe(sent.responseSchema);
        expect(handoff.promptVersion).toBe(FINANCIALS_PROMPT_TEMPLATE_VERSION);
        const completed = completeAnalysisHandoff(handoff.state, REPLY_TEXT);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completed).toEqual({
            status: 'done',
            kind: 'financials',
            result: run.result,
        });
        expect(JSON.stringify(completed)).toContain(JSON.stringify(run.result));
        expect(dataProvider.getIncomeStatements).toHaveBeenLastCalledWith(
            'AAPL',
            'annual',
            5
        );
    });

    it('passes the period and limit to the provider and calls no model', async () => {
        await prepare({ ...OPTIONS, period: 'quarter', limit: 3 });
        expect(dataProvider.getIncomeStatements).toHaveBeenLastCalledWith(
            'AAPL',
            'quarter',
            3
        );
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('returns fetch_failed when the statements cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {});
        vi.mocked(dataProvider.getBalanceSheets).mockRejectedValueOnce(
            new Error('down')
        );
        await expect(prepareFinancialsHandoff(OPTIONS)).resolves.toMatchObject({
            status: 'error',
            code: 'fetch_failed',
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('stores no completion data: adding any needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 3, kind: 'financials' });
        expect(stored.completion).toEqual({});
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expectRejectedReplies(
            state,
            FINANCIALS_RESPONSE_SCHEMA,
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
            'only empty axis entries',
            { overallConclusionKo: '', axisAssessments: [{}] },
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
        const options: FinancialsHandoffOptions = {
            ...OPTIONS,
            period: 'quarter',
            limit: 3,
            locale: 'en',
        };
        mockLoadSkillsCached.mockResolvedValue({
            skills: [financialsSkill],
            skillsDegraded: false,
        });
        const run = await runFinancialsAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare(options);

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(dataProvider.getIncomeStatements).toHaveBeenLastCalledWith(
            'AAPL',
            'quarter',
            3
        );
        if (run.status !== 'done') throw new Error('expected done');
        expect(completeAnalysisHandoff(handoff.state, REPLY_TEXT)).toEqual({
            status: 'done',
            kind: 'financials',
            result: run.result,
        });
    });
});
