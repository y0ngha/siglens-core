import type { CacheOptions } from '@/application/types';
import type { KeyPolicy } from '@/domain/keyRouting';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import type { MacroBriefingResponse } from '@/domain/types';
import type { EconomicEventAnalysis } from '@/domain/economy/types';

// ─────────────────────────────────────────
// Submit
// ─────────────────────────────────────────

/** Cache-hit variant of the retired queued macro briefing submit step — briefing already produced for today's UTC-day bucket. */
export interface SubmitMacroBriefingCached {
    /** Discriminator: cache hit returned a previously produced briefing. */
    status: 'cached';
    /** Cached, normalized briefing. */
    briefing: MacroBriefingResponse;
    /** ISO timestamp at which the cached briefing was originally produced. */
    generatedAt: string;
}

/** Cache-miss variant of the retired queued macro briefing submit step — a fresh job was enqueued. */
export interface SubmitMacroBriefingSubmitted {
    /** Discriminator: cache miss; a worker job was enqueued and the caller should poll. */
    status: 'submitted';
    /** Worker job identifier; the retired queued macro briefing flow polled it for the result. */
    jobId: string;
}

/** Result of the retired queued macro briefing submit step — either a cache hit or a freshly submitted job. */
export type SubmitMacroBriefingResult =
    SubmitMacroBriefingCached | SubmitMacroBriefingSubmitted;

// ─────────────────────────────────────────
// Poll
// ─────────────────────────────────────────

/** Variant of the retired queued macro briefing poll step — worker still running; the caller should retry. */
export interface PollMacroBriefingProcessing {
    /** Discriminator: worker job has not finished yet; caller should poll again. */
    status: 'processing';
}

/** Variant of the retired queued macro briefing poll step — worker failed or returned an unusable result. */
export interface PollMacroBriefingError {
    /** Discriminator: worker reported failure or the result was missing/malformed. */
    status: 'error';
    /** Failure reason (worker error, missing/malformed result, etc.). */
    error: string;
}

/** Variant of the retired queued macro briefing poll step — worker finished successfully with a normalized briefing. */
export interface PollMacroBriefingDone {
    /** Discriminator: worker finished successfully and a normalized briefing is available. */
    status: 'done';
    /** Final, normalized briefing for the polled job. */
    briefing: MacroBriefingResponse;
    /** ISO timestamp at which the briefing was produced. */
    generatedAt: string;
}

/** Result of the retired queued macro briefing poll step. */
export type PollMacroBriefingResult =
    | PollMacroBriefingProcessing
    | PollMacroBriefingError
    | PollMacroBriefingDone;

// ─────────────────────────────────────────
// Submit Economic Event Analysis
// ─────────────────────────────────────────

/** Cache-hit variant of the retired queued economic event analysis submit step — analysis already cached. */
export interface SubmitEconomicEventAnalysisCached {
    /** Discriminator: cache hit returned a previously produced analysis. */
    status: 'cached';
    /** Cached, normalized analysis result. */
    result: EconomicEventAnalysis;
}

/** Cache-miss variant of the retired queued economic event analysis submit step — a fresh job was enqueued. */
export interface SubmitEconomicEventAnalysisSubmitted {
    /** Discriminator: cache miss; a worker job was enqueued and the caller should poll. */
    status: 'submitted';
    /** Worker job identifier; the retired queued economic event analysis flow polled it for the result. */
    jobId: string;
}

/** Result of the retired queued economic event analysis submit step — either a cache hit or a freshly submitted job. */
export type SubmitEconomicEventAnalysisResult =
    SubmitEconomicEventAnalysisCached | SubmitEconomicEventAnalysisSubmitted;

// ─────────────────────────────────────────
// Poll Economic Event Analysis
// ─────────────────────────────────────────

/** Variant of the retired queued economic event analysis poll step — worker still running; the caller should retry. */
export interface PollEconomicEventAnalysisProcessing {
    /** Discriminator: worker job has not finished yet; caller should poll again. */
    status: 'processing';
}

/** Variant of the retired queued economic event analysis poll step — worker failed or returned an unusable result. */
export interface PollEconomicEventAnalysisError {
    /** Discriminator: worker reported failure or the result was missing/malformed. */
    status: 'error';
    /** Failure reason (worker error, missing/malformed result, etc.). */
    error: string;
}

/** Variant of the retired queued economic event analysis poll step — worker finished successfully with a normalized analysis. */
export interface PollEconomicEventAnalysisDone {
    /** Discriminator: worker finished successfully and a normalized analysis is available. */
    status: 'done';
    /** Final, normalized economic-event analysis for the polled job. */
    result: EconomicEventAnalysis;
}

/** Result of the retired queued economic event analysis poll step. */
export type PollEconomicEventAnalysisResult =
    | PollEconomicEventAnalysisProcessing
    | PollEconomicEventAnalysisError
    | PollEconomicEventAnalysisDone;

// ─────────────────────────────────────────
// Submit Indicator Translation
// ─────────────────────────────────────────

/** Cache-hit variant of the retired queued indicator translation submit step — translation already cached. */
export interface SubmitIndicatorTranslationCached {
    /** Discriminator: cache hit returned a previously produced translation. */
    status: 'cached';
    /** Cached Korean indicator name. */
    nameKo: string;
}

/** Cache-miss variant of the retired queued indicator translation submit step — a fresh job was enqueued. */
export interface SubmitIndicatorTranslationSubmitted {
    /** Discriminator: cache miss; a worker job was enqueued and the caller should poll. */
    status: 'submitted';
    /** Worker job identifier; the retired queued indicator translation flow polled it for the result. */
    jobId: string;
}

/** Result of the retired queued indicator translation submit step — either a cache hit or a freshly submitted job. */
export type SubmitIndicatorTranslationResult =
    SubmitIndicatorTranslationCached | SubmitIndicatorTranslationSubmitted;

// ─────────────────────────────────────────
// Poll Indicator Translation
// ─────────────────────────────────────────

/** Variant of the retired queued indicator translation poll step — worker still running; the caller should retry. */
export interface PollIndicatorTranslationProcessing {
    /** Discriminator: worker job has not finished yet; caller should poll again. */
    status: 'processing';
}

/** Variant of the retired queued indicator translation poll step — worker failed or returned an unusable result. */
export interface PollIndicatorTranslationError {
    /** Discriminator: worker reported failure or the result was missing/malformed. */
    status: 'error';
    /** Failure reason (worker error, missing/malformed result, etc.). */
    error: string;
}

/** Variant of the retired queued indicator translation poll step — worker finished successfully with a Korean name. */
export interface PollIndicatorTranslationDone {
    /** Discriminator: worker finished successfully and a Korean name is available. */
    status: 'done';
    /** Korean indicator name produced by the translation job. */
    nameKo: string;
}

/** Result of the retired queued indicator translation poll step. */
export type PollIndicatorTranslationResult =
    | PollIndicatorTranslationProcessing
    | PollIndicatorTranslationError
    | PollIndicatorTranslationDone;

// ─────────────────────────────────────────
// Run (direct-await replacements for Submit + Poll)
// ─────────────────────────────────────────

/**
 * Options for a `runMacroBriefing` call.
 */
export interface RunMacroBriefingOptions extends CacheOptions {
    /**
     * Cancellation signal. When provided, forwarded to `callBriefingAi` so a
     * dropped connection aborts the underlying AI provider request.
     */
    signal?: AbortSignal;
    /**
     * What the market expects around the briefing: the next FOMC / CPI odds with
     * their source labels (futures lines read as 반영, prediction-market lines as
     * 참가자 전망). Rendered as kind `briefing` (events inside the 10-day window
     * that carry outcomes). Its digest joins the cache key, so a run with a block
     * and a run without never share an entry; a context that prints nothing leaves
     * the prompt and the key as they were. Omitted: nothing changes.
     */
    marketContext?: AnalysisMarketContext;
}

/**
 * Options of `peekMacroBriefingCache` / `peekMacroBriefingCacheEntry`: the cache
 * injection plus the same `marketContext` the matching `runMacroBriefing` call
 * used (a mismatch reads a key nothing wrote).
 */
export interface PeekMacroBriefingCacheOptions extends CacheOptions {
    marketContext?: AnalysisMarketContext;
}

/**
 * Result of a `runMacroBriefing` call.
 *
 * - `cached`: a recent briefing was found in the cache and returned as-is.
 * - `done`: the LLM completed and the result is ready.
 *
 * LLM-level failures propagate as thrown exceptions.
 */
export type RunMacroBriefingResult =
    | { status: 'cached'; briefing: MacroBriefingResponse; generatedAt: string }
    | { status: 'done'; briefing: MacroBriefingResponse; generatedAt: string };

/**
 * Options for a `runEconomicEventAnalysis` call.
 */
export interface RunEconomicEventAnalysisOptions extends CacheOptions {
    /**
     * Cancellation signal. When provided, forwarded to `callAnalysisAi` so a
     * dropped connection aborts the underlying AI provider request.
     */
    signal?: AbortSignal;
    /**
     * Caller's own provider key. Used only when `keyPolicy` is `'byok-only'`
     * (this pipeline's fixed model is a free-class server-key model otherwise).
     */
    userApiKey?: string;
    /**
     * Which key pays for generation. Default `'tier'` (server key — this
     * pipeline's model is free-class). `'byok-only'` uses `userApiKey` instead,
     * throws `UserApiKeyMissingError` when it is missing, and never reads a
     * server key. Not part of any cache key, so results are shared across policies; a
     * cache hit is served even without a key (the key gate runs after the cache
     * read, before any data fetch or provider call), and concurrent byok-only
     * runs only join runs on the same key. See {@link KeyPolicy}.
     */
    keyPolicy?: KeyPolicy;
}

/**
 * Result of a `runEconomicEventAnalysis` call.
 *
 * - `cached`: a recent analysis was found in the cache and returned as-is.
 * - `done`: the LLM completed and the result is ready.
 *
 * LLM-level failures propagate as thrown exceptions.
 */
export type RunEconomicEventAnalysisResult =
    | { status: 'cached'; result: EconomicEventAnalysis }
    | { status: 'done'; result: EconomicEventAnalysis };

/**
 * Options for a `runIndicatorTranslation` call.
 */
export interface RunIndicatorTranslationOptions extends CacheOptions {
    /**
     * Cancellation signal. When provided, forwarded to `callAnalysisAi` so a
     * dropped connection aborts the underlying AI provider request.
     */
    signal?: AbortSignal;
    /**
     * Caller's own provider key. Used only when `keyPolicy` is `'byok-only'`
     * (this pipeline's fixed model is a free-class server-key model otherwise).
     */
    userApiKey?: string;
    /**
     * Which key pays for generation. Default `'tier'` (server key — this
     * pipeline's model is free-class). `'byok-only'` uses `userApiKey` instead,
     * throws `UserApiKeyMissingError` when it is missing, and never reads a
     * server key. Not part of any cache key, so results are shared across policies; a
     * cache hit is served even without a key (the key gate runs after the cache
     * read, before any data fetch or provider call), and concurrent byok-only
     * runs only join runs on the same key. See {@link KeyPolicy}.
     */
    keyPolicy?: KeyPolicy;
}

/**
 * Result of a `runIndicatorTranslation` call.
 *
 * - `cached`: a recent translation was found in the cache and returned as-is.
 * - `done`: the LLM completed and the Korean name is ready. An empty `nameKo`
 *   (`''`) signals that the LLM returned garbage — callers should fall back to
 *   the original English name.
 *
 * LLM-level failures propagate as thrown exceptions.
 */
export type RunIndicatorTranslationResult =
    { status: 'cached'; nameKo: string } | { status: 'done'; nameKo: string };

/**
 * Result of `peekMacroBriefingCacheEntry` — a cached macro briefing plus the
 * time it was generated.
 */
export interface MacroBriefingCacheEntry {
    /** The normalized cached briefing, with `regime` recomputed from the snapshot. */
    briefing: MacroBriefingResponse;
    /** ISO timestamp the briefing was generated at; `null` for a legacy cache entry written without it. */
    generatedAt: string | null;
}
