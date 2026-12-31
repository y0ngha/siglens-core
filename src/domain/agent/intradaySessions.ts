import { computeBarRangeStats } from '@/domain/agent/barStats';
import { round2 } from '@/domain/agent/statsMath';
import {
    MINUTES_PER_DAY,
    MS_PER_DAY,
    MS_PER_MINUTE,
    MS_PER_SECOND,
} from '@/domain/constants/time';
import {
    isTradingDayAt,
    localSessionParts,
    sessionOpenMinute,
    wallClockInstantMs,
} from '@/domain/session';
import type { Bar, MarketSessionSpec } from '@/domain/types';

/**
 * Per-session totals over intraday bars: the sums a model would otherwise add
 * up itself from dozens of bars ("today's volume so far", "the first half hour
 * of each of the last five days").
 *
 * Callers pass regular-session bars, oldest first. A bar belongs to the minute
 * it starts in and is never split. Bars with a non-finite time, price or volume
 * are left out. Prices and volumes are unrounded; bar times are Unix seconds.
 */

/** Bounds of {@link SessionWindowOptions}' `sessions` (integer). */
export const SESSION_WINDOW_SESSIONS = { min: 1, max: 10 } as const;

const ISO_DATE_LENGTH = 10;
const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MINUTES_PER_HOUR = 60;

/** Options of {@link summarizeIntradaySessions}. */
export interface IntradaySessionsOptions {
    /** IANA zone whose calendar date names a session: the exchange's own zone (`UTC` for crypto). */
    timeZone: string;
    /** How many of the newest sessions to return; a positive integer. */
    sessions: number;
    /** The current instant. */
    now: Date;
    /**
     * The instant up to which the bars are known to be complete; defaults to
     * `now` when omitted, and a later value counts as `now`. Pass the data's own
     * time for a delayed or cached feed, whose last bars are otherwise taken as
     * finished before their trades have arrived.
     */
    dataAsOf?: Date;
    /**
     * The exchange's regular session, half days included. Without it (or with
     * an `always-open` one) a session runs until midnight in `timeZone`.
     */
    sessionSpec?: MarketSessionSpec;
}

/** One session of {@link summarizeIntradaySessions}, totalled over the bars passed in. */
export interface IntradaySessionSummary {
    /** Session date, `YYYY-MM-DD` in the requested zone. */
    date: string;
    /** Open of the first bar. */
    open: number;
    /** Highest high of the session's bars. */
    high: number;
    /** Lowest low of the session's bars. */
    low: number;
    /** Close of the last bar; the latest price while `inProgress`. */
    close: number;
    /** Sum of the bars' volume; the total so far while `inProgress`. */
    volume: number;
    /** Start of the first bar (Unix seconds). */
    firstBarAt: number;
    /** Start of the last bar (Unix seconds), not its end. */
    lastBarAt: number;
    /** Number of bars counted. A gap in the data shows here, not in `inProgress`. */
    bars: number;
    /** `true` until the data (`dataAsOf`, else `now`) reaches the session's close. */
    inProgress: boolean;
}

/** Options of {@link computeSessionWindowStats}. */
export interface SessionWindowOptions {
    /** IANA zone `from` and `to` are read in. */
    timeZone: string;
    /** Window start, `HH:mm` wall clock, inclusive. */
    from: string;
    /**
     * Window end, `HH:mm` wall clock, exclusive. Earlier than `from` means the
     * window ends on the next day.
     */
    to: string;
    /** How many of the newest windows to return; an integer within {@link SESSION_WINDOW_SESSIONS}. */
    sessions: number;
    /** The current instant; windows that start after it are not returned. */
    now: Date;
    /**
     * The instant up to which the bars are known to be complete; defaults to
     * `now` when omitted, and a later value counts as `now`. Pass the data's own
     * time for a delayed or cached feed, whose last bars are otherwise taken as
     * finished before their trades have arrived.
     */
    dataAsOf?: Date;
    /**
     * The exchange's regular session, half days included. It decides which
     * dates have a window at all, where the close cuts one short, and
     * `marketMinutes`. Without it only windows with bars are returned.
     */
    sessionSpec?: MarketSessionSpec;
}

/** The window on one date. Values that need a bar are `null` when `bars` is 0. */
export interface SessionWindowDay {
    /** Calendar date in the requested zone on which the window starts, `YYYY-MM-DD`. */
    date: string;
    /**
     * The exchange's own date of the first regular session the window overlaps,
     * `YYYY-MM-DD` (of the window's start when it overlaps none). It can differ
     * from `date` when `timeZone` is not the exchange's, and also when it is, for
     * a window that crosses midnight: one from Monday 23:30 to 10:00 overlaps
     * Tuesday's session. Equal to `date` without a `sessionSpec` or with an
     * `always-open` one.
     */
    sessionDate: string;
    /**
     * Minutes of regular session inside the window, whether or not they have
     * passed. Without a `sessionSpec`, or with an `always-open` one, the length
     * of the window, which a clock change inside it makes longer or shorter.
     */
    marketMinutes: number;
    /**
     * Minutes from the open of the session named by `sessionDate` to the first
     * of its minutes inside the window: 0 for a window that holds the open. A
     * fixed window in another zone moves by an hour here when either side
     * changes its clocks. `null` when the window overlaps no regular session,
     * without a `sessionSpec`, and for an `always-open` one.
     */
    sessionOffsetMinutes: number | null;
    /** Bars that start inside the window. */
    bars: number;
    /** Sum of the bars' volume; the total so far while not `complete`. */
    volume: number | null;
    /** Open of the window's first bar. */
    open: number | null;
    /** Highest high of the window's bars. */
    high: number | null;
    /** Start of the bar that set the high (Unix seconds); the later bar on a tie. */
    highAt: number | null;
    /** Lowest low of the window's bars. */
    low: number | null;
    /** Start of the bar that set the low (Unix seconds); the later bar on a tie. */
    lowAt: number | null;
    /** Close of the window's last bar. */
    close: number | null;
    /** Start of the window's first bar (Unix seconds). */
    firstBarAt: number | null;
    /** Start of the window's last bar (Unix seconds), not its end. */
    lastBarAt: number | null;
    /**
     * `true` when the data (`dataAsOf`, else `now`) reaches the window's end:
     * `to`, or the close of the last regular session in the window when that
     * comes first. It says nothing about missing bars, so a finished window can
     * hold fewer bars than usual, or none: `bars` is the count. When `to` falls
     * inside a bar, that bar is counted whole and may still be filling.
     */
    complete: boolean;
}

/**
 * The newest window's volume as a multiple of earlier ones (1.5 = 50% more),
 * rounded to two decimals. Only like is compared with like. The newest window
 * must be `complete` and have bars. An earlier one, over by then too, counts
 * when it has bars and the same `marketMinutes` and `sessionOffsetMinutes`, and
 * when both run to their session's close or neither does (the last half hour of
 * a half day is not an ordinary midday, in either direction). A ratio is also
 * `null` when its base volume is 0.
 */
export interface SessionWindowComparison {
    /** Against the mean of the earlier returned windows that qualify. */
    volumeVsAverage: number | null;
    /** Against the nearest earlier window that qualifies. */
    volumeVsPrevious: number | null;
    /** Number of earlier windows that qualify, the number averaged; 0 when the newest is not `complete` or has no bars. */
    sessionsCompared: number;
    /** `date` of the window behind `volumeVsPrevious`, or `null` when none qualifies. */
    previousDate: string | null;
}

/** Result of {@link computeSessionWindowStats}. */
export interface SessionWindowStats {
    /** Oldest first; the newest window is last. */
    sessions: SessionWindowDay[];
    /** The last entry of `sessions` against the earlier ones. */
    comparison: SessionWindowComparison;
    /**
     * The exchange's date of the newest bar passed in, `YYYY-MM-DD`. Compare it
     * with the exchange date of the last window's `lastBarAt`: when the last
     * window holds no bar of this date, the window did not apply to the latest
     * session (a fixed window in another zone can fall outside trading hours
     * after a clock change), so the last window is not the latest trading. Do
     * not compare it with `sessionDate`, which names only the first session a
     * window overlaps. `null` without bars, without a `sessionSpec`, and for an
     * `always-open` one.
     */
    latestSessionDate: string | null;
}

type ScheduledSpec = Extract<MarketSessionSpec, { kind: 'scheduled' }>;

/** One regular session of the exchange. `dayMs` is its calendar date as UTC midnight. */
interface RegularSession {
    dayMs: number;
    openMs: number;
    closeMs: number;
}

/** A parsed window: minutes from local midnight, `end` past 1440 when it crosses midnight. */
interface WindowMinutes {
    start: number;
    end: number;
}

function isUsableBar(bar: Bar): boolean {
    return [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume].every(
        Number.isFinite
    );
}

const barStart = (bar: Bar): Date => new Date(bar.time * MS_PER_SECOND);

const isoDate = (dayMs: number): string =>
    new Date(dayMs).toISOString().slice(0, ISO_DATE_LENGTH);

const sumVolume = (bars: readonly Bar[]): number =>
    bars.reduce((sum, bar) => sum + bar.volume, 0);

/** The instant's calendar date in the zone, as UTC midnight. */
function localDayMs(at: Date, timeZone: string): number {
    const { year, month, day } = localSessionParts(at, timeZone);
    return Date.UTC(year, month - 1, day);
}

/** Bars that start in `[startMs, endMs)`. */
const barsBetween = (
    bars: readonly Bar[],
    startMs: number,
    endMs: number
): Bar[] =>
    bars.filter(({ time }) => {
        const ms = time * MS_PER_SECOND;
        return startMs <= ms && ms < endMs;
    });

/** Groups bars by session date, in order of first appearance (oldest first for ordered bars). */
function groupByDay(
    bars: readonly Bar[],
    timeZone: string
): [dayMs: number, bars: Bar[]][] {
    const groups = new Map<number, Bar[]>();
    for (const bar of bars) {
        const dayMs = localDayMs(barStart(bar), timeZone);
        const group = groups.get(dayMs);
        if (group === undefined) groups.set(dayMs, [bar]);
        else group.push(bar);
    }
    return [...groups];
}

/**
 * Close minute of an exchange day that traded. A calendar that calls the day
 * closed (`0`) although it has bars is wrong, so the regular close applies.
 */
const closeMinuteOn = (spec: ScheduledSpec, at: Date): number =>
    spec.closeMinuteFor?.(at) || spec.closeMinute;

/** Regular close of the exchange day the bar starts on, or `null` when the spec has none. */
function sessionCloseMs(
    spec: MarketSessionSpec | undefined,
    bar: Bar
): number | null {
    if (spec?.kind !== 'scheduled') return null;
    const at = barStart(bar);
    return wallClockInstantMs(
        localDayMs(at, spec.timeZone),
        closeMinuteOn(spec, at),
        spec.timeZone
    );
}

/**
 * Totals of the newest sessions in a series of intraday bars: one open, high,
 * low, close and volume per session date.
 *
 * Sessions are the dates that have bars; a trading day with none is not
 * listed. The oldest session is only as whole as the bars passed in, so load
 * from before its open.
 *
 * @param bars - Regular-session intraday bars, oldest first.
 * @param options - Zone, number of sessions, current instant, the data's own time and the exchange's
 *   session.
 * @returns The sessions, oldest first; empty without usable bars or when `sessions` is not a
 *   positive integer.
 * @throws {RangeError} When `timeZone` is not a zone `Intl` accepts, or `now` or `dataAsOf` is an
 *   invalid date.
 */
export function summarizeIntradaySessions(
    bars: readonly Bar[],
    options: IntradaySessionsOptions
): IntradaySessionSummary[] {
    const { timeZone, sessions, now, dataAsOf, sessionSpec } = options;
    const dataEnd = dataEndMs(now, dataAsOf);
    // Called for its RangeError: an unknown zone throws even without bars.
    localSessionParts(now, timeZone);
    if (!Number.isInteger(sessions) || sessions <= 0) return [];
    const groups = groupByDay(bars.filter(isUsableBar), timeZone);
    return groups.slice(-sessions).map(([dayMs, sessionBars]) => {
        // groupByDay never makes an empty group.
        const first = sessionBars[0]!;
        const last = sessionBars.at(-1)!;
        const range = computeBarRangeStats(sessionBars, null);
        const endMs =
            sessionCloseMs(sessionSpec, last) ??
            wallClockInstantMs(dayMs, MINUTES_PER_DAY, timeZone);
        return {
            date: isoDate(dayMs),
            open: first.open,
            // isUsableBar left only finite prices, so both extremes exist.
            high: range.high!.value,
            low: range.low!.value,
            close: last.close,
            volume: sumVolume(sessionBars),
            firstBarAt: first.time,
            lastBarAt: last.time,
            bars: sessionBars.length,
            inProgress: dataEnd < endMs,
        };
    });
}

function clockMinutes(clock: string): number | null {
    const match = CLOCK_RE.exec(clock);
    return match === null
        ? null
        : Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
}

function parseWindow(from: string, to: string): WindowMinutes | null {
    const start = clockMinutes(from);
    const end = clockMinutes(to);
    if (start === null || end === null || start === end) return null;
    return { start, end: end < start ? end + MINUTES_PER_DAY : end };
}

/** The instant the bars are complete up to: `dataAsOf`, never later than `now`. */
function dataEndMs(now: Date, dataAsOf: Date | undefined): number {
    const ms = Math.min(now.getTime(), (dataAsOf ?? now).getTime());
    if (Number.isNaN(ms))
        throw new RangeError('intradaySessions: now or dataAsOf is invalid');
    return ms;
}

/** `value / base` to two decimals, or `null` for a base that is not above 0. */
const multipleOf = (value: number, base: number): number | null =>
    base > 0 ? round2(value / base) : null;

/** A window with the one fact the comparison needs and the result does not carry. */
interface WindowRow {
    day: SessionWindowDay;
    /** The window runs to the close of the session behind `sessionOffsetMinutes`. */
    reachesClose: boolean;
}

/**
 * For a `newest` that is complete; every earlier window ended before it, so it
 * is complete too. A window that runs to its session's close is only compared
 * with windows that do the same, in both directions: closing volume is not
 * midday volume.
 */
function isComparable(earlier: WindowRow, newest: WindowRow): boolean {
    return (
        earlier.day.bars > 0 &&
        earlier.day.marketMinutes === newest.day.marketMinutes &&
        earlier.day.sessionOffsetMinutes === newest.day.sessionOffsetMinutes &&
        earlier.reachesClose === newest.reachesClose
    );
}

function compareNewest(rows: readonly WindowRow[]): SessionWindowComparison {
    const newestRow = rows.at(-1);
    const newest = newestRow?.day;
    // `volume` is null only on a window without bars, which is never compared.
    const volumeOf = (day: SessionWindowDay): number => day.volume ?? 0;
    const comparable =
        newestRow !== undefined &&
        newestRow.day.complete &&
        newestRow.day.bars > 0
            ? rows
                  .slice(0, -1)
                  .filter(row => isComparable(row, newestRow))
                  .map(({ day }) => day)
            : [];
    const previous = comparable.at(-1);
    if (newest === undefined || previous === undefined)
        return {
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 0,
            previousDate: null,
        };
    const total = comparable.reduce((sum, day) => sum + volumeOf(day), 0);
    return {
        volumeVsAverage: multipleOf(
            volumeOf(newest),
            total / comparable.length
        ),
        volumeVsPrevious: multipleOf(volumeOf(newest), volumeOf(previous)),
        sessionsCompared: comparable.length,
        previousDate: previous.date,
    };
}

/**
 * The regular session on one of the exchange's calendar dates, or `null` when
 * there is none: a weekend or holiday without bars.
 */
function regularSessionOn(
    spec: ScheduledSpec,
    dayMs: number,
    bars: readonly Bar[]
): RegularSession | null {
    const { timeZone } = spec;
    const noon = new Date(
        wallClockInstantMs(dayMs, MINUTES_PER_DAY / 2, timeZone)
    );
    const hasBars = (): boolean =>
        barsBetween(
            bars,
            wallClockInstantMs(dayMs, 0, timeZone),
            wallClockInstantMs(dayMs, MINUTES_PER_DAY, timeZone)
        ).length > 0;
    if (!isTradingDayAt(spec, noon) && !hasBars()) return null;
    return {
        dayMs,
        openMs: wallClockInstantMs(
            dayMs,
            sessionOpenMinute(spec, noon),
            timeZone
        ),
        closeMs: wallClockInstantMs(dayMs, closeMinuteOn(spec, noon), timeZone),
    };
}

/** The regular sessions that overlap `[startMs, endMs)`, oldest first. */
function sessionsWithin(
    spec: ScheduledSpec,
    startMs: number,
    endMs: number,
    bars: readonly Bar[]
): RegularSession[] {
    const firstDayMs = localDayMs(new Date(startMs), spec.timeZone);
    const lastDayMs = localDayMs(new Date(endMs), spec.timeZone);
    return Array.from(
        { length: (lastDayMs - firstDayMs) / MS_PER_DAY + 1 },
        (_, i) => regularSessionOn(spec, firstDayMs + i * MS_PER_DAY, bars)
    ).filter(
        (session): session is RegularSession =>
            session !== null &&
            session.openMs < endMs &&
            session.closeMs > startMs
    );
}

/** What every window of one {@link computeSessionWindowStats} call shares. */
interface WindowContext {
    options: SessionWindowOptions;
    window: WindowMinutes;
    /** Usable bars, oldest first; at least one. */
    bars: readonly Bar[];
    /** From {@link dataEndMs}. */
    dataEnd: number;
}

/** The window that starts on one local date, or `null` when that date has none to report. */
function windowRowOn(
    dayMs: number,
    { options, window, bars, dataEnd }: WindowContext
): WindowRow | null {
    const { timeZone, now, sessionSpec } = options;
    const startMs = wallClockInstantMs(dayMs, window.start, timeZone);
    if (startMs > now.getTime()) return null;
    const endMs = wallClockInstantMs(dayMs, window.end, timeZone);
    const inside = barsBetween(bars, startMs, endMs);
    const spec = sessionSpec?.kind === 'scheduled' ? sessionSpec : null;
    const overlaps =
        spec === null ? [] : sessionsWithin(spec, startMs, endMs, bars);
    const isMarketOpen =
        overlaps.length > 0 ||
        (sessionSpec?.kind === 'always-open' && endMs > startMs);
    if (!isMarketOpen && inside.length === 0) return null;

    const firstSession = overlaps.at(0);
    const tradingStartMs = Math.max(startMs, firstSession?.openMs ?? startMs);
    if (tradingStartMs < bars[0].time * MS_PER_SECOND) return null;

    // The last overlapping session is the last one to open before the window
    // ends, so nothing trades between its close and the window's end.
    const closeMs = overlaps.at(-1)?.closeMs ?? Number.POSITIVE_INFINITY;
    const first = inside.at(0);
    const last = inside.at(-1);
    const { high, low } = computeBarRangeStats(inside, null);
    const sessionDayMs =
        spec === null
            ? dayMs
            : (firstSession?.dayMs ??
              localDayMs(new Date(startMs), spec.timeZone));
    const marketMs =
        spec === null
            ? endMs - startMs
            : overlaps.reduce(
                  (sum, session) =>
                      sum +
                      Math.min(session.closeMs, endMs) -
                      Math.max(session.openMs, startMs),
                  0
              );
    const day: SessionWindowDay = {
        date: isoDate(dayMs),
        sessionDate: isoDate(sessionDayMs),
        marketMinutes: marketMs / MS_PER_MINUTE,
        sessionOffsetMinutes:
            firstSession === undefined
                ? null
                : (tradingStartMs - firstSession.openMs) / MS_PER_MINUTE,
        bars: inside.length,
        volume: first === undefined ? null : sumVolume(inside),
        open: first?.open ?? null,
        high: high?.value ?? null,
        highAt: high?.time ?? null,
        low: low?.value ?? null,
        lowAt: low?.time ?? null,
        close: last?.close ?? null,
        firstBarAt: first?.time ?? null,
        lastBarAt: last?.time ?? null,
        complete: Math.min(endMs, closeMs) <= dataEnd,
    };
    return {
        day,
        reachesClose:
            firstSession !== undefined && firstSession.closeMs <= endMs,
    };
}

/**
 * Totals of one wall-clock window ("09:30 to 10:00") on each of the newest
 * dates it applied to, and the newest window's volume against the earlier ones.
 *
 * There is one window per calendar date in `timeZone`, dated by its start, so
 * one that crosses midnight (23:30 to 01:15) belongs to the evening before. A
 * window that has started by `now` is returned when it overlaps a regular
 * session of `sessionSpec` or holds at least one bar. So a trading day whose
 * bars are missing is returned with `bars: 0`, while weekends and holidays are
 * not. An exchange date the calendar calls closed counts as a trading day when
 * it has bars.
 *
 * Pass bars from before the oldest window wanted: a window that starts trading
 * before the first bar passed in is left out, because its total would be short.
 *
 * On a day the clocks change, the window is the span between its two clock
 * times: an hour that repeats inside it counts twice and a skipped hour adds
 * nothing. A `from` or `to` that occurs twice means the first time, and one that
 * is skipped means the moment of the change.
 *
 * @param bars - Regular-session intraday bars, oldest first.
 * @param options - Zone, window, number of windows, current instant, the data's own time and the
 *   exchange's session.
 * @returns The windows, the comparison and the date of the latest session in the bars, or `null` when `from` or `to` is not `HH:mm`, the two
 *   are equal, or `sessions` is outside {@link SESSION_WINDOW_SESSIONS}.
 * @throws {RangeError} When `timeZone` is not a zone `Intl` accepts, or `now` or `dataAsOf` is an
 *   invalid date.
 */
export function computeSessionWindowStats(
    bars: readonly Bar[],
    options: SessionWindowOptions
): SessionWindowStats | null {
    const { timeZone, from, to, sessions, now, dataAsOf, sessionSpec } =
        options;
    // First, so that an unknown zone throws whatever the other arguments are.
    const todayMs = localDayMs(now, timeZone);
    const dataEnd = dataEndMs(now, dataAsOf);
    const window = parseWindow(from, to);
    if (
        window === null ||
        !Number.isInteger(sessions) ||
        sessions < SESSION_WINDOW_SESSIONS.min ||
        sessions > SESSION_WINDOW_SESSIONS.max
    )
        return null;

    const usable = bars.filter(isUsableBar);
    const firstBar = usable.at(0);
    const context: WindowContext = {
        options,
        window,
        bars: usable,
        dataEnd,
    };
    // A window dated the day before the first bar can still open after it.
    const oldestDayMs =
        firstBar === undefined
            ? Number.POSITIVE_INFINITY
            : localDayMs(barStart(firstBar), timeZone) - MS_PER_DAY;
    // Newest first with an early stop: how many dates yield a window is only
    // known by looking at them (CONVENTIONS.md#CP-5).
    const newestFirst: WindowRow[] = [];
    for (
        let dayMs = todayMs;
        dayMs >= oldestDayMs && newestFirst.length < sessions;
        dayMs -= MS_PER_DAY
    ) {
        const row = windowRowOn(dayMs, context);
        if (row !== null) newestFirst.push(row);
    }
    const rows = newestFirst.reverse();
    const lastBar = usable.at(-1);
    return {
        sessions: rows.map(({ day }) => day),
        comparison: compareNewest(rows),
        latestSessionDate:
            lastBar === undefined || sessionSpec?.kind !== 'scheduled'
                ? null
                : isoDate(localDayMs(barStart(lastBar), sessionSpec.timeZone)),
    };
}
