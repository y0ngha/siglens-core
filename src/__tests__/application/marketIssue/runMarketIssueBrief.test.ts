import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runMarketIssueBrief } from '@/application/marketIssue/runMarketIssueBrief';
import type { MarketIssueBrief } from '@/domain/marketIssue/briefTypes';
import { MARKET_ISSUE_BRIEF_PROMPT_VERSION } from '@/domain/marketIssue/marketIssueBriefPrompt';
import { MARKET_ISSUE_BRIEF_REVIEW_PROMPT_VERSION } from '@/domain/marketIssue/marketIssueBriefReviewPrompt';
import {
    MARKET_ISSUE_BRIEF_RESPONSE_SCHEMA,
    MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketIssue/marketIssueBriefSchemas';
import {
    BRIEF_INPUT,
    briefReply,
    GOOD_BRIEF,
} from '@/__tests__/domain/marketIssue/marketIssueBriefFixtures';

const mockCall = callAnalysisAi as Mock;

const PASS = JSON.stringify({ verdict: 'pass', issues: [] });
const FAIL = JSON.stringify({
    verdict: 'fail',
    issues: [
        {
            where: 'summary',
            kind: 'unsupported_fact',
            excerpt: '상원이 임시 예산안 표결 일정을 잡았다고',
            reason: 'REVIEWER-REASON-MARKER',
        },
    ],
});

/** A draft that fails the deterministic check: 합니다체. */
const FORMAL_BRIEF: MarketIssueBrief = {
    ...GOOD_BRIEF,
    summary:
        '미국 연방정부가 일부 기능을 멈췄습니다.\n로이터는 상원이 임시 예산안 표결 일정을 잡았다고 전했어요.\nS&P 500 선물은 0.9% 내렸어요.',
};

/** A draft whose only defect is soft: a line of three sentences. */
const CHOPPY_BRIEF: MarketIssueBrief = {
    ...GOOD_BRIEF,
    summary: `${GOOD_BRIEF.summary} 상원은 표결을 잡았어요. 표결은 내일이에요.`,
};

const WRITING_FAIL = JSON.stringify({
    verdict: 'fail',
    issues: [
        {
            where: 'summary',
            kind: 'writing',
            excerpt: '상원은 표결을 잡았어요',
            reason: 'WRITING-REASON-MARKER',
        },
    ],
});

type Scripted = string | Error;

/** Answers each call from a per-role queue, keyed by the call's correlationId. */
function script(writes: Scripted[], reviews: Scripted[]): void {
    const queues: Record<string, Scripted[]> = {
        'market:issue-brief': [...writes],
        'market:issue-brief-review': [...reviews],
    };
    mockCall.mockImplementation(async (options: { correlationId: string }) => {
        const next = queues[options.correlationId]?.shift();
        if (next === undefined)
            throw new Error(`unscripted call ${options.correlationId}`);
        if (next instanceof Error) throw next;
        return next;
    });
}

function callsOf(correlationId: string) {
    return mockCall.mock.calls
        .map(([options]) => options)
        .filter(options => options.correlationId === correlationId);
}

beforeEach(() => {
    mockCall.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('runMarketIssueBrief', () => {
    it('rewrites a writing-only draft with the previous draft fed back, then publishes', async () => {
        script([briefReply(CHOPPY_BRIEF), briefReply()], [PASS, PASS]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.brief).toEqual(GOOD_BRIEF);
        const [, second] = callsOf('market:issue-brief');
        expect(second.prompt).toContain('Previous draft:');
        expect(second.prompt).toContain(CHOPPY_BRIEF.summary);
        expect(second.system).toContain('change only the flagged spots');
    });

    it('publishes on the final attempt when only writing issues remain', async () => {
        script(
            [briefReply(CHOPPY_BRIEF), briefReply(CHOPPY_BRIEF)],
            [WRITING_FAIL, WRITING_FAIL]
        );

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.brief).toEqual(CHOPPY_BRIEF);
        expect(
            result.verification.attempts[1].check?.issues.map(i => i.kind)
        ).toEqual(['writing']);
    });

    it('is rejected on the final attempt when a blocking issue sits next to a writing one', async () => {
        script(
            [briefReply(CHOPPY_BRIEF), briefReply(CHOPPY_BRIEF)],
            [WRITING_FAIL, FAIL]
        );

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.brief).toBeNull();
    });

    it('publishes a draft that passes the check and the review in one round', async () => {
        script([briefReply()], [PASS]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.brief).toEqual(GOOD_BRIEF);
        expect(result.verification.attempts).toEqual([
            {
                brief: GOOD_BRIEF,
                check: { ok: true, issues: [] },
                review: { verdict: 'pass', issues: [] },
            },
        ]);
        expect(result.model).toBe('deepseek-v4.1-pro');
        expect(result.promptVersions).toEqual({
            write: MARKET_ISSUE_BRIEF_PROMPT_VERSION,
            review: MARKET_ISSUE_BRIEF_REVIEW_PROMPT_VERSION,
        });
        expect(mockCall).toHaveBeenCalledTimes(2);
    });

    it('rewrites once with the reviewer issues fed back, then publishes', async () => {
        script([briefReply(), briefReply()], [FAIL, PASS]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts).toHaveLength(2);
        const [first, second] = callsOf('market:issue-brief');
        expect(first.prompt).not.toContain('REVIEWER-REASON-MARKER');
        expect(second.prompt).toContain(
            'summary (unsupported_fact): 상원이 임시 예산안 표결 일정을 잡았다고 | REVIEWER-REASON-MARKER'
        );
    });

    it('rewrites with the deterministic issues when the first draft fails the check', async () => {
        script([briefReply(FORMAL_BRIEF), briefReply()], [PASS, PASS]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts[0].check?.ok).toBe(false);
        expect(callsOf('market:issue-brief')[1].prompt).toContain(
            'summary (tone): '
        );
    });

    it('does not publish a draft the reviewer passed when the check found something', async () => {
        script(
            [briefReply(FORMAL_BRIEF), briefReply(FORMAL_BRIEF)],
            [PASS, PASS]
        );

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.brief).toBeNull();
        expect(callsOf('market:issue-brief')).toHaveLength(2);
    });

    it('is rejected when the rewrite fails the review too', async () => {
        script([briefReply(), briefReply()], [FAIL, FAIL]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.brief).toBeNull();
        expect(result.verification.attempts).toHaveLength(2);
        expect(mockCall).toHaveBeenCalledTimes(4);
    });

    it('fails closed without a rewrite when the review reply cannot be read', async () => {
        script([briefReply()], ['this is not JSON']);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.verification.attempts[0].review).toEqual({
            verdict: 'fail',
            issues: [],
        });
        expect(mockCall).toHaveBeenCalledTimes(2);
    });

    it('treats a review callAnalysisAi gave up parsing (SyntaxError) as an unreadable review', async () => {
        script([briefReply()], [new SyntaxError('Unexpected token')]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(console.warn).toHaveBeenCalledWith(
            '[RunMarketIssueBrief]',
            'Reply was not parseable JSON',
            expect.objectContaining({
                correlationId: 'market:issue-brief-review',
            })
        );
    });

    it('rewrites when the first reply holds no usable brief, then publishes', async () => {
        script([new SyntaxError('Unexpected token'), briefReply()], [PASS]);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts[0]).toEqual({
            brief: null,
            check: null,
            review: null,
        });
        expect(callsOf('market:issue-brief-review')).toHaveLength(1);
        expect(callsOf('market:issue-brief')[1].prompt).toContain(
            'The reply had no usable brief'
        );
    });

    it('is rejected without calling the reviewer when neither reply holds a usable brief', async () => {
        script(['{"title":"","summary":"","sourceIds":[]}', 'nonsense'], []);

        const result = await runMarketIssueBrief(BRIEF_INPUT);

        expect(result.status).toBe('rejected');
        expect(callsOf('market:issue-brief-review')).toHaveLength(0);
    });

    describe('provider errors', () => {
        const outage = Object.assign(new Error('DeepSeek 503'), {
            status: 503,
        });

        it('propagates a writer outage', async () => {
            script([outage], []);
            await expect(runMarketIssueBrief(BRIEF_INPUT)).rejects.toBe(outage);
            expect(mockCall).toHaveBeenCalledTimes(1);
        });

        it('propagates a reviewer outage instead of reading it as a failed review', async () => {
            script([briefReply()], [outage]);
            await expect(runMarketIssueBrief(BRIEF_INPUT)).rejects.toBe(outage);
        });

        it('propagates a rewrite outage', async () => {
            script([briefReply(), outage], [FAIL]);
            await expect(runMarketIssueBrief(BRIEF_INPUT)).rejects.toBe(outage);
        });
    });

    describe('call shape', () => {
        beforeEach(async () => {
            script([briefReply()], [PASS]);
            await runMarketIssueBrief(BRIEF_INPUT, {
                signal: AbortSignal.abort(),
            });
        });

        it.each(['market:issue-brief', 'market:issue-brief-review'])(
            '%s uses the pro model with reasoning on, the server key and no provider fallback',
            correlationId => {
                const [options] = callsOf(correlationId);
                expect(options.model).toBe('deepseek-v4.1-pro');
                expect(options.reasoning).toBe(true);
                expect(options.fallbackOnProviderFailure).toBe(false);
                expect(options.tier).toBeUndefined();
                expect(options.userApiKey).toBeUndefined();
                expect(options.keyPolicy).toBeUndefined();
            }
        );

        it('sends the writer and reviewer prompts with their own schema and a stable seed', () => {
            const [write] = callsOf('market:issue-brief');
            const [review] = callsOf('market:issue-brief-review');
            expect(write.responseSchema).toBe(
                MARKET_ISSUE_BRIEF_RESPONSE_SCHEMA
            );
            expect(review.responseSchema).toBe(
                MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA
            );
            expect(write.system).toContain('brief of one major market issue');
            expect(review.system).toContain('fact-checking editor');
            expect(write.prompt).toContain('# Issue data');
            expect(review.prompt).toContain('# Draft');
            expect(Number.isInteger(write.seed)).toBe(true);
            expect(write.seed).not.toBe(review.seed);
        });

        it('forwards the abort signal', () => {
            for (const [options] of mockCall.mock.calls) {
                expect(options.signal?.aborted).toBe(true);
            }
        });
    });
});
