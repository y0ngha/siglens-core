import {
    callAndNormalize,
    MARKET_ARTICLE_MODEL,
} from '@/application/marketWrap/callWrapModel';
import type {
    MarketWrapAttempt,
    MarketWrapPromptVersions,
    RunMarketWrapOptions,
    RunMarketWrapResult,
} from '@/application/marketWrap/types';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { decideMarketWrapOutcome } from '@/domain/marketWrap/decideMarketWrapOutcome';
import { bestTrimmedDraft } from '@/domain/marketWrap/dropFlaggedText';
import {
    buildMarketPreopenKrPrompt,
    MARKET_PREOPEN_KR_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenKrPrompt';
import {
    buildMarketPreopenKrReviewPrompt,
    MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import {
    buildMarketWrapKrPrompt,
    MARKET_WRAP_KR_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapKrPrompt';
import {
    buildMarketWrapKrReviewPrompt,
    MARKET_WRAP_KR_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import {
    buildMarketPreopenPrompt,
    MARKET_PREOPEN_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenPrompt';
import {
    buildMarketPreopenReviewPrompt,
    MARKET_PREOPEN_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenReviewPrompt';
import {
    buildMarketWrapPrompt,
    MARKET_WRAP_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapPrompt';
import {
    buildMarketWrapReviewPrompt,
    MARKET_WRAP_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_PREOPEN_RESPONSE_SCHEMA,
    MARKET_WRAP_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import { normalizeMarketWrap } from '@/domain/marketWrap/normalizeMarketWrap';
import { normalizeMarketWrapReview } from '@/domain/marketWrap/normalizeMarketWrapReview';
import type {
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapAnyNarrative,
    MarketWrapMarket,
    MarketWrapPreopenInput,
    MarketWrapPrompt,
    MarketWrapReview,
    MarketWrapSession,
    MarketWrapSessionInput,
} from '@/domain/marketWrap/types';

const LOG_TAG = '[RunMarketWrap]' as const;

/**
 * The first draft and at most three rewrites.
 *
 * Two attempts were enough while the articles ran on DeepSeek Pro with reasoning,
 * whose rewrite fixed what the review found. On Flash with reasoning off
 * (2026-12-16) every close article from 12-16 to 12-18 used both attempts and
 * ended in `data_only`, while a Flash round (write and review) takes about 5 to
 * 10 s and a few thousand tokens. Two more rewrites cost well under a minute of
 * the caller's 12-minute deadline. Revisit this before moving the articles back
 * to a slow model: four Pro rounds would not fit that deadline.
 */
const MAX_ATTEMPTS = 4;

const WRITE_CORRELATION_ID = 'market:wrap';
const REVIEW_CORRELATION_ID = 'market:wrap-review';
const PREOPEN_WRITE_CORRELATION_ID = 'market:preopen';
const PREOPEN_REVIEW_CORRELATION_ID = 'market:preopen-review';

/** Fed back to the writer when its reply held no usable article. */
const UNUSABLE_DRAFT_ISSUE: MarketWrapIssue = {
    where: 'summary',
    kind: 'other',
    excerpt: '',
    reason: 'The reply had no usable article. Return a summary and 3 to 6 paragraphs, each with a topic, a body and sourceIds.',
};

const PREOPEN_UNUSABLE_DRAFT_ISSUE: MarketWrapIssue = {
    ...UNUSABLE_DRAFT_ISSUE,
    reason: 'The reply had no usable article. Return a summary and 2 to 5 paragraphs, each with a topic, a body and sourceIds.',
};

/** What differs between the two articles: prompts, schema, topics, versions, ids. */
interface SessionRoute {
    readonly session: MarketWrapSession;
    readonly market: MarketWrapMarket;
    readonly writePrompt: (
        previousIssues: readonly MarketWrapIssue[] | undefined,
        previousDraft: MarketWrapAnyNarrative | undefined
    ) => MarketWrapPrompt;
    readonly reviewPrompt: (
        narrative: MarketWrapAnyNarrative
    ) => MarketWrapPrompt;
    readonly writeSchema: unknown;
    readonly writeCorrelationId: string;
    readonly reviewCorrelationId: string;
    readonly unusableDraftIssue: MarketWrapIssue;
    readonly promptVersions: MarketWrapPromptVersions;
}

function closeRoute(input: MarketWrapInput): SessionRoute {
    if (input.market === 'kr') {
        return {
            session: 'close',
            market: 'kr',
            writePrompt: (issues, draft) =>
                buildMarketWrapKrPrompt(input, issues, draft),
            reviewPrompt: narrative =>
                buildMarketWrapKrReviewPrompt(input, narrative),
            writeSchema: MARKET_WRAP_RESPONSE_SCHEMA,
            writeCorrelationId: WRITE_CORRELATION_ID,
            reviewCorrelationId: REVIEW_CORRELATION_ID,
            unusableDraftIssue: UNUSABLE_DRAFT_ISSUE,
            promptVersions: {
                write: MARKET_WRAP_KR_PROMPT_VERSION,
                review: MARKET_WRAP_KR_REVIEW_PROMPT_VERSION,
            },
        };
    }
    return {
        session: 'close',
        market: 'us',
        writePrompt: (issues, draft) =>
            buildMarketWrapPrompt(input, issues, draft),
        reviewPrompt: narrative =>
            buildMarketWrapReviewPrompt(input, narrative),
        writeSchema: MARKET_WRAP_RESPONSE_SCHEMA,
        writeCorrelationId: WRITE_CORRELATION_ID,
        reviewCorrelationId: REVIEW_CORRELATION_ID,
        unusableDraftIssue: UNUSABLE_DRAFT_ISSUE,
        promptVersions: {
            write: MARKET_WRAP_PROMPT_VERSION,
            review: MARKET_WRAP_REVIEW_PROMPT_VERSION,
        },
    };
}

function preopenRoute(input: MarketWrapPreopenInput): SessionRoute {
    if (input.market === 'kr') {
        return {
            session: 'preopen',
            market: 'kr',
            writePrompt: (issues, draft) =>
                buildMarketPreopenKrPrompt(input, issues, draft),
            reviewPrompt: narrative =>
                buildMarketPreopenKrReviewPrompt(input, narrative),
            writeSchema: MARKET_PREOPEN_RESPONSE_SCHEMA,
            writeCorrelationId: PREOPEN_WRITE_CORRELATION_ID,
            reviewCorrelationId: PREOPEN_REVIEW_CORRELATION_ID,
            unusableDraftIssue: PREOPEN_UNUSABLE_DRAFT_ISSUE,
            promptVersions: {
                write: MARKET_PREOPEN_KR_PROMPT_VERSION,
                review: MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION,
            },
        };
    }
    return {
        session: 'preopen',
        market: 'us',
        writePrompt: (issues, draft) =>
            buildMarketPreopenPrompt(input, issues, draft),
        reviewPrompt: narrative =>
            buildMarketPreopenReviewPrompt(input, narrative),
        writeSchema: MARKET_PREOPEN_RESPONSE_SCHEMA,
        writeCorrelationId: PREOPEN_WRITE_CORRELATION_ID,
        reviewCorrelationId: PREOPEN_REVIEW_CORRELATION_ID,
        unusableDraftIssue: PREOPEN_UNUSABLE_DRAFT_ISSUE,
        promptVersions: {
            write: MARKET_PREOPEN_PROMPT_VERSION,
            review: MARKET_PREOPEN_REVIEW_PROMPT_VERSION,
        },
    };
}

function routeOf(input: MarketWrapSessionInput): SessionRoute {
    return input.session === 'preopen'
        ? preopenRoute(input)
        : closeRoute(input);
}

async function runAttempt(
    input: MarketWrapSessionInput,
    route: SessionRoute,
    previousIssues: readonly MarketWrapIssue[] | undefined,
    previousDraft: MarketWrapAnyNarrative | null,
    signal: AbortSignal | undefined
): Promise<MarketWrapAttempt<MarketWrapSession>> {
    const narrative: MarketWrapAnyNarrative | null = await callAndNormalize(
        MARKET_ARTICLE_MODEL,
        route.writePrompt(previousIssues, previousDraft ?? undefined),
        route.writeSchema,
        route.writeCorrelationId,
        signal,
        raw => normalizeMarketWrap(raw, route.session),
        LOG_TAG
    );
    if (narrative === null) return { narrative, check: null, review: null };
    const check = checkMarketWrapDraft(narrative, input);
    const review: MarketWrapReview = await callAndNormalize(
        MARKET_ARTICLE_MODEL,
        route.reviewPrompt(narrative),
        MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
        route.reviewCorrelationId,
        signal,
        normalizeMarketWrapReview,
        LOG_TAG
    );
    return { narrative, check, review };
}

/**
 * Writes the after-the-close wrap-up of one session, or the short pre-open note
 * when `input.session` is `'preopen'`: compose, deterministic
 * check, review, and at most three rewrites with the found issues fed back.
 *
 * Both model calls use `deepseek-v4.1-flash` with reasoning off, the server key
 * and no provider fallback. The reviewer is the same model as the writer with a
 * different prompt, so it fails closed: a reply it cannot read counts as `fail`.
 * There is no cache; the caller runs this once per session.
 *
 * A `writing` issue (soft: sentence count, length, connectives, line breaks) triggers a
 * rewrite like any other, but takes no text out of the published article.
 *
 * When no draft passes within four attempts, the draft that loses the fewest sentences is
 * published without the ones a blocking issue points at (`bestTrimmedDraft`), and
 * `verification.trimmed` says which round it was and what was taken out.
 *
 * Returns `published` with that narrative, or `data_only` (`narrative: null`) when no draft
 * stands after the trimming. A draft or a review that cannot be parsed counts as a failed attempt.
 *
 * The pre-open note has its own writer and reviewer prompts and versions (
 * `MARKET_PREOPEN_PROMPT_VERSION`, `MARKET_PREOPEN_REVIEW_PROMPT_VERSION`), 2 to
 * 5 paragraphs of the topics `overnight_futures`, `news`, `premarket`,
 * `today_schedule` and `expectations`, and the same call shape, check, review
 * and rewrite loop.
 * Without `session` (or `'close'`) the behaviour is the after-the-close one.
 *
 * `input.market: 'kr'` writes the Korean (KRX) article with its own four prompts and
 * versions (`MARKET_WRAP_KR_PROMPT_VERSION`, `MARKET_WRAP_KR_REVIEW_PROMPT_VERSION`,
 * `MARKET_PREOPEN_KR_PROMPT_VERSION`, `MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION`); the
 * topics, schema, check, review and rewrite loop are the same as the U.S. ones.
 *
 * @param input - The session data, display-ready. Every number the narrative may
 * contain must be printed in it. `session: 'preopen'` selects the pre-open note.
 * @param options - `signal` aborts the in-flight call.
 * @returns The session, status, narrative, per-attempt verification, model and prompt
 * versions.
 * An input whose day data is incomplete (a Korean close with no index row, a
 * pre-open with neither futures nor a U.S. overnight context, a row with an empty
 * label or value; `MarketWrapInputProblem.kind === 'missing_data'`) is an
 * operational gap, not a bug: no model is called and the result is `data_only`
 * with no attempts, so the caller publishes the tables.
 *
 * @throws If the input is a programmer error (`kind: 'invalid_input'`: a
 * Korean-only field on a U.S. input, a blank `estimate` or `trackRecord` string)
 * or the AI provider call fails (network, 5xx, abort, missing server key).
 */
export async function runMarketWrap(
    input: MarketWrapInput,
    options?: RunMarketWrapOptions
): Promise<RunMarketWrapResult<'close'>>;
export async function runMarketWrap(
    input: MarketWrapPreopenInput,
    options?: RunMarketWrapOptions
): Promise<RunMarketWrapResult<'preopen'>>;
export async function runMarketWrap(
    input: MarketWrapSessionInput,
    options?: RunMarketWrapOptions
): Promise<RunMarketWrapResult<'close'> | RunMarketWrapResult<'preopen'>>;
export async function runMarketWrap(
    input: MarketWrapSessionInput,
    options: RunMarketWrapOptions = {}
): Promise<RunMarketWrapResult<MarketWrapSession>> {
    const problems = validateMarketWrapInput(input);
    const programmerErrors = problems.filter(p => p.kind === 'invalid_input');
    if (programmerErrors.length > 0) {
        throw new Error(
            `Invalid market wrap input: ${programmerErrors
                .map(p => `${p.field} (${p.reason})`)
                .join('; ')}`
        );
    }
    const attempts: MarketWrapAttempt<MarketWrapSession>[] = [];
    let previousIssues: readonly MarketWrapIssue[] | undefined;
    let previousDraft: MarketWrapAnyNarrative | null = null;
    const route = routeOf(input);
    const meta: Pick<
        RunMarketWrapResult<MarketWrapSession>,
        'session' | 'market' | 'model' | 'promptVersions'
    > = {
        session: route.session,
        market: route.market,
        model: MARKET_ARTICLE_MODEL.model,
        promptVersions: route.promptVersions,
    };

    // Incomplete data of the day is operational: publish the tables only, no model call.
    if (problems.length > 0) {
        return {
            status: 'data_only',
            narrative: null,
            verification: { attempts },
            ...meta,
        };
    }

    for (let round = 0; round < MAX_ATTEMPTS; round++) {
        const attempt = await runAttempt(
            input,
            route,
            previousIssues,
            previousDraft,
            options.signal
        );
        attempts.push(attempt);
        if (
            attempt.narrative === null ||
            attempt.check === null ||
            attempt.review === null
        ) {
            previousIssues = [route.unusableDraftIssue];
            previousDraft = null;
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
        if (outcome === 'data_only') {
            // The review could not be read: there is nothing to fix, so write afresh.
            previousIssues = undefined;
            previousDraft = null;
            continue;
        }
        previousIssues = [...attempt.check.issues, ...attempt.review.issues];
        previousDraft = attempt.narrative;
    }

    const trimmed = bestTrimmedDraft(attempts, input);
    if (trimmed !== null) {
        return {
            status: 'published',
            narrative: trimmed.narrative,
            verification: {
                attempts,
                trimmed: { attempt: trimmed.attempt, removed: trimmed.removed },
            },
            ...meta,
        };
    }
    return {
        status: 'data_only',
        narrative: null,
        verification: { attempts },
        ...meta,
    };
}
