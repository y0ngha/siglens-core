import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { DEEPSEEK_V4_1_PRO_MODEL } from '@/application/chat/constants';
import type {
    MarketWrapAttempt,
    RunMarketWrapOptions,
    RunMarketWrapResult,
} from '@/application/marketWrap/types';
import { decideMarketWrapOutcome } from '@/domain/marketWrap/decideMarketWrapOutcome';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import {
    buildMarketWrapPrompt,
    MARKET_WRAP_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapPrompt';
import {
    buildMarketWrapReviewPrompt,
    MARKET_WRAP_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_WRAP_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import { normalizeMarketWrap } from '@/domain/marketWrap/normalizeMarketWrap';
import { normalizeMarketWrapReview } from '@/domain/marketWrap/normalizeMarketWrapReview';
import type {
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapNarrative,
    MarketWrapPrompt,
    MarketWrapReview,
} from '@/domain/marketWrap/types';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';

const LOG_TAG = '[RunMarketWrap]' as const;

/** The first draft and at most one rewrite. */
const MAX_ATTEMPTS = 2;

const WRITE_CORRELATION_ID = 'market:wrap';
const REVIEW_CORRELATION_ID = 'market:wrap-review';

/** Fed back to the writer when its reply held no usable article. */
const UNUSABLE_DRAFT_ISSUE: MarketWrapIssue = {
    where: 'summary',
    kind: 'other',
    excerpt: '',
    reason: 'The reply had no usable article. Return a summary and 3 to 6 paragraphs, each with a topic, a body and sourceIds.',
};

/**
 * One model call of the wrap-up. Same shape for the writer and the reviewer:
 * the premium DeepSeek model with reasoning on, the server key (the model is a
 * member-class model, so an absent `tier` selects it), and **no provider
 * fallback** — a DeepSeek outage must surface as an error for the caller to
 * retry, not silently move the article to another vendor.
 */
function callModel(
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined
): Promise<string> {
    const full = `${prompt.system}\n\n${prompt.dynamic}`;
    return callAnalysisAi({
        prompt: prompt.dynamic,
        model: DEEPSEEK_V4_1_PRO_MODEL,
        reasoning: true,
        fallbackOnProviderFailure: false,
        system: prompt.system,
        responseSchema,
        seed: analysisSeed(full),
        signal,
        correlationId,
    });
}

/**
 * Runs `callModel` and hands the raw reply to `normalize`, treating a reply that
 * cannot be turned into JSON (`SyntaxError`, which `callAnalysisAi` has already
 * retried once) as the normalizer's empty case. Every other error — provider
 * outage, abort, missing key — propagates.
 */
async function callAndNormalize<T>(
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined,
    normalize: (raw: unknown) => T
): Promise<T> {
    try {
        return normalize(
            await callModel(prompt, responseSchema, correlationId, signal)
        );
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.warn(LOG_TAG, 'Reply was not parseable JSON', {
            correlationId,
            message: error.message,
        });
        return normalize(null);
    }
}

async function runAttempt(
    input: MarketWrapInput,
    previousIssues: readonly MarketWrapIssue[] | undefined,
    signal: AbortSignal | undefined
): Promise<MarketWrapAttempt> {
    const narrative: MarketWrapNarrative | null = await callAndNormalize(
        buildMarketWrapPrompt(input, previousIssues),
        MARKET_WRAP_RESPONSE_SCHEMA,
        WRITE_CORRELATION_ID,
        signal,
        normalizeMarketWrap
    );
    if (narrative === null) return { narrative, check: null, review: null };
    const check = checkMarketWrapDraft(narrative, input);
    const review: MarketWrapReview = await callAndNormalize(
        buildMarketWrapReviewPrompt(input, narrative),
        MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
        REVIEW_CORRELATION_ID,
        signal,
        normalizeMarketWrapReview
    );
    return { narrative, check, review };
}

/**
 * Writes the after-the-close wrap-up of one session: compose, deterministic
 * check, review, and at most one rewrite with the found issues fed back.
 *
 * Both model calls use `deepseek-v4.1-pro` with reasoning on, the server key and
 * no provider fallback. The reviewer is the same model as the writer with a
 * different prompt, so it fails closed: a reply it cannot read counts as `fail`.
 * There is no cache; the caller runs this once per session.
 *
 * Returns `published` with the approved narrative, or `data_only` (`narrative:
 * null`) when no draft passed both the check and the review within two attempts.
 * A draft that cannot be parsed counts as a failed attempt.
 *
 * @param input - The session data, display-ready. Every number the narrative may
 * contain must be printed in it.
 * @param options - `signal` aborts the in-flight call.
 * @returns The status, narrative, per-attempt verification, model and prompt
 * versions.
 * @throws If the AI provider call fails (network, 5xx, abort, missing server key).
 */
export async function runMarketWrap(
    input: MarketWrapInput,
    options: RunMarketWrapOptions = {}
): Promise<RunMarketWrapResult> {
    const attempts: MarketWrapAttempt[] = [];
    let previousIssues: readonly MarketWrapIssue[] | undefined;
    const meta: Pick<RunMarketWrapResult, 'model' | 'promptVersions'> = {
        model: DEEPSEEK_V4_1_PRO_MODEL,
        promptVersions: {
            write: MARKET_WRAP_PROMPT_VERSION,
            review: MARKET_WRAP_REVIEW_PROMPT_VERSION,
        },
    };

    for (let round = 0; round < MAX_ATTEMPTS; round++) {
        const attempt = await runAttempt(input, previousIssues, options.signal);
        attempts.push(attempt);
        if (
            attempt.narrative === null ||
            attempt.check === null ||
            attempt.review === null
        ) {
            previousIssues = [UNUSABLE_DRAFT_ISSUE];
            continue;
        }
        const outcome = decideMarketWrapOutcome(attempt.check, attempt.review);
        if (outcome === 'publish') {
            return {
                status: 'published',
                narrative: attempt.narrative,
                verification: { attempts },
                ...meta,
            };
        }
        if (outcome === 'data_only') break;
        previousIssues = [...attempt.check.issues, ...attempt.review.issues];
    }

    return {
        status: 'data_only',
        narrative: null,
        verification: { attempts },
        ...meta,
    };
}
