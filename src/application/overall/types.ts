import type { KeyPolicy } from '@/domain/keyRouting';
import type { KrxTickTable } from '@/domain/analysis/krxTick';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import type { BackgroundTaskOptions, CacheOptions } from '@/application/types';
import type { UserApiKeyRequiredError } from '@/application/byok/types';
import type { PromptHandoff } from '@/application/analysis/types';
import type {
    SubmitAnalysisOptions,
    SubmitAnalysisErrorResult,
} from '@/application/market/types';
import type {
    SubmitFundamentalAnalysisOptions,
    SubmitFundamentalAnalysisLimitError,
    SubmitFundamentalAnalysisFetchError,
    SubmitFundamentalAnalysisApiKeyRequiredError,
} from '@/application/fundamental/types';
import type {
    SubmitNewsAnalysisOptions,
    SubmitNewsAnalysisNoNewsError,
    SubmitNewsAnalysisLimitError,
    SubmitNewsAnalysisApiKeyRequiredError,
} from '@/application/news/types';
import type {
    AnalysisLimitError,
    AnalysisUsageOptions,
} from '@/application/usage/types';
import type { AnalysisLocale } from '@/domain/analysis/outputLocale';
import type {
    AnalysisResponse,
    AssembledPromptRecord,
    AssetClass,
    CurrencyCode,
    EarningsCalendarItem,
    EconomicCalendarEvent,
    EnrichedNewsItem,
    FinancialsScorecard,
    FundamentalAnalysisResponse,
    InvestorFlowsScorecard,
    MarketSessionSpec,
    ModelId,
    NewsAnalysisResponse,
    NewsInstrumentKind,
    OptionsAnalysisResponse,
    OptionsSnapshot,
    OverallAnalysisResponse,
    PriorAnalysis,
    Tier,
    TierConfig,
    Timeframe,
} from '@/domain/types';
import type {
    SubmitOptionsAnalysisLimitError,
    SubmitOptionsAnalysisApiKeyRequiredError,
    SubmitOptionsAnalysisOptions,
} from '@/application/options/types';
import type { FundamentalDataProvider } from '@/domain/ports/fundamentalDataProvider';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';

/** Axis identifier for the four-axis overall analysis pipeline. */
export type OverallAxis = 'technical' | 'fundamental' | 'news' | 'options';

// ─────────────────────────────────────────
// Dependency resolver input types
// ─────────────────────────────────────────

/**
 * Inputs carried by the overall dependency resolver.
 *
 * The `technical` field forwards the minimal options that the technical axis
 * (`runAnalysis`) requires (bars data is fetched internally by that function;
 * this field carries caller-controlled options only). The Phase-2 siglens
 * consumer is responsible for constructing this object.
 */
export interface OverallDependencyInputs {
    /** U.S. equity ticker (e.g. `"AAPL"`). */
    symbol: string;
    /** Company display name used by the technical-analysis prompt. Defaults to `symbol`. */
    companyName?: string;
    /** Bar resolution used for the technical analysis axis. */
    timeframe: Timeframe;
    /** LLM model identifier scoped across all four axes. */
    modelId: ModelId;
    /**
     * Per-request deep-thinking toggle,
     * scoped across all four axes AND the overall job's own AI call — mirrors
     * how `modelId` propagates uniformly to every axis submit. Folded into
     * {@link buildOverallCacheKey} (and the peek key) so overall's own ON/OFF
     * results never collide. An axis-level `reasoning` override (set on
     * `technical`/`fundamental`/`news`/`options`) takes precedence over this
     * top-level value for that one axis, same override precedence as
     * `userApiKey`.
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
     * Prior-analysis-context history for this symbol + timeframe, supplied
     * by the consumer (siglens or another consumer) from its own database —
     * mirrors `SubmitAnalysisOptions.priorAnalyses`, but feeds the OVERALL
     * prompt's own `## Prior Analyses` section directly (via
     * `buildOverallAnalysisPrompt`'s `priorAnalyses` param), NOT the
     * technical axis resolved inside this pipeline — that axis reads
     * `technical.priorAnalyses` (see below), and a consumer that wants the
     * technical axis to share a cache entry with its own standalone
     * `runAnalysis` call must supply the same value in both places.
     * Size the query with `analysisHistoryQuery(timeframe, 'overall', now,
     * technical.session)` before fetching, including its `generatedBeforeMs`
     * bound (the start of the `OVERALL_CACHE_TTL_SECONDS` window — with a
     * session, the last session boundary; core cuts this list with
     * `technical.session`, so the query must use the same spec). Both axes take the same lookback;
     * only the excluded recency window differs — leaving the window in the
     * `LIMIT` lets fresh generations evict older rows and change the key on
     * every request.
     *
     * Narrowed twice before reaching the LLM, same two-stage design as the
     * technical axis: once for the cache key (folded into `inputHash` via a
     * `narrowPriorAnalysesForCacheKey` fingerprint, since
     * `buildOverallCacheKey` has no dedicated history parameter), then again
     * bar-anchored for the prompt. Omitting this field (or supplying `[]`)
     * produces a prompt AND a cache key byte-identical to what this call
     * produced before this field existed.
     */
    priorAnalyses?: readonly PriorAnalysis[];
    /**
     * Callback that receives the exact prompt sent to the model for the
     * OVERALL axis, mirroring `SubmitAnalysisOptions.onPromptAssembled`
     * (technical axis) so a consumer can persist prompts from both axes
     * alongside the analyses they produced.
     *
     * Called synchronously exactly ONCE, immediately after the prompt is
     * assembled and before the provider call — and ONLY on a cache miss.
     * Omitting it leaves behavior byte-identical.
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
    /** Fundamental data provider implementation injected by the caller. */
    fundamentalProvider: FundamentalDataProvider;
    /**
     * Market data provider injected by the consumer (siglens app).
     *
     * Must be provided when a cache miss can occur and the daily fear/greed
     * bars will be fetched for the overall prompt.
     * May be omitted only when the overall submission is guaranteed to
     * short-circuit before the fetch site (e.g. `skipEnqueueIfMiss: true` in
     * {@link SubmitOverallAnalysisOptions}).
     */
    marketDataProvider?: MarketDataProvider;
    /**
     * Resolved subscription tier. Optional for backward compatibility with
     * direct test callers; the overall pipeline defaults to DEFAULT_TIER
     * when omitted.
     */
    tier?: Tier;
    /**
     * BYOK API key (top-level scope). Provided once at the overall level;
     * the dependency resolver propagates it to each axis option
     * (axis-level values take precedence if already set).
     */
    userApiKey?: string;
    /**
     * When `true`, the resolver forwards `skipEnqueueIfMiss: true` to every
     * axis submit call so cache misses on any axis return `'miss_no_trigger'`
     * instead of triggering a worker job. When all sub-axes resolve from
     * cache but the overall cache itself misses, the overall pipeline
     * also returns `'miss_no_trigger'` directly instead of generating the
     * overall analysis. Intended for
     * consumer-side gating of bot/crawler traffic.
     */
    skipEnqueueIfMiss?: boolean;
    /**
     * Enriched news items (already card-analyzed).
     *
     * Renamed from `news` to disambiguate from the per-axis options field
     * (`news`, see below). Typed as `ReadonlyArray<EnrichedNewsItem>` to
     * mirror `SubmitNewsAnalysisOptions.news`.
     *
     * Optional purely for backward compatibility — callers must supply
     * either `newsItems` (preferred) or the `@deprecated` `news` array alias.
     */
    newsItems?: ReadonlyArray<EnrichedNewsItem>;
    /** Upcoming or recent earnings calendar entries for the symbol. */
    upcomingCalendar: readonly EarningsCalendarItem[];
    /**
     * Scheduled macro-economic releases (FOMC, CPI, etc.), forwarded
     * unchanged to the news axis (`runNewsAnalysis`'s `macroCalendar`
     * option). Kept top-level (mirroring
     * `upcomingCalendar`) rather than folded into the `news` per-axis
     * options object, so a standalone `runNewsAnalysis` call and this
     * overall call built from the same top-level inputs produce the same
     * news input and therefore the same cache key. Defaults to `[]`,
     * matching `runNewsAnalysis`'s own default.
     */
    macroCalendar?: readonly EconomicCalendarEvent[];
    /**
     * Options forwarded verbatim to `runAnalysis` (the technical axis).
     *
     * The resolver does not interpret these options — the Phase-2 siglens
     * consumer supplies them. This avoids coupling the resolver to
     * bars/indicators data it would otherwise need to fetch itself.
     *
     * Pass at minimum `{}` when no overrides are needed; `runAnalysis`
     * itself uses sensible defaults. `force` and `fmpSymbol` are forwarded
     * to the `runAnalysis` parameters of the same name.
     *
     * NOTE on `usage`: any `usage` set here is **dropped** by the resolver
     * when the resolver is called from the overall pipeline — usage
     * tracking is owned at the overall layer to prevent triple-counting one
     * overall call as three analyses. The field stays in the type for
     * standalone resolver callers, but overall-pipeline users should
     * leave it unset.
     *
     * NOTE on `priorAnalyses`/`marketEvents`: both fold into the technical
     * axis' cache key (`:hist=` / `:evt=` segments — see
     * `buildAnalysisCacheKey`). A consumer that supplies them to its own
     * `runAnalysis` call but NOT here gets two keys for one analysis, and the
     * overall pipeline regenerates a technical analysis it could have read
     * from cache. That is not hypothetical: a consumer ran exactly that shape
     * (its standalone key grew a `:hist=` segment this one never had) and paid
     * for a duplicate technical generation per symbol per nightly pre-warm. Supply the same values in both places, or
     * in neither.
     *
     * NOTE on `positionBucket`: same rule — it folds into the technical key as
     * `:pos=`. This Pick once did not accept it at all, so a member
     * with a holding (whose technical tab is cached under `:pos=`) regenerated
     * the technical axis on every overall request. Pass the bucket the
     * consumer's standalone technical call uses, or omit it in both.
     *
     * NOTE on `instrument`: its `kind` folds into the technical key as `:inst=`
     * (nothing for a stock), so the same rule applies. `freshMarketEvents` is
     * never in a key; pass it here too, or a technical analysis this pipeline
     * generates is written without today's news.
     *
     * NOTE on `session`: it sets how long a technical analysis generated by
     * this pipeline stays cached (see `SubmitAnalysisOptions.session`), and it
     * also anchors the OVERALL axis' prior-analysis bucket (top-level
     * `priorAnalyses`) at the last session boundary. Pass the same session as
     * the standalone technical call so both write entries with the same expiry.
     *
     * NOTE on `benchmark`: its `symbol` folds into the technical key and its
     * peek pointer as `:bm=`. Pass the same benchmark as the standalone
     * technical call (or omit it in both), or the two never share a cache
     * entry and this pipeline generates a second technical analysis, one
     * written without the market backdrop.
     *
     * NOTE on `includesExtendedHours`: same rule, it folds into both keys as
     * `:ext=1`. Pass what the standalone technical call passes: both read the
     * bars of the same `marketDataProvider`.
     *
     * The other inputs of the technical key and prompt are top-level here:
     * `assetClass`, `locale`, `currency` and `krxTickTable`.
     */
    technical: Pick<
        SubmitAnalysisOptions,
        | 'usage'
        | 'tierContext'
        | 'tierConfig'
        | 'modelId'
        | 'userApiKey'
        | 'waitUntil'
        | 'reasoning'
        | 'priorAnalyses'
        | 'marketEvents'
        | 'freshMarketEvents'
        | 'instrument'
        | 'earningsDates'
        | 'positionBucket'
        | 'session'
        | 'benchmark'
        | 'marketContext'
        | 'includesExtendedHours'
    > & {
        /** Forwarded to `runAnalysis(... , force, ...)`. Defaults to `false`. */
        force?: boolean;
        /** Forwarded to `runAnalysis(... , fmpSymbol, ...)`. */
        fmpSymbol?: string;
    };
    /**
     * Options forwarded verbatim to `runFundamentalAnalysis`.
     * Omit `symbol`, `modelId`, and `dataProvider` — those are derived from the top-level inputs.
     *
     * Same `usage`-drop rule applies as for `technical` — see above.
     *
     * NOTE on `currentPrice`: it feeds the price-relative line (target upside)
     * of the fundamental prompt and is in no cache key. This pipeline and a
     * standalone `runFundamentalAnalysis` call share one cache entry, so
     * whichever runs first decides its content: omit the price here and an
     * analysis this pipeline generates is written with that line as `N/A` and
     * is then served to the standalone call too. Pass what the standalone call
     * passes: a number, `null`, or a lazy getter, which is called only when the
     * fundamental axis generates, never on a cache hit. When the axis is
     * skipped (`skipFundamental: true` or `assetClass: 'crypto'`) the value has
     * no effect and the getter is never called.
     */
    fundamental?: Pick<
        SubmitFundamentalAnalysisOptions,
        | 'tier'
        | 'tierConfig'
        | 'usage'
        | 'now'
        | 'waitUntil'
        | 'userApiKey'
        | 'reasoning'
        | 'currentPrice'
    >;
    /**
     * Options forwarded verbatim to `runNewsAnalysis`.
     * Omit `symbol`, `modelId`, `news`, and `upcomingCalendar` — those are derived from the top-level inputs.
     *
     * Renamed from `newsOptions` for naming parity with `fundamental` and `technical`.
     *
     * Same `usage`-drop rule applies as for `technical` — see above.
     *
     * Backward-compat: this field also accepts `ReadonlyArray<EnrichedNewsItem>`,
     * the legacy shape of the `news` *data* field (renamed to `newsItems`).
     * The resolver disambiguates at runtime by checking `Array.isArray(news)`:
     * - array → treated as enriched news items (legacy data alias)
     * - object → treated as the new per-axis options
     * Prefer the new fields (`newsItems` for data, `news` for options).
     */
    news?:
        | Pick<
              SubmitNewsAnalysisOptions,
              | 'tier'
              | 'tierConfig'
              | 'usage'
              | 'now'
              | 'waitUntil'
              | 'userApiKey'
              | 'reasoning'
              | 'marketContext'
          >
        | ReadonlyArray<EnrichedNewsItem>;
    /**
     * @deprecated Use `news` instead. Kept for one minor version for backward
     *   compatibility with the previous field name. Will be removed in a
     *   future minor release.
     */
    newsOptions?: Pick<
        SubmitNewsAnalysisOptions,
        | 'tier'
        | 'tierConfig'
        | 'usage'
        | 'now'
        | 'waitUntil'
        | 'userApiKey'
        | 'reasoning'
    >;

    /**
     * Pre-fetched options snapshot. Caller fetches via OptionsDataProvider
     * (or app-side adapter). Omit (or set undefined) to skip the options axis
     * gracefully — the resolver routes through an internal `no_chains_error`
     * branch and the resulting `DependencyStateCached.options` is set to
     * `null`, so the prompt builder receives a null options context (the
     * "옵션 미상장" hint). `DependencyState` itself has no dedicated
     * `'options_skipped'` variant; the skip is encoded as `kind: 'cached'`
     * with `options: null`.
     */
    optionsSnapshot?: OptionsSnapshot;

    /**
     * Per-axis options forwarded verbatim to `runOptionsAnalysis`.
     * Mirrors the technical/fundamental/news per-axis option fields.
     * `expirationDate` is computed by the resolver via pickNearestExpiration —
     * do not set it here.
     */
    options?: Pick<
        SubmitOptionsAnalysisOptions,
        | 'usage'
        | 'tier'
        | 'tierConfig'
        | 'modelId'
        | 'userApiKey'
        | 'waitUntil'
        | 'reasoning'
    >;

    /**
     * OI snapshot staleness marker. Forwarded to the prompt as a hint and
     * echoed back on `OverallAnalysisResponse.optionsOiStale` so the UI can
     * show a stale badge. Caller-determined: set to `true` when the snapshot
     * was captured outside U.S. options regular trading hours and the
     * open-interest counts are stale (still reflecting the previous session).
     */
    optionsOiStale?: boolean;

    /**
     * Pre-computed financials scorecard. Unlike the four polled dependency axes
     * (technical / fundamental / news / options), the financials axis is computed
     * synchronously and injected directly into the prompt without a polling job.
     * Omit to skip the financials axis in the overall analysis.
     */
    financialsScorecard?: FinancialsScorecard;

    /**
     * Pre-computed investor-flows scorecard (`evaluateInvestorFlows`). Injected
     * synchronously like {@link OverallDependencyInputs.financialsScorecard}: a
     * supplementary section in the overall prompt plus an optional
     * `investorFlowsBulletsKo` in the result, folded into the input hash so a changed
     * scorecard misses the cache.
     *
     * - omitted (`undefined`): investor flows is not integrated — prompt, schema and
     *   cache key are byte-identical to a run without this field;
     * - `null`: integrated, but the symbol has no investor flows data — the prompt says
     *   NO DATA explicitly (never neutral);
     * - a scorecard: rendered with weighting guidance and as-of dates.
     */
    investorFlowsScorecard?: InvestorFlowsScorecard | null;

    /**
     * What the market expects around this analysis, for the OVERALL prompt: scheduled events
     * inside the analysis window with their probabilities, the symbol's options-implied move
     * (equity), the active issues of its sector, and for crypto the DVOL and funding rate. It
     * is printed as a short `## Market Context` block after the prior analyses and before the
     * output schema, never changes an axis score or the composite, and is a separate input from
     * the `technical.marketContext` and `news.marketContext` of the two axes it wraps.
     *
     * Cache: a digest of the rendered block (figures already rounded to coarse steps, probabilities
     * to 5 points) folds into the input hash as `mc`. A context that prints nothing adds nothing, so
     * the hash, the key and the prompt are byte-identical to a run without this option.
     */
    marketContext?: AnalysisMarketContext;

    /**
     * Top-level force flag. When true, the resolver forwards `force: true` to
     * every axis submit call. Effective per-axis force is computed as
     * `topLevel.force ?? axis.force ?? false`, but only the `technical` axis
     * has a per-axis `force` field in its Pick (preserved for backward
     * compatibility). For `fundamental`/`news`/`options` the formula collapses
     * to `topLevel.force ?? false`. Used by the re-analyze button in the app,
     * which performs a 4-axis full refresh.
     *
     * Note on `??` semantics: this is undefined-fallthrough, not OR. An
     * explicit `topLevel.force = false` will NOT defer to a per-axis
     * `force = true` — `false` is a real value, not a missing one.
     */
    force?: boolean;

    /**
     * Instrument asset class. Controls which axes the dependency resolver
     * submits:
     * - `'equity'` (default): all four axes — technical, fundamental, news,
     *   options.
     * - `'crypto'`: technical + news only. The fundamental and options axes
     *   are skipped entirely (not submitted, not surfaced as errors). The
     *   resolved `DependencyStateCached` carries `fundamental: null` /
     *   `options: null` so the prompt builder treats them as intentionally
     *   absent rather than missing data.
     *
     * Also forwarded verbatim to the news axis's `runNewsAnalysis` call
     * — a standalone
     * `runNewsAnalysis` call and this overall call must build the SAME news
     * prompt from the same `assetClass`, since `buildNewsCacheKey` does not
     * fold `assetClass` into the cache key: an overall call that omitted it
     * would write an equity-framed prompt under the exact key a correctly
     * framed crypto `/news` call reads (and vice versa).
     *
     * Forwarded to the technical axis for the same reason: it picks the crypto
     * or equity framing of the technical prompt and the crypto readings of
     * `technical.marketContext`, and by itself it is not in the technical key.
     * Pass the same value as the standalone `runAnalysis` call. The
     * fundamental and options axes take no `assetClass`; a crypto run skips
     * them.
     *
     * Optional for backward compatibility — omit to keep equity behavior.
     */
    assetClass?: AssetClass;

    /**
     * Skips the fundamental axis. Set it for instruments that have no company
     * fundamentals (funds such as ETFs and ETNs); the consumer decides which
     * symbols those are, core never derives it from `instrumentKind` or
     * `technical.instrument`. The axis then makes no provider call and no model
     * call, and the overall prompt says it does not apply to this instrument
     * instead of reporting missing data.
     *
     * Independent of `assetClass`, and it does not touch the technical, news or
     * options axes. A `'crypto'` run already skips the axis and is unchanged by
     * this option.
     *
     * Cache: the input hash covers the fundamental result, which is `null` here,
     * so the overall key differs from the one a run with that axis uses; the
     * peek pointer, which holds no hash, adds `:fundamental=skip`. Omitted or
     * `false`, the calls, the prompt and both keys are the same as before.
     *
     * The run and the peek (`peekOverallAnalysisCache`) of one symbol must pass
     * the same value. With the option on the run only, the peek never sees the
     * fund result: it returns an older company-style result, fundamental bullets
     * included, until that entry's TTL ends, and `null` after that (or when there
     * is none). For crypto the peek must pass `assetClass: 'crypto'` as well:
     * the run adds no segment, and a peek with the option alone reads the fund
     * pointer.
     *
     * The result's `fundamentalBulletsKo` is always empty, as for crypto.
     * Defaults to `false`.
     */
    skipFundamental?: boolean;

    /**
     * Company or fund framing, forwarded to the news axis after the per-axis
     * `news` options, so this top-level value always wins. It is part of the
     * news cache key (`'fund'` only), so an overall run and a standalone
     * `runNewsAnalysis` call share an entry only when both pass the same value.
     * Defaults to `'company'`.
     */
    instrumentKind?: NewsInstrumentKind;

    /**
     * Listing quote currency, supplied from the caller's market profile (core
     * never derives it from the symbol — see {@link CurrencyCode}). Forwarded
     * to the technical, fundamental, and news axes and used by the overall
     * prompt's framing and level precision.
     * Defaults to `'USD'`.
     */
    currency?: CurrencyCode;
    /**
     * KRX tick table the listing's prices round to — `'etp'` for an ETF/ETN,
     * `'share'` (default) otherwise. The consumer decides from the listing;
     * ignored unless `currency` is `KRW`.
     *
     * Forwarded to the technical axis too. Pass the same table as
     * `runAnalysis` for a symbol. Like `currency`, deliberately NOT part of
     * the cache key (a symbol fixes it); an entry written with the wrong
     * table cannot be corrected until its TTL expires.
     */
    krxTickTable?: KrxTickTable;
}

// ─────────────────────────────────────────
// Dependency resolver output types
// ─────────────────────────────────────────

/**
 * @internal
 * All four dependency axes resolved — overall analysis can be built immediately.
 *
 * `options` is `null` when the axis was gracefully skipped (the caller omitted
 * `optionsSnapshot` or `runOptionsAnalysis` returned `no_chains_error`).
 * Non-null payloads carry the full options analysis to feed into the prompt.
 *
 * `fundamental` is `null` when the asset class is `'crypto'` or the caller set
 * `skipFundamental` — the fundamental axis is intentionally not submitted for
 * crypto instruments (no FMP company profile exists) nor for instruments it
 * does not apply to (funds). The prompt builder treats `null` as "no fundamentals"
 * rather than a missing-data error, matching the same null-means-skipped
 * convention already used by the options axis.
 */
export interface DependencyStateCached {
    kind: 'cached';
    technical: AnalysisResponse;
    /**
     * `null` when the fundamental axis was gracefully skipped (e.g. for
     * `assetClass: 'crypto'` or `skipFundamental: true`). Non-null otherwise.
     */
    fundamental: FundamentalAnalysisResponse | null;
    news: NewsAnalysisResponse;
    /**
     * Options axis result. `null` indicates a graceful skip (NoChains symbol
     * or absent snapshot). Optional so existing consumers that constructed
     * `DependencyStateCached` without options before this field existed (e.g. test mocks
     * from prior versions) still type-check; the resolver always sets it.
     */
    options?: OptionsAnalysisResponse | null;
}

/**
 * @internal
 * One or more dependency axes are still being processed.
 *
 * `pendingJobs` maps each axis to its background `jobId`, or `undefined`
 * if that axis resolved from cache and is not pending.
 */
export interface DependencyStatePending {
    kind: 'pending';
    pendingJobs: Record<OverallAxis, string | undefined>;
}

/**
 * @internal
 * One of the dependency axes returned `status: 'error'` or `status: 'key_error'`
 * from its submit function.
 *
 * `axis` identifies which axis failed; `error` carries the full submit result
 * object from the failing axis so consumers can narrow on `error.status` without
 * runtime `typeof` / `'status' in` guards.
 */
export interface DependencyStateError {
    kind: 'error';
    axis: OverallAxis;
    /**
     * Full submit result object from the failing axis.
     *
     * Carries the original status discriminant (`'error'` or `'key_error'`),
     * so consumers (notably the overall pipeline) can re-surface BYOK
     * errors with full type narrowing.
     */
    error:
        | SubmitAnalysisErrorResult
        | SubmitFundamentalAnalysisLimitError
        | SubmitFundamentalAnalysisFetchError
        | SubmitFundamentalAnalysisApiKeyRequiredError
        | SubmitNewsAnalysisNoNewsError
        | SubmitNewsAnalysisLimitError
        | SubmitNewsAnalysisApiKeyRequiredError
        | SubmitOptionsAnalysisLimitError
        | SubmitOptionsAnalysisApiKeyRequiredError;
}

/**
 * @internal
 * Resolver state indicating at least one axis missed cache and the resolver
 * was told (via `skipEnqueueIfMiss`) not to trigger a job. The overall caller
 * should surface a fallback without enqueueing anything itself.
 */
export interface DependencyStateMissNoTrigger {
    kind: 'miss_no_trigger';
}

/**
 * @internal
 * Result returned by {@link resolveOverallDependencies}.
 *
 * - `cached` — all four axes resolved from cache; the results are embedded.
 * - `pending` — one or more axes submitted new jobs; caller should poll.
 * - `error` — one axis returned an error (tier gate, usage limit, or fetch failure).
 * - `miss_no_trigger` — at least one axis missed cache and the resolver was
 *   asked to skip enqueueing (bot/crawler gating).
 */
export type DependencyState =
    | DependencyStateCached
    | DependencyStatePending
    | DependencyStateError
    | DependencyStateMissNoTrigger;

// ─────────────────────────────────────────
// Fundamental-skip sentinel types
// ─────────────────────────────────────────

/**
 * @internal
 * Sentinel returned by the dependency resolver when the fundamental axis is
 * gracefully skipped for a crypto instrument. Mirrors the options-axis
 * `no_chains_error` skip pattern — the resolver produces this value instead
 * of calling `runFundamentalAnalysis`, so no provider error can propagate.
 *
 * `status` and `code` share the same literal so consumers can narrow on either
 * field without ambiguity.
 */
export interface FundamentalCryptoSkip {
    status: 'no_fundamental_crypto';
    code: 'no_fundamental_crypto';
    error: string;
}

/**
 * @internal
 * Sentinel for a fundamental axis skipped with `skipFundamental`: it does not
 * apply to the instrument (a fund). Same shape as {@link FundamentalCryptoSkip},
 * with its own literal so the two reasons stay apart.
 */
export interface FundamentalNotApplicableSkip {
    status: 'no_fundamental_not_applicable';
    code: 'no_fundamental_not_applicable';
    error: string;
}

/** @internal Every reason the fundamental axis is skipped on purpose. */
export type FundamentalSkip =
    FundamentalCryptoSkip | FundamentalNotApplicableSkip;

// ─────────────────────────────────────────
// Submit
// ─────────────────────────────────────────

/**
 * Options controlling overall analysis submission behavior.
 *
 * Extends {@link OverallDependencyInputs} with background-task hooks plus an
 * overall-scoped tier/usage gate. The caller is responsible for constructing
 * all four dependency-axis options before invoking the overall pipeline.
 *
 * Usage tracking is intentionally owned at this layer (not per axis): a
 * single overall-analysis call must count as exactly one analysis,
 * even though it dispatches four axis submits internally. The dependency
 * resolver therefore drops any `usage` provided in `technical`/`fundamental`/
 * `news` axis options when called from overall — see
 * {@link resolveOverallDependencies}.
 */
export interface SubmitOverallAnalysisOptions
    extends OverallDependencyInputs, BackgroundTaskOptions {
    /** Tier configuration override, mainly for tests and controlled rollouts. */
    tierConfig?: TierConfig;
    /**
     * Optional usage tracking. When provided together with `tier`, the daily
     * analysis limit is checked once before any axis submit, and one usage
     * record is written on every path that returns a result (overall cache
     * hit or successful overall submit). Pending-dependency and axis-error
     * paths do not record.
     */
    usage?: AnalysisUsageOptions;
    /**
     * Reference timestamp for the overall-scoped limit check and usage record.
     * Defaults to `usage?.occurredAt ?? new Date()`.
     */
    now?: Date;
    // NOTE: `assetClass` is inherited from `OverallDependencyInputs`, which
    // controls both the dependency resolver (which axes to submit) and the
    // prompt builder framing. See `OverallDependencyInputs.assetClass`.
}

/**
 * The caller receives a cached overall analysis — no new job was created.
 */
export interface SubmitOverallAnalysisCached {
    status: 'cached';
    result: OverallAnalysisResponse;
}

/**
 * One or more dependency axes are still processing.
 *
 * The caller should poll each pending axis by its `jobId`, then retry
 * the overall analysis once all four are resolved.
 */
export interface SubmitOverallAnalysisPendingDependencies {
    status: 'pending_dependencies';
    /**
     * Maps each axis to its background `jobId`, or `undefined` if that
     * axis already resolved from cache and is not pending.
     */
    pendingJobs: Record<OverallAxis, string | undefined>;
}

/**
 * A new overall analysis job was submitted; poll with `jobId` for the result.
 */
export interface SubmitOverallAnalysisSubmitted {
    status: 'submitted';
    jobId: string;
}

/**
 * One of the dependency axes returned an error (tier gate, usage limit, or
 * fetch failure). The overall job is not submitted.
 */
export interface SubmitOverallAnalysisError {
    status: 'error';
    /** Axis that failed: `'technical'`, `'fundamental'`, `'news'`, or `'options'`. */
    axis: OverallAxis;
    /** Error payload from the failing axis submit result. */
    error: unknown;
}

/**
 * Daily analysis limit was exceeded by the overall-scoped usage check.
 * No axis submit was dispatched.
 *
 * Uses its own `status: 'limit_error'` discriminant (not `'error'`) so a
 * consumer narrowing on `result.status === 'error'` keeps the existing
 * `SubmitOverallAnalysisError` shape (with `axis` field) unaffected.
 */
export interface SubmitOverallAnalysisLimitError {
    status: 'limit_error';
    /** Machine-readable error code shared with per-axis usage limit errors. */
    code: 'usage_limit_exceeded';
    /** Structured limit error including the resolved tier. */
    error: AnalysisLimitError;
}

/**
 * Result variant when BYOK API key is required for the overall job's own AI call.
 */
export type SubmitOverallAnalysisApiKeyRequiredError = UserApiKeyRequiredError;

/**
 * Result indicating no overall analysis job was enqueued because the caller
 * opted out via `skipEnqueueIfMiss`. Returned in two cases:
 *
 * 1. At least one sub-axis cache missed — the dependency resolver
 *    short-circuits to `kind: 'miss_no_trigger'` and the overall cache is
 *    never even checked.
 * 2. All four sub-axes resolved from cache, but the overall cache itself
 *    missed — the overall pipeline short-circuits after the overall
 *    cache lookup.
 *
 * The consumer is expected to render a fallback in either case (typically
 * used for bot/crawler gating).
 */
export interface SubmitOverallAnalysisMissNoTrigger {
    status: 'miss_no_trigger';
}

/**
 * Union of all possible outcomes of the queued overall-analysis submit step.
 *
 * - `cached` — a fresh analysis exists in the cache; result is embedded.
 * - `pending_dependencies` — one or more axis jobs are still running; retry after polling each.
 * - `submitted` — overall analysis job submitted; poll the job until it resolves.
 * - `miss_no_trigger` — cache miss but enqueue skipped via `skipEnqueueIfMiss`.
 * - `error` — one of the dependency axes failed; see `axis` and `error` for details.
 * - `key_error` — BYOK API key required for the overall job's own AI call.
 */
export type SubmitOverallAnalysisResult =
    | SubmitOverallAnalysisCached
    | SubmitOverallAnalysisPendingDependencies
    | SubmitOverallAnalysisSubmitted
    | SubmitOverallAnalysisMissNoTrigger
    | SubmitOverallAnalysisError
    | SubmitOverallAnalysisLimitError
    | SubmitOverallAnalysisApiKeyRequiredError;

// ─────────────────────────────────────────
// Run (direct, non-queued)
// ─────────────────────────────────────────

/**
 * Options for a `runOverallAnalysis` call.
 *
 * Extends {@link SubmitOverallAnalysisOptions} with a cancellation signal so a
 * dropped connection aborts the entire dependency tree (technical, fundamental,
 * news, options) AND the overall LLM call in one shot. The signal is threaded
 * through to every axis's `run*` function and to `callAnalysisAi`.
 */
export interface RunOverallAnalysisOptions
    extends SubmitOverallAnalysisOptions, CacheOptions {
    /**
     * Cancellation signal. When the client disconnects, all four dependency
     * `run*` calls and the overall `callAnalysisAi` call are aborted via
     * the same signal, so no in-flight LLM call leaks after the request ends.
     */
    signal?: AbortSignal;
    /**
     * Retry a failed server-key DeepSeek generation once on the fallback Gemini
     * model (see `callAnalysisAi`). Default off — set only by callers where the
     * user could not choose the model (SEO prewarm, the ai.siglens.io agent);
     * a user-selected model must fail visibly instead.
     */
    providerFallback?: boolean;
    /**
     * Which key pays for generation. Default `'tier'` (free/member models on
     * the server key, byok-class models on `userApiKey`). `'byok-only'` makes
     * every generation use `userApiKey` regardless of model or tier, returns
     * the `key_error` result when it is missing, disables the server-key
     * `providerFallback`, and never reads a server key. Not part of any cache
     * key, so results are shared across policies; a cache hit is served by the
     * axes without a key. Unlike the single-axis use-cases, overall's own key
     * gate runs BEFORE the axes (they must run first to produce its cache key),
     * so a keyless generating byok-only call is denied up front. A keyless
     * byok-only cache probe (`skipEnqueueIfMiss: true`) skips that gate: it is
     * served a cached overall entry, or ends at `miss_no_trigger` with no
     * provider call. Concurrent byok-only runs only join runs on the same key.
     * See {@link KeyPolicy}.
     *
     * Scoped across all four dependency axes AND the overall job's own AI call,
     * like `modelId`. It is applied after any per-axis options, so an axis-level
     * object cannot opt itself out of `'byok-only'`.
     */
    keyPolicy?: KeyPolicy;
}

/**
 * Overall analysis completed successfully — result is the normalized response.
 */
export interface RunOverallAnalysisDone {
    status: 'done';
    result: OverallAnalysisResponse;
}

/**
 * Union of all possible outcomes from {@link runOverallAnalysis}.
 *
 * - `cached` — a recent overall analysis exists in the cache; result embedded.
 * - `done` — all four dependency axes resolved and the overall LLM completed;
 *   result embedded. Unlike the queued path, `pending_dependencies` and
 *   `submitted` can never occur — the dependencies are awaited server-side.
 * - `miss_no_trigger` — `skipEnqueueIfMiss` was set and at least one axis
 *   (or the overall cache) missed.
 * - `error` — a dependency axis or the overall gate returned an error.
 * - `limit_error` — the overall-scoped daily limit was exceeded.
 * - `key_error` — BYOK API key required for the requested model.
 *
 * LLM-level failures (provider errors, network, AbortError) propagate as
 * thrown exceptions so the SSE handler can map them to appropriate HTTP responses.
 */
export type RunOverallAnalysisResult =
    | SubmitOverallAnalysisCached
    | RunOverallAnalysisDone
    | SubmitOverallAnalysisMissNoTrigger
    | SubmitOverallAnalysisError
    | SubmitOverallAnalysisLimitError
    | SubmitOverallAnalysisApiKeyRequiredError;

// ─────────────────────────────────────────
// Poll
// ─────────────────────────────────────────

/**
 * Options controlling a public overall-analysis poll response.
 *
 * Mirrors {@link PollAnalysisOptions} (`@/application/market/types`): the
 * resolved caller tier is intentionally supplied at poll time so a job can
 * outlive a tier change, and its submit-time tier must never determine what
 * a later caller can read.
 */
export interface PollOverallAnalysisOptions extends BackgroundTaskOptions {
    /** Resolved tier of the caller receiving this poll response. */
    tier?: Tier;
    /** Tier policy used to gate this poll response's timeframe. */
    tierConfig?: TierConfig;
}

/**
 * Outcome of polling an overall-analysis job: still processing, finished, or errored.
 *
 * - `processing` — the worker has not finished yet; caller should retry.
 * - `done` — the overall analysis is ready; result is embedded.
 * - `error`: the worker reported a failure, the payload could not be
 *   normalized, or the caller tier is not allowed to access the job's
 *   timeframe (parity with the caller-tier timeframe gate of the technical axis).
 */
export type PollOverallAnalysisResult =
    | { status: 'processing' }
    | { status: 'done'; result: OverallAnalysisResponse }
    | { status: 'error'; error: string };

// ─────────────────────────────────────────
// Handoff (the consumer's own model writes the reply)
// ─────────────────────────────────────────

/**
 * Options of `prepareOverallHandoff`: the finished axis results, and what
 * `runOverallAnalysis` reads once its axes are resolved.
 */
export interface OverallHandoffOptions extends Pick<
    RunOverallAnalysisOptions,
    | 'symbol'
    | 'companyName'
    | 'timeframe'
    | 'tier'
    | 'tierConfig'
    | 'locale'
    | 'currency'
    | 'krxTickTable'
    | 'assetClass'
    | 'skipFundamental'
    | 'priorAnalyses'
    | 'marketContext'
    | 'financialsScorecard'
    | 'investorFlowsScorecard'
    | 'now'
> {
    /**
     * OI snapshot staleness marker, as `RunOverallAnalysisOptions.optionsOiStale`: a caveat in
     * the prompt and `optionsOiStale: true` on the result. Omitted means `false`.
     * `runOverallAnalysis` does not derive it either; it is the caller's call. To mark a
     * snapshot captured outside the U.S. regular session, pass
     * `!isEtRegularSessionOpen(new Date(snapshot.capturedAt))`.
     */
    optionsOiStale?: boolean;
    /** The technical analysis, unfiltered (`AnalysisHandoffDone.unfilteredResult` or `runAnalysis`'s). */
    technical: AnalysisResponse;
    /**
     * The fundamental analysis, or `null` when the axis is absent: crypto, or a fund (pass
     * `skipFundamental: true` with it). With `skipFundamental` a non-null value is not read.
     */
    fundamental: FundamentalAnalysisResponse | null;
    /** The news analysis, or `null` when there is no news. */
    news: NewsAnalysisResponse | null;
    /** The options analysis, or `null` when there is no usable options data. */
    options: OptionsAnalysisResponse | null;
    /** Market data provider for the daily Fear & Greed and prior-analysis bars. Always read. */
    marketDataProvider: MarketDataProvider;
    /** Trading session, as `RunOverallAnalysisOptions.technical.session`. */
    session?: MarketSessionSpec;
    /** Provider symbol when it differs from `symbol`. */
    fmpSymbol?: string;
}

/** An overall analysis stopped right before the model call. */
export type OverallHandoff = PromptHandoff;

/** Result of `prepareOverallHandoff`. */
export type PrepareOverallHandoffResult =
    OverallHandoff | SubmitOverallAnalysisError;

/** An overall reply finished by `completeAnalysisHandoff`. */
export interface OverallHandoffDone {
    status: 'done';
    kind: 'overall';
    result: OverallAnalysisResponse;
}
