import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runMarketWrap } from '@/application/marketWrap/runMarketWrap';
import { MARKET_PREOPEN_KR_PROMPT_VERSION } from '@/domain/marketWrap/marketPreopenKrPrompt';
import { MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION } from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import { MARKET_WRAP_KR_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapKrPrompt';
import { MARKET_WRAP_KR_REVIEW_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import {
    GOOD_KR_NARRATIVE,
    GOOD_KR_PREOPEN_NARRATIVE,
    EXPECTATION_WITH_FIGURES,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    narrativeReply,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const mockCall = callAnalysisAi as Mock;
const PASS = JSON.stringify({ verdict: 'pass', issues: [] });

function promptsOf(
    correlationId: string
): { system: string; prompt: string }[] {
    return mockCall.mock.calls
        .map(([options]) => options)
        .filter(options => options.correlationId === correlationId);
}

beforeEach(() => {
    mockCall.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

/** The attempt budget of `runMarketWrap`: the first draft and three rewrites. */
const MAX_ATTEMPTS = 4;

function scriptReplies(write: string): void {
    mockCall.mockImplementation(async (options: { correlationId: string }) =>
        options.correlationId.endsWith('-review') ? PASS : write
    );
}

describe('runMarketWrap with market kr', () => {
    it('publishes a Korean close article with the Korean prompts and versions', async () => {
        scriptReplies(narrativeReply(GOOD_KR_NARRATIVE));

        const result = await runMarketWrap(KR_WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.market).toBe('kr');
        expect(result.session).toBe('close');
        expect(result.narrative).toEqual(GOOD_KR_NARRATIVE);
        expect(result.promptVersions).toEqual({
            write: MARKET_WRAP_KR_PROMPT_VERSION,
            review: MARKET_WRAP_KR_REVIEW_PROMPT_VERSION,
        });
        const [write] = promptsOf('market:wrap');
        expect(write.system).toContain('Korean stock market (KRX');
        expect(write.prompt).toContain('Session: 12월 11일 (KRX)');
        const [review] = promptsOf('market:wrap-review');
        expect(review.system).toContain('Korean market (KRX) session data');
    });

    it('publishes a Korean pre-open note with the Korean pre-open prompts and versions', async () => {
        scriptReplies(narrativeReply(GOOD_KR_PREOPEN_NARRATIVE));

        const result = await runMarketWrap(KR_PREOPEN_INPUT);

        expect(result.status).toBe('published');
        expect(result.market).toBe('kr');
        expect(result.session).toBe('preopen');
        expect(result.promptVersions).toEqual({
            write: MARKET_PREOPEN_KR_PROMPT_VERSION,
            review: MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION,
        });
        expect(promptsOf('market:preopen')[0].system).toContain(
            'opens at 09:00 Korean time'
        );
        expect(promptsOf('market:preopen-review')[0].system).toContain(
            'pre-open data'
        );
    });

    it('rewrites up to the attempt budget, then falls back to data_only, on a Korean draft that fails the check', async () => {
        const formal = {
            ...GOOD_KR_NARRATIVE,
            summary: '코스피는 올랐습니다. 코스닥은 내렸어요.',
        };
        scriptReplies(narrativeReply(formal));

        const result = await runMarketWrap(KR_WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.market).toBe('kr');
        expect(promptsOf('market:wrap')).toHaveLength(MAX_ATTEMPTS);
    });

    it('reports market us for a U.S. input', async () => {
        scriptReplies(narrativeReply());
        const result = await runMarketWrap(WRAP_INPUT);
        expect(result.market).toBe('us');
    });

    it('throws on a programmer error before any model call', async () => {
        await expect(runMarketWrap({ ...WRAP_INPUT, fx: [] })).rejects.toThrow(
            'fx (This field is for a Korean'
        );
        await expect(
            runMarketWrap({
                ...KR_WRAP_INPUT,
                expectations: [
                    { ...EXPECTATION_WITH_FIGURES, trackRecord: ' ' },
                ],
            })
        ).rejects.toThrow('expectations[0].trackRecord');
        expect(mockCall).not.toHaveBeenCalled();
    });

    it('returns data_only without a model call when the day data is incomplete', async () => {
        const closeResult = await runMarketWrap({
            ...KR_WRAP_INPUT,
            indices: [],
        });
        expect(closeResult).toMatchObject({
            status: 'data_only',
            narrative: null,
            market: 'kr',
            session: 'close',
            verification: { attempts: [] },
        });
        const emptyValue = await runMarketWrap({
            ...KR_WRAP_INPUT,
            fx: [
                {
                    label: '원/달러 환율',
                    value: '',
                    changePct: null,
                    note: null,
                },
            ],
        });
        expect(emptyValue.status).toBe('data_only');
        const preopen = await runMarketWrap({
            ...KR_PREOPEN_INPUT,
            futures: [],
            usOvernight: undefined,
        });
        expect(preopen).toMatchObject({
            status: 'data_only',
            session: 'preopen',
            promptVersions: {
                write: MARKET_PREOPEN_KR_PROMPT_VERSION,
                review: MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION,
            },
        });
        expect(mockCall).not.toHaveBeenCalled();
    });
});
