import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import {
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { prepareOptionsHandoff } from '@/application/options/optionsHandoff';
import { runOptionsAnalysis } from '@/application/options/runOptionsAnalysis';
import type { OptionsHandoffOptions } from '@/application/options/types';
import { OPTIONS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { OptionsContract } from '@/domain/types';
import { OPTIONS_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';

const mockCallAnalysisAi = callAnalysisAi as Mock;

const contract = (strike: number, type: 'C' | 'P'): OptionsContract => ({
    contractSymbol: `AAPL270115${type}00${strike}000`,
    strike,
    lastPrice: 5,
    bid: 4.8,
    ask: 5.2,
    volume: 100,
    openInterest: 500,
    impliedVolatility: 0.3,
    inTheMoney: strike < 200,
});

const OPTIONS: OptionsHandoffOptions = {
    symbol: 'AAPL',
    companyName: 'Apple Inc.',
    expirationDate: 'all',
    snapshot: {
        symbol: 'AAPL',
        underlyingPrice: 200,
        capturedAt: '2026-12-22T14:00:00Z',
        chains: [
            {
                expirationDate: '2027-01-15',
                daysToExpiration: 24,
                calls: [contract(195, 'C'), contract(205, 'C')],
                puts: [contract(195, 'P'), contract(205, 'P')],
            },
        ],
    },
};

const REPLY = {
    summary: '콜에 관심이 몰려 있어요.',
    perExpiration: [
        {
            expirationDate: '2027-01-15',
            commentary: '콜 우위예요.',
            tone: 'bullish',
        },
    ],
    signals: [{ kind: 'volatility', message: '변동성이 높아요.' }],
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: OptionsHandoffOptions = OPTIONS) {
    const handoff = await prepareOptionsHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('options handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('hands out the messages runOptionsAnalysis sends and finishes the reply the same way', async () => {
        const run = await runOptionsAnalysis({
            ...OPTIONS,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare();

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect(handoff.responseSchema).toBe(sent.responseSchema);
        expect(handoff.promptVersion).toBe(OPTIONS_PROMPT_TEMPLATE_VERSION);
        // Finished later: `analyzedAt` still names the instant the prompt was made.
        vi.advanceTimersByTime(60_000);
        const completed = completeAnalysisHandoff(handoff.state, REPLY_TEXT);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completed).toEqual({
            status: 'done',
            kind: 'options',
            result: run.result,
        });
        expect(JSON.stringify(completed)).toContain(JSON.stringify(run.result));
    });

    it('names the symbol when there is no company name, as runOptionsAnalysis does', async () => {
        const { companyName: _omitted, ...options } = OPTIONS;
        await runOptionsAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect((await prepare(options)).prompt).toBe(sent.prompt);
    });

    it('calls no model', async () => {
        await prepare();
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it.each([
        ['no chain', { snapshot: { ...OPTIONS.snapshot, chains: [] } }],
        ['a missing expiration', { expirationDate: '2099-01-01' }],
    ])('returns no_chains_error for %s', async (_name, override) => {
        await expect(
            prepareOptionsHandoff({ ...OPTIONS, ...override })
        ).resolves.toMatchObject({
            status: 'no_chains_error',
            code: 'no_options_chains',
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('stores only what finishing needs: a change needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 2, kind: 'options' });
        expect(stored.completion).toEqual({
            analyzedAt: '2026-12-22T15:00:00.000Z',
        });
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expectRejectedReplies(state, OPTIONS_RESPONSE_SCHEMA, REPLY, 'summary');
    });

    it('refuses a state it cannot finish', async () => {
        const { state } = await prepare();
        expectStaleStates(state, REPLY_TEXT, {
            kind: 'news',
            completion: {},
        });
    });

    it('keeps backticks inside a string field', async () => {
        const { state } = await prepare();
        const text = '앞 ``` x ``` 뒤';
        const completed = completeAnalysisHandoff(
            state,
            JSON.stringify({ ...REPLY, summary: text })
        );
        expect(completed).toMatchObject({
            status: 'done',
            result: { summary: text },
        });
    });

    it.each([
        [
            'only an empty expiration entry',
            {
                summary: '',
                perExpiration: [{ expirationDate: '2027-01-15' }],
                signals: [{}],
            },
        ],
        [
            'only blank texts',
            {
                summary: ' ',
                perExpiration: [
                    { expirationDate: '2027-01-15', commentary: ' ' },
                ],
                signals: [{ kind: 'neutral', message: ' ' }],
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

    it('accepts a reply whose only text is one expiration comment', async () => {
        const { state } = await prepare();
        const reply = { ...REPLY, summary: '', signals: [] };
        expect(
            completeAnalysisHandoff(state, JSON.stringify(reply)).status
        ).toBe('done');
    });

    it('forwards every option that shapes the prompt', async () => {
        const options: OptionsHandoffOptions = {
            ...OPTIONS,
            companyName: 'Apple Computer',
            expirationDate: '2027-02-19',
            snapshot: {
                ...OPTIONS.snapshot,
                chains: [
                    ...OPTIONS.snapshot.chains,
                    {
                        expirationDate: '2027-02-19',
                        daysToExpiration: 59,
                        calls: [contract(210, 'C')],
                        puts: [contract(190, 'P')],
                    },
                ],
            },
            now: new Date('2026-12-23T01:00:00Z'),
            locale: 'en',
        };
        const run = await runOptionsAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare(options);

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        if (run.status !== 'done') throw new Error('expected done');
        expect(completeAnalysisHandoff(handoff.state, REPLY_TEXT)).toEqual({
            status: 'done',
            kind: 'options',
            result: run.result,
        });
    });
});
