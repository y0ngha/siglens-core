import type { KeyPolicy } from '@/domain/keyRouting';
import type { BackgroundTaskOptions, CacheOptions } from '@/application/types';
import type { UserApiKeyRequiredError } from '@/application/byok/types';
import type { PromptHandoff } from '@/application/analysis/types';
import type {
    AnalysisLimitError,
    AnalysisUsageOptions,
} from '@/application/usage/types';
import type { AnalysisLocale } from '@/domain/analysis/outputLocale';
import type {
    FinancialsAnalysisResponse,
    ModelId,
    StatementPeriod,
    Tier,
    TierConfig,
} from '@/domain/types';
import type { FinancialStatementsProvider } from '@/domain/ports/financialStatementsProvider';

// ─────────────────────────────────────────
// Submit
// ─────────────────────────────────────────

/** Options controlling financials analysis submission behavior. */
export interface SubmitFinancialsAnalysisOptions
    extends BackgroundTaskOptions, CacheOptions {
    /** U.S. equity ticker (e.g. `"AAPL"`). */
    symbol: string;
    /** LLM model identifier used for the analysis and cache scoping. */
    modelId: ModelId;
    /**
     * Financial statements provider implementation (injected by the caller).
     * Core depends only on the interface — never on a concrete HTTP client.
     */
    dataProvider: FinancialStatementsProvider;
    /**
     * Resolved subscription tier.
     *
     * Must be provided when:
     * 1. `usage` is also provided — enforces the daily analysis limit.
     * 2. A premium model is requested — determines the BYOK key requirement.
     * Defaults to {@link DEFAULT_TIER} (`'free'`) when omitted.
     */
    tier?: Tier;
    /** Tier configuration override, mainly for tests and controlled rollouts. */
    tierConfig?: TierConfig;
    /**
     * Optional usage tracking. When provided together with `tier`, the daily
     * analysis limit is checked before fetching data, and one usage record is
     * written on every path that returns a result (cache hit or successful
     * submit). Omit to skip both checks and recording.
     */
    usage?: AnalysisUsageOptions;
    /**
     * Reference timestamp for limit checks. Defaults to `new Date()` at call
     * time. Useful in tests that need a fixed clock.
     */
    now?: Date;
    /**
     * BYOK API key. Must be provided when a non-pro tier requests a premium model.
     * When provided, forwarded to the worker as the X-AI-API-KEY header.
     */
    userApiKey?: string;
    /**
     * Which key pays for generation. Default `'tier'` (free/member models on
     * the server key, byok-class models on `userApiKey`). `'byok-only'` makes
     * every generation use `userApiKey` regardless of model or tier, returns
     * the `key_error` result when it is missing, disables the server-key
     * `providerFallback`, and never reads a server key. Not part of any cache
     * key, so results are shared across policies; a cache hit is served even
     * without a key (the key gate runs after the cache read, before any data
     * fetch or provider call), and concurrent byok-only runs only join runs on
     * the same key. See {@link KeyPolicy}.
     */
    keyPolicy?: KeyPolicy;
    /**
     * When `true`, skip enqueueing a new analysis job on cache miss and return
     * `{ status: 'miss_no_trigger' }` instead. Cache hits are unaffected and
     * still returned. Intended for consumer-side gating of bot/crawler traffic
     * that should not trigger worker compute.
     */
    skipEnqueueIfMiss?: boolean;
    /**
     * When true, bypass the cache and enqueue a fresh analysis. Same re-analyze lever
     * as the other analysis axes.
     */
    force?: boolean;
    /**
     * Statement period to fetch. Defaults to `'annual'`.
     * The cache key varies by period — `'annual'` and `'quarter'` produce
     * independent cache entries so the two result shapes are never mixed.
     */
    period?: StatementPeriod;
    /** Number of fiscal periods to fetch per statement. Defaults to `5`. */
    limit?: number;
    /**
     * Per-request deep-thinking toggle.
     * `true` requests the model's default/spec reasoning depth; `false` or
     * omitted requests the provider-minimized setting — the pre-toggle
     * default. Folded into the cache key so ON and OFF results never
     * collide; forwarded to the worker `/analyze` body only when `true`.
     */
    reasoning?: boolean;
    /**
     * Output language for the generated analysis text.
     *
     * Omit it to keep the previous behaviour exactly: Korean output and the
     * same cache key this request used before the field existed.
     */
    locale?: AnalysisLocale;
    /**
     * Cancellation signal for the in-flight LLM call (used by `runFinancialsAnalysis`).
     * When provided, passed through to `callAnalysisAi` so a dropped connection
     * can abort the underlying AI provider request.
     */
    signal?: AbortSignal;
    /**
     * Retry a failed server-key DeepSeek generation once on the fallback Gemini
     * model (see `callAnalysisAi`). Default off — set only by callers where the
     * user could not choose the model (SEO prewarm, the ai.siglens.io agent);
     * a user-selected model must fail visibly instead.
     */
    providerFallback?: boolean;
}

/** The caller receives a cached analysis — no new job was created. */
export interface SubmitFinancialsAnalysisCached {
    status: 'cached';
    result: FinancialsAnalysisResponse;
}

/** A new analysis job was submitted; poll with `jobId` for the result. */
export interface SubmitFinancialsAnalysisSubmitted {
    status: 'submitted';
    jobId: string;
}

/** Result variant when the daily analysis limit is exceeded. */
export interface SubmitFinancialsAnalysisLimitError {
    status: 'error';
    code: 'usage_limit_exceeded';
    error: AnalysisLimitError;
}

/** Result variant when the provider fetch or data normalization fails. */
export interface SubmitFinancialsAnalysisFetchError {
    status: 'error';
    code: 'fetch_failed';
    error?: string;
}

/** Result variant when a user BYOK API key is required for the requested model+tier combo. */
export type SubmitFinancialsAnalysisApiKeyRequiredError =
    UserApiKeyRequiredError;

/**
 * Result indicating the analysis cache missed but no job was enqueued because
 * the caller opted out via `skipEnqueueIfMiss`. The consumer is expected to
 * render a fallback in this case.
 */
export interface SubmitFinancialsAnalysisMissNoTrigger {
    status: 'miss_no_trigger';
}

/** Union of all possible outcomes from the retired queued financials analysis submit step. */
export type SubmitFinancialsAnalysisResult =
    | SubmitFinancialsAnalysisCached
    | SubmitFinancialsAnalysisSubmitted
    | SubmitFinancialsAnalysisMissNoTrigger
    | SubmitFinancialsAnalysisLimitError
    | SubmitFinancialsAnalysisFetchError
    | SubmitFinancialsAnalysisApiKeyRequiredError;

// ─────────────────────────────────────────
// Poll
// ─────────────────────────────────────────

/** Outcome of polling financials analysis: still processing, finished, or errored. */
export type PollFinancialsAnalysisResult =
    | { status: 'processing' }
    | { status: 'done'; result: FinancialsAnalysisResponse }
    | { status: 'error'; error: string };

// ─────────────────────────────────────────
// Run (direct, non-queued)
// ─────────────────────────────────────────

/**
 * Result of a `runFinancialsAnalysis` call.
 *
 * - `cached`: a recent analysis was found in the cache and returned as-is.
 * - `done`: the LLM completed and the result is ready.
 * - `miss_no_trigger`: cache missed and `skipEnqueueIfMiss` was set; caller
 *   should render a fallback.
 * - `error`: a usage limit, BYOK gate, or provider fetch error denied the
 *   request.
 * - `key_error`: a BYOK API key is required for the requested model+tier combo.
 *
 * LLM-level failures (provider errors, network, abort) propagate as thrown
 * exceptions so the caller can map them to appropriate HTTP responses.
 */
export type RunFinancialsAnalysisResult =
    | SubmitFinancialsAnalysisCached
    | { status: 'done'; result: FinancialsAnalysisResponse }
    | SubmitFinancialsAnalysisMissNoTrigger
    | SubmitFinancialsAnalysisLimitError
    | SubmitFinancialsAnalysisFetchError
    | SubmitFinancialsAnalysisApiKeyRequiredError;

// ─────────────────────────────────────────
// Handoff (the consumer's own model writes the reply)
// ─────────────────────────────────────────

/** Options of `prepareFinancialsHandoff`: the `runFinancialsAnalysis` options that shape the prompt. */
export type FinancialsHandoffOptions = Pick<
    SubmitFinancialsAnalysisOptions,
    'symbol' | 'dataProvider' | 'tier' | 'period' | 'limit' | 'locale'
>;

/** A financials analysis stopped right before the model call. */
export interface FinancialsHandoff extends PromptHandoff {
    /** The skill catalog failed to load, so the prompt carries fewer instructions. */
    skillsDegraded: boolean;
}

/** Result of `prepareFinancialsHandoff`. */
export type PrepareFinancialsHandoffResult =
    FinancialsHandoff | SubmitFinancialsAnalysisFetchError;

/** A financials reply finished by `completeAnalysisHandoff`. */
export interface FinancialsHandoffDone {
    status: 'done';
    kind: 'financials';
    result: FinancialsAnalysisResponse;
}
