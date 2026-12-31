import type { KeyPolicy } from '@/domain/keyRouting';
import type { KrxTickTable } from '@/domain/analysis/krxTick';
import type { BackgroundTaskOptions, CacheOptions } from '@/application/types';
import type { UserApiKeyRequiredError } from '@/application/byok/types';
import type {
    AnalysisLimitError,
    AnalysisUsageOptions,
} from '@/application/usage/types';
import type { AnalysisLocale } from '@/domain/analysis/outputLocale';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import type {
    HandoffAnswerRejected,
    HandoffStaleState,
    PromptHandoff,
} from '@/application/analysis/types';
import type { CongressHandoffDone } from '@/application/congress/types';
import type { FinancialsHandoffDone } from '@/application/financials/types';
import type { FundamentalHandoffDone } from '@/application/fundamental/types';
import type { InvestorFlowsHandoffDone } from '@/application/investorFlows/types';
import type { NewsHandoffDone } from '@/application/news/types';
import type { OptionsHandoffDone } from '@/application/options/types';
import type { OverallHandoffDone } from '@/application/overall/types';
import { getAllowedTimeframes } from '@/domain/tier';
import type {
    AnalysisDataAsOf,
    AnalysisInstrument,
    AnalysisResponse,
    AssembledPromptRecord,
    AssetClass,
    CurrencyCode,
    FilteredAnalysisResponse,
    MarketBenchmark,
    MarketBriefingResponse,
    MarketEvent,
    MarketSessionSpec,
    ModelId,
    PositionBucket,
    PriorAnalysis,
    Tier,
    TierConfig,
    TierInfoDepth,
    Timeframe,
    UserTierContext,
} from '@/domain/types';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';

export type { UserApiKeyRequiredError };

/**
 * Usage tracking and daily limit options for analysis submissions.
 *
 * Re-exported from `@/application/usage/types` so existing public imports
 * (`@y0ngha/siglens-core` → `AnalysisUsageOptions`) keep working. The same
 * type is shared by every analysis use-case (technical, fundamental, news,
 * overall) — see the canonical definition in `usage/types.ts`.
 */
export type { AnalysisUsageOptions };

/**
 * Options controlling analysis submission behavior.
 */
export interface SubmitAnalysisOptions
    extends BackgroundTaskOptions, CacheOptions {
    /**
     * Market data provider injected by the consumer (siglens app).
     *
     * Must be provided when a cache miss can occur and bars will be fetched.
     * May be omitted when `skipEnqueueIfMiss: true` — that path short-circuits
     * before the fetch site.
     */
    marketDataProvider?: MarketDataProvider;
    /** Optional usage tracking. Omitted callers keep the previous behavior. */
    usage?: AnalysisUsageOptions;
    /** Request-scoped tier context used to enforce timeframe access. */
    tierContext?: UserTierContext;
    /** Tier configuration override, mainly for tests and controlled rollouts. */
    tierConfig?: TierConfig;
    /** LLM model identifier used to isolate cached results per model and for worker routing. */
    modelId?: ModelId;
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
     * Instrument asset class. Controls prompt framing: `'crypto'` drops
     * equity-specific language (earnings, fundamentals, analyst ratings) and
     * adds 24/7 context. Defaults to `'equity'` for backward compatibility.
     */
    assetClass?: AssetClass;
    /**
     * Currency used to render prices in the generated analysis text.
     *
     * Supplied by the caller, which owns the exchange→currency catalog; core
     * never infers it from the symbol (see {@link CurrencyCode}). It sets the
     * prompt's listing framing and price precision (`KRW` → a Korean listing
     * quoted in whole won), its pivot session calendar, and the stop-loss and
     * take-profit figures in `reconciledLevels.exit`. Omitted callers get
     * `'USD'`.
     *
     * ⚠️ Deliberately NOT part of the analysis cache key. Currency is a fixed
     * property of a symbol, so two requests for the same symbol cannot
     * disagree on it, and folding it into the key would change the key shape
     * every consumer peeks with for no benefit. That makes it a caller
     * contract: always pass the same currency for a given symbol. A caller
     * that varied it would have one symbol's framing, precision and pivot
     * calendar served from whichever request wrote the entry first.
     */
    currency?: CurrencyCode;
    /**
     * KRX tick table the listing's prices round to — `'etp'` for an ETF/ETN,
     * `'share'` (default) otherwise. The consumer decides from the listing;
     * ignored unless `currency` is `KRW`.
     *
     * `runAnalysis`, `runAnalysisForOverall`, `runOverallAnalysis` (and the
     * chat path) must all be given the same table for a symbol.
     *
     * Like `currency`, deliberately NOT part of the analysis cache key: a
     * symbol fixes whether it is a share or an ETF/ETN, so two requests for
     * it should never disagree. The flip side is a caller contract — an entry
     * written with the wrong table cannot be corrected until its TTL expires.
     */
    krxTickTable?: KrxTickTable;
    /**
     * Per-request deep-thinking toggle.
     * `true` requests the model's default/spec reasoning depth; `false` or
     * omitted requests the provider-minimized (worker-side) setting — the
     * pre-toggle default. Folded into the cache key so ON and OFF results
     * never collide (see {@link buildAnalysisCacheKey}); forwarded to the
     * worker `/analyze` body only when `true`. Tier enforcement (free tier
     * must not receive `true`) is the caller's responsibility — core forwards
     * whatever value it is given.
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
     * Member position-bucket hint. A
     * FINISHED bucket enum — never the raw average price or quantity —
     * derived by the caller from a server-read holding. Folded into the
     * cache key (see {@link buildAnalysisCacheKey}'s `positionBucket` param)
     * AFTER the reasoning suffix, and injected as a neutral Korean hint into
     * the prompt's `dynamic` section (see `buildAnalysisPrompt`'s
     * `positionBucket` param) — never into `stable`, and never part of the
     * skill selection (the bucket must not change which skills are injected).
     * `undefined` (no holding, free tier, or an unbucketable
     * position) produces the exact same cache key and prompt as omitting the
     * option entirely (backward compatible). Tier/holding gating (free tier
     * must never receive a bucket) is the caller's responsibility — core
     * forwards whatever value it is given.
     */
    positionBucket?: PositionBucket;
    /**
     * Prior-analysis-context history for this symbol + timeframe, supplied
     * by the consumer (siglens or another consumer) from its own database —
     * core has no storage of its own for past analyses. Size the query with
     * {@link analysisHistoryQuery} before fetching (passing the same
     * {@link SubmitAnalysisOptions.session}), **including** its
     * `generatedBeforeMs` bound (`generated_at < generatedBeforeMs`) —
     * without it, fresh generations push older rows out of the `LIMIT` and the
     * cache key changes on every request.
     *
     * Core narrows this list TWICE before any of it reaches the LLM: once
     * for the cache key (drops entries generated inside the CURRENT cache
     * window, so one user's freshly-finished analysis cannot invalidate
     * every other user's cache entry mid-window — see
     * `narrowPriorAnalysesForCacheKey`), then again for the prompt itself
     * (bar-anchored, deduped to one entry per bar, capped at
     * `PRIOR_ANALYSIS_LIMIT` — see `selectPriorAnalyses`). Both narrowings
     * are internal; the consumer only supplies the raw history and reads
     * the result.
     *
     * Omitting this field (or supplying `[]`) produces a prompt AND a cache
     * key that are BYTE-IDENTICAL to what this call produced before this
     * field existed — no `## Prior Analyses` section is rendered, and no
     * `:hist=<fingerprint>` key segment is appended (see
     * {@link buildAnalysisCacheKey}'s `historyFingerprint` param).
     */
    priorAnalyses?: readonly PriorAnalysis[];

    /**
     * Market-moving news events for this symbol, supplied by the consumer from
     * its own store — core has no news storage of its own.
     *
     * Core narrows this list twice before it reaches the LLM: once for the
     * cache key (impact filter, an upper time horizon for `1Day` and `1Week` on a
     * `scheduled` {@link SubmitAnalysisOptions.session}, then capped at
     * `MARKET_EVENT_CACHE_KEY_CAP` — bars are not available yet, see
     * `narrowMarketEventsForCacheKey` and `marketEventHorizonMs`), then
     * again for the prompt itself (bar-window cut, capped at
     * `MARKET_EVENT_LIMIT`; events after the last bar are selected separately
     * under `### After the last bar`, capped at `AFTER_LAST_BAR_EVENT_LIMIT` —
     * see `selectMarketEvents`). All three cuts use the same
     * impact-first ordering, so the second never has to reach past what the
     * first kept. Both narrowings are internal; the consumer only supplies the
     * raw list.
     *
     * The time horizon cuts news published after the latest daily bar that could
     * exist (weekend and holiday news), so it does not change the `:evt=` key
     * segment; pass such news in {@link freshMarketEvents} to print it. It applies only when `session` is supplied — without
     * it the key is unbounded, as before.
     *
     * Only the classification and the optional one-line `headline` travel —
     * never the body. Reading the article is the news and overall axes' job;
     * this axis needs the fact to explain a bar move. The headline is printed
     * but is not in the cache key: the key covers the publish time and the
     * classification.
     *
     * Omitting this field (or supplying `[]`) produces a prompt AND a cache key
     * that are BYTE-IDENTICAL to what this call produced before the field
     * existed — no `## Market Events` section, no `:evt=` key segment.
     */
    marketEvents?: readonly MarketEvent[];

    /**
     * Events read AFTER the cut the consumer applies to {@link marketEvents} to
     * keep its cache key stable, up to the analysis instant (on a daily chart,
     * today's news during the session). Same shape and same source as
     * `marketEvents`; the two may overlap, and an event in both (same publish
     * time and classification) prints once.
     *
     * **Rendered only, never folded into the cache key.** It is as-of-generation
     * context like the price: bars are not in the key either, so a cache hit
     * returns the analysis as it was written and a newer event does not
     * regenerate it. Do not work around that by moving these events into
     * `marketEvents`: every new article would then start a new generation.
     *
     * With a {@link session} a bar's end follows the market's hours (`barEndMs`:
     * on a scheduled market no later than the close of the session the bar belongs
     * to): an event joins the first bar that ends after it, and one published after
     * the last bar ended goes under `### After the last bar`. An earnings, guidance
     * or regulation event of high or medium impact that is not bullish, on one of
     * the last three bars or after the last bar, also suspends the short-term
     * sell-off verdict. Fresh events do not move `riskLevel`, which reads `marketEvents` alone. An event dated
     * after the analysis instant is dropped. Weekend and holiday news belongs
     * here: on daily and weekly charts the key cut of `marketEvents` drops it.
     *
     * Omitted or `[]`: the prompt is byte-identical to a run without the option.
     */
    freshMarketEvents?: readonly MarketEvent[];

    /**
     * What kind of product the symbol is, from the consumer's own catalog; core
     * never infers it. For a fund (`etf`, `etn`, `leveraged_etf`, `inverse_etf`)
     * the prompt states under the company name what its chart cannot show, and
     * the result's `instrumentNotice` names the warning to display. A `leverage`
     * other than 1 marks a product that resets daily, whatever its kind. The
     * measured sell-off rates print with their scope for a plain ETF or ETN and
     * not at all for a daily-reset product or `crypto`, and a kind other than
     * `stock` prints no `## Company Schedule`.
     *
     * Cache: `kind` is the last segment of the analysis key and of the peek
     * pointer (`:inst=<kind>`), absent for `stock` and for an omitted option, so
     * stock keys keep their shape. `leverage` and `tracks` are NOT in the key:
     * they are fixed properties of a symbol, so always pass the same ones for
     * it. A reader passes the writer's `kind` as `peekAnalysisCache`'s
     * `options.instrumentKind`.
     */
    instrument?: AnalysisInstrument;

    /**
     * `YYYY-MM-DD` report dates of THIS company, past and upcoming (e.g. from
     * the earnings calendar). The news-card category `earnings` is a theme
     * label — peer results, previews and earnings-season pieces carry it — so
     * an `earnings` {@link marketEvents} row counts as the company's own
     * report only from 1 day before to 3 days after one of these dates (UTC
     * calendar days). Omitted OR an empty array means "calendar unknown" (a
     * failed calendar fetch may yield `[]`): no row is ever presented as the
     * company's report (rendered as "earnings-related news") and the washout
     * verdict is suspended on the safe side.
     *
     * The nearest date from today (in the time zone of {@link session}, UTC
     * without one) that lies inside the chart's horizon also prints a
     * `## Company Schedule` section, so the plan can name the report it is
     * conditional on. It carries the date, never a count of days.
     *
     * Not part of the cache key: the dates change at most a few times a
     * year, and the prompt-version bump covers the wording change.
     */
    earningsDates?: readonly string[];

    /**
     * Market session of the analysed instrument. It decides how long a
     * freshly generated analysis stays cached (see `computeEffectiveTtl`): the
     * entry expires at that session's next regular close plus a settle buffer
     * (crypto: the next 00:00 UTC) instead of the single U.S.-shaped boundary
     * every market used before. Pass the spec the consumer already resolves for
     * the symbol — `US_EQUITY_SESSION`, `CRYPTO_SESSION`, or its own KRX spec.
     *
     * It also bounds `marketEvents` for the cache key on `1Day` and `1Week` with a
     * `scheduled` spec (see `marketEventHorizonMs`): news published after the
     * latest trading day's bar no longer changes the `:evt=` segment.
     *
     * On `1Day` it also anchors the `priorAnalyses` bucket at the last session
     * boundary (the same one the entry expires at — see
     * `priorAnalysisWindowStartMs`), so rows written after the close stay out
     * of the `:hist=` fingerprint until that session's entry expires. Pass the
     * same spec to {@link analysisHistoryQuery} so the SQL bound agrees.
     *
     * In a technical prompt it is also what proves the last bar is still forming (that bar is
     * then tagged and its volume called partial), and it brings the session block on `5Min` to
     * `1Hour` charts of a scheduled market and the hourly reading on `5Min` to `30Min` charts
     * (also when the daily fetch failed).
     *
     * Omitting it keeps the previous lifetime and an unbounded events key
     * exactly (backward compatible). The spec itself is deliberately NOT folded
     * into the cache key: it is a fixed property of a symbol, and folding it in
     * would change every key and drop the warm cache.
     */
    session?: MarketSessionSpec;

    /**
     * The market the symbol is read against (e.g. `{ symbol: 'SPY', label: 'S&P 500 (SPY)' }`), chosen
     * by the consumer's market profile; core never derives it from the symbol. On a cache miss the
     * run reads the benchmark's daily bars through the same `marketDataProvider` (in parallel with
     * the daily fetch, a failure only drops the line) and the prompt gains a `### Market Backdrop
     * (computed, daily bars)` block with the benchmark's trend and the symbol's 20- and 60-session
     * change against it (percentages only); the result carries it as `marketBackdrop`. Skipped when
     * `benchmark.symbol` is the analysed symbol. Omitted: no block, no field.
     *
     * Pass the same benchmark for a symbol on every call: its `symbol` is the last cache-key
     * segment (`:bm=<symbol>`, absent without one) of the analysis key and the peek key, so a
     * request made with another benchmark, or none, reads another entry. Peek callers
     * (`peekAnalysisCache`'s `options.benchmarkSymbol`) must pass the writer's benchmark symbol or miss.
     *
     * A failed benchmark read only drops the backdrop block: that analysis is cached without
     * `marketBackdrop` for its TTL (accepted: the block is optional context, and not retrying
     * avoids a retry storm on a provider outage).
     */
    benchmark?: MarketBenchmark;

    /**
     * What the market expects around this analysis (scheduled events with probabilities, and for
     * a crypto chart the DVOL and funding rate). The chart analysis prints only one
     * "schedule risk inside the analysis window" line, and only when an event falls inside the
     * window of `timeframe` (`ANALYSIS_EVENT_HORIZON_MS`); a crypto chart adds its two readings.
     * Probabilities and implied-move figures are never printed here, so the chart verdict does
     * not move. The block sits at the end of `dynamic`, after every per-call section.
     *
     * Cache: the key gains a last segment `:mctx=<digest>` where the digest covers the rendered
     * block, which already rounds figures to coarse steps (so a small move keeps the key). A
     * context that prints nothing adds no segment: omitted, `{}` or with no event inside the
     * window, the prompt and the key are byte-identical to a run without this option. The peek
     * pointer carries the same segment: `peekAnalysisCache` takes `marketContext` (and the same `now`
     * and `assetClass`) in its options to read it. Pass the same context to the
     * standalone call and to the overall pipeline's `technical` options, or to neither.
     */
    marketContext?: AnalysisMarketContext;

    /**
     * Whether the bars `marketDataProvider` returns include extended hours: intraday bars from
     * pre-market and after-hours trading, or a latest daily / weekly bar priced at the latest
     * extended-hours trade. Core does not detect or filter such bars; the consumer that supplies
     * them says so here, and the prompt then tells the model how to read their thin volume.
     *
     * Part of the cache key and the peek pointer (`:ext=1`), so an analysis of extended-hours
     * bars and one of regular-session bars never share an entry. Omitted or `false`: the prompt
     * and the key are byte-identical to a run without this option.
     */
    includesExtendedHours?: boolean;

    /**
     * Callback that receives the exact prompt sent to the model, for a
     * consumer that persists prompts alongside the analyses they produced
     * (offline evaluation, debugging).
     *
     * Called synchronously exactly ONCE, immediately after the prompt is
     * assembled and before the provider call — and ONLY on a cache miss; a
     * cache hit has no freshly assembled prompt to hand out. Omitting it
     * leaves behavior byte-identical (no prompt bytes, cache key, or result
     * change).
     *
     * The callback's own throw is caught and logged by core and never
     * propagates — a consumer's persistence failure must not fail an
     * analysis.
     *
     * **Fires at most once per real generation, not once per caller.** The
     * invocation lives inside the in-flight dedup factory: concurrent callers
     * that miss the same cache key each assemble their own prompt, but only
     * the winner's factory runs and the rest receive the winner's result.
     * Firing per caller would both duplicate the record and hand losers a
     * prompt that was never sent.
     *
     * **A fired record can be orphaned.** It fires immediately before the
     * provider call, so an abort (`signal`) or a provider failure after
     * retries leaves a captured prompt with no corresponding result and no
     * cache entry. Retries themselves do NOT re-fire — the retry wrapper
     * reuses the same assembled strings. A consumer persisting these must
     * therefore tolerate prompt records with no matching analysis row rather
     * than assuming a 1:1 correspondence.
     *
     * **May be async.** A rejected promise is caught and logged, exactly like
     * a synchronous throw. This is spelled out because the naive shape —
     * declaring `=> void` and wrapping the call in `try`/`catch` — silently
     * fails for the realistic case: a throw inside an `async` function never
     * surfaces synchronously, so the `catch` sees nothing and the rejection
     * goes unhandled, which Node terminates the process for by default. The
     * documented use here is persisting the prompt, i.e. an async write.
     *
     * **A concurrent loser's callback is not called at all.** Because the
     * invocation lives inside the dedup factory, when two callers miss the
     * same cache key with DIFFERENT callbacks only the winner's runs — the
     * loser still receives the winner's analysis result, but its own callback
     * never fires and it therefore has no prompt to store for that result.
     * This is the deliberate trade-off against the alternative, which is
     * worse: firing every caller's callback would hand losers a prompt that
     * was never sent, quietly misattributing text to a result it did not
     * produce. Consumers must treat the captured prompt as best-effort and
     * tolerate result rows with no prompt attached.
     */
    onPromptAssembled?: (record: AssembledPromptRecord) => void | Promise<void>;
    /**
     * Cancellation signal for the in-flight LLM call (used by `runAnalysis`).
     * When provided, passed through to `callAnalysisAi` so a dropped SSE
     * connection can abort the underlying AI provider request rather than
     * letting it run to completion against a gone client.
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

/**
 * Options controlling a public analysis poll response.
 *
 * The resolved caller tier is intentionally supplied at poll time: a job can
 * outlive a tier change, and its submit-time tier must never determine what a
 * later caller can read.
 */
export interface PollAnalysisOptions extends BackgroundTaskOptions {
    /** Resolved tier of the caller receiving this poll response. */
    tier?: Tier;
    /** Tier policy used to filter this poll response. */
    tierConfig?: TierConfig;
}

/**
 * Error returned when application tier gates block a timeframe request.
 */
export interface TierTimeframeAccessError {
    /** Machine-readable reason for the denial. */
    code: 'timeframe_not_allowed';
    /** Human-readable explanation suitable for API responses. */
    message: string;
    /** Tier used for the access decision. */
    tier: Tier;
    /** Timeframe requested by the caller. */
    timeframe: Timeframe;
    /** Timeframes available to the tier under the active config. */
    allowedTimeframes: Timeframe[];
}

/**
 * Analysis error result when tier timeframe access is denied.
 */
export interface TierGateErrorResult {
    status: 'error';
    error: TierTimeframeAccessError;
}

/**
 * @internal
 * Build the human-readable "timeframe not allowed" message shared by the
 * {@link buildTimeframeNotAllowedError} and the poll-side denial
 * paths so the wording never drifts between the call sites that report the same denial.
 *
 * @param tier - Tier used for the access decision.
 * @param timeframe - Timeframe requested by the caller.
 * @returns The message string embedded in the timeframe-gate error/result.
 */
export function timeframeNotAllowedMessage(
    tier: Tier,
    timeframe: Timeframe
): string {
    return `Timeframe ${timeframe} is not available for ${tier} tier.`;
}

/**
 * @internal
 * Build the {@link TierTimeframeAccessError} payload for a denied timeframe
 * request. Shared by every use-case that runs the timeframe gate
 * (`runAnalysis`, `runOverallAnalysis`) so the error shape stays byte-identical across
 * axes instead of being hand-duplicated at each call site.
 *
 * @param tier - Tier used for the access decision.
 * @param timeframe - Timeframe requested by the caller.
 * @param tierConfig - Tier configuration; defaults to {@link TIER_CONFIG} at
 *   each call site (this helper takes it as a required parameter so callers
 *   pass the same resolved config they used for the `isTimeframeAllowed` check).
 * @returns The error payload to embed in a `{ status: 'error', error }` result.
 */
export function buildTimeframeNotAllowedError(
    tier: Tier,
    timeframe: Timeframe,
    tierConfig: TierConfig
): TierTimeframeAccessError {
    return {
        code: 'timeframe_not_allowed',
        message: timeframeNotAllowedMessage(tier, timeframe),
        tier,
        timeframe,
        allowedTimeframes: getAllowedTimeframes(tier, tierConfig),
    };
}

/**
 * Analysis error result: usage limit exceeded, tier timeframe denied, or BYOK key required.
 */
export type SubmitAnalysisErrorResult =
    | { status: 'error'; error: AnalysisLimitError }
    | UserApiKeyRequiredError
    | TierGateErrorResult;

/**
 * The {@link SubmitAnalysisOptions} members that shape a technical prompt. Everything about
 * the model call (model, key, cache, usage, reasoning) is left out.
 */
export type TechnicalPromptOptions = Pick<
    SubmitAnalysisOptions,
    | 'assetClass'
    | 'benchmark'
    | 'currency'
    | 'earningsDates'
    | 'freshMarketEvents'
    | 'includesExtendedHours'
    | 'instrument'
    | 'krxTickTable'
    | 'locale'
    | 'marketContext'
    | 'marketEvents'
    | 'positionBucket'
    | 'priorAnalyses'
    | 'session'
>;

/** Options of `prepareAnalysisHandoff`. */
export interface AnalysisHandoffOptions extends TechnicalPromptOptions {
    /** Market data provider injected by the consumer. Always read: a handoff has no cache. */
    marketDataProvider: MarketDataProvider;
    /** Tier of the caller: gates the timeframe and caps the injected skills. */
    tierContext?: UserTierContext;
    /** Tier configuration override, mainly for tests and controlled rollouts. */
    tierConfig?: TierConfig;
}

/**
 * A technical analysis stopped right before the model call, for a consumer whose own model
 * writes the reply. Send `system`, `prompt` and `responseSchema` to that model, keep `state`,
 * and pass both the state and the reply to `completeAnalysisHandoff`.
 */
export interface AnalysisHandoff extends PromptHandoff {
    /**
     * The last bar the prompt was built from. `null` when the provider returned no bars: the
     * prompt then has no chart to analyse, so do not send it.
     */
    dataAsOf: AnalysisDataAsOf | null;
    /** The skill catalog failed to load, so the prompt carries fewer instructions. */
    skillsDegraded: boolean;
}

/** Result of `prepareAnalysisHandoff`. */
export type PrepareAnalysisHandoffResult =
    AnalysisHandoff | TierGateErrorResult;

/** Options of `completeAnalysisHandoff`. */
export interface CompleteAnalysisHandoffOptions {
    /** Tier of the caller, used to filter `result`. */
    tierContext?: UserTierContext;
    /** Tier configuration override, mainly for tests and controlled rollouts. */
    tierConfig?: TierConfig;
}

/** A technical reply finished by `completeAnalysisHandoff`. */
export interface AnalysisHandoffDone {
    status: 'done';
    kind: 'technical';
    /** Filtered for the tier of the caller. */
    result: AnalysisResponse | FilteredAnalysisResponse;
    lockedInfoDepth: readonly TierInfoDepth[];
    /** The same analysis before filtering, as on {@link RunAnalysisResult}. */
    unfilteredResult: AnalysisResponse;
}

/**
 * Result of `completeAnalysisHandoff`.
 *
 * - `done`: the finished analysis of the handoff's `kind`. Only the technical one is filtered
 *   for the tier (`result`, with `unfilteredResult` beside it); investor flows also carries
 *   its `scorecard`.
 * - `invalid_answer`: the reply is too long, is not a JSON object, lacks or mistypes a
 *   top-level field, or holds no analysis. `reason` says which, so the writer can correct the
 *   reply; the state stays usable.
 * - `stale_state`: the state is unreadable, or the state format or the prompt template
 *   version has changed since it was written. Prepare a new handoff.
 */
export type CompleteAnalysisHandoffResult =
    | AnalysisHandoffDone
    | NewsHandoffDone
    | OptionsHandoffDone
    | FundamentalHandoffDone
    | FinancialsHandoffDone
    | CongressHandoffDone
    | InvestorFlowsHandoffDone
    | OverallHandoffDone
    | HandoffAnswerRejected
    | HandoffStaleState;

/**
 * Result indicating the analysis cache missed but no job was enqueued because
 * the caller opted out via `skipEnqueueIfMiss`. The consumer is expected to
 * render a fallback in this case.
 */
export interface SubmitAnalysisMissNoTrigger {
    status: 'miss_no_trigger';
}

/**
 * Result of a `runAnalysis` call.
 *
 * - `cached`: a recent analysis was found in the cache and returned as-is.
 * - `done`: the LLM completed and the result is ready.
 * - `miss_no_trigger`: cache missed and `skipEnqueueIfMiss` was set; caller
 *   should render a fallback.
 * - `error`: a tier gate, usage limit, or BYOK gate denied the request.
 *
 * LLM-level failures (provider errors, network, abort) propagate as thrown
 * exceptions so the SSE handler can map them to appropriate HTTP responses.
 */
export type RunAnalysisResult =
    | {
          status: 'cached';
          result: AnalysisResponse | FilteredAnalysisResponse;
          lockedInfoDepth: readonly TierInfoDepth[];
      }
    | {
          status: 'done';
          result: AnalysisResponse | FilteredAnalysisResponse;
          lockedInfoDepth: readonly TierInfoDepth[];
          /**
           * The same analysis **before** tier filtering — for callers that
           * persist history rather than render.
           *
           * `result` above is what this tier may *see*; the tier's
           * `infoDepth` nulls out whatever it may not. That is right for
           * rendering and wrong for storage: a `free` caller's `infoDepth`
           * is `direction`/`summary`/`skill_detection` only, so `riskLevel`
           * arrives as `null` — and {@link PriorAnalysis} requires both
           * `trend` and `riskLevel`. Persisting the filtered shape therefore
           * yields rows that every later read must discard, which silently
           * empties the prior-analysis history for exactly the traffic that
           * produces most of it (anonymous visitors and SEO pre-warm, which
           * runs as `free` because the tier is folded into the cache key).
           *
           * This costs nothing to provide: the value is already computed and
           * is what gets written to the cache — filtering happens only on the
           * way out to the caller.
           *
           * Present on `done` only. A `cached` result means the row it came
           * from was already persisted when it was first generated.
           */
          unfilteredResult: AnalysisResponse;
      }
    | SubmitAnalysisMissNoTrigger
    | SubmitAnalysisErrorResult;

/**
 * Options for a `runBriefing` call.
 */
export interface RunBriefingOptions extends CacheOptions {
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
 * Options of `peekBriefingCache`: the cache injection plus the same
 * `marketContext` the matching `runBriefing` call used (a mismatch reads a key
 * nothing wrote).
 */
export interface PeekBriefingCacheOptions extends CacheOptions {
    marketContext?: AnalysisMarketContext;
}

/**
 * Result of a `runBriefing` call.
 *
 * - `cached`: a recent briefing was found in the cache and returned as-is.
 * - `done`: the LLM completed and the result is ready.
 *
 * LLM-level failures (provider errors, network, abort) propagate as thrown
 * exceptions.
 */
export type RunBriefingResult =
    | {
          status: 'cached';
          briefing: MarketBriefingResponse;
          generatedAt: string;
      }
    | { status: 'done'; briefing: MarketBriefingResponse; generatedAt: string };

/** Submit analysis outcome including application-level gate errors. */
export type SubmitAnalysisGatedResult =
    | {
          status: 'cached';
          result: AnalysisResponse | FilteredAnalysisResponse;
          lockedInfoDepth: readonly TierInfoDepth[];
      }
    | { status: 'submitted'; jobId: string }
    | SubmitAnalysisMissNoTrigger
    | SubmitAnalysisErrorResult;
