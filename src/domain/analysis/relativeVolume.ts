import { isLastPeriodBarFinished } from '@/domain/analysis/barPeriods';
import {
    isLastDailyBarFinished,
    type MarketReferenceClock,
} from '@/domain/analysis/marketReference';
import { findLastIndex } from '@/domain/arrayCompat';
import { TIMEFRAME_MINUTES } from '@/domain/constants/market';
import {
    MS_PER_DAY,
    MS_PER_MINUTE,
    MS_PER_SECOND,
} from '@/domain/constants/time';
import { isRegularSessionOpen } from '@/domain/session';
import type { Bar, Timeframe } from '@/domain/types';

/** @internal Bars averaged as "normal" volume. */
export const VOLUME_AVG_WINDOW = 20;

const isFiniteVolume = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v);

/**
 * `lastVolume` as a multiple of the mean of the trailing {@link VOLUME_AVG_WINDOW} of
 * `priorVolumes` (oldest first, any length). `null` when that window is short or holds a
 * non-finite value, or when its mean is not above 0. The one definition behind both the
 * prompt's `Volume` line and {@link computeRelativeVolume}.
 *
 * @internal
 */
export function volumeVsAverage(
    lastVolume: number | null | undefined,
    priorVolumes: readonly (number | null | undefined)[]
): number | null {
    if (!isFiniteVolume(lastVolume)) return null;
    const window = priorVolumes
        .slice(-VOLUME_AVG_WINDOW)
        .filter(isFiniteVolume);
    if (window.length < VOLUME_AVG_WINDOW) return null;
    const average = window.reduce((sum, v) => sum + v, 0) / VOLUME_AVG_WINDOW;
    return average > 0 ? lastVolume / average : null;
}

/** @internal How the bars of a series were loaded, for {@link isLastBarFinished}. */
export interface BarFinishOptions {
    /** The series holds extended-hours bars, so an intraday bar ends only at its own end time, not at the regular close. */
    readonly includesExtendedHours?: boolean;
}

/**
 * Whether a bar's period is over at `clock.now`, on any timeframe. The one definition behind
 * {@link computeRelativeVolume}, the prompt's bar-in-progress tag and the higher-timeframe
 * block's open daily session.
 *
 * - Daily: after that day's close on a scheduled session, after its UTC day on a 24/7 one.
 * - Weekly: after the week's last session.
 * - Intraday: once its length has passed. A bar that began in the regular session, or is stamped
 *   at the minute of the close (a closing-auction bar), is also over once that session has
 *   closed, unless the series includes extended hours.
 *
 * @internal
 */
export function isLastBarFinished(
    bar: Bar,
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    { includesExtendedHours = false }: BarFinishOptions = {}
): boolean {
    const startMs = bar.time * MS_PER_SECOND;
    const nowMs = clock.now.getTime();
    if (timeframe === '1Day') {
        return clock.session.kind === 'always-open'
            ? Math.floor(startMs / MS_PER_DAY) < Math.floor(nowMs / MS_PER_DAY)
            : isLastDailyBarFinished(bar, clock);
    }
    if (timeframe === '1Week')
        return isLastPeriodBarFinished(bar, 'week', clock);
    if (nowMs >= startMs + TIMEFRAME_MINUTES[timeframe] * MS_PER_MINUTE)
        return true;
    if (includesExtendedHours) return false;
    const isOpenAt = (ms: number) =>
        isRegularSessionOpen(clock.session, new Date(ms));
    const justBeforeMs =
        Math.floor(startMs / MS_PER_MINUTE) * MS_PER_MINUTE - 1;
    // The session's last bar can be cut short by the close (the 13:30 ET 4Hour bar), so the
    // close finishes it. Only a bar of that session: one that started pre-market or later
    // after-hours is still filling although the regular session is closed.
    return (isOpenAt(startMs) || isOpenAt(justBeforeMs)) && !isOpenAt(nowMs);
}

/**
 * Index of the newest finished bar, `-1` when none is. Searched from the end instead of taking
 * the bar before the last: a feed can append a live point inside a bar that is still filling.
 */
function lastFinishedIndex(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    options: BarFinishOptions
): number {
    return findLastIndex(bars, bar =>
        isLastBarFinished(bar, timeframe, clock, options)
    );
}

/** The ratio of the bar at `index` over the 20 before it, `null` for index -1. */
const ratioAt = (bars: readonly Bar[], index: number): number | null =>
    volumeVsAverage(
        bars[index]?.volume,
        bars.slice(0, Math.max(0, index)).map(b => b.volume)
    );

/**
 * Relative volume: the last **finished** bar's volume as a multiple of the mean of the 20
 * bars before it (`1.5` = 50% above normal).
 *
 * Bars that are still filling at `clock.now` are skipped, because a partial volume always
 * reads as below normal: at noon the ratio describes yesterday on a daily chart and the
 * previous bar on an intraday one. The last finished bar is found by searching back from the
 * end, so a live point a feed appends inside the forming bar is skipped with it. A bar
 * stamped at the minute of the session close belongs to that session and is finished once
 * the session has closed. On a 24/7 session a daily bar is finished when its UTC day is over.
 * The function takes no extended-hours option: a bar that starts in the regular session
 * counts as finished at the close.
 *
 * @param bars - OHLCV bars, oldest first.
 * @param timeframe - Bar resolution; decides when a bar is finished.
 * @param clock - The listing's session schedule and the current instant.
 * @returns The multiple, or `null` with fewer than 21 finished bars, a non-finite volume in
 *   the window, or an average of 0.
 */
export function computeRelativeVolume(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock
): number | null {
    return ratioAt(bars, lastFinishedIndex(bars, timeframe, clock, {}));
}

/** @internal The relative volume of the last finished bar, with the bar it was read from. */
export interface FinishedBarVolume {
    /** See {@link computeRelativeVolume}. */
    readonly ratio: number | null;
    /** Unix seconds of the last finished bar; `null` when no loaded bar is finished. */
    readonly barTime: number | null;
    /** Whether a newer bar is still forming after it. */
    readonly lastBarInProgress: boolean;
}

/**
 * @internal The {@link computeRelativeVolume} reading together with the time of the bar it
 * describes, for a prompt line that names its bar (DOM-13).
 */
export function finishedBarVolume(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    options: BarFinishOptions = {}
): FinishedBarVolume {
    const index = lastFinishedIndex(bars, timeframe, clock, options);
    return {
        ratio: ratioAt(bars, index),
        barTime: bars[index]?.time ?? null,
        lastBarInProgress: index < bars.length - 1,
    };
}
