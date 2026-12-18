import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runMarketWrap } from '@/application/marketWrap/runMarketWrap';
import type { RunMarketWrapResult } from '@/application/marketWrap/types';
import type {
    MarketWrapPreopenTopic,
    MarketWrapSessionInput,
    MarketWrapTopic,
} from '@/domain/marketWrap/types';
import { MARKET_PREOPEN_PROMPT_VERSION } from '@/domain/marketWrap/marketPreopenPrompt';
import { MARKET_PREOPEN_REVIEW_PROMPT_VERSION } from '@/domain/marketWrap/marketPreopenReviewPrompt';
import {
    MARKET_PREOPEN_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import {
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    PREOPEN_INPUT,
    WRAP_INPUT,
    narrativeReply,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const mockCall = callAnalysisAi as Mock;

const PASS = JSON.stringify({ verdict: 'pass', issues: [] });
const FAIL = JSON.stringify({
    verdict: 'fail',
    issues: [
        {
            where: '0',
            kind: 'unsupported_fact',
            excerpt: '높게',
            reason: 'REVIEWER-REASON-MARKER',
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

function script(writes: Scripted[], reviews: Scripted[]): void {
    const queues: Record<string, Scripted[]> = {
        'market:preopen': [...writes],
        'market:preopen-review': [...reviews],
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

describe('runMarketWrap for a pre-open input', () => {
    it('publishes a pre-open draft and carries the session and its own versions', async () => {
        script([narrativeReply(GOOD_PREOPEN_NARRATIVE)], [PASS]);

        const result = await runMarketWrap(PREOPEN_INPUT);

        expect(result.session).toBe('preopen');
        expect(result.status).toBe('published');
        expect(result.narrative).toEqual(GOOD_PREOPEN_NARRATIVE);
        expect(result.promptVersions).toEqual({
            write: MARKET_PREOPEN_PROMPT_VERSION,
            review: MARKET_PREOPEN_REVIEW_PROMPT_VERSION,
        });
        expect(result.model).toBe('deepseek-v4.1-flash');
        expect(mockCall).toHaveBeenCalledTimes(2);
    });

    it('calls the pre-open writer prompt and schema, then the pre-open reviewer', async () => {
        script([narrativeReply(GOOD_PREOPEN_NARRATIVE)], [PASS]);

        await runMarketWrap(PREOPEN_INPUT);

        const [write] = callsOf('market:preopen');
        expect(write.system).toContain('pre-open note');
        expect(write.prompt).toContain('# Pre-open data');
        expect(write.responseSchema).toBe(MARKET_PREOPEN_RESPONSE_SCHEMA);
        expect(write.reasoning).toBe(false);
        expect(write.fallbackOnProviderFailure).toBe(false);
        const [review] = callsOf('market:preopen-review');
        expect(review.system).toContain('pre-open data');
        expect(review.prompt).toContain('# Draft');
        expect(review.responseSchema).toBe(MARKET_WRAP_REVIEW_RESPONSE_SCHEMA);
        expect(callsOf('market:wrap')).toHaveLength(0);
    });

    it('rewrites once with the reviewer issues fed back, then publishes', async () => {
        script(
            [
                narrativeReply(GOOD_PREOPEN_NARRATIVE),
                narrativeReply(GOOD_PREOPEN_NARRATIVE),
            ],
            [FAIL, PASS]
        );

        const result = await runMarketWrap(PREOPEN_INPUT);

        expect(result.status).toBe('published');
        expect(result.verification.attempts).toHaveLength(2);
        const [, second] = callsOf('market:preopen');
        expect(second.prompt).toContain('REVIEWER-REASON-MARKER');
        expect(second.prompt).toContain('Previous draft:');
    });

    it('treats a reply with only close topics as an unusable draft, then data_only', async () => {
        script(repeat(MAX_ATTEMPTS, narrativeReply(GOOD_NARRATIVE)), []);

        const result = await runMarketWrap(PREOPEN_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.narrative).toBeNull();
        expect(result.session).toBe('preopen');
        const [, second] = callsOf('market:preopen');
        expect(second.prompt).toContain('2 to 5 paragraphs');
        expect(callsOf('market:preopen-review')).toHaveLength(0);
    });

    it('ends in data_only when the check keeps failing', async () => {
        const formal = {
            ...GOOD_PREOPEN_NARRATIVE,
            summary: '선물은 높게 거래됩니다.',
        };
        script(
            repeat(MAX_ATTEMPTS, narrativeReply(formal)),
            repeat(MAX_ATTEMPTS, PASS)
        );

        const result = await runMarketWrap(PREOPEN_INPUT);

        expect(result.status).toBe('data_only');
        expect(result.verification.attempts[0].check?.issues[0].kind).toBe(
            'tone'
        );
    });
});

describe('runMarketWrap for a close input', () => {
    it('reports session close, with or without the field, and the close versions', async () => {
        const queues: Record<string, string[]> = {
            'market:wrap': [narrativeReply(), narrativeReply()],
            'market:wrap-review': [PASS, PASS],
        };
        mockCall.mockImplementation(
            async (options: { correlationId: string }) =>
                queues[options.correlationId].shift()
        );

        const implicit = await runMarketWrap(WRAP_INPUT);
        const explicit = await runMarketWrap({
            ...WRAP_INPUT,
            session: 'close',
        });

        expect(implicit.session).toBe('close');
        expect(explicit.session).toBe('close');
        expect(implicit.promptVersions).not.toEqual({
            write: MARKET_PREOPEN_PROMPT_VERSION,
            review: MARKET_PREOPEN_REVIEW_PROMPT_VERSION,
        });
        expect(callsOf('market:preopen')).toHaveLength(0);
    });
});

describe('runMarketWrap result typing by session', () => {
    it('keeps MarketWrapTopic for a close input and the pre-open topics for a pre-open one', () => {
        type Topic<S extends 'close' | 'preopen'> = NonNullable<
            RunMarketWrapResult<S>['narrative']
        >['paragraphs'][number]['topic'];
        expectTypeOf<Topic<'close'>>().toEqualTypeOf<MarketWrapTopic>();
        expectTypeOf<
            Topic<'preopen'>
        >().toEqualTypeOf<MarketWrapPreopenTopic>();
        expectTypeOf<RunMarketWrapResult>().toEqualTypeOf<
            RunMarketWrapResult<'close'>
        >();
        expectTypeOf(runMarketWrap)
            .parameter(0)
            .toEqualTypeOf<MarketWrapSessionInput>();
    });
});
