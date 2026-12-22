import { isLastPeriodBarFinished } from '@/domain/analysis/barPeriods';
import {
    isLastDailyBarFinished,
    type MarketReferenceClock,
} from '@/domain/analysis/marketReference';
import { TIMEFRAME_MINUTES } from '@/domain/constants/market';
import { MS_PER_MINUTE, MS_PER_SECOND } from '@/domain/constants/time';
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

/** Whether the last bar's period is over at `clock.now`, on any timeframe. */
function isLastBarFinished(
    bar: Bar,
    timeframe: Timeframe,
    clock: MarketReferenceClock
): boolean {
    if (timeframe === '1Day') return isLastDailyBarFinished(bar, clock);
    if (timeframe === '1Week')
        return isLastPeriodBarFinished(bar, 'week', clock);
    const startMs = bar.time * MS_PER_SECOND;
    const endMs = startMs + TIMEFRAME_MINUTES[timeframe] * MS_PER_MINUTE;
    const isOpenAt = (at: Date) => isRegularSessionOpen(clock.session, at);
    // The session's last bar can be cut short by the close (the 13:30 ET 4Hour bar), so the
    // close finishes it. Only a regular-session bar: one that started pre-market or
    // after-hours is still filling although the regular session is closed.
    return (
        clock.now.getTime() >= endMs ||
        (isOpenAt(new Date(startMs)) && !isOpenAt(clock.now))
    );
}

/**
 * Relative volume: the last **finished** bar's volume as a multiple of the mean of the 20
 * bars before it (`1.5` = 50% above normal).
 *
 * A bar that is still filling at `clock.now` is skipped, because its partial volume always
 * reads as below normal: at noon the ratio describes yesterday on a daily chart and the
 * previous bar on an intraday one. On a 24/7 session a daily bar has no close, so its last
 * bar is always skipped.
 *
 * @param bars - OHLCV bars, oldest first.
 * @param timeframe - Bar resolution; decides when the last bar is finished.
 * @param clock - The listing's session schedule and the current instant.
 * @returns The multiple, or `null` with fewer than 21 finished bars, a non-finite volume in
 *   the window, or an average of 0.
 */
export function computeRelativeVolume(
    bars: readonly Bar[],
    timeframe: Timeframe,
    clock: MarketReferenceClock
): number | null {
    const last = bars.at(-1);
    if (last === undefined) return null;
    const volumes = bars.map(b => b.volume);
    const finished = isLastBarFinished(last, timeframe, clock)
        ? volumes
        : volumes.slice(0, -1);
    return volumeVsAverage(finished.at(-1), finished.slice(0, -1));
}
