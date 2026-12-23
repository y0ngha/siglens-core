import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import {
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import {
    emptySnapshot,
    quarter,
    shortInterestSeries,
    shortVolumeSeries,
    topHolders,
} from '../../fixtures/investorFlows';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { prepareInvestorFlowsHandoff } from '@/application/investorFlows/investorFlowsHandoff';
import { runInvestorFlowsAnalysis } from '@/application/investorFlows/runInvestorFlowsAnalysis';
import type { InvestorFlowsHandoffOptions } from '@/application/investorFlows/types';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { INVESTOR_FLOWS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';

const mockCallAnalysisAi = callAnalysisAi as Mock;

const flowsQuarter = quarter({
    holders: 106_000,
    newHolders: 7000,
    exited: 1000,
    netShareChange: 35_000_000,
});
const snapshot = emptySnapshot({
    institutional: {
        quarters: [flowsQuarter],
        topHolders: topHolders(10, 8, 0),
        topHoldersPeriod: flowsQuarter.period,
    },
    shortInterest: shortInterestSeries(12_000_000, 9_000_000),
    shortVolume: shortVolumeSeries(1),
});

const getInvestorFlowsSnapshot = vi.fn();
const OPTIONS: InvestorFlowsHandoffOptions = {
    symbol: 'AAPL',
    dataProvider: { getInvestorFlowsSnapshot },
};

const REPLY = {
    summaryKo: '기관이 순매수했어요.',
    axisInterpretations: [
        { axis: 'institutional', interpretationKo: '늘었어요.' },
    ],
    keySignalsKo: ['신호'],
    risksKo: ['위험'],
    dataNotesKo: ['참고용이에요.'],
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: InvestorFlowsHandoffOptions = OPTIONS) {
    const handoff = await prepareInvestorFlowsHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('investor flows handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
        getInvestorFlowsSnapshot.mockResolvedValue(snapshot);
    });

    it.each([
        ['the defaults', {}],
        [
            'another locale and a squeeze context',
            {
                locale: 'en' as const,
                squeezeContext: {
                    dailyBars: Array.from({ length: 60 }, (_, i) => ({
                        date: new Date(Date.UTC(2026, 8, 1) + i * 86_400_000)
                            .toISOString()
                            .slice(0, 10),
                        close: 100 + i * 2,
                        volume: 1_000_000 * (1 + (i % 9)),
                    })),
                },
            },
        ],
        [
            'the non-commercial sources off',
            { includeFinraData: false, includeExchangeLists: false },
        ],
    ])(
        'with %s hands out the messages runInvestorFlowsAnalysis sends and finishes the reply the same way',
        async (_name, override) => {
            const options = { ...OPTIONS, ...override };
            const run = await runInvestorFlowsAnalysis({
                ...options,
                modelId: 'gemini-3.5-flash-lite',
                cache: null,
            });
            const handoff = await prepare(options);

            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.prompt);
            expect(handoff.responseSchema).toBe(sent.responseSchema);
            expect(handoff.promptVersion).toBe(
                INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION
            );
            const completed = completeAnalysisHandoff(
                handoff.state,
                REPLY_TEXT
            );
            if (run.status !== 'done') throw new Error('expected done');
            expect(completed).toEqual({
                status: 'done',
                kind: 'investorFlows',
                result: run.result,
                scorecard: run.scorecard,
            });
            expect(JSON.stringify(completed)).toContain(
                JSON.stringify({
                    result: run.result,
                    scorecard: run.scorecard,
                }).slice(1)
            );
            expect(handoff.scorecard).toEqual(run.scorecard);
        }
    );

    it('leaves the exchange lists out when only they are switched off', async () => {
        getInvestorFlowsSnapshot.mockResolvedValue({
            ...snapshot,
            thresholdList: {
                listed: true,
                consecutiveDays: 7,
                firstListedDate: '2026-12-10',
                markets: ['Nasdaq'],
            },
        });
        const options = { ...OPTIONS, includeExchangeLists: false };
        await runInvestorFlowsAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const handoff = await prepare(options);

        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect(handoff.system).toBe(sent.system);
        expect(handoff.prompt).toBe(sent.prompt);
        expect((await prepare()).prompt).not.toBe(handoff.prompt);
    });

    it.each([
        ['no snapshot', null],
        ['a snapshot with every axis insufficient', emptySnapshot({})],
    ])('returns no_data for %s', async (_name, value) => {
        getInvestorFlowsSnapshot.mockResolvedValue(value);
        await expect(prepareInvestorFlowsHandoff(OPTIONS)).resolves.toEqual({
            status: 'no_data',
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('returns fetch_failed when the snapshot cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {});
        getInvestorFlowsSnapshot.mockRejectedValueOnce(new Error('down'));
        await expect(
            prepareInvestorFlowsHandoff(OPTIONS)
        ).resolves.toMatchObject({ status: 'error', code: 'fetch_failed' });
    });

    it('stores the scorecard: a change needs a new HANDOFF_STATE_VERSION', async () => {
        const { state, scorecard } = await prepare();
        const stored = parseStored(state);
        expect(stored).toMatchObject({
            stateVersion: 2,
            kind: 'investorFlows',
        });
        expect(Object.keys(stored.completion)).toEqual(['scorecard']);
        expect(Object.keys(stored.completion.scorecard as object)).toEqual(
            Object.keys(scorecard)
        );
        expect(Object.keys(scorecard).sort()).toMatchInlineSnapshot(`
          [
            "composite",
            "dilution",
            "freshness",
            "insider",
            "institutional",
            "largeHolders",
            "market",
            "short",
            "squeezeRisk",
          ]
        `);
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expectRejectedReplies(
            state,
            INVESTOR_FLOWS_RESPONSE_SCHEMA,
            REPLY,
            'summaryKo'
        );
    });

    it('refuses a state it cannot finish', async () => {
        const { state } = await prepare();
        expectStaleStates(state, REPLY_TEXT, {
            kind: 'options',
            completion: {},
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
            'only empty axis entries',
            { summaryKo: '', axisInterpretations: [{}] },
        ],
        [
            'only blank texts',
            {
                summaryKo: ' ',
                axisInterpretations: [
                    { axis: 'institutional', interpretationKo: ' ' },
                ],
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
});
