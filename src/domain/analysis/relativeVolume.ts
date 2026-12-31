import { barEndMs, type BarEndOptions } from '@/domain/analysis/barEnd';
import type { MarketReferenceClock } from '@/domain/analysis/marketReference';
import { findLastIndex } from '@/domain/arrayCompat';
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

/**
 * Whether a bar's period is over at `clock.now`, on any timeframe (see {@link barEndMs} for when
 * that is). Behind {@link computeRelativeVolume}, the prompt's bar-in-progress tag and the
 * higher-timeframe block's open daily session.
 *
 * @internal
 */
export function isLastBarFinished(
    bar: Bar,
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    options: BarEndOptions = {}
): boolean {
    return (
        clock.now.getTime() >= barEndMs(bar, timeframe, clock.session, options)
    );
}

/**
 * Index of the newest finished bar, `-1` when none is. Searched from the end instead of taking
 * the bar before the last: a feed can append a live point inside a bar that is still filling.
 */
function lastFinishedIndex(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    options: BarEndOptions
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
 * counts as finished at the close. {@link finishedBarVolume} takes one, and also names the bar.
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

/** The relative volume of the last finished bar, with the bar it was read from. */
export interface FinishedBarVolume {
    /**
     * That bar's volume as a multiple of the mean of the 20 bars before it (`1.5` = 50% above
     * normal). `null` with fewer than 21 finished bars, a non-finite volume among those 21, or
     * an average of 0.
     */
    readonly ratio: number | null;
    /** Unix seconds of the last finished bar; `null` when no loaded bar is finished. */
    readonly barTime: number | null;
    /** Whether the newest loaded bar is still forming; `false` when no bar is loaded. */
    readonly lastBarInProgress: boolean;
}

/**
 * The {@link computeRelativeVolume} reading together with the bar it describes and whether a
 * newer bar is still forming.
 *
 * Use it wherever the multiple is shown or quoted: while the newest bar is filling, the multiple
 * belongs to an earlier bar, and `barTime` says which one. When a bar is finished follows the
 * rules of {@link computeRelativeVolume} (half days, holidays, 24/7 markets and closing-auction
 * bars included), so `lastBarInProgress` also answers "is the last bar closed?" on its own,
 * whatever the number of bars.
 *
 * @param bars - OHLCV bars, oldest first.
 * @param timeframe - Bar resolution; decides when a bar is finished.
 * @param clock - The listing's session schedule and the current instant.
 * @param options - How the bars were loaded. Pass `{ includesExtendedHours: true }` when an
 *   intraday series holds pre-market or after-hours bars: each bar is then finished only once its
 *   own length is over, not at the regular close. Defaults to `false` when omitted, which reads
 *   the same bar as {@link computeRelativeVolume}; daily and weekly bars ignore it.
 * @returns `ratio` (a multiple, `null` when it cannot be computed), `barTime` (Unix **seconds**,
 *   `null` when no bar is finished) and `lastBarInProgress`. `barTime` can be set while `ratio`
 *   is `null`, as with a short history.
 *
 * @example
 * ```ts
 * const { ratio, barTime, lastBarInProgress } = finishedBarVolume(bars, '1Day', {
 *     session: US_EQUITY_SESSION,
 *     now: new Date(),
 * });
 * const describedAt = barTime === null ? null : new Date(barTime * 1000);
 * ```
 *
 * @see computeRelativeVolume
 */
export function finishedBarVolume(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock,
    options: BarEndOptions = {}
): FinishedBarVolume {
    const index = lastFinishedIndex(bars, timeframe, clock, options);
    return {
        ratio: ratioAt(bars, index),
        barTime: bars[index]?.time ?? null,
        lastBarInProgress: index < bars.length - 1,
    };
}
