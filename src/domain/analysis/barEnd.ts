import { periodCloseMs } from '@/domain/analysis/barPeriods';
import { TIMEFRAME_MINUTES } from '@/domain/constants/market';
import {
    MS_PER_DAY,
    MS_PER_MINUTE,
    MS_PER_SECOND,
} from '@/domain/constants/time';
import {
    isRegularSessionOpen,
    nextRegularSessionBoundaryMs,
} from '@/domain/session';
import type { Bar, MarketSessionSpec, Timeframe } from '@/domain/types';

/** How the bars of a series were loaded, which decides when an intraday bar is finished. */
export interface BarEndOptions {
    /**
     * The series holds extended-hours bars, so an intraday bar ends only at its own end time, not
     * at the regular close. Defaults to `false` when omitted; daily and weekly bars ignore it.
     */
    readonly includesExtendedHours?: boolean;
}

/** The first regular close after `ms`; past every other bound when the spec schedules none. */
function closeAfterMs(
    session: Extract<MarketSessionSpec, { kind: 'scheduled' }>,
    ms: number
): number {
    return (
        nextRegularSessionBoundaryMs(session, new Date(ms), 'close') ??
        Number.POSITIVE_INFINITY
    );
}

/**
 * @internal
 *
 * The instant a bar's period ends, in epoch ms (exclusive). The one definition behind the
 * bar-in-progress marks (`isLastBarFinished`), the daily pivots and the bar a news event
 * belongs to.
 *
 * On a scheduled market it is the earlier of the stamp plus the bar length and the close of the
 * session the bar belongs to (half days included):
 *
 * - Daily: the close of the trading date the bar is stamped with.
 * - Weekly: the close of the week's last session.
 * - Intraday: the close of the session the bar started in; a bar stamped at the minute of the
 *   close (a closing-auction bar) ends with that close. A bar outside the regular session, or any
 *   bar of a series that includes extended hours, ends after its own length.
 *
 * On a 24/7 market a daily bar ends with the UTC date of its stamp, a weekly bar at the next UTC
 * Monday and an intraday bar after its own length. Without a session every bar ends after its own
 * length.
 */
export function barEndMs(
    bar: { readonly time: Bar['time'] },
    timeframe: Timeframe,
    session: MarketSessionSpec | undefined,
    { includesExtendedHours = false }: BarEndOptions = {}
): number {
    const startMs = bar.time * MS_PER_SECOND;
    const lengthEndMs = startMs + TIMEFRAME_MINUTES[timeframe] * MS_PER_MINUTE;
    if (session === undefined) return lengthEndMs;
    if (timeframe === '1Week') return periodCloseMs('week', bar.time, session);
    if (timeframe === '1Day') {
        // A daily bar's UTC date is its trading date, whatever the time of its stamp.
        const dayMs = Math.floor(startMs / MS_PER_DAY) * MS_PER_DAY;
        const dayEndMs = dayMs + MS_PER_DAY;
        return session.kind === 'always-open'
            ? dayEndMs
            : Math.min(dayEndMs, closeAfterMs(session, dayMs));
    }
    if (session.kind === 'always-open' || includesExtendedHours)
        return lengthEndMs;
    const justBeforeMs =
        Math.floor(startMs / MS_PER_MINUTE) * MS_PER_MINUTE - 1;
    const inSessionMs = [startMs, justBeforeMs].find(ms =>
        isRegularSessionOpen(session, new Date(ms))
    );
    return inSessionMs === undefined
        ? lengthEndMs
        : Math.min(lengthEndMs, closeAfterMs(session, inSessionMs));
}
