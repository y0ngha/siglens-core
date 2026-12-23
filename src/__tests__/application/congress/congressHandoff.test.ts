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
import { prepareCongressHandoff } from '@/application/congress/congressHandoff';
import { runCongressTrend } from '@/application/congress/runCongressTrend';
import type { CongressHandoffOptions } from '@/application/congress/types';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { CONGRESS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { CongressTradesProvider } from '@/domain/ports/congressTradesProvider';
import type { Skill } from '@/domain/types';
import { CONGRESS_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;

const senateRow = {
    firstName: 'Jane',
    lastName: 'Doe',
    office: 'Jane Doe',
    district: 'CA',
    owner: 'self',
    type: 'Purchase',
    amount: '$1,001 - $15,000',
    assetType: 'Stock',
    assetDescription: 'Apple Inc',
    transactionDate: '2026-11-01',
    disclosureDate: '2026-11-20',
    link: 'https://example.test/1',
    capitalGainsOver200USD: 'false',
};

const getTrades = vi.fn();
const dataProvider: CongressTradesProvider = { getTrades };

const congressSkill: Skill = {
    name: 'congress guide',
    description: 'How to read it',
    category: 'congress',
    indicators: [],
    confidenceWeight: 0.8,
    content: 'Compare periods.',
    gating: { tier: 'always_on' },
};

const OPTIONS: CongressHandoffOptions = { symbol: 'AAPL', dataProvider };

const REPLY = {
    summaryKo: '매수 공시가 있었어요.',
    notableMembersKo: ['Jane Doe 상원의원'],
    riskNoteKo: '공시가 늦어요.',
    overallSentiment: 'bullish',
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: CongressHandoffOptions = OPTIONS) {
    const handoff = await prepareCongressHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('congress handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: false,
        });
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
        getTrades.mockImplementation(
            async (_symbol: string, chamber: string) =>
                chamber === 'senate' ? [senateRow] : []
        );
    });

    it('hands out the messages runCongressTrend sends and finishes the reply the same way', async () => {
        const run = await runCongressTrend({
            ...OPTIONS,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare();

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(handoff.responseSchema).toBe(sent.responseSchema);
        expect(handoff.promptVersion).toBe(CONGRESS_PROMPT_TEMPLATE_VERSION);
        const completed = completeAnalysisHandoff(handoff.state, REPLY_TEXT);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completed).toEqual({
            status: 'done',
            kind: 'congress',
            result: run.result,
        });
        expect(JSON.stringify(completed)).toContain(JSON.stringify(run.result));
        expect(getTrades).toHaveBeenLastCalledWith('AAPL', 'house', 50);
    });

    it('returns no_trades without a prompt', async () => {
        getTrades.mockResolvedValue([]);
        await expect(prepareCongressHandoff(OPTIONS)).resolves.toEqual({
            status: 'no_trades',
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('returns fetch_failed when the trades cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {});
        getTrades.mockRejectedValue(new Error('down'));
        await expect(prepareCongressHandoff(OPTIONS)).resolves.toMatchObject({
            status: 'error',
            code: 'fetch_failed',
        });
    });

    it('stores no completion data: adding any needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 2, kind: 'congress' });
        expect(stored.completion).toEqual({});
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expectRejectedReplies(
            state,
            CONGRESS_RESPONSE_SCHEMA,
            REPLY,
            'summaryKo'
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
            JSON.stringify({ ...REPLY, summaryKo: text })
        );
        expect(completed).toMatchObject({
            status: 'done',
            result: { summaryKo: text },
        });
    });

    it.each([
        [
            'only empty member entries',
            { summaryKo: '', notableMembersKo: [{}] },
        ],
        ['only blank texts', { summaryKo: ' ', notableMembersKo: [' '] }],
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
        const options: CongressHandoffOptions = {
            ...OPTIONS,
            limit: 7,
            locale: 'en',
        };
        mockLoadSkillsCached.mockResolvedValue({
            skills: [congressSkill],
            skillsDegraded: false,
        });
        const run = await runCongressTrend({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare(options);

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(getTrades).toHaveBeenLastCalledWith('AAPL', 'house', 7);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completeAnalysisHandoff(handoff.state, REPLY_TEXT)).toEqual({
            status: 'done',
            kind: 'congress',
            result: run.result,
        });
    });
});
