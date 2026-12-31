import { barEndMs } from '@/domain/analysis/barEnd';
import { toInlineText } from '@/domain/analysis/inlineText';
import { barTimeMs, findAnchorBarIndex } from '@/domain/analysis/priorAnalysis';
import { isDailyOrLonger } from '@/domain/constants/market';
import { MS_PER_DAY } from '@/domain/constants/time';
import { latestTradingDayStartUtcMs } from '@/domain/session';
import type {
    Bar,
    MarketEvent,
    MarketSessionSpec,
    NewsImpact,
    Timeframe,
} from '@/domain/types';

/**
 * @internal
 * Maximum events rendered into one prompt.
 *
 * Earnings season clusters events on a single day; without a cap the section
 * could outgrow the bar data it is meant to annotate. Five covers a busy
 * session while staying a rounding error against a 12k–25k token prompt.
 */
export const MARKET_EVENT_LIMIT = 5;

/** @internal Maximum events rendered under `### After the last bar`. */
export const AFTER_LAST_BAR_EVENT_LIMIT = 3;

/** @internal Bars, the last one included, on which an event counts as recent for the summary. */
export const RECENT_EVENT_BARS = 3;

/**
 * @internal
 * Cap applied at the cache-key stage, before bars exist.
 *
 * Stage 1 cannot use the bar window, so without a cap a consumer handing over
 * years of qualifying events would grow the fingerprint input without bound —
 * and every add or removal among those ancient events would invalidate the
 * cache even though {@link selectMarketEvents} would never render them.
 *
 * Deliberately wider than {@link MARKET_EVENT_LIMIT}, and cut with the same
 * {@link compareMarketEventPriority} ordering: stage 1 must stay a superset of
 * what stage 2 can pick — in priority, not merely in count. Cutting by recency
 * here would let a lone `high` event fall off the end behind twenty fresher
 * `medium` ones, and stage 2 could never recover it.
 * `narrowPriorAnalysesForCacheKey` caps its own stage 1 the same way, with
 * `PRIOR_ANALYSIS_WINDOW_BARS`.
 */
export const MARKET_EVENT_CACHE_KEY_CAP = 20;

/**
 * @internal
 * Impact levels worth telling the model about, ranked most significant first.
 *
 * `low` and `negligible` are dropped: they are the large majority of
 * articles, so keeping them would bury the handful of events that actually
 * moved price. Articles with no impact rating (not yet analysed) never
 * reach here — an unrated article presented as an event would invent a fact.
 *
 * Exported because the cache-key stage filters on the same set before bars are
 * available; the two must not drift (see `narrowMarketEventsForCacheKey`).
 */
export const RANKED_IMPACTS: readonly NewsImpact[] = ['high', 'medium'];

/**
 * Rank within {@link RANKED_IMPACTS}, most significant first.
 *
 * Only ever called on entries that already passed the `RANKED_IMPACTS` filter
 * below, so `indexOf` cannot return `-1` here. Handling that case would add a
 * branch no test could reach (CONVENTIONS.md#TE-5).
 */
function impactRank(impact: NewsImpact): number {
    return RANKED_IMPACTS.indexOf(impact);
}

/**
 * @internal
 * Ordering used whenever events must be cut to a cap: impact first, then
 * newest.
 *
 * **Both narrowing stages must sort by this.** Stage 1 (`narrowMarketEventsForCacheKey`)
 * caps by count before bars exist, and stage 2 ({@link selectMarketEvents})
 * caps again after the bar-window cut — but stage 2 can only choose from what
 * stage 1 handed it. If stage 1 cut by recency alone, the single `high` event
 * in a busy window could be dropped for being older than twenty `medium` ones,
 * and stage 2 would never see it. That is the exact outcome this feature
 * exists to prevent: the section is meant to say what moved price, not what
 * happened most recently.
 */
export function compareMarketEventPriority(
    a: MarketEvent,
    b: MarketEvent
): number {
    const byImpact = impactRank(a.impact) - impactRank(b.impact);
    if (byImpact !== 0) return byImpact;
    return b.publishedAt.getTime() - a.publishedAt.getTime();
}

/** Most code points of a headline printed. */
const HEADLINE_MAX_CODE_POINTS = 140;

/** @internal An event's headline as it is printed, `''` when it has none or nothing visible in it. */
export function marketEventHeadline(event: MarketEvent): string {
    return toInlineText(event.headline ?? '', HEADLINE_MAX_CODE_POINTS);
}

/** Whether two entries share what the cache-key fingerprint covers (`narrowMarketEventsForCacheKey`). */
function hasSameFingerprint(a: MarketEvent, b: MarketEvent): boolean {
    return (
        a.publishedAt.getTime() === b.publishedAt.getTime() &&
        a.category === b.category &&
        a.sentiment === b.sentiment &&
        a.impact === b.impact
    );
}

/** `known` with `entry` added, unless it is already there (see {@link mergeMarketEvents}). */
function withEvent(
    known: readonly MarketEvent[],
    entry: MarketEvent
): readonly MarketEvent[] {
    const headline = marketEventHeadline(entry);
    const twins = known.filter(other => hasSameFingerprint(other, entry));
    const isKnown =
        headline === ''
            ? twins.length > 0
            : twins.some(twin => marketEventHeadline(twin) === headline);
    if (isKnown) return known;
    const untitled = twins.find(twin => marketEventHeadline(twin) === '');
    return untitled === undefined
        ? [...known, entry]
        : known.map(other => (other === untitled ? entry : other));
}

/**
 * @internal
 *
 * The events one prompt reads: the cache-key candidates, then the fresh events that are not
 * already among them. Entries with the same publish time and classification are one event unless
 * both carry a headline and the two differ; when only one copy has a headline, it is kept. The
 * candidates pass through untouched, so a run without fresh events reads exactly the candidates.
 *
 * @param candidates - Stage-1 candidates, the events the cache key carries.
 * @param fresh - Events the consumer read after its cache-key cut (never in the key).
 */
export function mergeMarketEvents(
    candidates: readonly MarketEvent[],
    fresh: readonly MarketEvent[]
): readonly MarketEvent[] {
    return fresh.reduce(withEvent, candidates);
}

/** @internal The chart an event is placed on. */
export interface EventChart {
    /** OHLCV history for the symbol + timeframe, oldest-first. */
    readonly bars: readonly Bar[];
    readonly timeframe: Timeframe;
    /** Session schedule of the listing; without one no close is known (see {@link eventBarIndex}). */
    readonly session?: MarketSessionSpec;
    /** The bars include extended hours, so an intraday bar does not end at the regular close. */
    readonly includesExtendedHours?: boolean;
}

/**
 * Index of the bar an event belongs to; `bars.length` when it came after the last bar's period.
 *
 * With a session it is the first bar whose period ends after the event ({@link barEndMs}): news
 * between two bars (overnight, a weekend) belongs to the next one, where its reaction shows.
 * Without a session the bars prove no close, so such news stays on the bar before it.
 *
 * The caller has dropped events before the first bar, so an anchor always exists.
 */
function eventBarIndex(
    event: MarketEvent,
    { bars, timeframe, session, includesExtendedHours }: EventChart
): number {
    const at = event.publishedAt.getTime();
    const started = findAnchorBarIndex(bars, at)!;
    const ended =
        at >=
        barEndMs(bars[started], timeframe, session, { includesExtendedHours });
    if (!ended) return started;
    return session === undefined && started < bars.length - 1
        ? started
        : started + 1;
}

/** @internal An event on the bars, with the index of its bar. */
export interface AnchoredMarketEvent {
    readonly event: MarketEvent;
    readonly barIndex: number;
}

/** @internal The events one prompt prints, both lists newest-first. */
export interface SelectedMarketEvents {
    /** At most {@link MARKET_EVENT_LIMIT}. */
    readonly onBars: readonly AnchoredMarketEvent[];
    /** Published after the last bar's period; at most {@link AFTER_LAST_BAR_EVENT_LIMIT}. */
    readonly afterLastBar: readonly MarketEvent[];
}

/** The first `limit` events by {@link compareMarketEventPriority}, newest-first. */
function topByPriority(
    events: readonly MarketEvent[],
    limit: number
): MarketEvent[] {
    return events
        .toSorted(compareMarketEventPriority)
        .slice(0, limit)
        .toSorted((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
}

/**
 * @internal
 *
 * Narrows events to the ones worth rendering on this chart, and says which bar each belongs to.
 *
 * The window is the bars themselves — first bar's time through the end of the
 * last bar's period — rather than a wall-clock duration. That is deliberate:
 * the section annotates the bars the model is already looking at, so the two
 * must share one axis. What came after the last bar's period (news after the
 * close, on a weekend or before the open, when the reacting bar does not exist
 * yet) is selected apart, with its own cap.
 *
 * Sorting is impact-first, then newest-first. When a cap bites, a `high`
 * event outranks a fresher `medium` one — the section exists to say what moved
 * price, not what happened most recently. Each list is then re-sorted to
 * newest-first so it reads chronologically.
 *
 * @param events - Candidate events, any order, none dated after the analysis instant.
 * @param chart - The bars and when they end.
 */
export function selectMarketEvents(
    events: readonly MarketEvent[],
    chart: EventChart
): SelectedMarketEvents {
    const { bars } = chart;
    if (bars.length === 0) return { onBars: [], afterLastBar: [] };

    const fromMs = barTimeMs(bars[0]);
    const barIndexOf = new Map(
        events
            .filter(
                entry =>
                    RANKED_IMPACTS.includes(entry.impact) &&
                    entry.publishedAt.getTime() >= fromMs
            )
            .map(entry => [entry, eventBarIndex(entry, chart)] as const)
    );
    // Every lookup below is for an event of `placed`, which holds only keys of `barIndexOf`: the
    // index is always there. An event the filter above left out is never looked up.
    const placed = events.filter(entry => barIndexOf.has(entry));
    const isOnBar = (entry: MarketEvent): boolean =>
        barIndexOf.get(entry)! < bars.length;
    return {
        onBars: topByPriority(placed.filter(isOnBar), MARKET_EVENT_LIMIT).map(
            event => ({ event, barIndex: barIndexOf.get(event)! })
        ),
        afterLastBar: topByPriority(
            placed.filter(entry => !isOnBar(entry)),
            AFTER_LAST_BAR_EVENT_LIMIT
        ),
    };
}

/**
 * @internal
 *
 * Whether a selection prints a `high` impact event on one of the last {@link RECENT_EVENT_BARS}
 * bars or after the last one: the case `### Events & Schedule` asks the summary to name.
 *
 * @param barCount - Bars on the chart the selection was made for.
 */
export function printsRecentHighImpactEvent(
    { onBars, afterLastBar }: SelectedMarketEvents,
    barCount: number
): boolean {
    return (
        afterLastBar.some(event => event.impact === 'high') ||
        onBars.some(
            ({ event, barIndex }) =>
                event.impact === 'high' &&
                barIndex >= barCount - RECENT_EVENT_BARS
        )
    );
}

/**
 * @internal
 * Exclusive upper bound on the `publishedAt` of the events the cache key
 * carries, derived without bars so the cache-key stage can apply it.
 *
 * It is the last instant a candidate can belong to a daily bar that exists at
 * `now`: a daily bar's period ends no later than one day past its stamp, and
 * `computeRiskLevel`, which reads the stage-1 candidates alone, looks at
 * `newsDrivenWashoutEvent` up to that same instant (exclusive). The prompt
 * looks further: it also prints events after the last bar and its sell-off
 * check reads all of them up to `now`, but it gets the later ones from
 * `freshMarketEvents`. A daily bar is
 * stamped at UTC midnight of its exchange date, so the latest bar that can
 * exist is the latest trading day's — and anything published at or after that
 * day's stamp + 1 day belongs to no bar. Events past it (weekend
 * and holiday news while the bars are frozen, or news after the next UTC-day
 * boundary) would otherwise change the cache key and rerun the model for news
 * that no bar shows yet.
 *
 * **Invariant: the horizon never undershoots.** A too-high horizon only keeps a
 * redundant event in the key (an extra miss); a too-low one would take an event
 * that belongs to a bar out of the candidates. So the lookup counts today
 * as a trading day even before the open and ignores nothing but weekends and
 * calendar holidays, which can only lower the answer to the true last bar.
 *
 * **Known limit, deliberately kept: weekday pre-open news still churns the
 * key.** On a trading day before the open the horizon already reaches the end
 * of today, so news published that morning changes the key even though the
 * bars may still end yesterday. Tightening it with the session's `openMinute`
 * would undershoot: the consumer appends a today bar built from realtime quotes,
 * so a pre-open last bar can be today's, and a horizon cut at yesterday would
 * take that bar's events out of the candidates. Only weekend and
 * holiday news (and news past the next-day UTC boundary) is cut.
 *
 * Bounded only for `1Day` and `1Week` on a `scheduled` session. Intraday bars carry
 * no calendar-derivable stamp (a provider may or may not include extended-hours
 * bars), and an `always-open` session's daily bar closes at the next UTC
 * midnight, which every past event already precedes — so both stay unbounded
 * (`null`) rather than guess.
 *
 * **`freshMarketEvents` never pass through here.** They are the events the
 * consumer read after its own key cut; they are rendered and never folded into
 * the key, so an analysis carries them as of its generation, like the price:
 * bars are not in the key either, and a cache hit returns the text as written.
 * Weekend news cut here reaches the prompt through that list.
 *
 * @param timeframe - Bar resolution of the analysis.
 * @param session - Market session of the instrument, or `undefined` when the
 *   caller supplies none (unbounded, so the key matches the pre-horizon one).
 * @param now - The request's reference time.
 * @returns Exclusive upper bound in epoch ms, or `null` for no bound.
 */
export function marketEventHorizonMs(
    timeframe: Timeframe,
    session: MarketSessionSpec | undefined,
    now: Date
): number | null {
    if (!isDailyOrLonger(timeframe)) return null;
    if (session === undefined) return null;
    const lastBarMs = latestTradingDayStartUtcMs(session, now);
    return lastBarMs === null ? null : lastBarMs + MS_PER_DAY;
}
