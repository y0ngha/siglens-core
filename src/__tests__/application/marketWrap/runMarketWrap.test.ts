import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runMarketWrap } from '@/application/marketWrap/runMarketWrap';
import { MARKET_WRAP_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapPrompt';
import { MARKET_WRAP_REVIEW_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_WRAP_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import type { MarketWrapNarrative } from '@/domain/marketWrap/types';
import {
    GOOD_NARRATIVE,
    narrativeReply,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const mockCall = callAnalysisAi as Mock;

const PASS = JSON.stringify({ verdict: 'pass', issues: [] });
const FAIL = JSON.stringify({
    verdict: 'fail',
    issues: [
        {
            where: '1',
            kind: 'unsupported_fact',
            excerpt: '에너지 업종은 내렸어요',
            reason: 'REVIEWER-REASON-MARKER',
        },
    ],
});

/** A draft that fails the deterministic check: 합니다체. */
const FORMAL_NARRATIVE: MarketWrapNarrative = {
    ...GOOD_NARRATIVE,
    summary: '미국 증시는 엇갈렸습니다. 다우는 내렸어요.',
};

/** A draft whose only defect is soft: a fourth sentence in one paragraph. */
const CHOPPY_NARRATIVE: MarketWrapNarrative = {
    ...GOOD_NARRATIVE,
    paragraphs: GOOD_NARRATIVE.paragraphs.map((paragraph, index) =>
        index === 1
            ? {
                  ...paragraph,
                  body: `${paragraph.body} 기술 업종은 올랐어요. 에너지 업종은 내렸어요. 업종은 엇갈렸어요.`,
              }
            : paragraph
    ),
};

const WRITING_FAIL = JSON.stringify({
    verdict: 'fail',
    issues: [
        {
            where: '1',
            kind: 'writing',
            excerpt: '업종은 엇갈렸어요',
            reason: 'WRITING-REASON-MARKER',
        },
    ],
});

type Scripted = string | Error;

/** The attempt budget of `runMarketWrap`: the first draft and three rewrites. */
const MAX_ATTEMPTS = 4;

/** `count` copies of one scripted reply. */
function repeat(count: number, reply: Scripted): Scripted[] {
    return Array.from({ length: count }, () => reply);
}

/** Answers each call from a per-role queue, keyed by the call's correlationId. */
function script(writes: Scripted[], reviews: Scripted[]): void {
    const queues: Record<string, Scripted[]> = {
        'market:wrap': [...writes],
        'market:wrap-review': [...reviews],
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

describe('runMarketWrap', () => {
    it('publishes a draft that passes the check and the review in one round', async () => {
        script([narrativeReply()], [PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.narrative).toEqual(GOOD_NARRATIVE);
        expect(result.verification.attempts).toEqual([
            {
                narrative: GOOD_NARRATIVE,
                check: { ok: true, issues: [] },
                review: { verdict: 'pass', issues: [] },
            },
        ]);
        expect(result.model).toBe('deepseek-v4.1-flash');
        expect(result.promptVersions).toEqual({
            write: MARKET_WRAP_PROMPT_VERSION,
            review: MARKET_WRAP_REVIEW_PROMPT_VERSION,
        });
        expect(mockCall).toHaveBeenCalledTimes(2);
    });

    it('publishes natural down-day prose whose numbers are written without a sign', async () => {
        const narrative: MarketWrapNarrative = {
            summary:
                '12월 9일 미국 증시는 엇갈렸어요. 다우는 0.31% 내렸고, 에너지 업종은 1.10% 내렸어요.',
            paragraphs: GOOD_NARRATIVE.paragraphs,
        };
        script([narrativeReply(narrative)], [PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts[0].check).toEqual({
            ok: true,
            issues: [],
        });
        expect(mockCall).toHaveBeenCalledTimes(2);
    });

    it('rewrites once with the reviewer issues fed back, then publishes', async () => {
        script([narrativeReply(), narrativeReply()], [FAIL, PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts).toHaveLength(2);
        expect(result.verification.attempts[0].review?.verdict).toBe('fail');
        expect(result.verification.attempts[1].review?.verdict).toBe('pass');
        const [first, second] = callsOf('market:wrap');
        expect(first.prompt).not.toContain('REVIEWER-REASON-MARKER');
        expect(second.prompt).toContain(
            'paragraphs[1] (unsupported_fact): 에너지 업종은 내렸어요 | REVIEWER-REASON-MARKER'
        );
    });

    it('rewrites once on a writing-only draft and feeds the previous draft back with the keep-everything-else rule', async () => {
        script(
            [narrativeReply(CHOPPY_NARRATIVE), narrativeReply()],
            [PASS, PASS]
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.narrative).toEqual(GOOD_NARRATIVE);
        const [, second] = callsOf('market:wrap');
        expect(second.prompt).toContain('Previous draft:');
        expect(second.prompt).toContain(CHOPPY_NARRATIVE.summary);
        expect(second.prompt).toContain('(writing): ');
        expect(second.prompt).toContain(
            'Fix only these and keep everything else'
        );
        expect(second.system).toContain('change only the flagged spots');
        expect(second.system).toContain('Keep every other fact');
    });

    it('publishes on the final attempt when only writing issues remain, keeping them in verification', async () => {
        script(
            repeat(MAX_ATTEMPTS, narrativeReply(CHOPPY_NARRATIVE)),
            repeat(MAX_ATTEMPTS, WRITING_FAIL)
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.narrative).toEqual(CHOPPY_NARRATIVE);
        expect(result.verification.attempts).toHaveLength(MAX_ATTEMPTS);
        const last = result.verification.attempts[MAX_ATTEMPTS - 1];
        expect(last.check?.issues.map(i => i.kind)).toEqual(['writing']);
        expect(last.review?.issues.map(i => i.kind)).toEqual(['writing']);
        expect(result.verification.trimmed).toEqual({
            attempt: MAX_ATTEMPTS - 1,
            removed: [],
        });
    });

    it('publishes an earlier draft without blocking issues when the last one has one', async () => {
        script(repeat(MAX_ATTEMPTS, narrativeReply(CHOPPY_NARRATIVE)), [
            ...repeat(MAX_ATTEMPTS - 1, WRITING_FAIL),
            FAIL,
        ]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.narrative).toEqual(CHOPPY_NARRATIVE);
        expect(result.verification.trimmed).toEqual({
            attempt: MAX_ATTEMPTS - 2,
            removed: [],
        });
    });

    it('publishes the draft without the flagged sentence when every draft has a blocking issue', async () => {
        const flagged = JSON.stringify({
            verdict: 'fail',
            issues: [
                {
                    where: '1',
                    kind: 'unsupported_fact',
                    excerpt: '러셀 2000은 1.2% 올랐어요',
                    reason: 'REVIEWER-REASON-MARKER',
                },
            ],
        });
        script(
            repeat(MAX_ATTEMPTS, narrativeReply()),
            repeat(MAX_ATTEMPTS, flagged)
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.narrative?.paragraphs[1].body).toBe(
            '기술 업종이 올랐고 에너지 업종은 내렸어요.'
        );
        expect(result.verification.trimmed).toEqual({
            attempt: MAX_ATTEMPTS - 1,
            removed: ['러셀 2000은 1.2% 올랐어요.'],
        });
        expect(result.verification.attempts).toHaveLength(MAX_ATTEMPTS);
    });

    it('does not publish a writing-only first attempt without trying a rewrite', async () => {
        script(
            [narrativeReply(CHOPPY_NARRATIVE), narrativeReply()],
            [PASS, PASS]
        );

        await runMarketWrap(WRAP_INPUT);

        expect(callsOf('market:wrap')).toHaveLength(2);
    });

    it('rewrites with the deterministic issues when the first draft fails the check', async () => {
        script(
            [narrativeReply(FORMAL_NARRATIVE), narrativeReply()],
            [PASS, PASS]
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts[0].check?.ok).toBe(false);
        expect(callsOf('market:wrap')[1].prompt).toContain('summary (tone): ');
    });

    it('keeps rewriting after a failed rewrite and publishes the third draft that passes', async () => {
        script(repeat(3, narrativeReply()), [FAIL, FAIL, PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts).toHaveLength(3);
        expect(callsOf('market:wrap')[2].prompt).toContain(
            'REVIEWER-REASON-MARKER'
        );
    });

    it('falls to data_only when no draft stands without its flagged text', async () => {
        script(
            repeat(MAX_ATTEMPTS, narrativeReply()),
            repeat(MAX_ATTEMPTS, FAIL)
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.narrative).toBeNull();
        expect(result.verification.attempts).toHaveLength(MAX_ATTEMPTS);
        expect(mockCall).toHaveBeenCalledTimes(MAX_ATTEMPTS * 2);
    });

    it('makes no attempt past the budget after failed rewrites', async () => {
        script(
            repeat(MAX_ATTEMPTS, narrativeReply(FORMAL_NARRATIVE)),
            repeat(MAX_ATTEMPTS, PASS)
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(callsOf('market:wrap')).toHaveLength(MAX_ATTEMPTS);
    });

    it('writes afresh when the review reply cannot be read, then publishes', async () => {
        script(repeat(2, narrativeReply()), ['this is not JSON', PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.trimmed).toBeUndefined();
        expect(result.verification.attempts[0].review).toEqual({
            verdict: 'fail',
            issues: [],
        });
        const [first, second] = callsOf('market:wrap');
        expect(second.prompt).toEqual(first.prompt);
    });

    it('is data_only when no review reply can be read', async () => {
        script(
            repeat(MAX_ATTEMPTS, narrativeReply()),
            repeat(MAX_ATTEMPTS, 'this is not JSON')
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.narrative).toBeNull();
        expect(mockCall).toHaveBeenCalledTimes(MAX_ATTEMPTS * 2);
    });

    it('treats a review callAnalysisAi gave up parsing (SyntaxError) as an unreadable review', async () => {
        script(
            repeat(MAX_ATTEMPTS, narrativeReply()),
            repeat(MAX_ATTEMPTS, new SyntaxError('Unexpected token'))
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.verification.attempts[0].review).toEqual({
            verdict: 'fail',
            issues: [],
        });
        expect(console.warn).toHaveBeenCalledWith(
            '[RunMarketWrap]',
            'Reply was not parseable JSON',
            expect.objectContaining({ correlationId: 'market:wrap-review' })
        );
    });

    it('rewrites when the first reply holds no usable article, then publishes', async () => {
        script([new SyntaxError('Unexpected token'), narrativeReply()], [PASS]);

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts[0]).toEqual({
            narrative: null,
            check: null,
            review: null,
        });
        expect(callsOf('market:wrap-review')).toHaveLength(1);
        expect(callsOf('market:wrap')[1].prompt).toContain(
            'The reply had no usable article'
        );
    });

    it('is data_only when no reply holds a usable article, without calling the reviewer', async () => {
        script(
            [
                '{"summary":"","paragraphs":[]}',
                ...repeat(MAX_ATTEMPTS - 1, 'nonsense'),
            ],
            []
        );

        const result = await runMarketWrap(WRAP_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.verification.attempts).toEqual(
            Array.from({ length: MAX_ATTEMPTS }, () => ({
                narrative: null,
                check: null,
                review: null,
            }))
        );
        expect(callsOf('market:wrap-review')).toHaveLength(0);
    });

    describe('provider errors', () => {
        const outage = Object.assign(new Error('DeepSeek 503'), {
            status: 503,
        });

        it('propagates a writer outage', async () => {
            script([outage], []);
            await expect(runMarketWrap(WRAP_INPUT)).rejects.toBe(outage);
            expect(mockCall).toHaveBeenCalledTimes(1);
        });

        it('propagates a reviewer outage instead of reading it as a failed review', async () => {
            script([narrativeReply()], [outage]);
            await expect(runMarketWrap(WRAP_INPUT)).rejects.toBe(outage);
        });

        it('propagates a rewrite outage', async () => {
            script([narrativeReply(), outage], [FAIL]);
            await expect(runMarketWrap(WRAP_INPUT)).rejects.toBe(outage);
        });
    });

    describe('call shape', () => {
        beforeEach(async () => {
            script([narrativeReply()], [PASS]);
            await runMarketWrap(WRAP_INPUT, { signal: AbortSignal.abort() });
        });

        it.each(['market:wrap', 'market:wrap-review'])(
            '%s uses the flash model with reasoning off, the server key and no provider fallback',
            correlationId => {
                const [options] = callsOf(correlationId);
                expect(options.model).toBe('deepseek-v4.1-flash');
                expect(options.reasoning).toBe(false);
                expect(options.fallbackOnProviderFailure).toBe(false);
                expect(options.tier).toBeUndefined();
                expect(options.userApiKey).toBeUndefined();
                expect(options.keyPolicy).toBeUndefined();
            }
        );

        it('sends the writer and reviewer prompts with their own schema and a stable seed', () => {
            const [write] = callsOf('market:wrap');
            const [review] = callsOf('market:wrap-review');
            expect(write.responseSchema).toBe(MARKET_WRAP_RESPONSE_SCHEMA);
            expect(review.responseSchema).toBe(
                MARKET_WRAP_REVIEW_RESPONSE_SCHEMA
            );
            expect(write.system).toContain(
                'You write the daily after-the-close wrap-up'
            );
            expect(review.system).toContain('fact-checking editor');
            expect(write.prompt).toContain('# Session data');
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
