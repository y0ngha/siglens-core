import {
    callAndNormalize,
    MARKET_ARTICLE_MODEL,
} from '@/application/marketWrap/callWrapModel';
import type {
    MarketIssueBriefAttempt,
    RunMarketIssueBriefOptions,
    RunMarketIssueBriefResult,
} from '@/application/marketIssue/types';
import type {
    MarketIssueBrief,
    MarketIssueBriefInput,
    MarketIssueBriefIssue,
    MarketIssueBriefReview,
} from '@/domain/marketIssue/briefTypes';
import {
    checkKoreaImplication,
    checkMarketIssueBrief,
} from '@/domain/marketIssue/checkMarketIssueBrief';
import {
    buildMarketIssueBriefPrompt,
    MARKET_ISSUE_BRIEF_PROMPT_VERSION,
} from '@/domain/marketIssue/marketIssueBriefPrompt';
import {
    buildMarketIssueBriefReviewPrompt,
    MARKET_ISSUE_BRIEF_REVIEW_PROMPT_VERSION,
} from '@/domain/marketIssue/marketIssueBriefReviewPrompt';
import {
    MARKET_ISSUE_BRIEF_RESPONSE_SCHEMA,
    MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketIssue/marketIssueBriefSchemas';
import { normalizeMarketIssueBrief } from '@/domain/marketIssue/normalizeMarketIssueBrief';
import { normalizeMarketIssueBriefReview } from '@/domain/marketIssue/normalizeMarketIssueBriefReview';
import { wantsKoreaImplication } from '@/domain/marketIssue/wantsKoreaImplication';
import { decideMarketWrapOutcome } from '@/domain/marketWrap/decideMarketWrapOutcome';

const LOG_TAG = '[RunMarketIssueBrief]' as const;

/** The first draft and at most one rewrite. */
const MAX_ATTEMPTS = 2;

const WRITE_CORRELATION_ID = 'market:issue-brief';
const REVIEW_CORRELATION_ID = 'market:issue-brief-review';

/** Fed back to the writer when its reply held no usable brief. */
const UNUSABLE_DRAFT_ISSUE: MarketIssueBriefIssue = {
    where: 'summary',
    kind: 'other',
    excerpt: '',
    reason: 'The reply had no usable brief. Return a title, a 3-sentence summary and sourceIds.',
};

/**
 * Applies the "drop the field, not the brief" rule: the implication's own check
 * issues and the reviewer's `koreaImplication` issues are taken out of the
 * brief's verdict. When any exists, the field is removed from the draft. A review
 * whose only issues were the implication's counts as `pass`. A reviewer
 * `koreaImplication` issue on a draft that has no such field is filtered out the
 * same way, since a rewrite cannot fix it.
 */
function settleKoreaImplication(
    brief: MarketIssueBrief,
    input: MarketIssueBriefInput,
    review: MarketIssueBriefReview
): {
    brief: MarketIssueBrief;
    review: MarketIssueBriefReview;
    dropped: MarketIssueBriefAttempt['droppedKoreaImplication'];
} {
    const reviewKorea = review.issues.filter(
        issue => issue.where === 'koreaImplication'
    );
    const others = review.issues.filter(
        issue => issue.where !== 'koreaImplication'
    );
    // Verdict once the implication's issues are taken out: pass only when they were the sole reason to fail.
    const settledReview: MarketIssueBriefReview = {
        verdict:
            reviewKorea.length > 0 && others.length === 0
                ? 'pass'
                : review.verdict,
        issues: others,
    };
    if (brief.koreaImplication === undefined) {
        // The draft has no field, so a reviewer issue about it cannot be fixed by a rewrite; drop it instead of retrying.
        return {
            brief,
            review: reviewKorea.length > 0 ? settledReview : review,
            dropped: undefined,
        };
    }
    const issues = [...checkKoreaImplication(brief, input), ...reviewKorea];
    if (issues.length === 0) {
        return { brief, review, dropped: undefined };
    }
    const { koreaImplication, ...rest } = brief;
    return {
        brief: rest,
        review: settledReview,
        dropped: { text: koreaImplication, issues },
    };
}

/**
 * Removes `koreaImplication` from a draft of an issue that may not carry one,
 * whatever the model wrote, so neither the reviewer nor the consumer sees it.
 */
function scopeKoreaImplication(
    brief: MarketIssueBrief,
    input: MarketIssueBriefInput
): MarketIssueBrief {
    if (wantsKoreaImplication(input)) return brief;
    const { koreaImplication: _dropped, ...rest } = brief;
    return rest;
}

async function runAttempt(
    input: MarketIssueBriefInput,
    previousIssues: readonly MarketIssueBriefIssue[] | undefined,
    previousDraft: MarketIssueBrief | null,
    signal: AbortSignal | undefined
): Promise<MarketIssueBriefAttempt> {
    const brief: MarketIssueBrief | null = await callAndNormalize(
        MARKET_ARTICLE_MODEL,
        buildMarketIssueBriefPrompt(
            input,
            previousIssues,
            previousDraft ?? undefined
        ),
        MARKET_ISSUE_BRIEF_RESPONSE_SCHEMA,
        WRITE_CORRELATION_ID,
        signal,
        normalizeMarketIssueBrief,
        LOG_TAG
    );
    if (brief === null) return { brief, check: null, review: null };
    const scoped = scopeKoreaImplication(brief, input);
    const review: MarketIssueBriefReview = await callAndNormalize(
        MARKET_ARTICLE_MODEL,
        buildMarketIssueBriefReviewPrompt(input, scoped),
        MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA,
        REVIEW_CORRELATION_ID,
        signal,
        normalizeMarketIssueBriefReview,
        LOG_TAG
    );
    const settled = settleKoreaImplication(scoped, input, review);
    return {
        brief: settled.brief,
        check: checkMarketIssueBrief(settled.brief, input),
        review: settled.review,
        ...(settled.dropped === undefined
            ? {}
            : { droppedKoreaImplication: settled.dropped }),
    };
}

/**
 * Writes the brief of one major market issue (a title and a summary of at most
 * 2 sentences per line and 5 in all, in 해요체): compose, deterministic check, review, and at most one rewrite with the
 * found issues fed back.
 *
 * Both model calls use `deepseek-v4.1-flash` with reasoning off, the server key
 * and no provider fallback (the same call shape as `runMarketWrap`). The reviewer is
 * the same model as the writer with a different prompt, so it fails closed: a
 * reply it cannot read counts as `fail`. The deterministic check is the market
 * wrap's (ungrounded numbers including the magnitude of a printed negative,
 * quotes, banned phrases, 합니다체, attribution without sources) plus the brief's
 * own shape (title length, summary line and sentence limits, at least one source). There is no
 * cache; the caller runs this once when an issue is published.
 *
 * A `writing` issue (soft) triggers a rewrite like any other, but when only
 * `writing` issues remain on the last attempt the brief is published with them
 * kept in `verification`.
 *
 * A draft that cannot be parsed counts as a failed attempt.
 *
 * The optional `koreaImplication` never fails a brief: when the deterministic
 * check or the reviewer finds any issue in it, only that field is dropped (see
 * `droppedKoreaImplication` on the attempt).
 *
 * @param input - The issue data, display-ready. Every number the brief may
 * contain must be printed in it.
 * @param options - `signal` aborts the in-flight call.
 * @returns `published` with the approved brief, or `rejected` (`brief: null`)
 * when no draft passed both the check and the review within two attempts.
 * @throws If the AI provider call fails (network, 5xx, abort, missing server key).
 */
export async function runMarketIssueBrief(
    input: MarketIssueBriefInput,
    options: RunMarketIssueBriefOptions = {}
): Promise<RunMarketIssueBriefResult> {
    const attempts: MarketIssueBriefAttempt[] = [];
    let previousIssues: readonly MarketIssueBriefIssue[] | undefined;
    let previousDraft: MarketIssueBrief | null = null;
    const meta: Pick<RunMarketIssueBriefResult, 'model' | 'promptVersions'> = {
        model: MARKET_ARTICLE_MODEL.model,
        promptVersions: {
            write: MARKET_ISSUE_BRIEF_PROMPT_VERSION,
            review: MARKET_ISSUE_BRIEF_REVIEW_PROMPT_VERSION,
        },
    };

    for (let round = 0; round < MAX_ATTEMPTS; round++) {
        const attempt = await runAttempt(
            input,
            previousIssues,
            previousDraft,
            options.signal
        );
        attempts.push(attempt);
        if (
            attempt.brief === null ||
            attempt.check === null ||
            attempt.review === null
        ) {
            previousIssues = [UNUSABLE_DRAFT_ISSUE];
            previousDraft = null;
            continue;
        }
        const outcome = decideMarketWrapOutcome(attempt.check, attempt.review, {
            finalAttempt: round === MAX_ATTEMPTS - 1,
        });
        if (outcome === 'publish') {
            return {
                status: 'published',
                brief: attempt.brief,
                verification: { attempts },
                ...meta,
            };
        }
        if (outcome === 'data_only') break;
        previousIssues = [...attempt.check.issues, ...attempt.review.issues];
        previousDraft = attempt.brief;
    }

    return {
        status: 'rejected',
        brief: null,
        verification: { attempts },
        ...meta,
    };
}
