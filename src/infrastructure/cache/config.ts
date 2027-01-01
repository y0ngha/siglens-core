import {
    compareMarketEventPriority,
    MARKET_EVENT_CACHE_KEY_CAP,
    RANKED_IMPACTS,
} from '@/domain/analysis/marketEvents';
import {
    localeKeySuffixFor,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { PRIOR_ANALYSIS_WINDOW_BARS } from '@/domain/analysis/priorAnalysis';
import { ISO_DATE_PREFIX_LENGTH } from '@/domain/constants/format';
import type {
    DashboardTimeframe,
    InstrumentKind,
    MarketEvent,
    MarketSessionSpec,
    NewsFeedCategory,
    OptionsExpirationFilter,
    PositionBucket,
    PriorAnalysis,
    StatementPeriod,
    Timeframe,
} from '@/domain/types';
import {
    TIMEFRAME_BARS_LIMIT,
    TIMEFRAME_LOOKBACK_DAYS,
} from '@/domain/constants/market';
import {
    KST_OFFSET_HOURS,
    MS_PER_DAY,
    MS_PER_HOUR,
    MS_PER_SECOND,
    SECONDS_PER_DAY,
    SECONDS_PER_HOUR,
    SECONDS_PER_MINUTE,
} from '@/domain/constants/time';
import {
    computeSecondsUntilCacheExpiry,
    secondsUntilNextRegularClose,
    secondsUntilNextRegularOpen,
    secondsUntilNextUtcMidnight,
} from '@/domain/utils';
import {
    isRegularSessionOpen,
    previousRegularSessionBoundaryMs,
    US_EQUITY_SESSION,
} from '@/domain/session';
import type {
    AnalysisHistoryAxis,
    AnalysisHistoryQuery,
    NarrowedMarketEvents,
    NarrowedPriorAnalyses,
} from '@/infrastructure/cache/types';
import { hashAnalysisInput } from '@/infrastructure/hash/analysisInput';

/**
 * @internal TTL for cached market briefings (in seconds).
 *
 * Set to one hour so all callers within a given hour share a single AI
 * briefing for the same dashboard summary. The briefing cache key
 * incorporates the ISO date+hour, so rollover happens automatically.
 */
export const MARKET_BRIEFING_CACHE_TTL = SECONDS_PER_HOUR;

/**
 * @internal Grid step (percentage points) an index's daily change is rounded
 * to before it enters the market-briefing cache key (`hashBriefingInput`).
 *
 * The prompt still carries the exact change; only the key is coarse, so an
 * intraday tick no longer misses the hourly slot. Half a point is roughly the
 * smallest index move a briefing would describe differently.
 *
 * **Trade-off, accepted deliberately.** A briefing served from cache quotes the
 * figures it was *generated* with. While every instrument stays inside its
 * bucket, that text keeps being served for the rest of the hourly slot (up to
 * {@link MARKET_BRIEFING_CACHE_TTL}, one hour) even though the page's live
 * quotes have moved — by less than one bucket step per instrument (0.5pp on
 * an index, 1pp on a sector, 2pt on volatility). The
 * alternative — exact values in the key — re-billed the LLM roughly once a
 * minute during the session. Consumers that show live numbers next to the
 * briefing should present the briefing as "as of generation" (`generatedAt`).
 */
export const BRIEFING_INDEX_CHANGE_BUCKET_PCT = 0.5;

/**
 * @internal Grid step (percentage points) for a sector ETF's daily change in
 * the market-briefing cache key. Wider than the index step: there are ~11
 * sectors, so a finer grid makes *some* sector cross an edge almost every
 * minute, and a single sector's half-point drift rarely changes the story.
 */
export const BRIEFING_SECTOR_CHANGE_BUCKET_PCT = 1;

/**
 * @internal Grid step (index points) for the volatility reading (VIX,
 * VKOSPI, …) in the market-briefing cache key. It ticks like any quote; two
 * points separates "calm" from "elevated" without churning on noise.
 */
export const BRIEFING_VOLATILITY_LEVEL_BUCKET = 2;

/** @internal 1시간봉 섹터 시그널 캐시 TTL(분) — 데이터 갱신 주기에 맞춤. */
export const SECTOR_SIGNALS_1HOUR_TTL_MINUTES = 15;
/** @internal 15분봉 섹터 시그널 캐시 TTL(분) — 데이터 갱신 주기에 맞춤. */
export const SECTOR_SIGNALS_15MIN_TTL_MINUTES = 5;

/** @internal 타임프레임별 섹터 시그널 캐시 TTL(초) 매핑. */
export const SECTOR_SIGNALS_TTL_BY_TIMEFRAME: Record<
    DashboardTimeframe,
    number
> = {
    '1Day': SECONDS_PER_HOUR,
    '1Hour': SECTOR_SIGNALS_1HOUR_TTL_MINUTES * SECONDS_PER_MINUTE,
    '15Min': SECTOR_SIGNALS_15MIN_TTL_MINUTES * SECONDS_PER_MINUTE,
};

/**
 * @internal Per-timeframe TTL (seconds) for cached symbol analyses.
 *
 * Keyed by {@link Timeframe} — shorter timeframes get shorter TTLs so
 * stale results never stay cached longer than the underlying bar
 * resolution. {@link computeEffectiveTtl} clamps these values further when
 * the daily KST cache-expiry boundary is approaching.
 */
export const ANALYSIS_CACHE_TTL: Record<Timeframe, number> = {
    '5Min': 5 * SECONDS_PER_MINUTE,
    '15Min': 15 * SECONDS_PER_MINUTE,
    '30Min': 30 * SECONDS_PER_MINUTE,
    '1Hour': SECONDS_PER_HOUR,
    '4Hour': 4 * SECONDS_PER_HOUR,
    '1Day': SECONDS_PER_DAY,
    // A weekly analysis expires at the same daily session boundary as `1Day`: the last
    // weekly bar is the unfinished week and moves with every daily bar.
    '1Week': SECONDS_PER_DAY,
};

/**
 * @internal Daily cache-expiry boundary in KST hours (24-hour clock).
 *
 * KST 05:00 = UTC 20:00 (prev day) = EDT 16:00 — aligned with U.S.
 * regular-session close so cached analyses expire as the final price is
 * printed, and the next request after close receives fresh results.
 *
 * @remarks
 * **Known asymmetry vs the usage day boundary.** The analysis cache rolls over
 * at KST 05:00 (= UTC 20:00 of the previous calendar day), but the daily usage
 * counter in {@link hashUsageIp} (`infrastructure/usage/hash.ts`) buckets by
 * UTC `YYYY-MM-DD`, i.e. it rolls over at UTC 00:00. This produces a 4-hour
 * window each day where new requests hit fresh cache (post-close) but still
 * count against the *previous* UTC usage day (until UTC 00:00 ticks over).
 * Aligning the two boundaries requires a stakeholder decision on which axis to
 * move; until then this comment is the documented source of truth.
 */
export const CACHE_EXPIRY_HOUR_KST = 5;

/**
 * @internal Minutes after a regular close at which a session-aware analysis
 * expires, so a result generated off still-settling closing data (KRX quotes
 * from the free provider lag ~20 minutes; end-of-day bars publish after the
 * bell) does not survive into the next session.
 */
export const ANALYSIS_CACHE_SETTLE_BUFFER_MINUTES = 30;

/**
 * @internal Compute the effective analysis-cache TTL for a given timeframe at `now`.
 *
 * Returns the smaller of:
 * - `ANALYSIS_CACHE_TTL[timeframe]` — the static per-timeframe ceiling.
 * - Seconds remaining until the next daily expiry boundary — ensures cached
 *   results don't survive into the next trading day.
 *
 * The daily boundary depends on `session`:
 * - **Omitted** — the next `CACHE_EXPIRY_HOUR_KST` boundary (KST 05:00 = the
 *   U.S. close in summer). Exactly the pre-`session` behavior.
 * - **Scheduled** (US, KRX, …) — that session's next regular close (holidays
 *   and half days honored through `closeMinuteFor`) plus
 *   {@link ANALYSIS_CACHE_SETTLE_BUFFER_MINUTES}. One U.S.-shaped boundary for
 *   every market let an analysis written before the KRX close be reused all
 *   evening, and in winter the KST 05:00 boundary lands an hour before the U.S.
 *   close.
 * - **Always-open** (crypto) — the next 00:00 UTC, when the daily bar closes.
 *
 * The cache KEY is unaffected by `session`; only the lifetime of what is
 * written under it changes.
 *
 * @param timeframe - Bar resolution.
 * @param now - The "now" reference; useful in tests.
 * @param session - Market session of the analysed instrument.
 * @returns Effective TTL in seconds (always at least 1).
 */
export function computeEffectiveTtl(
    timeframe: Timeframe,
    now: Date,
    session?: MarketSessionSpec
): number {
    if (session === undefined) {
        return Math.min(
            ANALYSIS_CACHE_TTL[timeframe],
            computeSecondsUntilCacheExpiry(now, CACHE_EXPIRY_HOUR_KST)
        );
    }
    const secondsUntilBoundary =
        session.kind === 'always-open'
            ? secondsUntilNextUtcMidnight(now)
            : secondsUntilNextRegularClose(
                  session,
                  now,
                  ANALYSIS_CACHE_SETTLE_BUFFER_MINUTES
              );
    // A scheduled spec with no trading day in range (a misconfigured spec) has
    // no boundary to cut at; the per-timeframe ceiling is the safe fallback.
    return Math.max(
        1,
        Math.min(
            ANALYSIS_CACHE_TTL[timeframe],
            secondsUntilBoundary ?? ANALYSIS_CACHE_TTL[timeframe]
        )
    );
}

/** @internal Cache TTL (seconds) for bars during a regular NYSE session (09:30–16:00 ET). */
export const BARS_OPEN_TTL_SECONDS = SECONDS_PER_MINUTE;
/** @internal Max cache TTL (seconds) for bars outside a regular session; caps "time until next open" when the next session is >24h away. */
export const BARS_OFFHOURS_TTL_CEILING_SECONDS = SECONDS_PER_DAY;

/**
 * Computes the effective cache TTL (seconds) for bars (OHLCV + indicators) at `now`.
 *
 * - During regular session: 60 s (`BARS_OPEN_TTL_SECONDS`) — the last bar is
 *   still forming; stale data must not survive past the next bar's close.
 * - Off-hours / weekends: `min(BARS_OFFHOURS_TTL_CEILING_SECONDS, seconds until next open)` —
 *   completed bars do not change until the next session opens, so the cache can
 *   survive exactly until that boundary.
 *
 * Unlike the analysis-cache TTL policy (which clamps to the session **close**
 * boundary), this function uses the session **open** boundary.
 *
 * The off-hours fallback (the seconds until the `session` spec's next regular
 * open) follows that spec's own time zone, weekend days and `closeMinuteFor`
 * calendar, so a KRX spec expires at the next KRX open rather than the next NYSE
 * one. A `CRYPTO_SESSION` short-circuits to `BARS_OPEN_TTL_SECONDS`.
 *
 * @param _timeframe - Bar resolution. Currently all timeframes share the same policy;
 *   the parameter is kept for signature consistency with the analysis-cache TTL helper.
 * @param now - Reference time for market-session detection. Pass explicitly for
 *   deterministic testing.
 * @param session - Market session schedule determining open vs off-hours TTL.
 *   Defaults to US_EQUITY_SESSION; pass CRYPTO_SESSION for 24/7 assets (always
 *   returns BARS_OPEN_TTL_SECONDS).
 * @returns Effective TTL in seconds.
 */
export function computeBarsEffectiveTtl(
    _timeframe: Timeframe,
    now: Date,
    session: MarketSessionSpec = US_EQUITY_SESSION
): number {
    // Fast path: 24/7 assets are always open; skip the getSessionStatus/isRegularSessionOpen call chain.
    if (session.kind === 'always-open') return BARS_OPEN_TTL_SECONDS;
    if (isRegularSessionOpen(session, now)) return BARS_OPEN_TTL_SECONDS;
    return Math.min(
        BARS_OFFHOURS_TTL_CEILING_SECONDS,
        secondsUntilNextRegularOpen(session, now)
    );
}

/** @internal Fallback model identifier used in cache keys when no specific model is tracked. */
export const DEFAULT_ANALYSIS_MODEL_ID = 'analysis-worker';

/**
 * @internal Cache-key suffix for the per-request reasoning ("deep-thinking")
 * toggle. Reasoning ON and OFF produce
 * materially different LLM output for the same inputs, so the two must never
 * share a cache entry — but OFF must stay indistinguishable from the
 * pre-toggle keyless behavior so existing cached entries and SSR peeks that
 * omit `reasoning` keep hitting the same key. Only `true` appends a suffix;
 * `false` and `undefined` are treated identically (no suffix), matching the
 * existing `skillFingerprint`-style "append only when supplied" convention
 * used throughout this file.
 */
function reasoningKeySuffix(reasoning?: boolean): string {
    return reasoning === true ? ':reason=on' : '';
}

/**
 * @internal Cache-key suffix for the AI **output language**.
 *
 * 같은 심볼·타임프레임·모델이라도 언어가 다르면 산출물이 다르므로 캐시를
 * 공유하면 안 된다 — 한국어 결과가 `/en` 요청에 그대로 나간다.
 *
 * `reasoningKeySuffix`와 같은 규약을 쓴다: **기본 로케일(ko)은 접미가 없다.**
 * 이 기능이 들어오기 전 키와 바이트가 같아야 이미 쌓인 한국어 캐시가 전부
 * 살아 있고, 로케일을 넘기지 않는 기존 호출부·SSR peek도 같은 키를 맞힌다.
 */
function localeKeySuffix(locale?: AnalysisLocale): string {
    return localeKeySuffixFor(locale);
}

/**
 * @internal Cache-key suffix for the member position-bucket hint. A member's
 * unrealized-P&L band (see {@link PositionBucket} / `bucketizePosition`)
 * personalizes the prompt, so a bucketed request must never share a cache
 * entry with the base (no-bucket) request or with a different bucket — but
 * omitting the bucket must stay indistinguishable from the pre-feature
 * keyless behavior so existing cached entries and SSR peeks that omit
 * `positionBucket` keep hitting the same key. Only a defined bucket appends a
 * suffix; `undefined` is a no-op, matching the `reasoningKeySuffix` "append
 * only when supplied" convention.
 */
function positionKeySuffix(bucket?: PositionBucket): string {
    return bucket ? `:pos=${bucket}` : '';
}

/**
 * @internal Cache-key suffix for the prior-analysis-context fingerprint (see
 * `narrowPriorAnalysesForCacheKey`).
 *
 * Mirrors the sibling suffix helpers' "append only when supplied" convention:
 * `undefined` — no history was supplied, or every candidate fell inside the
 * current cache window and none survived to be fingerprinted — produces no
 * suffix at all, so a caller that never passes `priorAnalyses` reads/writes
 * the exact same key this builder produced before the parameter existed.
 */
function historyKeySuffix(fingerprint?: string): string {
    return fingerprint !== undefined ? `:hist=${fingerprint}` : '';
}

/**
 * @internal
 *
 * Cache-key segment for the market-events fingerprint.
 *
 * Absent when no qualifying event exists, so a symbol with no market-moving
 * news produces the exact same key this builder produced before the parameter
 * existed.
 */
function eventsKeySuffix(fingerprint?: string): string {
    return fingerprint !== undefined ? `:evt=${fingerprint}` : '';
}

/**
 * Cache-key segment for the market benchmark the prompt was written against (WP-19): the
 * benchmark's symbol, absent without one (the repo's suffix convention: no benchmark, the key
 * shape every caller without one reads today). The benchmark decides whether the prompt carries
 * a `### Market Backdrop` block, so an entry written under one benchmark (or none) must not
 * serve a request made under another: absent, `SPY` and `KS11` are three different keys.
 */
function benchmarkKeySuffix(benchmarkSymbol?: string): string {
    return benchmarkSymbol === undefined ? '' : `:bm=${benchmarkSymbol}`;
}

/**
 * Cache-key segment for bars that include extended hours: `:ext=1`, absent for regular-session
 * bars (the key every caller without the option reads today). The two read different bars and a
 * different prompt line, so neither may serve the other.
 */
function extendedHoursKeySuffix(includesExtendedHours?: boolean): string {
    return includesExtendedHours === true ? ':ext=1' : '';
}

/**
 * Cache-key segment for the kind of product analysed: `:inst=<kind>`, absent for a stock and
 * without an `instrument`, so stock keys keep the shape they had before the option existed. The
 * fund's multiple and underlying are fixed by the symbol and stay out.
 */
function instrumentKeySuffix(kind?: InstrumentKind): string {
    return kind === undefined || kind === 'stock' ? '' : `:inst=${kind}`;
}

/**
 * Cache-key segment for the market-context block the prompt carries (see
 * `renderAnalysisMarketContext`): a digest of the block's own text, never of the
 * raw inputs. The block already prints probabilities rounded to 5 points and
 * coarse figures, so an input that moves without changing a printed value keeps
 * the segment, and an entry is shared by every request that renders the same
 * block. Absent when the block is empty, so a request without a context reads
 * the key it read before the parameter existed.
 */
function marketContextKeySuffix(fingerprint?: string): string {
    return fingerprint === undefined ? '' : `:mctx=${fingerprint}`;
}

/**
 * Peek-pointer segment for an overall run that skipped the fundamental axis by option
 * (`skipFundamental`, a fund). The pointer holds no input hash, so without it a result written
 * before the consumer classified the symbol as a fund would be served as the fund's. Empty
 * otherwise, crypto included, so those keys are the ones written before the option existed.
 */
function skipFundamentalKeySuffix(skipFundamental?: boolean): string {
    return skipFundamental ? ':fundamental=skip' : '';
}

/**
 * @internal
 * The latest session boundary at or before `now` — the instant the previous
 * session's analyses stopped being "current". Mirrors the expiry boundary
 * {@link computeEffectiveTtl} uses going forward, so `[this, next expiry)` is
 * exactly one cache lifetime.
 *
 * @returns Epoch ms, or `null` for a scheduled spec with no trading day in
 *   range (a misconfigured spec).
 */
function lastSessionBoundaryMs(
    session: MarketSessionSpec,
    now: Date
): number | null {
    if (session.kind === 'always-open') {
        return Math.floor(now.getTime() / MS_PER_DAY) * MS_PER_DAY;
    }
    return previousRegularSessionBoundaryMs(
        session,
        now,
        'close',
        ANALYSIS_CACHE_SETTLE_BUFFER_MINUTES
    );
}

/**
 * @internal
 * Start of the cache bucket `now` falls in — the boundary before which prior
 * analyses count toward the history key.
 *
 * **Anchored, not rolling.** A rolling boundary (`now - window`) moves every
 * millisecond, so any row generated in the previous window ages past it
 * partway through the current cache entry's life, changes the `:hist=`
 * survivor set, and orphans the entry — one extra generation per aging row,
 * per variant, every day. Buckets are aligned to the daily cache expiry
 * ({@link CACHE_EXPIRY_HOUR_KST}); every {@link ANALYSIS_CACHE_TTL} value and
 * {@link OVERALL_CACHE_TTL_SECONDS} divide a day evenly, so bucket edges also
 * coincide with that expiry. Within one bucket no row can newly qualify, so
 * the key is stable; it changes at most once, at the bucket edge.
 *
 * **Session-aware for day-long windows.** With a `session`, a window of a day
 * or more (`1Day` technical, the overall axis) starts at the **last session
 * boundary** instead — the same boundary {@link computeEffectiveTtl} expires
 * the cache entry at: the latest regular close plus
 * {@link ANALYSIS_CACHE_SETTLE_BUFFER_MINUTES} on a `scheduled` market, the
 * latest 00:00 UTC on an `always-open` one. The KST 05:00 anchor is a U.S.
 * close; for a KRX symbol it fell mid-way through an entry's life (written at
 * 19:00 KST, alive until the next 16:00 KST), so at 05:00 the evening's own
 * row joined the `:hist=` set, the key changed, and the first visitor of the
 * KR trading day regenerated an analysis of the same closed session. Shorter
 * windows keep the clock-anchored bucket: their bars move within a session.
 * A scheduled spec with no trading day in range falls back to the anchor.
 *
 * @param windowSeconds - The consuming axis' cache window.
 * @param now - Reference time (reuse the same instance for key and prompt).
 * @param session - Market session of the analysed instrument; the same spec
 *   passed as `SubmitAnalysisOptions.session`. Omit for the anchored bucket.
 * @returns Epoch milliseconds of the bucket start.
 */
export function priorAnalysisWindowStartMs(
    windowSeconds: number,
    now: Date,
    session?: MarketSessionSpec
): number {
    if (session !== undefined && windowSeconds >= SECONDS_PER_DAY) {
        const sessionStartMs = lastSessionBoundaryMs(session, now);
        if (sessionStartMs !== null) return sessionStartMs;
    }
    const windowMs = windowSeconds * MS_PER_SECOND;
    const offsetMs =
        (((CACHE_EXPIRY_HOUR_KST - KST_OFFSET_HOURS + 24) % 24) * MS_PER_HOUR) %
        windowMs;
    return (
        Math.floor((now.getTime() - offsetMs) / windowMs) * windowMs + offsetMs
    );
}

/**
 * Start of the analysis cache window `now` falls in for `timeframe` — the
 * instant the current cache entry's lifetime began. Everything the analysis
 * cache key folds in by time (prior-analysis history, market events) is cut at
 * exactly this boundary, so a consumer that sizes its own time-dependent input
 * to it (e.g. the news lookback it hands to `runAnalysis`) keeps that input —
 * and with it the key — stable for the whole window.
 *
 * It is the very value the key computation cuts at
 * (`priorAnalysisWindowStartMs(ANALYSIS_CACHE_TTL[timeframe], …)`), not a
 * second implementation: `5Min`–`4Hour` start at the clock-anchored bucket
 * (aligned to KST 05:00); `1Day` and `1Week` (both a one-day TTL) start at the
 * last session boundary when `session` is given — the latest regular close plus
 * the settle buffer (30 minutes) on a scheduled market, the latest 00:00 UTC on
 * an always-open one — and at the KST 05:00 anchor without it.
 *
 * Callers must pass the same `session` the analysis call gets
 * (`SubmitAnalysisOptions.session`); without it `1Day`/`1Week` fall back to the
 * KST 05:00 anchor, and a different spec yields a different window than the
 * key uses. Server-only (not exported from `index.client`).
 *
 * @param timeframe - Analysis timeframe.
 * @param now - Reference time; reuse the instance the analysis call uses.
 * @param session - Market session of the analysed instrument.
 * @returns The window start as a new `Date`.
 */
export function analysisCacheWindowStart(
    timeframe: Timeframe,
    now: Date,
    session?: MarketSessionSpec
): Date {
    return new Date(
        priorAnalysisWindowStartMs(ANALYSIS_CACHE_TTL[timeframe], now, session)
    );
}

/**
 * @internal
 *
 * Stage 1 of the two-stage prior-analysis narrowing that backs the
 * prior-analysis-context feature (see `PriorAnalysis` in
 * `domain/types.ts` for the feature overview). Cuts a
 * caller-supplied history of past analyses down to the set that may
 * legitimately determine the CACHE KEY for the CURRENT cache window, and
 * derives a short fingerprint of that set for
 * {@link buildAnalysisCacheKey}'s `historyFingerprint` parameter (the
 * overall axis instead folds the fingerprint into the object it hashes into
 * `buildOverallCacheKey`'s `inputHash` — see `runOverallAnalysis.ts`).
 *
 * **Why the window exclusion happens here, in infrastructure, rather than in
 * `domain/`.** The exclusion boundary is `currentWindowSeconds` — a
 * cache-policy value (`ANALYSIS_CACHE_TTL[timeframe]` for the technical axis,
 * `OVERALL_CACHE_TTL_SECONDS` for the overall axis) that `domain/` is not
 * permitted to import (`domain` may not import `infrastructure` — an ESLint
 * error, see `src/domain/CLAUDE.md`). Stage 2
 * (`selectPriorAnalyses` in `domain/analysis/priorAnalysis.ts`, and its
 * caller `buildAnalysisPrompt`/`buildOverallAnalysisPrompt`) narrows THIS
 * function's output further — by bar anchor and bar dedup — for the PROMPT.
 * The two stages must be fed from the exact same already-window-filtered
 * list — this function's `candidates` return value — or the fingerprint
 * (which determines the cache key) and the prompt (which determines what is
 * actually inside the response written under that key) can silently
 * disagree: a request could read a cache entry keyed for one set of prior
 * analyses while a DIFFERENT request rendered a different set into the
 * prompt that produced it, because each computed its own filtered view
 * independently instead of sharing one.
 *
 * **Why the window exclusion exists at all.** Without it, an analysis
 * generated mid-window would change the fingerprint (and therefore the
 * cache key) the moment it lands, for every OTHER caller requesting the same
 * symbol/timeframe/model for the rest of the window — one user finishing an
 * analysis would invalidate everyone else's cache entry mid-flight,
 * defeating the point of caching. Entries generated BEFORE the current
 * window opened carry no such risk: they were already visible when the
 * window's first request computed its key, so every request within the
 * window sees the identical prior-analysis set and therefore computes the
 * identical key, all the way until the window rolls over.
 *
 * Concretely, in order:
 * 1. Drop every entry with `generatedAt.getTime() >= windowStartMs`, where
 *    `windowStartMs` is the anchored bucket start from
 *    {@link priorAnalysisWindowStartMs} (inside the current bucket — including
 *    the boundary instant itself, which counts as "inside"). Anchored rather
 *    than rolling (`now - window`) so no row ages across the boundary while a
 *    cache entry is alive.
 * 2. Sort survivors newest-first and cap at
 *    {@link PRIOR_ANALYSIS_WINDOW_BARS} (21) — the same slack multiplier
 *    `selectPriorAnalyses` applies to its bar-count window, so under
 *    the expected density of at most roughly one analysis per bar this stage
 *    keeps everything stage 2 could still use. The cap is by COUNT, not by
 *    bar, so the two are not equivalent in the limit: on a symbol analysed
 *    many times within the same few bars, the 21 newest can all belong to
 *    those bars and stage 2 then sees fewer than 7 distinct bars. That
 *    degrades to a shorter section, never to wrong data.
 * 3. Hash the survivors' `generatedAt` epoch milliseconds (comma-joined, in
 *    the already-sorted order) via {@link hashAnalysisInput} — reused
 *    rather than reimplemented, per this module's existing hashing
 *    convention. `generatedAt` alone is sufficient to fingerprint the SET:
 *    it is exactly the field this function filters and sorts on, so any
 *    change to the survivor set (an entry aging out of the window, a new
 *    entry appearing before it) changes at least one epoch value and
 *    therefore the hash. The fingerprint deliberately does NOT cover
 *    `trend`/`riskLevel`/prices — those feed the PROMPT via stage 2, not the
 *    key; folding them in here would bust the cache key every time a past
 *    analysis were retroactively edited in the consumer's own database, a
 *    case this feature has no reason to invalidate on.
 *
 * @param priorAnalyses - Full history for this symbol + timeframe (and, for
 *   the overall axis, this tab), as supplied by the consumer via
 *   `options.priorAnalyses`. Order does not matter — this function sorts.
 * @param currentWindowSeconds - Length of the CURRENT cache window in
 *   seconds. NOT a `Timeframe` — the technical and overall axes' windows
 *   diverge independently of timeframe (overall is a fixed day regardless of
 *   chart resolution), so the caller resolves and passes the right window.
 * @param now - Reference time for the window boundary. The caller MUST reuse
 *   the exact same `Date` instance (or millisecond value) for this call and
 *   for the sibling prompt-building call in the same request — computing the
 *   two from separate `new Date()` calls risks a boundary crossing between
 *   them, which would make the cache key and the rendered prompt disagree
 *   about which entries are "in the window".
 * @param session - Market session of the analysed instrument, forwarded to
 *   {@link priorAnalysisWindowStartMs} (a day-long window then starts at the
 *   last session boundary). Must be the same spec the consumer passed to
 *   {@link analysisHistoryQuery}, so the SQL bound and this cut agree.
 * @returns `candidates` — the window-filtered, capped, newest-first list.
 *   Feed it to BOTH this key's `historyFingerprint` segment (via
 *   `fingerprint`) AND, unfiltered by bar (that is stage 2's job), to
 *   `selectPriorAnalyses` for the prompt. `fingerprint` — `undefined` when
 *   `candidates` is empty, so the caller can omit the key segment entirely
 *   and stay byte-identical to a request with no usable history at all (see
 *   {@link historyKeySuffix}).
 *
 * **Input-size contract.** The caller is expected to have sized its own query
 * with {@link analysisHistoryQuery}, whose `limit` already caps the array at
 * {@link PRIOR_ANALYSIS_WINDOW_BARS}. Nothing here enforces that:
 * this function sorts whatever it is handed, so a caller that forgets the
 * limit and passes an unbounded result set pays an O(n log n) sort on every
 * request. The cap below bounds everything downstream — including
 * `selectPriorAnalyses`' per-candidate scan over `bars` — so an oversized
 * input costs one sort, not unbounded work in the prompt path.
 */
export function narrowPriorAnalysesForCacheKey(
    priorAnalyses: readonly PriorAnalysis[],
    currentWindowSeconds: number,
    now: Date,
    session?: MarketSessionSpec
): NarrowedPriorAnalyses {
    const windowStartMs = priorAnalysisWindowStartMs(
        currentWindowSeconds,
        now,
        session
    );
    const cap = PRIOR_ANALYSIS_WINDOW_BARS;

    const candidates = priorAnalyses
        .filter(entry => entry.generatedAt.getTime() < windowStartMs)
        .toSorted((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime())
        .slice(0, cap);

    if (candidates.length === 0) {
        return { candidates, fingerprint: undefined };
    }

    const fingerprint = hashAnalysisInput(
        candidates.map(entry => entry.generatedAt.getTime()).join(',')
    );
    return { candidates, fingerprint };
}

/**
 * @internal
 *
 * Stage 1 of the two-stage market-events narrowing: picks the events that can
 * reach the prompt and fingerprints them for the cache key.
 *
 * **Deliberately does not take bars.** The cache key must exist before the
 * cache is read, and bars are only fetched after a miss — the same ordering
 * constraint `narrowPriorAnalysesForCacheKey` works around. So stage 1 filters
 * on impact plus an upper time horizon that needs no bars (`1Day` and `1Week`
 * on a `scheduled` session only, see `marketEventHorizonMs`), and stage 2
 * ({@link selectMarketEvents}, called from `buildAnalysisPrompt`; the section
 * formatter receives the finished selection) places the events on the bars and
 * applies the render caps once bars exist.
 * Stage 1 is therefore the wider of the two, which is safe: two requests
 * looking at the same symbol with the same caller-supplied lookback see the
 * same candidates, so they agree on the key. It caps at
 * {@link MARKET_EVENT_CACHE_KEY_CAP} using the **same**
 * {@link compareMarketEventPriority} ordering stage 2 uses — cutting by
 * recency here would drop a lone `high` event behind fresher `medium` ones,
 * and stage 2 could never see it.
 *
 * Unlike prior analyses there is no TTL gate. Prior analyses need one because a
 * user's own freshly-finished analysis would otherwise invalidate every other
 * user's cache entry mid-window. Events are facts about the past, so that
 * cannot happen; the one thing that shifts the set is a late-arriving article,
 * which costs a single miss and buys a more accurate answer.
 *
 * **Time horizon.** `horizonMs` (see `marketEventHorizonMs`) removes events from
 * the keyed candidates, and only from them: news published after the latest bar
 * that could exist, such as weekend or holiday news while daily bars are frozen,
 * must not start a new generation. It is applied here, **before** the cap, so an
 * event cut here is in neither the key nor the candidates. `null` (the default)
 * is unbounded.
 *
 * **What the key does not cover.** The prompt reads these candidates merged with
 * `freshMarketEvents`, which never pass through here. That is how weekend news
 * still renders (under `### After the last bar`): outside the key, as of the
 * generation.
 *
 * The fingerprint covers publication times and classifications (never the
 * headline) — the same selection arriving in a different order must not split
 * the cache.
 *
 * @param events - Candidate events, any order.
 * @param horizonMs - Exclusive upper bound on `publishedAt` in epoch ms, or
 *   `null` for no bound.
 */
export function narrowMarketEventsForCacheKey(
    events: readonly MarketEvent[],
    horizonMs: number | null = null
): NarrowedMarketEvents {
    const candidates = events
        .filter(entry => RANKED_IMPACTS.includes(entry.impact))
        .filter(
            entry =>
                horizonMs === null || entry.publishedAt.getTime() < horizonMs
        )
        .toSorted(compareMarketEventPriority)
        .slice(0, MARKET_EVENT_CACHE_KEY_CAP);

    if (candidates.length === 0) {
        return { candidates, fingerprint: undefined };
    }

    // 분류값까지 해시에 넣는다 — `publishedAt`만으로는 부족하다.
    //
    // `narrowPriorAnalysesForCacheKey`는 `generatedAt`만 해시하는데, 그쪽은
    // 한 번 만들어진 분석이 다시 쓰이지 않아 시각이 곧 내용의 식별자다.
    // 뉴스는 다르다: 같은 기사가 수집된 지 한참 뒤에 다시 분류될 수 있고, 그때
    // `publishedAt`은 그대로인
    // 채 `impact`/`sentiment`/`category`만 바뀐다. 시각만 해시하면 그런 갱신이
    // 캐시 키를 바꾸지 못해, 렌더된 `## Market Events` 문구가 TTL이 끝날 때까지
    // 옛 분류를 그대로 보여 준다.
    //
    // 정렬한 뒤 해시하는 것은 같은 이유다 — 입력 순서가 캐시를 쪼개면 같은
    // 화면을 보는 두 요청이 항목을 공유하지 못한다.
    const fingerprint = hashAnalysisInput(
        candidates
            .map(
                entry =>
                    `${entry.publishedAt.getTime()}:${entry.category}:${entry.sentiment}:${entry.impact}`
            )
            .toSorted()
            .join(',')
    );
    return { candidates, fingerprint };
}

/**
 * @internal
 * Fixed model identifier for the market briefing. Core owns this choice and
 * sends it on the dispatch body; it is also folded into the briefing cache key
 * so a model change misses the old cache.
 */
export const BRIEFING_MODEL_ID = 'deepseek-v4.1-flash' as const;

/**
 * Prompt-template version folded into the technical and fundamental analysis
 * cache keys.
 *
 * This is a **separate invalidation axis** from {@link CACHE_KEY_SCHEMA_VERSION}:
 * the schema version tracks the cached *response shape*, while this tracks the
 * *prompt template* fed to the LLM. The technical/fundamental keys carry no
 * input/prompt hash (unlike news/overall, which fold a skill fingerprint into
 * their input hash), so without this lever editing a prompt template would not
 * invalidate already-cached analyses until the TTL elapsed.
 *
 * Bump this string whenever a technical or fundamental prompt template changes
 * in a way that would make previously cached results stale. Old keys (e.g.
 * `p1`) are simply never looked up after a bump and naturally expire via TTL.
 *
 * @remarks
 * **Distinct from the skill-catalog fingerprint axis.** The chart and
 * fundamental keys also carry an optional `skillFingerprint` segment (see
 * {@link buildAnalysisCacheKey} / `hashSkillCatalog`). That fingerprint folds the
 * *entire loaded catalog's* selection metadata (every skill's
 * `name`/`gating`/`tokenCost`/`computedCard`/`confidenceWeight`), so editing one of
 * those frontmatter fields on ANY single skill
 * changes the fingerprint and therefore busts the chart + fundamental cache for
 * EVERY symbol and timeframe at once — opening a cold-cache window (a burst of
 * regeneration / LLM cost) after an edit to any of those fields until the cache re-warms. This is
 * a separate invalidation axis from this `PROMPT_TEMPLATE_VERSION` string: bump
 * this lever for prompt-template wording changes; the skill-fingerprint axis
 * moves automatically on an edit to any of those fields. Stage skill edits with that
 * fleet-wide cold-cache cost in mind.
 *
 * @remarks
 * **`p2` = PROMPT_DIGEST activation.** This version was bumped when
 * `skill.content` switched from the full skill body to the condensed
 * `PROMPT_DIGEST` section, since that changes the prompt bytes sent to the
 * LLM and therefore must invalidate previously cached results.
 *
 * @remarks
 * **`p3` = selection-engine activation.** This constant covers the
 * technical AND fundamental keys, and both templates' bytes change: the
 * technical prompt gains the category/type whitelist, the core/selected split
 * (always_on core first, fired skills relevance-ordered after), and fail-closed
 * gating; the fundamental prompt's skills are now name-sorted by the shared
 * selector instead of catalog order.
 *
 * @remarks
 * **`p4` = stable/dynamic assembly split, Design C ("skills-to-system
 * split").** Both `buildAnalysisPrompt` (technical) and
 * `buildFundamentalAnalysisPrompt` now return `AssembledPrompt { stable,
 * dynamic }` instead of a single string; `stable` carries ONLY the
 * `always_on` skill digests (moved out of the user prompt into the system
 * prompt), and `dynamic` is the ENTIRE rest of the prompt in the same,
 * unchanged production order — the intent/guidelines/guardrail sections and
 * every other user-prompt section keep their original position. The
 * fingerprint only covers skill metadata (`{name, gating, tokenCost}`), so
 * relocating the skill digests changes prompt bytes without changing that
 * fingerprint, requiring a manual bump per the versioning policy.
 *
 * @remarks
 * **`p5` = output-rules prose dedup, TECHNICAL ONLY this round.**
 * `buildAnalysisRequest` (in `prompt.ts`, feeding `buildAnalysisPrompt`) drops
 * several field-by-field prose enumerations that only restated what
 * `TECHNICAL_RESPONSE_SCHEMA` already enforces (required-ness, the `"skill"`
 * literal enum, the trend enum) — see that function's inline comments for the
 * exact deleted/kept lines. Behavioral rules the schema cannot express (bias
 * mapping for non-detected patterns, the neutral fallback, cross-field name
 * matching, Korean/content constraints) and the minimal "respond with a single
 * JSON object" directive are kept verbatim. `buildFundamentalAnalysisPrompt`
 * has its own, separate output-rule prose (not shared with
 * `buildAnalysisRequest`) and was NOT touched this round, so its bytes are
 * unchanged — unlike `p3`/`p4`, which changed both templates. Bumping this
 * shared constant still cold-starts the fundamental cache as a side effect of
 * the shared invalidation axis; that is accepted under the policy that a warm-cache
 * cold start on each prompt change is acceptable, not a sign that the
 * fundamental template changed.
 *
 * @remarks
 * **`p6` = free-tier skill sampling.** The
 * loaded skill catalog is now deterministically sampled per tier before
 * assembly (`sampleSkillsForTier` via `createSkillSamplingPlan`): free-tier
 * requests cap each skill-type group to at most 3 skills, changing which
 * skills' digests reach both the technical AND fundamental prompts. Callers
 * now pass `${tier}:${sampledSkillFingerprint}` as the `skillFingerprint`
 * segment (see {@link buildAnalysisCacheKey} / {@link buildFundamentalCacheKey}),
 * so free and non-free requests, and different sampled subsets, never share a
 * cache entry. Bumped to invalidate warm caches carrying pre-tier-gating
 * (unfiltered) content.
 *
 * @remarks
 * **`p6` did NOT bump for the member position-bucket hint's *introduction***. When the hint
 * was first added it only *appended* a distinct `:pos=<bucket>` segment (see
 * {@link buildAnalysisCacheKey} / `positionKeySuffix`) that was never written
 * before, so it landed on a brand-new key namespace — no previously-cached
 * entry became stale, and the no-bucket path stayed byte-identical to the
 * pre-feature key. Bumping then would have needlessly cold-started the entire
 * warm cache (every symbol/timeframe/model, anonymous included) for zero
 * correctness gain.
 *
 * @remarks
 * **`p7` = position-hint reframed to position-management (follow-up).** `formatPositionHintSection` was strengthened from a single
 * passive "참고: … 구간에 있습니다." reference line into an instructive holder /
 * position-management framing (보유자 관점 — 보유 지속 / 부분 익절 / 추가매수 / 손절
 * 규율 시나리오). This changes the technical prompt's bytes for EVERY bucketed
 * request, so — unlike the hint's introduction above — warm bucketed entries
 * carrying the old passive line MUST be invalidated. The bump is shared by the
 * technical AND fundamental cache keys AND the SSR peek path, so it also
 * cold-starts non-bucketed and fundamental entries as a side effect; that
 * fleet-wide re-warm is accepted per the versioning policy (no way to scope the
 * lever to only the `:pos=*` namespace). Still bucket-qualitative (no digits)
 * and disclaimer-safe — see `positionHintSection.ts`.
 *
 * @remarks
 * **`p8` = pure-Korean output rule + holder-consistent position framing.** Two
 * technical-prompt byte changes ship together: (1) `buildAnalysisRequest` (in
 * `prompt.ts`) gains a STRICT output-language rule forbidding 한자(漢字)/Chinese
 * characters in Korean prose (all fields must be pure Hangul), fixing observed
 * Sino-Korean 한자 leakage (e.g. `附近` → `부근`); and (2)
 * `formatPositionHintSection` is reframed from the p7 parallel "보유자는… /
 * 신규 진입자는…" hedge to a holder-CONSISTENT framing — the reader is treated
 * as the holder throughout, the conclusion/strategy leads with an explicit
 * holder opener ("현재 '<구간>' 구간에 계신 보유자 관점에서"), and position
 * management is the primary frame with new-entrant commentary demoted to brief
 * secondary. Rule (1) changes the technical prompt bytes for EVERY request (not
 * just bucketed ones); rule (2) changes them for bucketed requests. The bump is
 * shared by the technical AND fundamental cache keys AND the SSR peek path, so
 * warm entries carrying the old bytes are invalidated fleet-wide; that re-warm
 * is accepted per the versioning policy. Still bucket-qualitative (no digits)
 * and disclaimer-safe — see `positionHintSection.ts`.
 *
 * @remarks
 * **`p9` = prior-analysis-context section.** `buildAnalysisPrompt` gains an
 * optional trailing `priorAnalyses` parameter; when the caller supplies a
 * usable history (narrowed by `narrowPriorAnalysesForCacheKey` for the key,
 * then `selectPriorAnalyses` for the prompt — see those functions' docs), a
 * new `## Prior Analyses` section plus the {@link
 * PRIOR_ANALYSIS_GUARDRAIL "prior-analysis guardrail"} line is appended to
 * the technical prompt's dynamic tail. This changes the technical prompt's
 * bytes ONLY for requests that actually carry usable prior-analysis history
 * (the section renders to `''` and is skipped otherwise, so a caller that
 * omits `priorAnalyses` — or supplies it with nothing surviving the two-stage
 * narrowing — gets byte-identical prompt output to before this parameter
 * existed). The bump is still required and still fleet-wide: this constant
 * has no per-history-presence axis to scope it to (unlike `positionBucket`'s
 * separate `:pos=*` key segment), so bumping cold-starts every technical AND
 * fundamental cache entry (and the SSR peek path) as a side effect, same
 * trade-off accepted for `p7`/`p8`. Without the bump, a symbol with a warm
 * `p8` cache entry would keep serving history-free analyses for the rest of
 * its TTL even once the consumer starts sending `priorAnalyses`.
 *
 * @remarks
 * **`p10` = bar timestamps rendered to the minute in both sections.**
 * `## Recent Bar Data` already printed `YYYY-MM-DD HH:mm`; `## Prior Analyses`
 * sliced the same value down to the date. On intraday timeframes that made
 * every call from one session collapse to a single string, leaving the
 * `N bars ago` count as the only ordering signal — and that count cannot be
 * turned back into elapsed time, because bar-indexed distance skips overnight
 * and weekend gaps (`20 bars ago` on a 15-minute chart reads as five hours but
 * can span a whole night). Both sections now share `formatBarDateTime`, so a
 * past call's stamp appears verbatim in the bar row it was made on.
 *
 * Scope is the same as `p9`, not wider: `formatBarRow` already produced this
 * exact string (local `DATETIME_DISPLAY_LENGTH` slice), so routing it through
 * the shared helper is a pure refactor with byte-identical output. The only
 * changed bytes are in `## Prior Analyses`, which `formatPriorAnalysisSection`
 * renders as `''` unless the request carries usable history. The bump is still
 * fleet-wide for the same reason `p9` was — the constant has no
 * per-history-presence axis to scope it to.
 *
 * @remarks
 * **`p11` = market-events context section.** `buildAnalysisPrompt` gains a
 * trailing `marketEvents` parameter; when the caller supplies qualifying
 * events, a `## Market Events` block renders between the bar data and the
 * prior-analysis section, naming what landed on those bars (category,
 * sentiment, impact — never the headline). Bytes change only for requests
 * carrying events, since `formatMarketEventsSection` returns `''` otherwise —
 * the same scope as `p9`/`p10`. The bump is still fleet-wide because the
 * constant has no per-request axis to scope it to.
 *
 * @remarks
 * **`p12` = numeric rendering audit.** Price-scale values render at a
 * precision derived from the snapshot close (sub-dollar assets keep four
 * significant digits, KRX renders whole won) instead of a fixed two decimals
 * that zeroed SHIBUSD's bars; KRX symbols get Korean-listing framing instead of
 * "U.S. equity"; volatility and BandWidth render as percentages and Force Index
 * as a grouped integer; pivots come from the prior session on intraday charts;
 * round-number steps scale outside $1–$1,000; and the structural risk:reward
 * skips levels inside half the mean bar range. Bytes change for every request.
 *
 * @remarks
 * **`p13` = placeholder bars dropped.** `fetchBarsWithIndicators` now removes
 * bars whose OHLC is not a usable price (Yahoo KRX placeholder rows such as
 * `O:0 H:0 L:0 C:285000 V:0`, which printed `Current vs Low: Infinity%`). Bytes
 * change only for symbols whose history carried such rows, but analyses cached
 * from them are wrong, and the constant has no per-symbol axis.
 *
 * The same bump also covers the follow-up audit shipped with it: MACD, ATR,
 * squeeze momentum and Elder-Ray render at a difference precision (three
 * significant digits of ATR) instead of the price precision; crypto prices keep
 * five significant digits; at-price reference levels are tagged and kept
 * outside the per-side cap; the risk:reward block says "not measurable" instead
 * of vanishing; round-number
 * steps follow one continuous 2% rule with plain-decimal labels; pivots group
 * intraday bars by the listing's session date; listing framing and precision
 * follow the supplied currency rather than the symbol suffix; and NaN volumes
 * and ratios render `N/A`.
 *
 * @remarks
 * **`p14` = precomputed prompt data.** A new
 * `## Indicator State (computed)` section renders right after `## Indicator
 * Values` — every above/below, cross and zone comparison (MA/EMA distance,
 * MACD vs signal/zero, DMI/ADX regime, Stochastic zone, Ichimoku cloud
 * position, Bollinger position, Supertrend/PSAR distance, ATR % of price)
 * precomputed instead of left to the model. `analysisGuidelines` gained a
 * matching "do not re-derive" rule. Separately, `riskReward` no longer asks
 * the model for a ratio/percentage — `postProcessAnalysisWithReconcile` now
 * prepends a deterministic risk:reward line (`buildBullishRiskRewardText`) to
 * `actionRecommendation.riskReward` on every path, not only the reconciled
 * one, and the Contingent Plan Mandate / Step 3 prose rules were reworded to
 * match. Bytes change for every request. Each `## Market Reference` horizon
 * that produced a Fibonacci projection also gains a `Fib anchor: swing low
 * X → swing high Y (up leg)` (or down-leg) line, so the fibonacci skill's
 * "cite the swing you're anchored on" instruction has something to cite.
 *
 * @remarks
 * **`p15`** — precomputed prompt data, wave 2. A new
 * `## Chart Pattern Candidates (computed)` section renders the pre-screener's
 * hits with deterministic measured-move geometry (key points, breakout
 * level, height, measured/conservative targets, invalidation level, status);
 * `## Market Reference` pivots gain Fibonacci/Woodie/DeMark rows and an
 * `Fib ABC anchor`/extension block when an ABC leg exists; `## Indicator
 * State` gains a MACD-cycle stage line, `Bollinger %B`, and a volume-vs-
 * 20-bar-average line; the SMC section gains `(±x.xx% / y.y ATR from price)`
 * on every listed level, plus `[nearest above]`/`[nearest below]` tags on
 * the single closest unmitigated order block and FVG on each side.
 * `patternSummaries[].geometry` is a new schema field (the model reads it
 * from the candidates section or the chart itself; the app computes the
 * targets from it — see `ai-levels.ts`). The Chart Pattern Candidates intro
 * now states explicitly that the pre-screener's hits are hints, not a cap —
 * the model may report any other clearly-visible pattern, listed or not
 * (`patternSummaries Writing Rules` dropped its "do not include any patterns
 * not listed" line for the same reason); `analysisGuidelines` gained a
 * matching "skills are guidance, not a boundary" rule. Bytes change for
 * every request.
 *
 * @remarks
 * Same round, response-shaping only — not a prompt-byte change,
 * but bundled here since it touches the same post-processing path `p14`
 * introduced: `buildBullishRiskRewardText`'s stop-loss percent (`slLabel`)
 * now goes through `formatNullableNumber` instead of a raw `toFixed`, so a
 * stop only fractionally below entry no longer prepends the deterministic
 * `reconciledLevels.riskReward` line with `-0.0%`.
 *
 * @remarks
 * **`p16`** — confluence authority withdrawn, washout reading added. `## Deterministic Metrics` no longer
 * tells the model to treat a met daily confluence rule as "strong evidence":
 * every `Reliability:` line now says the tally is descriptive and has no
 * measured forward edge (re-measured out of sample: daily entry-rule days did
 * not beat the baseline). On `1Day` charts a new
 * `### Short-Term Washout (rule engine, 1Day bars)` block renders
 * `evaluatePullback` — close vs MA200, Williams %R(14), RSI(2), the MA5 exit
 * reference, the reading and its measured base rate. `entryRecommendation`
 * rules follow: "enter" accepts a washout-in-uptrend reading in place of the
 * old "bullish confluence from 2+ categories", and a bearish tally alone is no
 * longer a reason for "avoid". `### Confluence Assessment` gains two lines
 * (tally is descriptive; state a washout reading next to it). Bytes change for
 * every request.
 *
 * **`p17`** — washout entry verdict decided by the rule engine. `entryRecommendation` was effectively never
 * "enter" under the earlier versions: the model read
 * a washout's normal companions as missing confirmation. A washout-in-uptrend
 * block now prints `Entry verdict (rule engine): enter — washout path`; Step 1
 * puts that path first, says it needs no confirmation and that the confluence
 * entry/exit rules are neither prerequisite nor veto; the sub-1.0 risk:reward
 * "prefer wait" rule is scoped to charts outside the washout path. The
 * near-washout and below-MA200 base-rate sentences are softened to match the
 * re-measurement. Bytes change on every 1Day request.
 *
 * **`p18`** — the washout verdict stands down on a news-driven drop. When an earnings, guidance or regulatory event (impact high/medium,
 * not bullish) landed within the last 3 sessions, the block prints
 * `Entry verdict (rule engine): none — …` instead of `enter`, and Step 1 tells
 * the model to judge that chart itself without citing the base rate. The
 * `enter` verdict told the model not to re-judge, so ungated it forced "enter"
 * onto exactly the drops the measurement does not cover (some A/B enters
 * were earnings-window drops). `formatDeterministicMetricsSection` now receives
 * the prompt's `marketEvents`. Step 1 gains one line, so every 1Day request's
 * bytes change.
 *
 * **`p19`** — detector catalogue widened: six multi-candle labels
 * (above/below the stomach, rising/falling three methods, bullish/bearish
 * three-line strike), five chart-pattern candidates (rounding top, high tight
 * flag, ascending/descending channel, broadening formation — near-parallel
 * pairs that used to read as wedges now read as channels) can now appear in
 * the prompt's candle-pattern lines and `## Chart Pattern Candidates
 * (computed)`, and four signals (52-week high/low, gap up/down) now feed skill
 * gating (not the confluence tally), so cached analyses built on the old
 * catalogue are stale.
 * **`p20`** — chart overlay candidate ids.
 * `## Chart Pattern Candidates (computed)` gains a `Candidate id:` line per
 * geometry-bearing candidate, and a new `## Chart Overlay Candidates
 * (computed)` section lists trendline/divergence/fibonacci/elliott
 * candidates by id. `patternSummaries[].candidateId`,
 * `strategyResults[].candidateIds`, and `trendlineIds` replace the old
 * `patternLines` skeleton and the free-form `trendlines` array — the model
 * now selects logic-drawn overlays by id instead of authoring coordinates.
 * `runAnalysis` joins the referenced ids against the offered candidates
 * (`resolveChartOverlays`) after the model call. Bytes change on every
 * request.
 * **`p21`** — computed facts the model used to derive and got wrong
 * (2026-10-02 real-LLM A/B, 60 runs per side): `## Indicator State` gains
 * `MA spreads`, `EMA stack`, `MA cycle (MA5/MA20/MA60)`, `RSI zone` and
 * `Gap (last bar vs previous bar)` lines and a `mixed` MA stack now prints its
 * order; Long-term Context prints dated period extremes and distances instead
 * of ratios; Fib anchor lines end with the retracement depth; pattern
 * candidates gain a `Spacing (bars)` line; candle-pattern lines carry the bar
 * date; the Indicator State guidelines are rewritten and a Consistency Across
 * Fields block is added. Bytes change on every request.
 * **`p22`** — technical-analysis prompt layout only (no wording change): the
 * fixed Analysis Intent + Analysis Guidelines blocks move from the head of the
 * user prompt to the head of `stable` (system message, ahead of the
 * `always_on` skill digests) so the cross-symbol common prefix covers them for
 * provider automatic prefix caching. Bytes change on every request.
 *
 * **`p23`** — UX audit (and the A/B follow-up). The model echoed
 * the internal labels it was shown, so they are gone from both instructions
 * and data: the instruction block is now `### Indicator Agreement Assessment`
 * with an internal-labels rule (never write "rule engine", "confluence",
 * "washout" or an "x / 100" score); output-directing bullets that said
 * "stronger confluence" / "note the confluence" / "washout path" are reworded;
 * and the generated data labels are renamed with the values unchanged —
 * `### Indicator Agreement (computed, …)` (the printed `N / 100` score is
 * replaced by weighted bullish-vs-bearish indicator-group counts),
 * `### Short-term sell-off check (computed, 1Day bars)`,
 * `Entry verdict (computed): … sell-off path`, the sell-off reading texts,
 * `## Pro-Indicator Agreement`, and the `PULLBACK_BASE_RATES` wording
 * ("washout" → "sell-off", "bearish confluence tally" → "bearish indicator
 * tally"). Bytes change on every request.
 *
 * **`p24`** — chart-pattern qualification. `## Chart Pattern
 * Candidates (computed)` now lists only patterns that pass the strict drawing
 * checks (confirmed pivots, boundaries through touches, a slope dead band,
 * minimum size and duration, overlap arbitration) with their numbers and
 * Candidate id; every other pre-screener hit is one `### <id> — shape hint —
 * not drawable` line. Levels are fixed per family (sloped H&S neckline, last
 * confirmed touch as invalidation, pole-and-channel flags), a boundary pair
 * with no prior trend prints both boundaries and no target, and the intro
 * gains one sentence about shape hints. Bytes change on any chart with a
 * pattern hit.
 *
 * **`p25`** — chart-pattern follow-up (2026-10-08 real-model A/B). The model
 * copied the pipeline wording of `p24` into user-facing text ("사전
 * 스크리너", "그리기 검증", "작도 불가"), so the `## Chart Pattern Candidates
 * (computed)` intro no longer names how the list is made and forbids
 * describing it; the per-id "shape hint — not drawable" lines become one
 * `- Unconfirmed shape resemblances (…): <ids>` line (report as not
 * detected, no levels); the empty section reads `- No pattern listed`. The
 * patternSummaries rules gain the same do-not-describe rule, and the
 * geometry rules now say only a pattern listed with a Candidate id carries
 * geometry (every other one sets it to null) and targets are derived only
 * for those. A boundary pair or flag whose breakout failed prints the
 * status `failed breakout`. Which patterns and numbers are printed also changes:
 * overlap arbitration on one shared pivot, a boundary-pair window that grows
 * back to its first touches, a 15-bar H&S floor with shoulders off their
 * trough bars, cup rims within 7%, and a channel whose second line is drawn
 * parallel to the first; then (validation sweep) causal pivots read off the
 * per-bar ATR, stricter cup/rounding, flag, H&S and double/triple rules.
 * Bytes change on every request.
 *
 * **`p26`** — final real-model A/B follow-up (2026-10-08). The `Unconfirmed
 * shape resemblances` line is gone (4 of 18 summaries retold it); loose hits
 * still pick skill docs. One general rule in ## Analysis Guidelines
 * (`### Writing About Computed Sections`) covers every computed pattern and
 * overlay section — never narrate candidates, screening, validation or why
 * something is or is not listed, and say what a pattern status means instead
 * of printing the raw code — and both section intros point to it (the
 * overlay intro no longer says "Logic-computed"). A pattern any close has
 * taken past its invalidation level (no slack) is no longer listed, a
 * rounding base needs its extreme bar in the middle half of the span, and the
 * rounding arc runs through the printed rims and bottom. Bytes change on
 * every request.
 *
 * **`p27`** — stale structure targets and KRX ticks (2026-10-18). An A–B–C
 * whose C is done no longer states `C target …` (impulse-attached and
 * standalone), a complete triangle whose thrust has turned no longer states
 * its thrust target, and a fib leg or ABC projection the price has closed
 * through is no longer an overlay candidate. A KRW listing prints every
 * price-axis value (bars, bands, averages, levels, fib/pivot tables, pattern
 * and overlay levels, prior-analysis levels) at its KRX tick through the
 * shared `formatPriceAtDp`. Bytes change for any prompt with such a
 * structure and for every KRW prompt.
 *
 * **`p28`** — failed breakouts of neckline patterns (2026-10-18). A double
 * or triple top/bottom, head and shoulders, cup and handle, rounding or high
 * tight flag that closed through its breakout line after its last structural
 * point and came back now prints `failed breakout` instead of `forming`, as
 * boundary pairs and flags already did. Bytes change for any prompt with
 * such a pattern.
 *
 * **`p29`** — a finished A–B–C's invalidation (2026-10-18). An A–B–C whose
 * C is done (impulse-attached or standalone) states C's end as its
 * `invalidation` instead of wave 5's end / A's start — past wave 5 is the
 * trend resuming once the correction is over. Bytes change for any prompt
 * with such a count.
 *
 * **`p30`** — KRX ETF/ETN tick table and a whole-won conservative target
 * (2026-10-18). A KRW listing the consumer marks `krxTickTable: 'etp'` is
 * rounded on the ETF/ETN table (1 won below 2,000, 5 won from there) instead
 * of the share table. Separately, a KRW pattern's `Conservative target (50%)`
 * is now tick-rounded and printed in whole won; at `p29` an odd height printed
 * the raw fraction (`205312.5`). Bytes change for KRW prompts with a pattern
 * whose halved height has a fraction, and for every `etp` prompt.
 *
 * **`p31`** — company earnings events (2026-10-18). With `earningsDates`
 * supplied, an `earnings` market event off every report date renders as
 * "earnings-related news (not this company's report)" and no longer suspends
 * the washout verdict; without it the row reads "earnings-related news".
 * The sell-off base-rate text states it is the hit rate of a short trade, not a
 * holding win rate. Bytes change for prompts with an `earnings` event or a
 * pullback reading.
 *
 * **`p32`** — currency wording (2026-10-18). The U.S. listing sentence gains
 * "Prices are quoted in USD."; non-Korean system prompts and the output
 * language reminder gain a currency-writing rule (`$214.13`, never "214.13
 * dollars"); the sell-off base-rate text says "ended in profit in 66-75% of
 * cases (the hit rate of that quick exit)" instead of "won ...% of the time",
 * and the rule that cites it requires the exit condition and attribution and
 * forbids "win rate". Bytes change for every U.S. listing prompt and every
 * non-Korean prompt.
 *
 * **`p33`** — descriptive crawler-visible prose (2026-11-06). A Plan
 * Vocabulary Boundary block keeps stop-loss, entry, take-profit and sizing
 * talk inside `actionRecommendation`; the summary checklist concludes on
 * "which levels and conditions decide what comes next" instead of "what it
 * means for the investor"; the extreme-volatility note becomes a volatility
 * condition instead of sizing advice; the volatility reliability note drops
 * "position sizing / stop distance"; the prior-analysis guardrail reports a
 * changed read as the cited level and what price did, without grading the
 * past call, and the `## Prior Analyses` history labels past levels by role
 * (`cited zone` / `upper refs` / `lower ref`) instead of `entry`/`TP`/`SL`
 * with stop/target verdicts. The keyPrices label example and the
 * support/resistance rules drop their stop-loss, take-profit and "for the
 * investor" wording. Bytes change for every technical prompt.
 *
 * **`p34`** — reference-level correctness (2026-11-20). A daily chart no longer
 * prints a `- VWAP:` line or lists VWAP as a level (it was the bar's own typical
 * price); its pivot table reads the last bar once that session has closed;
 * `Volume Profile` names its window (`all N bars`), the short horizon gets a
 * profile, and the POC wording no longer claims it is "the strongest" level;
 * each horizon anchors its `Fib anchor` / `Fib table` on its own dominant swing
 * pair and an anchor already printed by an earlier horizon is not repeated;
 * equal highs / lows read buy-side / sell-side liquidity; `Chikou` prints the
 * close against the close 26 bars back instead of `N/A`. Computed values change
 * too: RSI / MFI are `null` for a series with no movement (their prompt lines
 * read the latest element, so `N/A`), and the reconciled plan drops targets that
 * are not above the entry zone instead of inventing one. (Parabolic SAR now
 * resets its acceleration to `afStart` on a reversal, which changes nothing at
 * the defaults because `PSAR_AF_START` equals `PSAR_AF_INCREMENT`.) Candle
 * patterns are context-aware: hammer / hanging man and inverted hammer
 * / shooting star are named by the 10-bar move before the bar (at least 1 ATR),
 * not by body colour; dragonfly / gravestone doji, belt holds and every
 * multi-bar pattern need the prior move their definition requires; two- and
 * three-bar reversals need a first-bar body of at least 0.25 ATR (engulfing,
 * three outside and tweezers also a non-doji first bar); tweezers need a
 * confirming close. So fewer candle lines print, each with its basis
 * (`after a decline of 2.4 ATR over the 10 bars before it`), under the header
 * `## Detected Candle Patterns (computed)`, and the `## Recent Bar Data` row
 * labels follow the same context. Bytes change for every technical prompt.
 * Chart-pattern pivots no longer confirm on the bar that set the extreme
 * unless that bar's close proves the reversal (a daily bar does not say whether
 * its high or its low printed first), so qualified patterns, the candidate
 * lines and the drawn overlays shift with the pivots they are built on.
 * Triangles, wedges, channels, rectangles and flags read their breakout at the
 * first close beyond the line (the head and shoulders neckline already did), so
 * the breakout level, target, status and the dashed end of the drawing stop
 * moving after the break; a pair broken before its apex keeps its geometry. A
 * measured move with a non-positive breakout or target, or a breakout past its
 * invalidation, is not offered (the pattern is dropped).
 * The top-level `trend` is computed (EMA20's 20-bar move in ATR(14) and the close
 * against EMA20) and stated in `## Deterministic Metrics` as `### Trend (computed)`;
 * the model's value is overwritten, and kept only when it cannot be measured
 * (under 40 bars, no usable ATR or close). Results carry an optional `trendBasis`. Bytes change for every technical
 * prompt.
 * Detected signals change too (C11e): `golden_cross` / `death_cross` are now the
 * SMA50/SMA200 cross (201 bars, so a daily chart only), and the former SMA20/SMA50
 * rule is reported as `short_ma_bullish_cross` / `short_ma_bearish_cross`. The signal
 * list the prompt prints, the confluence tally's type names and the skill selection
 * read the new ids; the tally itself is unchanged (the new pair is in family `ma`, the
 * 50/200 cross is excluded). Bytes change for technical prompts whose bars carry
 * either cross.
 *
 * Pattern and candle guides follow what the prompt prints (WP-16, still `p34`,
 * unreleased): a chart-pattern guide is injected only for a pattern qualified
 * under `## Chart Pattern Candidates (computed)` (loose shape hints and
 * arbitration losers select nothing), a gated candle guide only for the latest
 * multi-bar and latest single-bar candle under `## Detected Candle Patterns
 * (computed)`. The candidate section intro no longer invites reporting a pattern
 * it does not list, the patternSummaries rules say to list only the listed
 * patterns, and the result drops a patternSummaries entry for any other pattern
 * (`TechnicalAssembledPrompt.patternSkillNames`). Dynamic bytes change for
 * technical prompts whose chart carried a hint-only pattern guide or an unprinted
 * candle guide, and for every technical prompt (the candidate section intro wording).
 *
 * Indicator and cycle cards are computed in code (WP-16, still `p34`, unreleased):
 * `indicatorResults` leaves the response schema and its writing-rules block leaves
 * the prompt, replaced by one line that names what code does. Code builds one
 * card per injected indicator guide whose skill carries a `computed_card` tag
 * (`TechnicalAssembledPrompt.indicatorCards`, structured readings of the lines
 * the prompt prints, rendered by the consumer in the reader's language) and one
 * card per selected MA or MACD cycle strategy
 * (`TechnicalAssembledPrompt.cycleCards`, whose digests are no longer rendered and
 * which leave the strategy list). A reply that is the empty fallback gets no
 * card. The stable guidelines drop `indicatorName` from the name-matching rule and the
 * unlisted-pattern exception from the `skillName` rule, drop `indicatorResults` from the
 * regular-skills rule, and reword the two cycle lines of `### Indicator State` (`MA cycle` and
 * `MACD cycle`: "copy both ... for the ... strategy" becomes "quote both when you mention the
 * cycle"), since the model no longer writes the cycle card. The Bollinger, Keltner, Donchian,
 * VWAP and regression gates decide on the figures the prompt prints (the engine's printed %B,
 * the price, band edges, VWAP and ATR rounded to the prompt's precision, the printed R²), so a
 * gated state guide can enter or leave a prompt at a threshold edge: on the 838 replay cases,
 * 19 guide flips in 14 of 1676 prompts (bollinger +5 member and +5 free, regression +3 member,
 * keltner -1 member and -2 free, donchian -2 free, and one elder-ray guide left a free prompt
 * through the tier cap). The
 * `computed_card` tag joins the catalog fingerprint, so every key built from it (the
 * free keys, the peek key, the keys of the other analysis kinds that carry it) moves
 * once. Stable bytes change for every technical prompt, dynamic bytes for every
 * prompt that injected an indicator guide or a cycle strategy.
 *
 * `entryRecommendation` is computed from the new `actionRecommendation.planState` (the
 * close inside the entry zone is `enter`, above or below it `wait`, no stand-able plan
 * `avoid`) and Step 1 of the action rules becomes zone placement. `## Deterministic
 * Metrics` gains `### Stop & Target Spacing` (ATR(14) and the first printed supports and
 * resistance at least one ATR away), Step 2 requires the stop one ATR below the zone low
 * and the first target one ATR above its top, and reconciliation moves a closer stop to the
 * highest printed support in the allowed band or 1.5 ATR below the zone low
 * (`planState.stopBasis`). `## Prior Analyses` header lines read `<trend>, <riskLevel>
 * volatility`. `riskLevel` is documented as a volatility grade (its values do not change).
 *
 * The free tier no longer hash-samples its skills before gating (the `p6` sampling is
 * gone). A free technical prompt carries every always-on skill and, per injection group,
 * at most `FREE_TIER_GATED_SKILLS_PER_GROUP` of the gated skills that fired, taken in
 * relevance order; member and pro prompts are unchanged. Free bytes change for every
 * technical prompt. The prompts of the other analysis kinds (fundamental, financials, news,
 * congress, market-news digest) apply the same per-group cap to their gated skills, and
 * never cap always-on skills: free gets every always-on skill on every path. Their
 * catalog today is all always-on with at most 3 skills per group, and a chartless prompt
 * can fire no gated skill, so their bytes are unchanged. Every free cache key (technical,
 * fundamental, financials, news, congress, market-news digest) now carries `free-c<cap>` (the cap value) and the
 * fingerprint of the whole catalog instead of that of a per-symbol sample, so each free
 * entry is regenerated once and a later change of the cap moves the free keys again, as
 * does the technical peek key. After the model answers, every tier
 * post-processes the result with only the skills its prompt carried (member and pro used
 * to use the full catalog). For member and pro this changes the output without changing
 * the prompt: confidence weights, the strategy-name canonicalization (`findStrategySkill`),
 * the overlay kind source (`resolveChartOverlays` strategyByName) and the computed-card
 * drop (`withoutModelCards`) now read the injected skills, so a skill whose gate did not
 * fire no longer contributes. The cache holds the post-processed result, so entries
 * written before this change differ; no bump is needed only because `p34` is unreleased
 * (v2.42.0 ships `p33`), so no stored entry carries it.
 *
 * A non-positive reference level (a Fibonacci or ABC extension below zero on a deep
 * down-leg) is no longer a level: it is not listed as support, not a stop candidate and
 * not drawn as a Fibonacci overlay line, and the `Fib table:` keeps printing `N/A` for
 * it. Bytes change only for the daily charts that carried such a line (4 of 838 in the
 * replay set).
 *
 * The structural risk:reward is gone and the zone has one rule (WP-18, still `p34`,
 * unreleased). `### Risk:Reward From Current Price` (the nearest level above over the
 * nearest below, with its two verdict sentences) leaves `## Deterministic Metrics`, and the
 * Step 1 bullet that turned a sub-1.0 ratio into "a named pullback level" and the "sub-1.0
 * structural ratio" in the sell-off bullet leave the action rules; its at-price noise
 * sentence moves into `### Stop & Target Spacing`. The market reference framing replaces
 * "backtesting shows precise level/trend prediction is near-random" with the measured hold
 * rate of the printed levels (numbers on `1Day`, none on intraday). The plan state reads the
 * close against the entry zone by exact edges (`zoneLow <= close <= zoneTop`, no 1% band
 * above the top), the same comparison the outcome labeller uses, so
 * `entryRecommendation = enter` falls (on the replay set's stored plans: `in_zone` from
 * 51.8% to 19.6%). Step 1 says "enter" when the close is inside the zone and (until `p35`) told the
 * model to make the zone contain the last close to plan an entry at the price; the close
 * itself is printed in the new `### Entry Zone vs Last Close` block (Step 1 sits in the
 * byte-stable prefix and cannot carry it). Stable bytes change for every technical prompt
 * (Step 1 and the sell-off bullet), dynamic bytes for every technical prompt.
 *
 * Pattern and candle guides carry measured base rates, not literature weights (WP-18, still
 * `p34`, unreleased). A pattern or candlestick skill header reads
 * `[Measured: no edge over placebo, n=612]` (a family below the sample floor reads
 * `[Measured over every chart pattern: …, n=3,594]`; `[Not measured on intraday bars]` off
 * daily bars) instead of `[High|Medium|Low Confidence]`; each qualified pattern block gains a
 * `- Measured on this engine (...)` line after its targets with the family's target-first
 * share against a date-transplant placebo (`- Not measured on intraday bars.` off daily
 * bars); the pattern and candle writing rules gain a reliability sentence (one variant per
 * block, naming only what that block prints; off daily bars it says reliability was not
 * measured), and the candle rule no longer asks for "statistical reliability".
 * The numbers come from the generated `measuredBaseRates.ts`, which also replaces the
 * placeholder hold rate in the market reference framing (the sentence now says "U.S. and
 * Korean" instead of the 55/10 split). Stable bytes change for every technical prompt that
 * injects a pattern or candle guide (the guides and rule blocks), dynamic bytes for every
 * daily prompt with a qualified pattern and for every prompt whose framing numbers moved.
 *
 * `Timeframe interpretation:` lines reworded (still `p34`, unreleased): the unmeasured
 * reliability and relative-weight sentences ("Indicator signals have high reliability",
 * "Signals are reliable for multi-day trends", "carry more weight than 5/15-minute charts")
 * became descriptions of the bars and of what a reading spans (DOM-12). One line in the
 * dynamic block of every technical prompt, every timeframe except `1Week`; no bump is
 * needed only because `p34` is unreleased (`v2.42.0` ships `p33`).
 *
 * `1Week` added (WP-19, still `p34`, unreleased); daily and intraday prompts unchanged. A
 * weekly analysis is a new key namespace (`analysis:<SYM>:1Week:…`, its peek and overall
 * keys), so no existing entry is touched. Weekly prompts say `Not measured on weekly bars`
 * where intraday ones say `intraday` (the same sentences, one label function).
 *
 * Higher-timeframe block and market backdrop (WP-19 core-2, still `p34`, unreleased):
 * `## Deterministic Metrics` gains `### Higher Timeframe (computed, ...)` right after
 * `### Trend (computed)`: the trend of the timeframe above the chart (an intraday chart reads
 * the daily bars, `1Day` the weekly ones, `1Week` the monthly ones, all built from the daily
 * history the run already fetches) by the same rule and wording as the chart trend, its
 * RSI(14), the close's distance from its 50-bar average, the sessions of a forming week or month
 * when the clock proves it, and the alignment with the chart's trend. Descriptive only: it
 * never changes the top-level `trend`, the plan or the entry zone. With a `benchmark` option it
 * also gains `### Market Backdrop (computed, daily bars)`: the benchmark's own trend, its
 * distance from the 200-day average and the symbol's 20- and 60-session change against it
 * (percentages only, both to the latest shared date). Results carry optional
 * `higherTimeframe` and `marketBackdrop` readings (the printed values, code-attached, not on
 * the empty fallback). The dynamic bytes of every technical prompt change by those two
 * blocks and, when either is printed, by the `## Deterministic Metrics` intro line, which then says
 * "the same bars given to you, except the blocks that name their own bars" (a prompt with no
 * block keeps the old line). The intro sits in the dynamic part, so the provider's cached stable
 * prefix is untouched; every analysis cache entry is cold at the p34 deploy anyway. The analysis
 * cache key and the peek key both gain a last `:bm=<benchmark symbol>` segment when a benchmark is given (the benchmark
 * decides whether the prompt has a backdrop block), (a call with no benchmark keeps its key shape); entries are cold at the deploy anyway.
 * Every other
 * byte is as before. When the siglens `multi-timeframe` skill is edited
 * to quote the block (a separate consumer change), the catalog fingerprint moves once.
 *
 * `p35` (real-LLM A/B fixes after `p34` shipped in v3.0.0). Step 1 no longer ends "To plan an
 * entry at the price, make the zone contain the last close": it put 78% of plans `in_zone`
 * (zone top equal to the close in 320 of 588), so it now says to put the zone at the level the
 * analysis names and to contain the close only when the close sits at that level or on the
 * sell-off path, and `### Entry Zone vs Last Close` loses the same sentence (stable bytes of
 * every technical prompt, dynamic bytes of every prompt with a close). The pattern and candle
 * reliability rules forbid quoting the book rates a guide's text cites (Bulkowski,
 * thepatternsite.com) in any field, and every skill line that cites one is prefixed
 * `[Book figure, not measured by this engine]` with its "Measured (" label renamed "Reported ("
 * (the rule blocks of every prompt that injects a pattern or candle guide, and the guide text of
 * every skill with such a line, in the stable and the dynamic part). A weekly prompt whose last bar carries the in-progress tag gains
 * `### Unfinished Week` in the Analysis Request. Reconciliation now replaces the model's stop
 * figure in `exit` and `riskReward` when the stop floor moved it, so cached `p34` entries carry
 * the old prose: the bump moves every technical key.
 *
 * Deploy impact: every technical-analysis entry (and its peek and overall keys) goes cold at once,
 * on every symbol, tier and timeframe, so the first reads after the deploy regenerate. Deploy
 * outside U.S. and Korean market hours and with the prewarm's model capacity in mind, as for any
 * technical bump.
 *
 * Card trends after `p35` (MACD histogram convergence names no side; a CCI cross counts only
 * while it holds on the last bar): no prompt byte changes, but the cache holds the
 * post-processed result, whose cards carry the trend. No bump is needed only because siglens
 * ships this core version in the same deploy that first serves `p35`, so no stored `p35`
 * entry carries the old card trends. Without that deploy, `p35` entries written by the
 * previous core keep the old MACD and CCI trends until their TTL and the version must bump.
 *
 * `p36` (QA of `p35`): with no support one ATR below the zone, `### Stop & Target Spacing` no
 * longer tells the model to "say in exit that the final stop is ATR-based and set by code"
 * (the model copied it into the answer as "최종 손절은 ATR 기준으로 코드가 설정합니다", with no
 * price); it now says to name the lowest support as the stop and say no support lies one ATR
 * below. The Step 3 exit rule gains a sentence forbidding any field from saying that code,
 * the system or the app sets, computes or replaces a value (stable bytes of every technical
 * prompt, dynamic bytes of every prompt whose spacing block has no stop candidate). Post-
 * processing now appends a localized sentence stating the effective stop to an `exit` that
 * names no figure equal to it (`appendStopSentence`, every plan with a stop below its zone;
 * the prose itself is not edited), and a Korean particle after a figure the floor-move
 * rewrite changed follows the new figure. Cached `p35` entries carry the old prose, so
 * the bump moves every technical key. Deploy impact as for `p35`: every technical-analysis
 * entry (and its peek and overall keys) goes cold at once; deploy outside U.S. and Korean
 * market hours with the prewarm's model capacity in mind.
 *
 * `p37` — Korean prose style (2026-12-04). The Korean output contract becomes 해요체 plus the
 * shared `KOREAN_PROSE_STYLE` block (no middle dot or em dash in a sentence, plain short
 * sentences), the Korean examples in the prompt move to 해요체, and the holder-position
 * hint drops its middle dots and em dashes. Bytes change for every Korean prompt (and every
 * non-Korean prompt, whose contract gains a no-em-dash line). The code-written Korean in the
 * cached result moves to 해요체 too (`reconciledLevels.reason`, the appended stop sentence and
 * the empty-result fallback summary), so no `p36` entry may be served next to `p37` text.
 *
 * Deploy impact: wider than `p35`. Twelve prompt families bump in the same release and go cold
 * together: technical (`p37`, with its peek keys), overall (`p13`), news (`p13`), market-news
 * digest (`p10`), fundamental (`f8`), financials (`p10`), congress (`p6`), investor flows
 * (`p8`), options (`p6`), market briefing (`p5`), macro briefing (`p7`) and economic events
 * (`p8`). Every symbol, tier, timeframe and locale regenerates on first read, so deploy outside
 * U.S. and Korean market hours and with the prewarm's model capacity in mind.
 *
 * `p38` — wider structure (#480). On `1Hour`, `4Hour`, `1Day` and `1Week` the market reference
 * ends with a `### Wider Structure` block (landmarks from the long horizon window at least two
 * ATR from the close, at most three per side) and the Analysis Request gains the rule that keeps
 * them out of entryPrices, stopLoss and takeProfitPrices. `5Min`, `15Min` and `30Min` prompts are
 * byte-identical to `p37`, but the constant has no per-timeframe axis, so every technical key
 * (with its peek and overall keys) goes cold at once. Deploy outside U.S. and Korean market hours
 * with the prewarm's model capacity in mind.
 *
 * `p39` — fewer figures in the summary (2026-12-22). The Summary Writing Checklist names the prices
 * the summary may quote (nearest support, nearest resistance, snapshot price) and allows one
 * percentage; everything else is said in words, because the price ladder is printed beside the text.
 * Only the prompt text changes: the response shape and the cached structured levels are the same.
 * Every technical key (with its peek and overall keys) goes cold at once. It ships with the overall
 * `p14` bump, which makes the overall keys cold anyway, so release the two together, outside U.S.
 * and Korean market hours.
 *
 * `p40` — timeframe consistency (#512). Every technical prompt: `## Long-term Context (N bars
 * total)` becomes `## Loaded Window (N bars, ≈ <span>)`, its `Period High` and `Period Low` become
 * `Window High` and `Window Low`, a `52-week high ... / low ...` line follows when the history
 * covers 52 weeks, and the guideline that names the section changes with it (stable bytes). With a
 * market clock: the last bar is tagged while it is forming, its volume is called partial, the
 * volume multiple is the last finished bar's with that bar's time, candle patterns and newly lit
 * signals on it are marked not final, and the Analysis Request gains `### Unfinished Bar`; `5Min`,
 * `15Min`, `30Min` and `1Hour` charts of a scheduled market gain `### Session (computed)`; and
 * `### Higher Timeframe` gains an hourly line on `5Min`, `15Min` and `30Min`, stored as the optional
 * `higherTimeframe.hourly`. Every technical key (with its peek and overall keys) goes cold at once:
 * deploy outside U.S. and Korean market hours, as for any technical bump.
 *
 * The same `p40` also carries the regime line and reliability notes (#514). `- Regime:` names a regime only when the
 * Variance Ratio clears its random-walk noise margin and Hurst is on the same side of its
 * random-walk centre; otherwise it prints `no clear regime (…)` with the reason and without the
 * regime-lens instruction. R² is
 * described as a fit, the %B note says a daily-bar study showed no edge, and a red Elder Impulse
 * reads "no new longs". Which gated skills are injected moves too (Hurst, Variance Ratio, R²,
 * Elder-Ray, EWMA, intraday %B), as do intraday support / resistance proximity signals. Every
 * technical key (with its peek and overall keys) goes cold at once.
 *
 * `p40` also carries news, schedule and product context (#513), in the same release. The stable part
 * gains the guideline sections `### Events & Schedule` and `### Fund Limits` and two sentences on
 * the sell-off check's Measured line. `## Market Events` counts the last bar's period as inside
 * the bars and lists later events under `### After the last bar`. With a session a bar's end
 * follows the market's hours (`barEndMs`), so news from between two bars (overnight, a weekend) now sits on the next
 * bar instead of the one before it: those lines change for the same inputs. Events dated after
 * the analysis instant are dropped. A line ends with the event's quoted headline when the
 * consumer supplies one, and the summary guidance points at a recent high-impact event. An
 * earnings date inside the chart's horizon prints `## Company Schedule` for a company. A fund, a
 * note and a daily-reset product print their limits under `Company:`, and the instrument kind
 * joins the key (`:inst=`). The sell-off check says what its rates were measured on for a Korean
 * listing, an ETF or an ETN, prints neither rates nor a verdict for crypto and daily-reset
 * products, and holds its verdict back for news after the last bar too. The headline and
 * `freshMarketEvents` are rendered and never in the key: a hit returns the analysis with the
 * news it was written with.
 *
 * `p41` — order of the gated skills (#524). Skills with the same trigger score are ordered by
 * `confidenceWeight` (higher first) and only then by name. The skill sections of every tier can
 * change order, and a free prompt can carry a different skill where the per-group cap cuts a tie.
 * `hashSkillCatalog` now reads the weight, so the fundamental, financials and congress keys move
 * once too although only the technical catalog has gated skills. The peek key holds no catalog
 * fingerprint, so this version is what moves it.
 *
 * `p42` — whole-number group counts and prose leaks (2027-01-01). In `### Indicator Agreement` the
 * `Agreeing indicator groups` line prints how many groups have a completed signal and, apart from
 * them, how many have only anticipated ones, instead of one weighted sum that could be a fraction;
 * on `1Day` and `1Week`, where an anticipated signal counts in full, the signal list no longer
 * calls it "half weight". The block and its rules say "group" throughout ("family" before), and
 * the entry and exit rule lines call their threshold a summed weight. The %B note says the price
 * is near or beyond the band instead of "band tag". A chart pattern's base-rate line and the book
 * marker name SIGLENS instead of "this engine". Rules (stable bytes of every technical prompt):
 * whole group counts, completed groups compared first in a conflict, "engine" never written, a
 * line measured by SIGLENS described as its own measurement over many charts (with the symbol
 * count and years the line gives), no mention of a sell-off check that reads none, and no summary
 * sentence about a strategy that does not apply to the chart. No calculation, rule result or response shape changes. Every exact and
 * peek key of the technical analysis goes cold once (and the overall keys that read it): deploy
 * outside U.S. and Korean market hours, as for any technical bump.
 *
 * `p43` — computed values where the model read or guessed (2027-01-01). The `MA cycle` and
 * `MACD cycle` lines end with when the stage began (`entered N bars ago from stage M`) or with
 * the bars that hold no stage change, and the unfinished-bar rule names a cycle stage entered on
 * the last bar. A `52-week position` line follows the `52-week high` line with how far up the
 * range the price stands. The sell-off rule also keeps silent when the check reads `Not
 * measurable`, whose sentence says what the reading needs without naming a cause the code does
 * not know. The base-rate line of a chart pattern that beats its placebo says "pattern", not
 * "family" (no row prints it today). The rules that name the two new values and the sell-off rule
 * are stable bytes of every technical prompt. The cycle card gains the optional
 * `barsSinceStageChange`; no other response field changes. The counterattack-line candle now needs
 * its two closes to match within a fraction of the ATR as well as of the price (the match the
 * tweezers and on-neck patterns use), and the regenerated candle base-rate table changes the
 * sample count printed in the candle guide header. Every exact and peek key of the technical
 * analysis goes cold once (and the overall keys that read it): deploy outside U.S. and Korean
 * market hours, as for any technical bump.
 *
 * `p44` — the "not measurable" sentences name only a cause the code knows (2027-01-01).
 * `### Stop & Target Spacing` and `### Indicator Agreement` say that bars are missing only when
 * the chart holds too few of them; otherwise they say what the block needs (a positive ATR, a
 * usable last close). In `### Market Backdrop` a benchmark without a trend states what the trend
 * rule needs instead of blaming a short history. Only a chart with such an unmeasurable block
 * prints different text. No calculation, rule or response shape changes. Every exact and peek key
 * of the technical analysis goes cold once (and the overall keys that read it): deploy outside
 * U.S. and Korean market hours, as for any technical bump.
 *
 * `p45` — intraday bars that stop before the close (2027-01-02). When at least three finished
 * sessions loaded, and at least four fifths of them all, end at the same minute before their own
 * close, `### Session (computed)` says where the bars end and that they do not show what traded up
 * to the close. When, on such a chart, the prior session's own bars end early too (at whatever
 * minute) and it has no point at the close, the line also says that its close is not the official
 * one, and the opening gap is measured against the official close of the daily bars or names the
 * early price it uses. A session with a bar at the close that carries volume reaches its close.
 * Only a chart with such bars prints different text. No response shape changes. Every exact and
 * peek key of the technical analysis goes cold once (and the overall keys that read it): deploy
 * outside U.S. and Korean market hours, as for any technical bump.
 *
 * @internal
 */
export const PROMPT_TEMPLATE_VERSION = 'p45' as const;

/**
 * @internal Redis key for the technical-analysis **peek pointer** — the latest
 * generation for a symbol/timeframe/model/tier, written next to the exact key
 * on every fresh generation (same TTL) and read by {@link peekAnalysisCache}.
 *
 * The exact key folds inputs a read-only caller cannot reconstruct without the
 * writer's DB reads — the prior-analysis (`:hist=`) and market-event (`:evt=`)
 * fingerprints — so peeking it essentially always missed and a server-rendered seed
 * always fell back.
 * The pointer drops those and the skill fingerprint, keeping only what a
 * reader knows. Same design as {@link buildOverallPeekCacheKey}.
 *
 * The market-context digest (`:mctx=`) stays in the pointer: it is a reader-known
 * input (the reader renders the same block from the same context), and without
 * it a context-free reader would be served a context-bearing generation and the
 * overall path would reuse a technical written for another context. A context
 * that prints nothing has no digest, so those keys are the ones without the option.
 *
 * Format: `analysis:peek:<SYM>:<TF>:<model>:<promptVersion>:<tier>[:reason=on][:pos=…][:lang=…][:bm=<benchmark>][:mctx=<digest>][:ext=1][:inst=<kind>]`.
 */
export function buildAnalysisPeekCacheKey(
    symbol: string,
    timeframe: Timeframe,
    modelId: string,
    tier: string,
    reasoning?: boolean,
    positionBucket?: PositionBucket,
    locale?: AnalysisLocale,
    benchmarkSymbol?: string,
    marketContextFingerprint?: string,
    includesExtendedHours?: boolean,
    instrumentKind?: InstrumentKind
): string {
    return `analysis:peek:${symbol}:${timeframe}:${modelId}:${PROMPT_TEMPLATE_VERSION}:${tier}${reasoningKeySuffix(reasoning)}${positionKeySuffix(positionBucket)}${localeKeySuffix(locale)}${benchmarkKeySuffix(benchmarkSymbol)}${marketContextKeySuffix(marketContextFingerprint)}${extendedHoursKeySuffix(includesExtendedHours)}${instrumentKeySuffix(instrumentKind)}`;
}

/**
 * @internal Build the Redis key for a cached symbol (technical) analysis.
 *
 * Format: `analysis:<symbol>:<timeframe>:<modelId>:<promptVersion>`. Symbol is
 * used verbatim — pass the canonical uppercase form. Including the model
 * identifier ensures results from different AI models are cached independently;
 * the trailing {@link PROMPT_TEMPLATE_VERSION} segment invalidates the cache
 * when the technical prompt template changes.
 *
 * The optional `skillFingerprint` segment (a hash of the skill catalog's
 * selection metadata, see `hashSkillCatalog`) folds the active skill catalog
 * into the key: changing the gating frontmatter or the set of injected skills
 * busts the cache instead of serving a stale analysis for the full TTL. It is
 * appended only when supplied, so callers that do not load skills keep the
 * legacy key shape.
 *
 * @param symbol - U.S. equity ticker.
 * @param timeframe - Bar resolution.
 * @param modelId - LLM model identifier. Defaults to {@link DEFAULT_ANALYSIS_MODEL_ID}
 *   so existing callers that do not pass a model remain backward-compatible.
 * @param skillFingerprint - Optional hash of the skill catalog's selection
 *   metadata. When provided, appended as the final key segment.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix so reasoning
 *   ON never collides with the OFF result; `false`/`undefined` produce the
 *   exact same key as omitting the parameter entirely (backward compatible).
 * @param positionBucket - Member position-bucket hint. When
 *   supplied, appends a distinct `:pos=<bucket>` suffix AFTER the reasoning
 *   suffix so each bucket (and the base/no-bucket request) reads/writes a
 *   distinct cache entry; `undefined` produces the exact same key as omitting
 *   the parameter entirely (backward compatible — this is the v1 scope: only
 *   the technical/chart analysis key composes this axis).
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @param historyFingerprint - Prior-analysis-context fingerprint, from
 *   `narrowPriorAnalysesForCacheKey`'s `fingerprint` return value. The
 *   NEW LAST segment, appended AFTER the locale suffix. `undefined` — the
 *   caller has no `priorAnalyses`, or nothing survived the two-stage
 *   narrowing (see that function's doc) — produces no suffix at all, so this
 *   is the exact key every existing caller (and every caller that never
 *   adopts the prior-analysis-context feature) reads/writes today.
 * @param eventsFingerprint - Market-events fingerprint, from
 *   `narrowMarketEventsForCacheKey`'s `fingerprint` return value. Appended
 *   AFTER the history suffix, making it the new last segment. `undefined` —
 *   the caller has no `marketEvents`, or none of them carried `high`/`medium`
 *   impact — produces no suffix at all, so a symbol with no market-moving news
 *   reads/writes the exact key it did before this feature existed.
 * @param benchmarkSymbol - Symbol of the market benchmark the run reads (`SubmitAnalysisOptions.benchmark`).
 *   The LAST segment, `:bm=<symbol>`; absent without one, so a request with a benchmark, without one,
 *   or with another never shares an entry.
 * @param marketContextFingerprint - Digest of the rendered market-context block (`prepareAnalysisMarketContext`).
 *   The LAST segment, `:mctx=<digest>`; `undefined` (no context, or nothing to print) adds nothing, so the key is the
 *   one every caller without a market context reads today. The peek pointer drops it, like `:hist=` and `:evt=`.
 * @param includesExtendedHours - Whether the bars include extended hours (`SubmitAnalysisOptions.includesExtendedHours`).
 *   Appended after the market context as `:ext=1`; regular-session bars add nothing.
 * @param instrumentKind - Kind of product analysed (`SubmitAnalysisOptions.instrument.kind`). The last segment,
 *   `:inst=<kind>`; `stock` and `undefined` add nothing.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * const key = buildAnalysisCacheKey('AAPL', '1Day', 'gemini-3.8-flash');
 * // → 'analysis:AAPL:1Day:gemini-3.8-flash:p1'
 * const keyed = buildAnalysisCacheKey('AAPL', '1Day', 'gemini-3.8-flash', 'a1b2');
 * // → 'analysis:AAPL:1Day:gemini-3.8-flash:p1:a1b2'
 * const reasoned = buildAnalysisCacheKey('AAPL', '1Day', 'gemini-3.8-flash', 'a1b2', true);
 * // → 'analysis:AAPL:1Day:gemini-3.8-flash:p1:a1b2:reason=on'
 * const bucketed = buildAnalysisCacheKey('AAPL', '1Day', 'gemini-3.8-flash', 'a1b2', true, 'profit');
 * // → 'analysis:AAPL:1Day:gemini-3.8-flash:p1:a1b2:reason=on:pos=profit'
 * const historied = buildAnalysisCacheKey('AAPL', '1Day', 'gemini-3.8-flash', 'a1b2', true, 'profit', undefined, 'c3d4');
 * // → 'analysis:AAPL:1Day:gemini-3.8-flash:p1:a1b2:reason=on:pos=profit:hist=c3d4'
 * ```
 */
export function buildAnalysisCacheKey(
    symbol: string,
    timeframe: Timeframe,
    modelId = DEFAULT_ANALYSIS_MODEL_ID,
    skillFingerprint?: string,
    reasoning?: boolean,
    positionBucket?: PositionBucket,
    locale?: AnalysisLocale,
    historyFingerprint?: string,
    eventsFingerprint?: string,
    benchmarkSymbol?: string,
    marketContextFingerprint?: string,
    includesExtendedHours?: boolean,
    instrumentKind?: InstrumentKind
): string {
    const base = `analysis:${symbol}:${timeframe}:${modelId}:${PROMPT_TEMPLATE_VERSION}`;
    const withFingerprint =
        skillFingerprint !== undefined ? `${base}:${skillFingerprint}` : base;
    return `${withFingerprint}${reasoningKeySuffix(reasoning)}${positionKeySuffix(positionBucket)}${localeKeySuffix(locale)}${historyKeySuffix(historyFingerprint)}${eventsKeySuffix(eventsFingerprint)}${benchmarkKeySuffix(benchmarkSymbol)}${marketContextKeySuffix(marketContextFingerprint)}${extendedHoursKeySuffix(includesExtendedHours)}${instrumentKeySuffix(instrumentKind)}`;
}

/**
 * Prompt-template version for the market-briefing cache key.
 *
 * **Why this axis exists.** Sibling keys (`analysis`, `economic-event`,
 * `fundamental`, `financials`) all carry one; market briefing did not, so a
 * prompt change took up to a full TTL (1h) to take effect — within that window
 * a cache HIT returns a response the *old* prompt produced. One such change
 * meant English sector tickers and a fabricated VIX number still being served
 * after deploy.
 *
 * Bump whenever `buildMarketBriefingPrompt`'s output changes in a way that
 * would make a previously cached briefing wrong or stale. `p1` is the first
 * version to carry the axis at all.
 *
 * @remarks
 * **`p2` = guarded numbers.** Index/sector changes render through a signed-percent
 * helper (a missing change printed `NaN%`) and the volatility level is rounded to
 * cents in both places the model is told to copy it verbatim.
 *
 * **`p3`** — precomputed prompt data. Sector rows are
 * sorted by change descending and prefixed with rank, and the prompt gains
 * `Breadth: N up / N down / N flat`, `Best − worst sector spread: x.xxpp`,
 * and `Index average change: ±x.xx%` lines, plus a rule that leading/lagging
 * sectors must come from the top/bottom of the ranked list. Bytes change for
 * every request.
 *
 * @remarks
 * **`p4`** — precomputed prompt data, wave 2.
 * `Index average change` now excludes the volatility-index (`symbol ===
 * 'VIX'`) row — the VIX's own daily swing is several times an equity
 * index's, so folding it in reported a number that tracked VIX noise more
 * than the market. Bytes change whenever `indices` includes a VIX row.
 *
 * **`p5`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const MARKET_BRIEFING_PROMPT_TEMPLATE_VERSION = 'p5' as const;

/**
 * @internal Build the Redis key for a cached market briefing.
 *
 * Format: `briefing:market:<dateHour>:<model>:<inputHash>`. The `dateHour`
 * argument is the ISO date+hour prefix (e.g. `"2026-04-26T14"`) so callers
 * within a given hour share a cached briefing; the `model` segment scopes the
 * cache to the briefing model so a model change produces a new key (cache miss)
 * instead of serving a briefing generated by a different model; and `inputHash`
 * folds in a hash of the index/sector moves **bucketed** on a coarse grid (see
 * {@link BRIEFING_INDEX_CHANGE_BUCKET_PCT}) so only a meaningful move within
 * the same hour produces a new key — not every quote tick.
 *
 * Note: `inputHash` must be derived by the library's internal hashing pipeline.
 *   Do not construct or depend on this key format from outside the core
 *   library — the format is an internal implementation detail.
 * @param dateHour - ISO date+hour prefix.
 * @param model - Briefing model identifier scoping the cache.
 * @param inputHash - Short hash of the index/sector values used as prompt input.
 * @returns The cache key.
 */
export function buildBriefingCacheKey(
    dateHour: string,
    model: string,
    inputHash: string
): string {
    return `briefing:market:${dateHour}:${model}:${inputHash}:${MARKET_BRIEFING_PROMPT_TEMPLATE_VERSION}`;
}

/**
 * @internal TTL for cached macro (economy) briefings. Day-bucketed (see
 * {@link buildMacroBriefingDateBucket}) so the TTL covers one whole bucket.
 */
export const MACRO_BRIEFING_CACHE_TTL = SECONDS_PER_DAY;

/**
 * @internal Day bucket of the macro briefing cache key — the UTC calendar
 * date (`YYYY-MM-DD`) of `now`.
 *
 * Why a day, not an hour: the economy snapshot the briefing is built from is
 * itself cached for 24 hours by the consumer (siglens ISR `revalidate = 86400`),
 * so every hour inside a day feeds the model identical input. An hourly
 * bucket therefore paid a fresh LLM call per hour for nothing and — since the
 * model is non-deterministic — flipped the verdict (e.g. slowdown vs neutral)
 * between two renders of the same data. UTC is the boundary because FMP's
 * calendar timestamps are UTC and `formatRelativeTime` in the prompt already
 * compares UTC dates. Any real data change still rotates the key through the
 * input hash (`hashMacroBriefingInput`).
 *
 * A day-long cache is safe for the calendar rows' relative-time suffixes
 * (`in 3h`, `2h ago`) only because the prompt forbids restating them — the
 * briefing refers to scheduled events by date, so a briefing generated in the
 * morning does not read stale at night.
 *
 * Writer (`runMacroBriefing`) and readers (`peekMacroBriefingCache*`) MUST
 * derive the bucket through this one function so read key == write key.
 */
export function buildMacroBriefingDateBucket(now: Date): string {
    return now.toISOString().slice(0, ISO_DATE_PREFIX_LENGTH);
}

/**
 * Prompt-template version for the macro (economy) briefing cache key.
 *
 * Same reason {@link MARKET_BRIEFING_PROMPT_TEMPLATE_VERSION} exists: without
 * this axis a change to `buildMacroBriefingPrompt`'s output takes up to a full
 * TTL (1 day) to take effect, because a cache HIT inside the same date
 * bucket returns a response the old prompt produced.
 *
 * Bump whenever `buildMacroBriefingPrompt`'s output changes in a way that would
 * make a previously cached briefing wrong or stale.
 *
 * @remarks
 * **`p1` = axis introduced with guarded figures.** Indicator values and
 * calendar estimates render through `formatPlainNumber` (a non-finite value
 * printed the literal `NaN`; binary float noise such as `0.30000000000000004`
 * reached the model).
 *
 * @remarks
 * **`p2` = 15-significant-digit precision.** `formatPlainNumber` now keeps 15
 * significant digits instead of 10 — the 10-digit rule cut real digits off
 * large published figures (`29723864123.45` rendered `29723864120`).
 *
 * **`p3`** — precomputed prompt data. Indicator rows
 * gain a `(Δ ±x.xx)` delta next to the previous value, and calendar rows gain
 * an `(in N days)` suffix. Bytes change for every request.
 *
 * @remarks
 * **`p4`** — precomputed prompt data, wave 2. A
 * rate-type indicator (`unit === '%'`) now renders its delta as `±x.xxpp`
 * with no `%` term; a level-type indicator (no `%` unit) renders `±delta[,
 * ±x.xx%]` — the percent term only when `previous > 0` (null rule) — and
 * an integer-valued series (e.g. payroll counts) formats its delta with
 * thousands separators and no forced decimals (`-10,000`, not `-10000.00`).
 * The calendar `(in N days)` suffix now reads `(today, in Nh)` / `(in Nh)`
 * for an event inside the next 24 hours, and parses FMP's naive `YYYY-MM-DD
 * HH:mm:ss` timestamp as UTC instead of the runtime's local zone. Bytes
 * change for every request.
 *
 * @remarks
 * **`p5`** — UX audit (and the A/B follow-ups). Indicator rows
 * print a human label, the FMP key and an explicit unit
 * (registry: `MACRO_INDICATOR_PROMPT_META`). A level series whose raw unit is a
 * multiplier is pre-converted so the model never rescales: nonfarm payroll
 * prints ONLY its monthly change in persons (`monthly change: +29,000
 * persons`, no level — via `rawScale`/`decimals`/`showLevel`), GDP prints
 * `USD trillion`, weekly claims print thousands-grouped persons. The regime is
 * computed in code (`deriveMacroRegime`): the prompt carries a
 * `Regime (computed): <regime> — because: <signals>` line instead of a rule
 * list, and `withComputedRegime` overwrites the model's `regime` on every
 * returned briefing (fresh, cache hit, peek). The `## Interpretation Rules`
 * block also forbids policy-direction claims without a rate-decision row,
 * changes for series with no previous value, and a month-over-month reading of
 * the daily inflation series; asks for `%p` in Korean; bans copying prompt
 * jargon; and bans restating relative times. The cache key bucket also moved
 * from `dateHour` to a UTC date (`buildMacroBriefingDateBucket`) with a 1-day
 * TTL. Bytes change for every request.
 *
 * **`p6`** — calendar rows go through `selectCalendarEvents`: rate decisions
 * first, then by impact, rows more than a day old dropped, and an omitted-count
 * line plus a rule that the rows are a selection. Date order let Low rows
 * crowd out an FOMC decision, so the policy-direction rule went silent before
 * one. The input hash is unchanged (it hashes the snapshot, not the prompt),
 * so without this bump deploy day would keep serving the pre-fix briefing.
 *
 * **`p7`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const MACRO_BRIEFING_PROMPT_TEMPLATE_VERSION = 'p7' as const;

/**
 * @internal Build the Redis key for a cached macro (economy) briefing.
 *
 * Format: `briefing:macro:<dateBucket>:<model>:<inputHash>:<promptVersion>` where
 * `dateBucket` comes from {@link buildMacroBriefingDateBucket} (a UTC day, unlike
 * {@link buildBriefingCacheKey}'s hour). Model scopes, input hash folds in the
 * indicator/calendar snapshot, and the distinct `macro:` namespace keeps market
 * and economy briefings from colliding.
 */
export function buildMacroBriefingCacheKey(
    dateBucket: string,
    model: string,
    inputHash: string
): string {
    return `briefing:macro:${dateBucket}:${model}:${inputHash}:${MACRO_BRIEFING_PROMPT_TEMPLATE_VERSION}`;
}

/**
 * Prompt-template version for the economic-event AI analysis cache keys.
 *
 * Bump this string whenever the economic-event prompt template changes in a way
 * that would make previously cached results stale. Old keys (e.g. `p1`) are
 * simply never looked up after a bump and naturally expire via TTL.
 *
 * @remarks
 * **`p2` → `p3` (2026-08-19): sentiment 규칙·few-shot·정밀도.** 라벨 규칙이
 * `actual − estimate`의 부호가 아니라 발표의 경제적 의미를 보도록 바뀌었고(옛 규칙은
 * `bearish: … OR …` 비대칭 때문에 금리 인하 서프라이즈와 낮은 CPI를 bearish로
 * 붙였다), few-shot이 반전 지표·`bearish` 라벨·`estimate` 없음까지 덮도록 교체됐으며,
 * 발표치가 2자리 반올림 없이 게시된 자릿수로 들어간다(`4.415`가 `4.42`로 나가던 문제).
 * `p2` 엔트리는 옛 라벨 규칙의 산물이라 서빙하면 안 된다.
 *
 * @remarks
 * **`p1` → `p2` (2026-08-19): region.** The prompt gained a `Region` line, a
 * rule forbidding a United States / Federal Reserve / USD assumption, and a
 * second few-shot in another economy; `region` also entered
 * `hashEconomicEventInput`. Entries cached under `p1` were produced by a
 * US-assuming prompt, so they must not be served — that is what the bump buys.
 *
 * @remarks
 * Two earlier changes deliberately did **not** bump this constant, and the
 * reasoning still holds for them: the `PROMPT_DIGEST` activation (this builder
 * interpolates no `skill.content`) and the stable/dynamic assembly split (`stable` is `''` and `dynamic` is byte-identical to the previous
 * plain-string prompt). Both were no-op cache churn; this one is not.
 *
 * @remarks
 * **`p4` = guarded figures.** `actual` / `estimate` / `previous` render through
 * `formatPlainNumber`: a non-finite value used to print the literal `NaN`, and
 * binary float noise (`0.30000000000000004`) reached the model. Clean figures
 * render byte-identically; the bump keeps entries generated from corrupt inputs
 * from being served for the rest of their 1-day TTL.
 *
 * @remarks
 * **`p5` = 15-significant-digit precision.** `formatPlainNumber` now keeps 15
 * significant digits instead of 10 — the 10-digit rule cut real digits off
 * large published figures (`29723864123.45` rendered `29723864120`).
 *
 * **`p6`** — precomputed prompt data. `## Event
 * Details` gains `Actual vs Estimate: ±x.xx (above/below/in line)` and
 * `Actual vs Previous: ±x.xx (higher/lower/unchanged)` lines, and the "Key
 * signal" sentence points at them instead of asking the model to compare the
 * figures itself. Bytes change for every request.
 *
 * @remarks
 * **`p7`** — precomputed prompt data, wave 2. When
 * `unit === '%'`, the Actual-vs-Estimate/Previous deltas now render as
 * `±x.xxpp` (a delta of two percentages is a percentage-point figure, not a
 * percent) instead of `±x.xx %`. `Actual`/`Estimate`/`Previous` themselves
 * attach a `%` unit with no leading space (`0.20%`, not `0.20 %`); every
 * other unit keeps the space (`150 K`). Bytes change for every `%`-unit
 * request; unchanged for every other unit.
 *
 * **`p8`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const ECONOMIC_EVENT_PROMPT_TEMPLATE_VERSION = 'p8' as const;

/**
 * @internal TTL for cached economic-event AI analysis results.
 *
 * Once an event is announced its figures do not change, so a 24-hour TTL is
 * appropriate. Mirrors `FUNDAMENTAL_CACHE_TTL_SECONDS` and siblings.
 */
export const ECONOMIC_EVENT_CACHE_TTL = SECONDS_PER_DAY;

/**
 * @internal Build the Redis key for a cached economic-event AI analysis result.
 *
 * Format: `{version}:analysis:economic-event:<inputHash>:<promptVersion>`.
 *
 * The key folds a deterministic hash of the event identity and announced
 * figures (`EconomicEventAnalysisInput`) so different events and different
 * figure combinations always produce distinct keys. The prompt-version suffix
 * allows prompt-template changes to invalidate the cache independently.
 *
 * Note: `inputHash` must be derived by the library's internal hashing pipeline
 * (`hashEconomicEventInput`). Do not construct this key format externally.
 *
 * @param inputHash - 16-char hex hash of the serialized {@link EconomicEventAnalysisInput}.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildEconomicEventCacheKey(hashAnalysisInput(JSON.stringify(input)));
 * // → 'v1:analysis:economic-event:deadbeefdeadbeef:p3'
 * ```
 *
 * Note: In production, `inputHash` is derived via `hashEconomicEventInput(input)`
 * — NOT `hashAnalysisInput(JSON.stringify(input))`. `hashEconomicEventInput`
 * serializes fields in a FIXED order (region → event → impact → actual →
 * estimate → previous → unit) to guarantee a deterministic hash regardless of
 * insertion order. Raw `JSON.stringify` is insertion-order-dependent and must not be used
 * directly to construct this key.
 */
export function buildEconomicEventCacheKey(inputHash: string): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:economic-event:${inputHash}:${ECONOMIC_EVENT_PROMPT_TEMPLATE_VERSION}`;
}

/** @internal 타임프레임+버킷+종목 목록 기준 섹터 시그널 캐시 키 빌더. */
export function buildSectorSignalsCacheKey(
    timeframe: DashboardTimeframe,
    bucket: string,
    stockListHash: string
): string {
    return `dashboard:signals:${timeframe}:${bucket}:${stockListHash}`;
}

/**
 * Schema version prefix applied to every analysis cache key (fundamental,
 * news, news-card, overall).
 *
 * Bump this string whenever any cached response shape changes; it serves as a
 * global cache invalidation lever — old keys (e.g. `v1:...`) are simply never
 * looked up after a bump and naturally expire via TTL.
 *
 * Examples of what should trigger a bump:
 * - Adding/removing/renaming a field on `FundamentalAnalysisResponse`,
 *   `NewsAnalysisResponse`, `NewsCardAnalysis`, or `OverallAnalysisResponse`.
 * - Changing the semantics of an existing field (units, enum value, etc.).
 *
 * **Exception — additive, runtime-defaulted fields do NOT require a bump.**
 * When a new field is added to a cached response type AND `normalizeFinancialsAnalysisResponse`
 * (or the equivalent normalizer) fills it with a safe default for stale cache reads
 * (e.g. `financialsBulletsKo` defaults to `[]`), a bump is unnecessary.
 * Stale cached entries remain valid because the normalizer repairs the missing field
 * on every read; bumping would flush the entire cache fleet for no correctness gain.
 *
 * @internal
 */
export const CACHE_KEY_SCHEMA_VERSION = 'v1' as const;

/** @internal TTL for fundamental analysis cache results. Default: 24 hours. */
export const FUNDAMENTAL_CACHE_TTL_SECONDS = SECONDS_PER_DAY;
/** @internal TTL for financials (multi-year statement) analysis cache results. Default: 24 hours. */
export const FINANCIALS_CACHE_TTL_SECONDS = SECONDS_PER_DAY;
/** @internal TTL for news analysis aggregate cache results. Default: 24 hours. */
export const NEWS_CACHE_TTL_SECONDS = SECONDS_PER_DAY;
/** @internal TTL for overall (three-axis) analysis cache results. Default: 24 hours. */
export const OVERALL_CACHE_TTL_SECONDS = SECONDS_PER_DAY;
/** @internal TTL for options analysis cache results. Default: 24 hours. */
export const OPTIONS_CACHE_TTL_SECONDS = SECONDS_PER_DAY;

/**
 * Prompt-template version for the fundamental-analysis cache keys.
 *
 * **Why this exists as its own constant.** Until now the fundamental key
 * embedded {@link PROMPT_TEMPLATE_VERSION}, the *technical* axis's constant,
 * so every technical-prompt bump cold-started the entire fundamental cache
 * fleet (TTL {@link FUNDAMENTAL_CACHE_TTL_SECONDS} = 1 day, and each miss
 * fans out to ~13 parallel upstream calls) for a change that altered zero
 * fundamental prompt bytes. Every other analysis type — financials, congress,
 * news, briefing, economic-event, indicator-translation — already carries an
 * independent version; fundamental was the last one still coupled.
 *
 * Splitting it is only free at a moment when the fundamental cache is being
 * invalidated anyway. The p8→p9 technical bump shipping alongside this change
 * is exactly that moment: the one-time cold start happens either way, and
 * afterwards fundamental stops paying for technical's prompt iterations.
 *
 * `f1` starts the independent series. Bump it whenever the fundamental system
 * or user prompt template changes in a way that makes cached results stale.
 *
 * @remarks
 * **`f2` = currency-aware amounts.** Market caps, cash flow, and revenue
 * estimates render scaled with their listing currency (a KRX cap arrived in
 * won and printed as ~`1600000B USD`; a sub-$500M cap printed as `0B`), a
 * missing cap renders `N/A`, percent metrics never print `N/A%`, the debt
 * ratio carries its `%`, and a missing Piotroski score is `N/A` instead of
 * `N/A/9`.
 *
 * **`f3` = two currencies.** Statement and per-share figures (EPS, operating
 * cash flow, analyst estimates) are labelled with the filer's reporting
 * currency, or left unlabelled when the provider does not report it — an ADR
 * files in its home currency, and TSM's TWD figures printed as `USD`. Market
 * cap and price targets keep the listing currency, which is now supplied by
 * the caller instead of inferred from the symbol. Amounts that round up to the
 * next scale render there (`1.0B`, not `1000.0M`).
 *
 * **`f4`** — precomputed prompt data. A new
 * `## Derived Metrics (computed)` section renders target upside vs current
 * price, price-target trend (1M vs 1Y avg), peer P/E and P/S medians with
 * premium/discount, analyst buy share, EPS estimate vs TTM, and days to next
 * earnings — all previously left for the model to work out. Bytes change for
 * every request.
 *
 * @remarks
 * **`f5`** — precomputed prompt data, wave 2. The
 * computed `## Derived Metrics (computed)` line is relabelled `Price Target
 * Momentum` — it collided with the raw `## Forward / Analyst Outlook`
 * section's own `Price Target Trend` line (the priceTargetSummary readout),
 * two different numbers under one identical label. Bytes change for every
 * request.
 *
 * Same bump)
 * now delegates to `formatNullableNumber` instead of a raw `toFixed`, so a
 * loss-making peer's negative P/E no longer renders `-0.0` when it rounds
 * to exactly zero.
 *
 * **`f6`** — KRX ticks (2026-10-18; see {@link PROMPT_TEMPLATE_VERSION}
 * `p27`). The shared `formatPrice` prints a KRW price at its KRX tick, so the
 * price lines of every KRW prompt change.
 *
 * **`f7`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * Non-Korean system prompts gain the currency-writing rule.
 *
 * **`f8`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * **`f9`** — amounts in the output language's units. Market caps (the company and its
 * peers), operating cash flow and the revenue estimate print as `1,451억 달러`,
 * `1,451億ドル` or `1451亿美元` instead of `145.1B USD`, with a rule to copy them as printed, and the
 * ja and zh currency-writing rule exempts them from its `$1.2B` form. English prompts keep their
 * bytes; the version covers every locale, so English entries are regenerated once too.
 *
 * @internal
 */
export const FUNDAMENTAL_PROMPT_TEMPLATE_VERSION = 'f9' as const;

/**
 * Build the Redis key for a cached fundamental analysis result.
 *
 * Format: `{version}:analysis:fundamental:<symbol>:<modelId>:<promptVersion>`.
 *
 * The key is intentionally free of an input hash so that the cache lookup
 * can happen before any FMP data fetch — avoiding 13 parallel API calls on
 * every page load when a warm result already exists. Cache freshness is
 * governed by the 24-hour TTL ({@link FUNDAMENTAL_CACHE_TTL_SECONDS}), the
 * schema-version prefix ({@link CACHE_KEY_SCHEMA_VERSION}) for response-shape
 * changes, and the trailing {@link PROMPT_TEMPLATE_VERSION} segment for
 * prompt-template changes: bump the relevant axis whenever a change would make
 * old cached results incorrect.
 *
 * The optional `skillFingerprint` segment folds the active skill catalog into
 * the key (see {@link buildAnalysisCacheKey}); appended only when supplied so
 * callers that do not load skills keep the legacy key shape.
 *
 * @internal
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param modelId - LLM model identifier.
 * @param skillFingerprint - Optional hash of the skill catalog's selection
 *   metadata. When provided, appended as the final key segment.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 */
export function buildFundamentalCacheKey(
    symbol: string,
    modelId: string,
    skillFingerprint?: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    const base = `${CACHE_KEY_SCHEMA_VERSION}:analysis:fundamental:${symbol}:${modelId}:${FUNDAMENTAL_PROMPT_TEMPLATE_VERSION}`;
    const withFingerprint =
        skillFingerprint !== undefined ? `${base}:${skillFingerprint}` : base;
    return `${withFingerprint}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * Prompt-template version for the financials (multi-year statement) analysis cache keys.
 *
 * Parallel to {@link PROMPT_TEMPLATE_VERSION} but scoped to the financials analysis type
 * so that prompt-template changes for financials can be invalidated independently
 * without busting technical or fundamental caches.
 *
 * Bump this string whenever the financials system prompt or user prompt template changes
 * in a way that would make previously cached results stale.
 *
 * @remarks
 * **`p2` = PROMPT_DIGEST activation** (see {@link PROMPT_TEMPLATE_VERSION}'s
 * remark) — `skill.content` switched from the full skill body to the
 * condensed `PROMPT_DIGEST` section, changing this template's prompt bytes.
 *
 * @remarks
 * **`p3` = selection-engine activation** — the financials builder
 * now routes skills through the shared selector (whitelist + fail-closed
 * gating), so injected fundamental skills are name-sorted instead of catalog
 * order, changing this template's prompt bytes.
 *
 * @remarks
 * **`p4` = stable/dynamic assembly split, Design C ("skills-to-system
 * split").** `buildFinancialsAnalysisPrompt` now returns
 * `AssembledPrompt { stable, dynamic }`; ONLY the always_on-only "Financial
 * Analysis Frameworks" (Active Skills) section moved out of the user prompt
 * into `stable` (relocated to the system prompt) — Data Boundary/Output
 * Schema/Rules and every other section stay in `dynamic`, in the unchanged
 * production order, changing this template's prompt bytes.
 *
 * @remarks
 * **`p5` = free-tier skill sampling.** The
 * financials builder now routes its loaded skills through
 * `createSkillSamplingPlan` before assembly, capping each skill-type group to
 * at most 3 skills for the free tier and changing this template's prompt
 * bytes. The financials cache key now folds `${tier}:${sampledSkillFingerprint}`
 * as its `skillFingerprint` segment (see {@link buildFinancialsCacheKey}),
 * so free and non-free requests never share a cache entry. Bumped to
 * invalidate warm caches carrying pre-tier-gating (unfiltered) content.
 *
 * @remarks
 * **`p6` = currency-aware amounts.** Statement amounts render as T/B/M with
 * the listing currency (KRX statements are in won, previously printed as bare
 * `B`), and non-finite margins/growth render `N/A` instead of `NaN%`.
 *
 * **`p7` = reporting currency.** Statement amounts carry each row's reporting
 * currency and stay unlabelled when it is unknown, instead of the listing
 * currency inferred from the symbol (an ADR's TWD statements printed as
 * `USD`). Amounts that round up to the next scale render there.
 *
 * **`p8`** — precomputed prompt data. Income Statement
 * and Cash Flow gain a `Margin Trend (latest vs prior same-period row)` line
 * (gross/operating/net/FCF change in `pp`), and Balance Sheet gains a
 * `Liabilities / Equity` line for the latest row. Bytes change for every
 * request that has at least one statement row.
 *
 * **`p9`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * Non-Korean system prompts and the output language reminder gain the
 * currency-writing rule (`$214.13`, never "214.13 dollars"); Korean bytes are
 * unchanged, but the version bumps every key so non-Korean entries regenerate.
 *
 * **`p10`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * **`p11`** — missing data is not scored as worst. A scorecard axis with no
 * base metric renders `not scored (data missing)` instead of `Grade F`, the
 * composite averages only the scored axes, and partial growth / cash data is
 * no longer pulled toward 0. The key has no input hash, so every entry is
 * bumped.
 *
 * **`p12`** — earnings quality is read only against a profit (#524). With net income at or below
 * zero the quality axis prints neither 이익의 질 signal, and its score (with the composite) no
 * longer carries their ±20. The bytes of a profitable company are unchanged; the key has no input
 * hash, so every entry is bumped.
 *
 * **`p13`** — net cash counts short-term investments (2027-01-01). The balance sheet line prints
 * `Total Debt`, `Cash & Short-term Investments` and then `Net Cash` or `Net Debt` with what it was
 * counted from, instead of the provider's `Net Debt` beside a cash figure it does not reconcile
 * with. The 순현금 기업 signal and its +15 on the solvency score follow the same figure. Bytes change
 * for every request (the section heading names the new columns), so every financials entry is
 * regenerated once.
 * {@link OVERALL_PROMPT_TEMPLATE_VERSION} is not bumped, by the precedent recorded there: the whole
 * scorecard is in the overall input hash, so a changed scorecard gets its own key, and only the peek
 * pointer can return the earlier text until its TTL ends. The same release renames the `accrualRatio`
 * metric label, which no prompt prints but the hash covers, so every overall key that carries a
 * scorecard changes once.
 *
 * **`p14`** — amounts in the output language's units. Statement amounts print as `1,451억 달러`,
 * `1,451億ドル` or `1451亿美元` instead of `145.1B USD`, with a rule to copy them as printed, and the
 * ja and zh currency-writing rule exempts them from its `$1.2B` form. English prompts keep their
 * bytes; the version covers every locale, so English entries are regenerated once too.
 *
 * @internal
 */
export const FINANCIALS_PROMPT_TEMPLATE_VERSION = 'p14' as const;

/**
 * Build the Redis key for a cached financials (multi-year statement) analysis result.
 *
 * Format: `{version}:analysis:financials:<symbol>:<period>:<modelId>:<promptVersion>`.
 *
 * Mirrors {@link buildFundamentalCacheKey} but uses the `financials` path segment,
 * folds the `period` axis (`'annual'` | `'quarter'`) between `symbol` and `modelId`
 * so annual and quarterly analyses for the same symbol are cached independently, and
 * uses {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} so the two analysis types can be
 * invalidated separately.
 *
 * The optional `skillFingerprint` segment folds the active skill catalog into
 * the key (see {@link buildAnalysisCacheKey}); appended only when supplied so
 * callers that do not load skills keep the legacy key shape.
 *
 * @internal
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param modelId - LLM model identifier.
 * @param period - Statement period (`'annual'` or `'quarter'`). Annual and quarterly
 *   analyses cover different data and must not share a cache entry.
 * @param skillFingerprint - Optional hash of the skill catalog's selection
 *   metadata. When provided, appended as the final key segment.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildFinancialsCacheKey('AAPL', 'gemini-3.8-flash', 'annual');
 * // → 'v1:analysis:financials:AAPL:annual:gemini-3.8-flash:p1'
 * buildFinancialsCacheKey('AAPL', 'gemini-3.8-flash', 'quarter', 'sk1');
 * // → 'v1:analysis:financials:AAPL:quarter:gemini-3.8-flash:p1:sk1'
 * ```
 */
export function buildFinancialsCacheKey(
    symbol: string,
    modelId: string,
    period: StatementPeriod,
    skillFingerprint?: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    const base = `${CACHE_KEY_SCHEMA_VERSION}:analysis:financials:${symbol}:${period}:${modelId}:${FINANCIALS_PROMPT_TEMPLATE_VERSION}`;
    const withFingerprint =
        skillFingerprint !== undefined ? `${base}:${skillFingerprint}` : base;
    return `${withFingerprint}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * Prompt-template version for the congressional-trade trend analysis cache keys.
 *
 * Parallel to {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} but scoped to the
 * congress analysis type so its prompt-template changes invalidate
 * independently. Bump whenever the congress system/user prompt template changes
 * in a way that would make previously cached results stale.
 *
 * @remarks
 * **`p2` = PROMPT_DIGEST activation** (see {@link PROMPT_TEMPLATE_VERSION}'s
 * remark) — `skill.content` switched from the full skill body to the
 * condensed `PROMPT_DIGEST` section, changing this template's prompt bytes.
 * Intentionally NOT bumped for the skill selection engine: the congress builder
 * keeps its own private `category === 'congress'` filter and does not call
 * `selectSkills`, so its prompt bytes are unchanged.
 *
 * @remarks
 * **`p3` = stable/dynamic assembly split, Design C ("skills-to-system
 * split").** `buildCongressTrendPrompt` now returns
 * `AssembledPrompt { stable, dynamic }`; ONLY the catalog-deterministic
 * "Domain Skills (Active)" section (filtered purely by category, never by
 * chart/symbol state) moved out of the user prompt into `stable` (relocated
 * to the system prompt) — role framing/Data Boundary/Caveats/Output
 * Schema/Rules and every other section stay in `dynamic`, in the unchanged
 * production order, changing this template's prompt bytes.
 *
 * @remarks
 * **`p4` = free-tier skill sampling.** The
 * congress builder now routes its loaded skills through
 * `createSkillSamplingPlan` before assembly, capping each skill-type group to
 * at most 3 skills for the free tier and changing this template's prompt
 * bytes. The congress cache key now folds `${tier}:${sampledSkillFingerprint}`
 * as its `skillFingerprint` segment (see {@link buildCongressTrendCacheKey}),
 * so free and non-free requests never share a cache entry. Bumped to
 * invalidate warm caches carrying pre-tier-gating (unfiltered) content.
 *
 * **`p5`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * Non-Korean system prompts and the output language reminder gain the
 * currency-writing rule (`$214.13`, never "214.13 dollars"); Korean bytes are
 * unchanged, but the version bumps every key so non-Korean entries regenerate.
 *
 * **`p6`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const CONGRESS_PROMPT_TEMPLATE_VERSION = 'p6' as const;

/** @internal TTL for congressional-trade trend analysis cache results. Default: 24 hours. */
export const CONGRESS_CACHE_TTL_SECONDS = SECONDS_PER_DAY;

/**
 * Build the Redis key for a cached congressional-trade trend analysis result.
 *
 * Format: `{version}:analysis:congress:<symbol>:<modelId>:<promptVersion>`.
 *
 * Mirrors {@link buildFundamentalCacheKey} (no `period` axis — congress trend
 * has a single shape per symbol) and uses {@link CONGRESS_PROMPT_TEMPLATE_VERSION}
 * so the congress analysis type can be invalidated separately from the others.
 *
 * The key is intentionally free of an input hash so the cache lookup can happen
 * before any provider fetch — avoiding the senate/house FMP calls when a warm
 * result already exists. Freshness is governed by the 24-hour TTL
 * ({@link CONGRESS_CACHE_TTL_SECONDS}), the schema-version prefix
 * ({@link CACHE_KEY_SCHEMA_VERSION}), and the trailing prompt-version segment.
 *
 * The optional `skillFingerprint` segment folds the active skill catalog into
 * the key (see {@link buildAnalysisCacheKey}); appended only when supplied so
 * callers that do not load skills keep the legacy key shape.
 *
 * @internal
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param modelId - LLM model identifier.
 * @param skillFingerprint - Optional hash of the skill catalog's selection
 *   metadata. When provided, appended as the final key segment.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildCongressTrendCacheKey('AAPL', 'gemini-3.8-flash');
 * // → 'v1:analysis:congress:AAPL:gemini-3.8-flash:p1'
 * buildCongressTrendCacheKey('AAPL', 'gemini-3.8-flash', 'sk1');
 * // → 'v1:analysis:congress:AAPL:gemini-3.8-flash:p1:sk1'
 * ```
 */
export function buildCongressTrendCacheKey(
    symbol: string,
    modelId: string,
    skillFingerprint?: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    const base = `${CACHE_KEY_SCHEMA_VERSION}:analysis:congress:${symbol}:${modelId}:${CONGRESS_PROMPT_TEMPLATE_VERSION}`;
    const withFingerprint =
        skillFingerprint !== undefined ? `${base}:${skillFingerprint}` : base;
    return `${withFingerprint}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * Prompt-template version for the investor-flows analysis cache keys.
 *
 * Scoped to the investor flows (수급) analysis type so its prompt-template changes
 * invalidate independently. Bump whenever the investor flows system/user prompt
 * template, response schema, or the scorecard rendering it embeds changes in a
 * way that would make previously cached results stale.
 *
 * @remarks
 * **`p1`** = first generation. The prompt consumes no skill catalog, so the key
 * carries no skill fingerprint.
 *
 * **`p2`** = investor-flows expansion: a fifth axis (`dilution`) in the
 * scorecard, the response schema's axis enum and the per-axis rules; Form 144,
 * 13F option, fails-to-deliver, threshold-list and offering facts; the squeeze
 * score block; and a Korean (DART) prompt variant. A `p1` entry has four axis
 * interpretations and would render without the dilution axis.
 *
 * **`p3`** = real-LLM A/B fixes (2026-10-16). The scorecard data changed —
 * Form 144 strength is relative to shares outstanding and filers are matched
 * by CIK, FTD peaks carry their own date, change metrics carry their endpoints,
 * numbers are comma-grouped and labels / axes render as display names — and so
 * did the rules (FTD caveat, active ATM, no identifiers, no price-impact
 * prediction, Korean terms). A `p2` entry can misdate an FTD peak or read a
 * mega cap's plan sales as bearish.
 *
 * **`p4`** = Korean insider cluster fix (2026-10-17). A cluster counts only
 * reporters with a material change, opposite clusters are netted, and a
 * routine mass filing (a large cap's hundreds of tiny grant / reshuffle
 * reports) renders as the neutral `kr_insider_routine_mass_filing` instead of
 * a cluster; the Korean prompt gains a rule for it. A `p3` entry can read
 * Samsung's 723 routine filers as a coordinated cluster buy. The overall key
 * is not bumped: its `inputHash` folds in the scorecard, which changes for
 * every affected symbol, and the new rendering only appears with the new signal.
 *
 * **`p5`** — the FTD caveat is one sentence per locale (2026-10-17). The rule
 * asked for English-worded content and, separately, a Korean sentence, so
 * Korean output wrote the caveat twice in one bullet (AAPL). Korean output now
 * gets one Korean sentence that holds both parts; other locales keep the
 * English wording as one sentence.
 *
 * **`p6`** — Korean "no material change" is neutral, not missing (2026-10-17).
 * A DART axis with usable reports in the window and no directional signal is
 * now scored neutral 0 with a `kr_*_no_material_change` note, and an axis
 * whose reports all fall outside the window renders `NO REPORTS IN WINDOW`
 * instead of `NO DATA`; the Korean prompt gains a rule for both. A `p5` entry
 * can call Samsung's 43 unchanged 5%+ holder reports "데이터 부족". US
 * scorecards change in the same release: an empty offering list scores the
 * dilution axis neutral 0 (the `NO FILINGS` marker is gone), and 13D/13G
 * events count a joint filing once, net a filer's stacked amendments into one
 * event (evidence gains `filings`) and cap 13D points — a `p5` entry can read
 * HSCS or GME as +100. Both markets: every scoring window renders as an
 * inclusive start date ("receipts on or after …") with a rule to quote it, and
 * Korean output gets 유의미한 변동 for a material change. 13D/13G direction is
 * read from shares held (GME: more shares at a lower percent is an increase;
 * a dilution-only drop is the neutral `large_holder_ratio_diluted`), the axis
 * renders positions next to filings, and percent of class renders as
 * `% of shares outstanding (class)`. Each 13D/13G event renders as dated
 * positions — latest filing, first filing in the window, last filing before
 * the window (the baseline the direction is measured from) — instead of a bare
 * `prevPercentOfClass`, which a model read as the filing just before the
 * latest; a split (shares rescaled, percent unchanged) is a neutral amendment.
 *
 * **`p7`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * Non-Korean system prompts and the output language reminder gain the
 * currency-writing rule (`$214.13`, never "214.13 dollars"). Korean bytes
 * change too: a Korean listing's `krMetrics` is serialized into the prompt
 * (`formatScorecard` → `formatMetrics`), and the insider axis now carries
 * `largestSingleDayFiling`.
 *
 * **`p8`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION = 'p8' as const;

/**
 * @internal TTL for investor-flows analysis cache results. Default: 12 hours —
 * the inputs move at most daily (FINRA short volume after the close, Form 4
 * within ~2 business days, 13F in batches), so a day-old read is stale but a
 * half-day-old one is not.
 */
export const INVESTOR_FLOWS_CACHE_TTL_SECONDS = 12 * SECONDS_PER_HOUR;

/**
 * Build the Redis key for a cached investor-flows analysis result.
 *
 * Format: `{version}:analysis:investorFlows:<symbol>:<modelId>:<promptVersion>`
 * plus the reasoning, locale and FINRA suffixes.
 *
 * Like the congress key it carries no input hash, so the cache lookup happens
 * before the snapshot fetch; freshness is governed by the TTL
 * ({@link INVESTOR_FLOWS_CACHE_TTL_SECONDS}), the schema-version prefix and the
 * prompt-version segment.
 *
 * `includeFinraData: false` appends `:finra=off` and `includeExchangeLists:
 * false` appends `:regsho=off`, because each changes what the model is shown;
 * the defaults (`true`/`undefined`) leave the key unsuffixed. `squeeze: true`
 * (a squeeze context was supplied) appends `:squeeze=on`, because the context
 * adds a squeeze-score block and changes how `short_squeeze_risk` is decided;
 * without one the key is unsuffixed.
 *
 * @internal
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param modelId - LLM model identifier.
 * @param reasoning - Per-request deep-thinking toggle; `true` appends `:reason=on`.
 * @param locale - AI output language; the default (`ko`) adds nothing.
 * @param includeFinraData - `false` when FINRA short data is excluded.
 * @param includeExchangeLists - `false` when the Reg SHO threshold lists are excluded.
 * @param squeeze - `true` when a squeeze context (daily bars) was supplied.
 * @returns The cache key.
 */
export function buildInvestorFlowsCacheKey(
    symbol: string,
    modelId: string,
    reasoning?: boolean,
    locale?: AnalysisLocale,
    includeFinraData?: boolean,
    includeExchangeLists?: boolean,
    squeeze?: boolean
): string {
    const base = `${CACHE_KEY_SCHEMA_VERSION}:analysis:investorFlows:${symbol}:${modelId}:${INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION}`;
    const finra = includeFinraData === false ? ':finra=off' : '';
    const regSho = includeExchangeLists === false ? ':regsho=off' : '';
    const squeezeSuffix = squeeze === true ? ':squeeze=on' : '';
    return `${base}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}${finra}${regSho}${squeezeSuffix}`;
}

/**
 * Prompt-template version for the news analysis and market-news-digest cache
 * keys.
 *
 * Parallel to {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} /
 * {@link CONGRESS_PROMPT_TEMPLATE_VERSION} but shared by BOTH
 * {@link buildNewsCacheKey} and {@link buildMarketNewsDigestCacheKey} — the
 * two builders route skills through the same `newsPrompt` /
 * `marketNewsDigestPrompt` template family, so their prompt-template changes
 * invalidate together.
 *
 * Bump this string whenever the news or market-news-digest system prompt or
 * user prompt template changes in a way that would make previously cached
 * results stale.
 *
 * @remarks
 * **`p2` = selection-engine activation** — the news and market-news-digest
 * builders now route skills through the shared `selectSkills` (whitelist +
 * fail-closed gating), so injected news skills are name-sorted via the
 * selection engine instead of whatever ordering existed before, changing
 * this template's prompt bytes. (There was an implicit unversioned "p1"
 * generation before this constant existed.)
 *
 * @remarks
 * **`p3` = stable/dynamic assembly split, Design C ("skills-to-system
 * split").** Both `buildNewsAnalysisPrompt` and
 * `buildMarketNewsDigestPrompt` now return `AssembledPrompt { stable,
 * dynamic }`; ONLY the always_on-only "News Analysis Frameworks" (Active
 * Skills) section moved out of the user prompt into `stable` (relocated to
 * the system prompt) — role framing/Data Boundary/Output Schema/Rules and
 * every other section stay in `dynamic`, in the unchanged production order,
 * changing both templates' prompt bytes.
 *
 * @remarks
 * **`p4` = free-tier skill sampling.** Both
 * builders now route their loaded skills through `createSkillSamplingPlan`
 * before assembly, capping each skill-type group to at most 3 skills for the
 * free tier and changing both templates' prompt bytes. Since neither
 * {@link buildNewsCacheKey} nor {@link buildMarketNewsDigestCacheKey} carries a
 * separate `skillFingerprint` segment, `tier` and the sampled-skill
 * fingerprint are instead folded into the `inputHash` these functions already
 * take, so free and non-free requests never share a cache entry. Bumped to
 * invalidate warm caches carrying pre-tier-gating (unfiltered) content.
 *
 * @remarks
 * **`p5` = listing framing + currency.** KRX symbols are framed as Korean
 * listings instead of "a publicly traded U.S. equity", and earnings-calendar
 * revenue estimates carry their currency.
 *
 * **`p6` = supplied currency.** The Korean-listing framing and the calendar
 * currency follow the caller-supplied listing currency instead of the symbol
 * suffix, and amounts that round up to the next scale render there.
 *
 * **`p7`** — precomputed prompt data. Both builders
 * gain a `Sentiment tally: N bullish / N bearish / N neutral (high impact: …)`
 * header, each item's `Published:` line gains an `(Nh ago | Nd ago)` suffix,
 * and news-analysis calendar rows gain `(in N days | N days ago)`. Bytes
 * change for every request.
 *
 * **`p8`** — reader-facing `currentDriverKo`. The schema field description no
 * longer says the driver is based on "provided" news (models copied that into
 * the published copy); the source boundary moved into Rules, which also gain a
 * rule against referring to the input itself. The no-articles rule stops
 * telling the model to say no articles "were provided". Bytes change for every
 * request of both builders.
 *
 * The news-card EXCERPT rule wording and the `stripInputMetaLead` normalizer
 * backstop (UX audit) are layered on top of it. The card prompt's
 * bytes DO change (for truncated bodies), but that needs no bump here: core owns
 * no news-card cache key — consumers store per-article results — so a new
 * article simply gets the new wording, and the normalizer only post-processes
 * model output.
 *
 * **`p9`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * The U.S. listing sentence gains "Prices are quoted in USD." and non-Korean
 * system prompts gain the currency-writing rule.
 *
 * **`p10`** — cited events. Key-event bullets end with an article marker
 * (`[#3]`) that code resolves to the article's publish date and outlet, and
 * upcoming events list company-specific catalysts first, with macro releases
 * capped (one per equity, only when an article ties it to the company; two
 * for crypto). From `p10` the market-news digest keys on its own
 * {@link MARKET_NEWS_DIGEST_PROMPT_TEMPLATE_VERSION}, so a symbol-news prompt
 * change no longer turns over every category digest.
 *
 * **`p11`** — upcoming events by instrument. A company's macro cap no longer
 * lets a generic release fill an otherwise empty list (return `[]` instead);
 * funds (`instrumentKind: 'fund'`) get fund milestones first and up to two
 * macro releases; a provider-estimated earnings row is tagged in the calendar
 * section and must be called an expected date. Bytes change for every
 * symbol-news request; the digest stays on its own version.
 *
 * **`p12`** — the citation rule adds that the marker stays inside its bullet:
 * never a phrase in place of the number, never the number as its own bullet
 * (2026-11 production: one result wrote `[보도에 따르면]` and split `#16`
 * into the next bullet).
 *
 * **`p13`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request. The code-resolved
 * event citation also changes separator for ko and en: `(10월 15일, Reuters)` and
 * `(Oct 15, Reuters)` instead of `·` (ja keeps `・`, zh already used `，`).
 *
 * **`p14`** — an article with a card summary no longer prints its body. One without a summary
 * (a blank summary, or an article without a card) prints its first sentences only, tagged as an
 * excerpt when that shortened it. A summary written from a truncated article carries the same
 * tag, and the excerpt rule covers it.
 *
 * **`p15`** — amounts in the output language's units. Revenue estimates in the
 * earnings calendar print as `1,451억 달러`,
 * `1,451億ドル` or `1451亿美元` instead of `145.1B USD`, with a rule to copy them as printed, and the
 * ja and zh currency-writing rule exempts them from its `$1.2B` form. English prompts keep their
 * bytes; the version covers every locale, so English entries are regenerated once too.
 *
 * @internal
 */
export const NEWS_PROMPT_TEMPLATE_VERSION = 'p15' as const;

/**
 * Prompt-template version for the market-news category digest
 * (`marketNewsDigestPrompt.ts`). Split from {@link NEWS_PROMPT_TEMPLATE_VERSION}
 * at `p9` — the value both shared until then — so existing digest keys stay
 * warm. Bump only when the digest prompt or its normalization changes.
 *
 * **`p10`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * **`p11`** — an article with a card summary no longer prints its body; one with a blank
 * summary prints its first sentences only, tagged as an excerpt when the text is not the whole
 * article, with a rule on reading that tag.
 *
 * @internal
 */
export const MARKET_NEWS_DIGEST_PROMPT_TEMPLATE_VERSION = 'p11' as const;

/**
 * Build the Redis key for a cached market-news category digest.
 * Format: `{version}:analysis:market-news:${category}:${modelId}:${promptVersion}:${inputHash}`.
 *
 * Keyed by `category` (the {@link NewsFeedCategory} bucket), `modelId`,
 * {@link MARKET_NEWS_DIGEST_PROMPT_TEMPLATE_VERSION}, and `inputHash` (a deterministic hash
 * of the article IDs and skill fingerprint) so different feed categories,
 * models, prompt-template generations, and article sets cache independently.
 *
 * @internal Consumer cannot construct `inputHash` themselves — it is derived
 *   inside `runMarketNewsDigest`. Do not depend on this function from outside
 *   the core library.
 * @param category  - Feed-category bucket.
 * @param modelId   - LLM model identifier.
 * @param inputHash - Short hash of the news items used as prompt input.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a
 *   distinct `:reason=on` suffix; `false`/`undefined` produce the exact same
 *   key as omitting the parameter, so entries written before the digest
 *   accepted this option keep hitting. Mirrors {@link buildNewsCacheKey} —
 *   reasoning materially changes the digest's output depth, so an on/off pair
 *   must never share an entry.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildMarketNewsDigestCacheKey('crypto', 'deepseek-v4.1-flash', 'abc123');
 * // → 'v1:analysis:market-news:crypto:deepseek-v4.1-flash:p2:abc123'
 * buildMarketNewsDigestCacheKey('crypto', 'deepseek-v4.1-flash', 'abc123', true);
 * // → 'v1:analysis:market-news:crypto:deepseek-v4.1-flash:p2:abc123:reason=on'
 * ```
 */
export function buildMarketNewsDigestCacheKey(
    category: NewsFeedCategory,
    modelId: string,
    inputHash: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:market-news:${category}:${modelId}:${MARKET_NEWS_DIGEST_PROMPT_TEMPLATE_VERSION}:${inputHash}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * Build the Redis key for a cached news analysis result.
 *
 * Format: `{version}:analysis:news:<symbol>:<modelId>:<promptVersion>:<inputHash>`.
 *
 * Uses {@link NEWS_PROMPT_TEMPLATE_VERSION} so the news prompt-template
 * generation can be invalidated independently of the other analysis types.
 *
 * @internal Consumer cannot construct `inputHash` themselves — it is derived
 *   inside `runNewsAnalysis`. Do not depend on this function from outside
 *   the core library.
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param modelId - LLM model identifier.
 * @param inputHash - Short hash of the news items used as prompt input.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildNewsCacheKey('AAPL', 'gemini-4-hydrogen', 'h2');
 * // → 'v1:analysis:news:AAPL:gemini-4-hydrogen:p2:h2'
 * ```
 */
export function buildNewsCacheKey(
    symbol: string,
    modelId: string,
    inputHash: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:news:${symbol}:${modelId}:${NEWS_PROMPT_TEMPLATE_VERSION}:${inputHash}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * Prompt-template version for the overall (3-axis) analysis cache keys.
 *
 * Parallel to {@link FUNDAMENTAL_PROMPT_TEMPLATE_VERSION} /
 * {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} but scoped to the overall
 * analysis type, so a change to `buildOverallAnalysisPrompt`'s rendered output
 * can be invalidated independently of the other analysis types.
 *
 * Bump this string whenever `buildOverallAnalysisPrompt`'s output changes in a
 * way that would make previously cached results stale.
 *
 * @remarks
 * **`p1` introduces this axis**, together with the numeric-rendering audit
 * that changed `buildOverallAnalysisPrompt`'s rendered bytes: KRX symbols get
 * Korean-listing framing instead of "U.S. equity", and level prices render at
 * a magnitude-aware precision instead of a fixed two decimals. The key
 * previously carried no template-version segment, so pre-change entries
 * (1-day TTL) kept being served after the prompt changed; `p1` gives this
 * builder the same invalidation lever its siblings already have.
 *
 * **`p2` = one precision per list.** Technical levels and targets render at
 * the precision the finest of them needs instead of each at its own magnitude
 * (a list near $1 mixed `0.9950` with `1.01`); framing and precision follow
 * the supplied listing currency instead of the symbol suffix. It also clears
 * entries built from Fear & Greed and prior-analysis bars fetched before
 * placeholder bars were dropped — those inputs are not folded into this key's
 * `inputHash`.
 *
 * **`p3`** — precomputed prompt data: `formatTechnical`
 * gains a `- Snapshot Price: X` line (when `bars` was supplied) and every
 * support/resistance/target row gains a `(±x.xx% from snapshot)` suffix, so
 * the model no longer has to guess distance from a price it was never given.
 * Bytes change only when the caller supplies `bars`; the constant has no
 * per-request axis to scope the bump to, so it is fleet-wide anyway.
 *
 * **`p4`** — optional news axis (2026-09-21). `buildOverallAnalysisPrompt`'s
 * `news` parameter accepts `null` (no items in the analysis window), and three
 * pieces of template text changed with it — **the first two render on every
 * request**, which is what forces the bump:
 *
 * 1. The Rules line `- technicalBulletsKo, newsBulletsKo: provide 2–4 bullets
 *    each.` split into a plain `technicalBulletsKo` line plus a conditional
 *    `newsBulletsKo` line ("leave the array empty when the news axis indicates
 *    no coverage was available"). Without that split the tail of the prompt
 *    orders 2–4 news bullets right after the Axis-3 body says there is no
 *    coverage — the model invents them.
 * 2. `formatAxisScore`'s abstention rule names the absent news axis alongside
 *    crypto fundamentals, so the example no longer reads as crypto-scoped.
 * 3. The crypto `assetContext` no longer tells the model to synthesize from a
 *    news axis that may itself be empty. **Conditional** — crypto only, and
 *    only when `news === null`.
 *
 * Items 1 and 2 sit in the unconditional `dynamic` string, so **every** overall
 * prompt changes — not just the no-news path. That alone forces the bump. The
 * Axis-3 section itself is byte-identical for a symbol that has news, which is
 * why the first draft of this change claimed an exemption; that claim was wrong,
 * and rendering the prompt on both revisions and diffing it is what caught it.
 * A section-scoped byte test cannot back a whole-prompt claim — `overallPrompt.test.ts`
 * now pins the full prompt for the default equity path and for crypto + no-news.
 *
 * **`p5`** — investor-flows expansion (2026-10-16). Only prompts that carry the
 * `## Investor Flows` section change: the weighting guidance gains the
 * dilution / fails-to-deliver / Form 144 lines, the scorecard renders a fifth
 * axis and the squeeze score, the NO DATA line names the new sources, and a
 * Korean scorecard (or a `null` one on a KRW listing) gets DART wording. A
 * prompt without investor flows is byte-identical, but the guidance text is not
 * folded into `inputHash`, so the segment is bumped for every entry.
 *
 * **`p6`** — investor-flows A/B fixes (2026-10-16). Only prompts with the
 * `## Investor Flows` section change (the shared scorecard rendering and the
 * section's rules; see {@link INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION}), but the
 * guidance is not folded into `inputHash`, so every entry is bumped, as for
 * `p5`.
 *
 * **`p7`** — the FTD caveat rule in the `## Investor Flows` section is one
 * sentence per locale (2026-10-17; see
 * {@link INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION} `p5`). Only prompts with a
 * US scorecard change, but the guidance is not folded into `inputHash`.
 *
 * **`p8`** — Korean "no material change" reading (2026-10-17; see
 * {@link INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION} `p6`). The Korean guidance
 * gains a rule and its not-scored marker list a `NO REPORTS IN WINDOW` marker,
 * and the US marker list drops `NO FILINGS` (an empty offering list now scores
 * neutral), and the section gains the window-quoting and Korean change-term
 * rules, so every prompt with an investor-flows section changes; the
 * guidance is not folded into `inputHash`.
 *
 * **`p9`** — KRX ticks (2026-10-18; see {@link PROMPT_TEMPLATE_VERSION}
 * `p27`). The overall key-level list prints a KRW listing's prices at their
 * KRX tick through the shared `formatPriceAtDp`, so every KRW prompt changes.
 *
 * **`p10`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * The U.S. listing sentence gains "Prices are quoted in USD." and non-Korean
 * system prompts gain the currency-writing rule.
 *
 * **`p11`** — prior-analysis guardrail (see {@link PROMPT_TEMPLATE_VERSION}
 * `p33`). A changed read is reported as the cited level and what price did
 * after it, without grading the past call or restating its entry/stop/target,
 * and the history labels past levels by role instead of `entry`/`TP`/`SL`.
 * Bytes change for every overall prompt with a `## Prior Analyses` section.
 *
 * **`p12`** — volatility grade (see {@link PROMPT_TEMPLATE_VERSION} `p34`). The
 * technical axis line `- Risk Level:` reads `- Volatility grade:` (the values are
 * unchanged); bytes change for every overall prompt.
 *
 * `## Timeframe Context` reworded for `30Min`, `1Hour` and `4Hour` (still `p12`, unreleased;
 * `v2.42.0` ships `p11`): "moderate signal reliability", "carry roughly equal weight" (the printed
 * `## Axis Weighting` says otherwise), "carry meaningful weight" and "Multi-day trends
 * dominate" were unmeasured or contradicted claims (DOM-12) and became a description of the
 * bars plus a pointer to the printed weights. One line of the dynamic block changes, only for
 * those timeframes; no bump is needed only because `p12` is unreleased.
 *
 * **`p13`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * **`p14`** — three-paragraph conclusion. `integratedConclusionKo` is the verdict, where the
 * axes agree or conflict, and what would change it, split by a blank line, so a consumer can
 * put a heading above each. Bytes change for every request.
 *
 * **`p15`** — the composite stays out of the text. The `## Axis Weighting` block and the rules say
 * that the composite, the per-axis scores and the weights are never quoted or named, that
 * agreement with the composite is not mentioned, and that a disagreement is explained through the
 * axes. Bytes change for every request. The ja and zh currency-writing rule also exempts amounts
 * in the language's own units, which the fundamental text now carries
 * (see {@link FUNDAMENTAL_PROMPT_TEMPLATE_VERSION} `f9`).
 *
 * How an axis input is printed may change without a bump when only inputs that differ in the
 * hash are affected: the whole `financialsScorecard` is hashed, so an axis marked
 * `insufficientData` already gets its own key. The peek pointer carries no input hash, so after
 * such a change it can return the earlier text until a new run overwrites it or its TTL ends
 * (one day). That was accepted when the earnings-quality reading stopped applying to companies
 * with a loss (see {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} `p12`): a bump here would have
 * emptied the overall cache of every symbol for a change that touches only those companies.
 *
 * `skipFundamental` (a fund has no fundamental axis) adds its own wording without a bump for the
 * same reason: a prompt built without the option keeps its bytes, and with it the hashed
 * fundamental result is `null`, which an equity run without the option never has. The peek
 * pointer holds no hash, so it carries `:fundamental=skip` instead.
 *
 * @internal
 */
export const OVERALL_PROMPT_TEMPLATE_VERSION = 'p15' as const;

/**
 * Build the Redis key for a cached overall (3-axis) analysis result.
 *
 * Format: `analysis:overall:<symbol>:<timeframe>:<modelId>:<promptVersion>:<inputHash>`.
 * The `timeframe` distinguishes analyses run with different chart contexts;
 * the {@link OVERALL_PROMPT_TEMPLATE_VERSION} segment invalidates the cache
 * when the overall prompt template changes.
 *
 * @internal Consumer cannot construct `inputHash` themselves — it is derived
 *   inside `runOverallAnalysis`. Do not depend on this function from outside
 *   the core library.
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param timeframe - Bar resolution used for the technical axis.
 * @param modelId - LLM model identifier.
 * @param inputHash - Short hash of the combined technical/fundamental/news inputs.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 */
export function buildOverallCacheKey(
    symbol: string,
    timeframe: Timeframe,
    modelId: string,
    inputHash: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:overall:${symbol}:${timeframe}:${modelId}:${OVERALL_PROMPT_TEMPLATE_VERSION}:${inputHash}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * @internal Multiplier applied to the *averaged* calendar span of the
 * prior-analysis window before the closure allowance is added.
 *
 * Bars are not evenly spaced in calendar time, so an average understates any
 * window that happens to straddle a weekend. This absorbs the ordinary
 * two-day gap; {@link MAX_MARKET_CLOSURE_DAYS} covers the long ones.
 */
const HISTORY_WEEKEND_SAFETY_FACTOR = 1.5;

/**
 * @internal Flat calendar-day allowance for the longest stretch the U.S.
 * equity market stays shut — a holiday adjoining a weekend (e.g. Friday close
 * to Tuesday open is ~4 days; 5 leaves margin for a Thursday-holiday week).
 *
 * On short timeframes this term dominates: 21 five-minute bars span barely
 * any calendar time, so without it the query window closes long before the
 * prior trading session's analyses.
 */
const MAX_MARKET_CLOSURE_DAYS = 5;

/**
 * Sizes the consumer's own "recent analyses" query for
 * `SubmitAnalysisOptions.priorAnalyses`.
 *
 * The consumer's database knows nothing about bars, so this is a **coarse
 * pre-filter only** — deliberately generous. Core re-cuts precisely afterwards
 * in two stages: `narrowPriorAnalysesForCacheKey` drops entries inside
 * the current cache window, then `selectPriorAnalyses` applies the real
 * bar-anchored window. Over-fetching here costs one wider `WHERE` clause;
 * under-fetching silently disables the feature, because core can only narrow
 * what it was handed.
 *
 * **Why `sinceMs` is derived from calendar days per bar, not from a cache
 * TTL.** The window this feature actually cares about is
 * {@link PRIOR_ANALYSIS_WINDOW_BARS} **bars**, and bars are not
 * evenly spaced in wall-clock time — they skip nights, weekends, and
 * holidays. Sizing the query from `ANALYSIS_CACHE_TTL` (one bar of *clock*
 * time per bar) reintroduces exactly the defect the bar-counted window exists
 * to avoid: on `'5Min'` it yields a 1.75-hour cutoff, so the prior session's
 * closing analysis — roughly 17.5 hours old at the next open — is excluded by
 * the consumer's SQL and never reaches `selectPriorAnalyses` at all. The
 * feature would then appear to work while silently rendering nothing for the
 * first hours of every session.
 *
 * `TIMEFRAME_LOOKBACK_DAYS` over `TIMEFRAME_BARS_LIMIT` gives
 * calendar days per bar — but that ratio is an **average**, and the gap that
 * matters here is the **worst case**. Averaged over a year, a 5-minute bar is
 * ~3.5 calendar minutes apart; across a Friday close to a Monday open it is
 * 65.5 hours, and across a holiday Monday, 89.5 hours. Sizing from the average
 * alone gives `'5Min'` a 17.5-hour window, which clears one overnight gap and
 * then fails every single Monday — the same silent failure this whole
 * derivation exists to prevent, merely relocated from "the first hours of each
 * session" to "all day, every Monday and after every market holiday".
 *
 * So the averaged span is widened by {@link HISTORY_WEEKEND_SAFETY_FACTOR} and
 * then offset by {@link MAX_MARKET_CLOSURE_DAYS}, a flat allowance for the
 * longest stretch the market is shut. The offset is what actually carries the
 * short timeframes: 21 five-minute bars span almost no calendar time, so their
 * window is essentially "the last long weekend plus change".
 *
 * Erring long is the correct bias here and costs almost nothing — this is a
 * coarse pre-filter and core re-cuts precisely afterwards, so over-fetching
 * widens one `WHERE` clause while under-fetching disables the feature with no
 * error anywhere.
 *
 * **No `tab` parameter.** An earlier revision took one, on the theory that the
 * overall axis needed a different window because its cache TTL is a fixed day.
 * That was wrong: the TTL governs the *recency exclusion*, which core applies
 * itself in stage 1, not how far back the consumer must look. Both axes need
 * the same 21 bars of history, so both get the same query. The consumer still
 * filters its own rows by tab — this helper only sizes the range.
 *
 * One consequence worth knowing: on the overall axis, stage 1 excludes
 * everything newer than a day, so on short timeframes (`'5Min'`, where 21 bars
 * span less than a day) the two bounds do not overlap and the prior-analysis
 * section is legitimately always empty. That degrades to today's behaviour
 * rather than misbehaving.
 *
 * **The query must also exclude the current cache bucket
 * (`generatedBeforeMs`).** Stage 1 drops every row newer than the window from
 * the key, but the consumer's `ORDER BY generated_at DESC LIMIT limit` runs
 * first. Once in-window rows fill the limit, each fresh generation pushes the
 * oldest out-of-window row out of the result set, the survivor set changes,
 * and the `:hist=` fingerprint changes — so the very next request misses and
 * generates again, forever. Observed on a daily chart:
 * every generation after the 21 slots filled produced a new fingerprint.
 * Excluding the bucket in SQL (`generated_at < generatedBeforeMs`) makes the
 * result set depend only on rows older than the bucket start, which new
 * generations cannot displace. The boundary is the same anchored bucket start
 * stage 1 uses ({@link priorAnalysisWindowStartMs}), so SQL and key agree.
 *
 * @param timeframe - Bar resolution the consumer will query history for.
 * @param axis - Which cache consumes the history. The technical key's window
 *   is {@link ANALYSIS_CACHE_TTL}`[timeframe]`; the overall key's is
 *   {@link OVERALL_CACHE_TTL_SECONDS} (a fixed day) — pass the axis whose
 *   `narrowPriorAnalysesForCacheKey` window the rows will feed.
 * @param now - Reference time; defaults to the current time.
 * @param session - Market session of the analysed instrument — pass the SAME
 *   spec given to `runAnalysis`/`runOverallAnalysis` as `session`. On a
 *   day-long window (`1Day`, the overall axis) it moves `generatedBeforeMs` to
 *   the last session boundary (see {@link priorAnalysisWindowStartMs}), which
 *   is what core cuts at when that call carries the session. Omitting it here
 *   while passing it there leaves the SQL on the KST 05:00 anchor, so the
 *   row set still shifts at 05:00 and the key churns as before.
 * @returns `limit` — the maximum rows worth fetching — `sinceMs`, how far
 *   back in milliseconds the `WHERE` clause should reach from now, and
 *   `generatedBeforeMs`, the epoch-ms upper bound (exclusive) for
 *   `generated_at`.
 */
export function analysisHistoryQuery(
    timeframe: Timeframe,
    axis: AnalysisHistoryAxis = 'technical',
    now: Date = new Date(),
    session?: MarketSessionSpec
): AnalysisHistoryQuery {
    const limit = PRIOR_ANALYSIS_WINDOW_BARS;
    const calendarDaysPerBar =
        TIMEFRAME_LOOKBACK_DAYS[timeframe] / TIMEFRAME_BARS_LIMIT[timeframe];
    const days =
        calendarDaysPerBar * limit * HISTORY_WEEKEND_SAFETY_FACTOR +
        MAX_MARKET_CLOSURE_DAYS;
    const windowSeconds =
        axis === 'overall'
            ? OVERALL_CACHE_TTL_SECONDS
            : ANALYSIS_CACHE_TTL[timeframe];
    return {
        limit,
        sinceMs: Math.ceil(days * MS_PER_DAY),
        generatedBeforeMs: priorAnalysisWindowStartMs(
            windowSeconds,
            now,
            session
        ),
    };
}

/**
 * Prompt-template version for the indicator-translation AI cache keys.
 *
 * Bump this string whenever the indicator-translation prompt template changes
 * in a way that would make previously cached results stale. Old keys (e.g.
 * `p1`) are simply never looked up after a bump and naturally expire via TTL.
 *
 * @remarks
 * **Deliberately NOT bumped for the `p2` PROMPT_DIGEST activation** (see
 * {@link PROMPT_TEMPLATE_VERSION}'s remark). This prompt builder interpolates
 * no `skill.content` into its prompt, so switching skills over to the digest
 * body does not change this template's prompt bytes — bumping it would be
 * no-op cache churn.
 *
 * @remarks
 * **Deliberately NOT bumped for the stable/dynamic assembly split.** `buildIndicatorTranslationPrompt` now returns `AssembledPrompt {
 * stable, dynamic }` instead of a plain string, but this builder has no
 * skills to relocate for Design C — `stable` is simply `''` and `dynamic` is
 * byte-for-byte the same prompt text the plain-string version produced (only
 * the return-type wrapper changed). Bumping would be no-op cache churn.
 *
 * @internal
 */
export const INDICATOR_TRANSLATION_PROMPT_TEMPLATE_VERSION = 'p1' as const;

/** @internal Number of days an indicator translation result is kept in cache. */
const INDICATOR_TRANSLATION_CACHE_TTL_DAYS = 30;

/**
 * @internal TTL for cached indicator translation results (30 days, in seconds).
 *
 * Indicator name translations are permanent: the English name of an
 * economic indicator (e.g. "Core PCE Price Index YoY") maps to a fixed
 * Korean equivalent. A long TTL amortises the per-translation LLM cost
 * across thousands of requests without risking staleness.
 */
export const INDICATOR_TRANSLATION_CACHE_TTL =
    INDICATOR_TRANSLATION_CACHE_TTL_DAYS * SECONDS_PER_DAY;

/**
 * @internal Build the Redis key for a cached indicator translation result.
 *
 * Format: `{version}:translation:indicator:<nameHash>:<promptVersion>`.
 *
 * The key folds a deterministic hash of the normalizedName so different
 * indicator names always produce distinct keys. The prompt-version suffix
 * allows prompt-template changes to invalidate the cache independently.
 *
 * Note: `nameHash` is derived by the application layer via
 * `hashAnalysisInput(normalizedName)`. Do not construct this key format
 * externally.
 *
 * @param nameHash - 16-char hex hash of the normalized indicator name.
 * @returns The cache key.
 *
 * @example
 * ```ts
 * buildIndicatorTranslationCacheKey(hashAnalysisInput('Core PCE Price Index YoY'));
 * // → 'v1:translation:indicator:deadbeefdeadbeef:p1'
 * ```
 */
export function buildIndicatorTranslationCacheKey(nameHash: string): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:translation:indicator:${nameHash}:${INDICATOR_TRANSLATION_PROMPT_TEMPLATE_VERSION}`;
}

/**
 * Build the **content-free** "peek" key for the latest cached overall analysis.
 *
 * Format: `{version}:analysis:overall:peek:<symbol>:<timeframe>:<modelId>:<promptVersion>`.
 *
 * Unlike {@link buildOverallCacheKey}, this key omits the input hash so it can
 * be reconstructed from `(symbol, timeframe, modelId)` alone — without
 * resolving the four dependency axes (which is the only way to derive the
 * input hash, and which would entail cache reads / potential generation). The
 * {@link OVERALL_PROMPT_TEMPLATE_VERSION} segment is still required here even
 * though this is an overwrite-latest pointer: without it, a prompt-template
 * change would leave this pointer serving the stale overall result until
 * something else overwrites it.
 *
 * `runOverallAnalysis` writes the normalized result under **both** keys:
 * the canonical hashed key (for the exact-input cache the normal path looks up)
 * and this peek key (an overwrite-latest pointer to the most recently generated
 * overall analysis for the symbol/timeframe/model). `peekOverallAnalysisCache`
 * reads this key to surface a cached overall analysis in SSR HTML at zero LLM
 * cost — accepting "latest cached" semantics because a content-free read cannot
 * reproduce the input hash.
 *
 * @internal
 * @param symbol - U.S. equity ticker (canonical uppercase).
 * @param timeframe - Bar resolution used for the technical axis.
 * @param modelId - LLM model identifier.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix so a
 *   reasoning-ON overall analysis never overwrites the reasoning-OFF "latest"
 *   pointer (or vice versa); `false`/`undefined` produce the exact same key
 *   as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @param marketContextFingerprint - Digest of the rendered overall market-context block
 *   (`prepareAnalysisMarketContext`). The LAST segment, `:mctx=<digest>`; `undefined` (no context,
 *   or nothing to print) adds nothing, so those keys are the ones written before the option existed.
 *   It keeps a context-free reader from being served a context-bearing generation (and the
 *   reverse), the same reason the technical pointer carries it.
 * @param skipFundamental - Whether the run skipped the fundamental axis by option (never for
 *   crypto, which skips it anyway). `true` adds `:fundamental=skip` before `:mctx=`;
 *   `false`/`undefined` add nothing.
 * @returns The content-free peek cache key.
 */
export function buildOverallPeekCacheKey(
    symbol: string,
    timeframe: Timeframe,
    modelId: string,
    reasoning?: boolean,
    locale?: AnalysisLocale,
    marketContextFingerprint?: string,
    skipFundamental?: boolean
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:overall:peek:${symbol}:${timeframe}:${modelId}:${OVERALL_PROMPT_TEMPLATE_VERSION}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}${skipFundamentalKeySuffix(skipFundamental)}${marketContextKeySuffix(marketContextFingerprint)}`;
}

/**
 * Prompt-template version for the options analysis cache keys.
 *
 * Parallel to {@link FUNDAMENTAL_PROMPT_TEMPLATE_VERSION} /
 * {@link FINANCIALS_PROMPT_TEMPLATE_VERSION} but scoped to the options
 * analysis type, so a change to `buildOptionsAnalysisPrompt`'s rendered output
 * can be invalidated independently of the other analysis types.
 *
 * Bump this string whenever `buildOptionsAnalysisPrompt`'s output changes in a
 * way that would make previously cached results stale.
 *
 * @remarks
 * **`p1` introduces this axis**, together with the numeric-rendering audit
 * that changed `buildOptionsAnalysisPrompt`'s rendered bytes: the current
 * price renders with cents instead of a whole number, and the metric JSON
 * values render at 4-decimal precision. The key previously carried no
 * template-version segment, so pre-change entries (1-day TTL) kept being
 * served after the prompt changed; `p1` gives this builder the same
 * invalidation lever its siblings already have.
 *
 * **`p2`** — precomputed prompt data:
 * `summarizeChainForLlm` gained `daysToExpiration`, `maxPainDistancePct`,
 * `impliedMoveRange`, per-strike `distancePct`/`side`, and per-quote
 * `callSpreadPct`/`putSpreadPct`, and the Interpretation Guide gained one
 * line per field — the rendered Key Metrics JSON and guide text both
 * changed, so pre-`p2` cache entries would serve stale metrics.
 *
 * @remarks
 * **`p3`** — precomputed prompt data, wave 2.
 * `summarizeChainForLlm`'s `distancePct` / `maxPainDistancePct` /
 * `callSpreadPct` / `putSpreadPct` now round to exactly 2 decimal places at
 * the source (previously unrounded floating-point ratios) — the rendered
 * Key Metrics JSON changes for every request.
 *
 * **`p4`** — Interpretation Guide wording fixes (max pain definition,
 * put/call ratio direction, counts-vs-prices, USD cent rule).
 *
 * **`p5`** — currency wording (see {@link PROMPT_TEMPLATE_VERSION} `p32`).
 * Non-Korean system prompts and the output language reminder gain the
 * currency-writing rule (`$214.13`, never "214.13 dollars"); Korean bytes are
 * unchanged, but the version bumps every key so non-Korean entries regenerate.
 *
 * **`p6`** — Korean prose style (see {@link PROMPT_TEMPLATE_VERSION} `p37`): 해요체,
 * no middle dot or em dash in a sentence. Bytes change for every request.
 *
 * @internal
 */
export const OPTIONS_PROMPT_TEMPLATE_VERSION = 'p6' as const;

/**
 * @internal Build the Redis key for a cached options analysis result.
 *
 * Format: `{version}:analysis:options:<symbol>:<expirationDate>:<modelId>:<promptVersion>:<snapshotInputHash>`.
 *
 * The schema-version prefix ({@link CACHE_KEY_SCHEMA_VERSION}) ensures future
 * shape changes invalidate the cache automatically, matching the sibling
 * analysis cache-key builders above; the {@link OPTIONS_PROMPT_TEMPLATE_VERSION}
 * segment invalidates the cache when the options prompt template changes.
 *
 * @param symbol - Underlying ticker (uppercase).
 * @param expirationDate - {@link OptionsExpirationFilter} — `'YYYY-MM-DD'` or the
 *   `'all'` sentinel for aggregate analysis across every available expiration.
 * @param modelId - LLM model identifier scoping the cache.
 * @param snapshotInputHash - Hash of the snapshot inputs — a fresher snapshot
 *   produces a different hash and therefore a new cache entry.
 * @param reasoning - Per-request deep-thinking toggle. `true` appends a distinct `:reason=on` suffix; `false`/
 *   `undefined` produce the exact same key as omitting the parameter.
 * @param locale - AI output language. Omit (or pass the default `ko`) to get
 *   the exact key this builder produced before the parameter existed, so the
 *   Korean cache stays valid; other locales append `:lang=<locale>`.
 * @returns The cache key.
 */
export function buildOptionsCacheKey(
    symbol: string,
    expirationDate: OptionsExpirationFilter,
    modelId: string,
    snapshotInputHash: string,
    reasoning?: boolean,
    locale?: AnalysisLocale
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:analysis:options:${symbol}:${expirationDate}:${modelId}:${OPTIONS_PROMPT_TEMPLATE_VERSION}:${snapshotInputHash}${reasoningKeySuffix(reasoning)}${localeKeySuffix(locale)}`;
}

/**
 * @internal How long a cross-instance generation lock lives (seconds).
 *
 * Covers the slowest generation the pipeline allows: a technical analysis can
 * take ~250s before `withRetry`'s wall-clock budget gives up. The winner
 * deletes the lock as soon as it publishes, so this only bounds how long a
 * crashed winner can make peers wait.
 */
export const GENERATION_LOCK_TTL_SECONDS = 5 * SECONDS_PER_MINUTE;

/**
 * @internal How long a winner's raw LLM output stays readable by waiting peers
 * (seconds). Peers poll every few seconds, so this only has to outlive the
 * last poll after the winner finishes; the real result lives in the main
 * cache entry, which every peer writes itself after post-processing.
 */
export const GENERATION_RESULT_TTL_SECONDS = 2 * SECONDS_PER_MINUTE;

/**
 * @internal Build the Redis key a generation for `cacheKey` is locked under.
 *
 * Derived from the result's own cache key, so two requests contend exactly
 * when they would otherwise write the same entry.
 */
export function buildGenerationLockKey(cacheKey: string): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:lock:generation:${cacheKey}`;
}

/**
 * @internal Build the Redis key under which the lock winner publishes its raw
 * LLM output for peers that waited instead of generating.
 *
 * Scoped to the winner's lock `token`, so a waiter only ever reads the output
 * of the generation whose lock it saw — a previous winner's result for the
 * same `cacheKey` (still inside its TTL) lives under a different key and can
 * never be mistaken for the current one.
 */
export function buildGenerationResultKey(
    cacheKey: string,
    token: string
): string {
    return `${CACHE_KEY_SCHEMA_VERSION}:generation:raw:${cacheKey}:${token}`;
}

/**
 * @internal Largest raw LLM output (in UTF-16 code units, ~bytes for JSON)
 * the lock winner publishes for peers. Anything bigger is not worth a Redis
 * round trip per poll; peers then generate themselves once the lock is gone.
 */
export const GENERATION_RESULT_MAX_LENGTH = 512 * 1024;
