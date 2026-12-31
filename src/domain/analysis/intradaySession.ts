import { hasUsablePrices } from '@/domain/analysis/analysisUtils';
import type { MarketReferenceClock } from '@/domain/analysis/marketReference';
import { TIMEFRAME_MINUTES } from '@/domain/constants/market';
import { MS_PER_SECOND } from '@/domain/constants/time';
import {
    localSessionParts,
    previousRegularSessionBoundaryMs,
    sessionOpenMinute,
} from '@/domain/session';
import type { Bar, MarketSessionSpec, Timeframe } from '@/domain/types';

type ScheduledSpec = Extract<MarketSessionSpec, { kind: 'scheduled' }>;

/** @internal The timeframes that carry the session block. A 4Hour chart has two bars a session, too few for any of its lines. */
export const SESSION_BLOCK_TIMEFRAMES: readonly Timeframe[] = [
    '5Min',
    '15Min',
    '30Min',
    '1Hour',
];

/** The opening range is the first 30 minutes, or the first bar when a bar is longer. */
const OPENING_RANGE_MINUTES = 30;

/** @internal Earlier sessions the same-point cumulative volume needs before it is printed. */
export const VOLUME_PACE_MIN_SESSIONS = 3;

/** A bar with its place in its own session. */
interface PlacedBar {
    readonly bar: Bar;
    /** `YYYY-MM-DD` in the exchange's zone. */
    readonly date: string;
    /** Minutes from that day's open to the bar's start. Equal to `sessionMinutes` for a closing bar, one stamped at the close. */
    readonly offset: number;
    /** Minutes the session of that day lasts (a half day is shorter). */
    readonly sessionMinutes: number;
}

interface LoadedSession {
    readonly date: string;
    readonly sessionMinutes: number;
    readonly bars: readonly PlacedBar[];
    /**
     * The first loaded bar of every bar interval counted from the open (0 = the opening bar). A
     * live point a feed stamps inside an interval that already has its bar adds none.
     */
    readonly slots: ReadonlyMap<number, PlacedBar>;
    /** The bar stamped at the close (a closing auction), if one is loaded. */
    readonly closingBar: PlacedBar | undefined;
}

/** @internal A price and the bar (Unix seconds) it came from. */
export interface TimedPrice {
    readonly price: number;
    readonly barTime: number;
}

/** @internal High and low of the opening window. */
export interface OpeningRange {
    readonly minutes: number;
    readonly high: number;
    readonly low: number;
    /**
     * `forming` while the clock is inside the window; after it, `complete` when every bar of the
     * window is loaded and `gaps` when one is not.
     */
    readonly status: 'forming' | 'complete' | 'gaps';
}

/** @internal Cumulative volume of the current session against earlier ones at the same point. */
export interface SessionVolumePace {
    readonly ratio: number;
    /** Earlier loaded sessions in the average. */
    readonly sessions: number;
    /** The last finished bar both sides are counted through (Unix seconds). */
    readonly throughBarTime: number;
}

/** @internal What the loaded intraday bars say about the newest session. */
export interface IntradaySessionReading {
    /** `YYYY-MM-DD` of the newest loaded session, in the exchange's zone. */
    readonly date: string;
    readonly timeZone: string;
    /** Whether that session's close has passed at the clock's instant. */
    readonly closed: boolean;
    /** The first loaded bar's open: the session's open only when `openingBarLoaded`. */
    readonly open: TimedPrice;
    readonly openingBarLoaded: boolean;
    readonly high: TimedPrice;
    readonly low: TimedPrice;
    /** Bar intervals with a loaded bar; a closing bar and a live point inside an interval add none. */
    readonly barsLoaded: number;
    /** Bars the whole session has; `null` when the spec has no exchange calendar to prove its length (DOM-12). */
    readonly barsTotal: number | null;
    readonly lastBarInProgress: boolean;
    /** The session before it in the loaded bars; `null` when there is none. */
    readonly prior: {
        readonly date: string;
        readonly high: number;
        readonly low: number;
        readonly close: number;
        /** `false` when the calendar schedules a session between the two that has no loaded bar. */
        readonly adjacent: boolean;
    } | null;
    /** `null` when the opening bar is not loaded. */
    readonly openingRange: OpeningRange | null;
    /** `null` with a hole in the current session's bars, too few comparable sessions or unusable volume. */
    readonly volumePace: SessionVolumePace | null;
}

const isoDate = (at: Date, timeZone: string): string => {
    const { year, month, day } = localSessionParts(at, timeZone);
    return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
};

/** The bar's place in its regular session, `null` for a bar outside one (extended hours, a holiday). A bar stamped at the minute of the close belongs to it. */
function placeBar(bar: Bar, spec: ScheduledSpec): PlacedBar | null {
    const at = new Date(bar.time * MS_PER_SECOND);
    const { weekdayIndex, minutesOfDay } = localSessionParts(at, spec.timeZone);
    const open = sessionOpenMinute(spec, at);
    const close = spec.closeMinuteFor?.(at) ?? spec.closeMinute;
    if (
        spec.weekendDays.includes(weekdayIndex) ||
        minutesOfDay < open ||
        minutesOfDay > close
    ) {
        return null;
    }
    return {
        bar,
        date: isoDate(at, spec.timeZone),
        offset: minutesOfDay - open,
        sessionMinutes: close - open,
    };
}

function toSession(
    date: string,
    bars: readonly PlacedBar[],
    barMinutes: number
): LoadedSession {
    const { sessionMinutes } = bars[0];
    const regular = bars.filter(b => b.offset < sessionMinutes);
    return {
        date,
        sessionMinutes,
        bars,
        // Reversed so the first bar of an interval is the one the map keeps.
        slots: new Map(
            regular
                .map(b => [Math.floor(b.offset / barMinutes), b] as const)
                .reverse()
        ),
        closingBar: bars.find(b => b.offset >= sessionMinutes),
    };
}

/** The loaded regular sessions, oldest first. */
function loadedSessions(
    bars: readonly Bar[],
    spec: ScheduledSpec,
    barMinutes: number
): LoadedSession[] {
    const byDate = bars.reduce((map, bar) => {
        const placed = hasUsablePrices(bar) ? placeBar(bar, spec) : null;
        if (placed === null) return map;
        const day = map.get(placed.date);
        if (day === undefined) map.set(placed.date, [placed]);
        else day.push(placed);
        return map;
    }, new Map<string, PlacedBar[]>());
    return [...byDate].map(([date, placed]) =>
        toSession(date, placed, barMinutes)
    );
}

/** The highest high or lowest low of a session; the earliest bar that printed it. */
function extremeOf(
    bars: readonly PlacedBar[],
    field: 'high' | 'low'
): TimedPrice {
    const { bar } = bars.reduce((best, next) =>
        (
            field === 'high'
                ? next.bar.high > best.bar.high
                : next.bar.low < best.bar.low
        )
            ? next
            : best
    );
    return { price: bar[field], barTime: bar.time };
}

/** Minutes from the open to the end of a bar interval; the close cuts the last one short. */
const slotEnd = (
    slot: number,
    session: LoadedSession,
    barMinutes: number
): number => Math.min((slot + 1) * barMinutes, session.sessionMinutes);

/** Whether the first `count` bar intervals of a session all have a loaded bar. */
const hasFirstBars = (session: LoadedSession, count: number): boolean =>
    Array.from({ length: count }, (_, i) => i).every(i => session.slots.has(i));

/**
 * High and low of the opening window. Whether it is still forming comes from the clock
 * (`elapsed`, minutes since the open), never from which bars happen to be loaded.
 */
function openingRangeOf(
    session: LoadedSession,
    elapsed: number,
    barMinutes: number
): OpeningRange | null {
    if (!session.slots.has(0)) return null;
    const minutes = Math.max(OPENING_RANGE_MINUTES, barMinutes);
    const window = session.bars.filter(b => b.offset < minutes);
    return {
        minutes,
        high: extremeOf(window, 'high').price,
        low: extremeOf(window, 'low').price,
        status:
            elapsed < minutes
                ? 'forming'
                : hasFirstBars(session, Math.ceil(minutes / barMinutes))
                  ? 'complete'
                  : 'gaps',
    };
}

/** The volume of the first `count` bar intervals (and of the closing bar when asked), `null` when a bar is missing or a volume is not usable. */
function volumeOf(
    session: LoadedSession,
    count: number,
    withClosingBar: boolean
): number | null {
    if (!hasFirstBars(session, count)) return null;
    if (withClosingBar && session.closingBar === undefined) return null;
    const total = [
        ...Array.from({ length: count }, (_, i) => session.slots.get(i)),
        ...(withClosingBar ? [session.closingBar] : []),
    ].reduce((sum, b) => sum + (b?.bar.volume ?? 0), 0);
    return Number.isFinite(total) ? total : null;
}

/**
 * The current session's volume through its last finished bar against the mean of the earlier
 * loaded sessions over the same minutes from their own open. The covered minutes are the bar's
 * end, cut at the close. An earlier session counts only when
 *
 * - one of its own bars ends at exactly that minute (a half day that closed before it does not,
 *   nor does a session whose bar would run past it),
 * - every one of its bars from the open through that minute is loaded, and
 * - when the current session includes a closing bar, it ends at that minute too and has one.
 *
 * A hole in the current session's own bars gives `null`.
 */
function volumePaceOf(
    earlier: readonly LoadedSession[],
    current: LoadedSession,
    elapsed: number,
    barMinutes: number
): SessionVolumePace | null {
    const lastFinished = [...current.slots.keys()].reduce(
        (latest, slot) =>
            slotEnd(slot, current, barMinutes) <= elapsed
                ? Math.max(latest, slot)
                : latest,
        -1
    );
    const through = current.slots.get(lastFinished);
    if (through === undefined) return null;
    const count = lastFinished + 1;
    const covered = slotEnd(lastFinished, current, barMinutes);
    const withClosingBar =
        current.closingBar !== undefined && covered === current.sessionMinutes;
    const own = volumeOf(current, count, withClosingBar);
    if (own === null) return null;
    const volumes = earlier
        .filter(
            session =>
                slotEnd(lastFinished, session, barMinutes) === covered &&
                (!withClosingBar || session.sessionMinutes === covered)
        )
        .flatMap(session => volumeOf(session, count, withClosingBar) ?? []);
    if (volumes.length < VOLUME_PACE_MIN_SESSIONS) return null;
    const average = volumes.reduce((sum, v) => sum + v, 0) / volumes.length;
    if (!(average > 0)) return null;
    return {
        ratio: own / average,
        sessions: volumes.length,
        throughBarTime: through.bar.time,
    };
}

/** Whether no scheduled session lies between two loaded ones. Without an exchange calendar a holiday cannot be told from a gap, so nothing is claimed missing. */
function isAdjacentSession(
    prior: LoadedSession,
    current: LoadedSession,
    spec: ScheduledSpec
): boolean {
    if (spec.closeMinuteFor === undefined) return true;
    const previousCloseMs = previousRegularSessionBoundaryMs(
        spec,
        new Date(current.bars[0].bar.time * MS_PER_SECOND),
        'close'
    );
    return (
        previousCloseMs === null ||
        isoDate(new Date(previousCloseMs), spec.timeZone) === prior.date
    );
}

/**
 * @internal
 *
 * The newest regular session of an intraday chart, read from the loaded bars alone: its open,
 * high and low so far, the session before it, the opening range and the volume traded so far
 * against earlier sessions at the same point. `null` for a timeframe without the block, a 24/7
 * market, and bars that hold no regular session.
 *
 * The caller passes regular-session bars. A bar outside the day's scheduled hours is ignored,
 * so a stray one cannot move the open or the high; one stamped at the close is the session's
 * closing bar and counts in its high, low, close and full-session volume. Every session boundary comes from the spec
 * (half days, late opens and the daylight-saving change included).
 *
 * @param bars - The chart's bars, oldest first.
 * @param clock - The listing's session schedule and the analysis instant.
 */
export function computeIntradaySession(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock
): IntradaySessionReading | null {
    const { session: spec, now } = clock;
    if (
        spec.kind === 'always-open' ||
        !SESSION_BLOCK_TIMEFRAMES.includes(timeframe)
    ) {
        return null;
    }
    const barMinutes = TIMEFRAME_MINUTES[timeframe];
    const sessions = loadedSessions(bars, spec, barMinutes);
    const current = sessions.at(-1);
    if (current === undefined) return null;
    const earlier = sessions.slice(0, -1);
    const prior = earlier.at(-1);
    const first = current.bars[0];
    // Minutes of the session that have passed at the clock's instant.
    const elapsed =
        isoDate(now, spec.timeZone) > current.date
            ? current.sessionMinutes
            : Math.min(
                  current.sessionMinutes,
                  localSessionParts(now, spec.timeZone).minutesOfDay -
                      sessionOpenMinute(spec, now)
              );
    const slots = [...current.slots.keys()];
    return {
        date: current.date,
        timeZone: spec.timeZone,
        closed: elapsed >= current.sessionMinutes,
        open: { price: first.bar.open, barTime: first.bar.time },
        openingBarLoaded: current.slots.has(0),
        high: extremeOf(current.bars, 'high'),
        low: extremeOf(current.bars, 'low'),
        barsLoaded: slots.length,
        barsTotal:
            spec.closeMinuteFor === undefined
                ? null
                : Math.ceil(current.sessionMinutes / barMinutes),
        lastBarInProgress: slots.some(
            slot => slotEnd(slot, current, barMinutes) > elapsed
        ),
        prior:
            prior === undefined
                ? null
                : {
                      date: prior.date,
                      high: extremeOf(prior.bars, 'high').price,
                      low: extremeOf(prior.bars, 'low').price,
                      close: prior.bars[prior.bars.length - 1].bar.close,
                      adjacent: isAdjacentSession(prior, current, spec),
                  },
        openingRange: openingRangeOf(current, elapsed, barMinutes),
        volumePace: volumePaceOf(earlier, current, elapsed, barMinutes),
    };
}
