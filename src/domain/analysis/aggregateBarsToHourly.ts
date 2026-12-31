import { aggregateBarsByPeriod } from '@/domain/analysis/aggregateBarsByPeriod';
import {
    MINUTES_PER_HOUR,
    MS_PER_HOUR,
    MS_PER_MINUTE,
    MS_PER_SECOND,
} from '@/domain/constants/time';
import { localSessionParts, sessionOpenMinute } from '@/domain/session';
import type { Bar, MarketSessionSpec } from '@/domain/types';

/**
 * Start (Unix ms) of the hourly bucket a bar belongs to. On a scheduled session the hours are
 * counted from that day's open (09:30, 10:30, ... ET) and start again at its close, so the last
 * regular bucket never takes in an after-hours bar. On a 24/7 session they are UTC clock hours.
 */
function hourStartMs(unixSeconds: number, session: MarketSessionSpec): number {
    // To the minute: a live point stamped 14:37:12 belongs to the hour its minute lies in.
    const ms =
        Math.floor((unixSeconds * MS_PER_SECOND) / MS_PER_MINUTE) *
        MS_PER_MINUTE;
    if (session.kind === 'always-open') {
        return Math.floor(ms / MS_PER_HOUR) * MS_PER_HOUR;
    }
    const at = new Date(ms);
    const { minutesOfDay } = localSessionParts(at, session.timeZone);
    const close = session.closeMinuteFor?.(at) ?? session.closeMinute;
    const anchor =
        minutesOfDay >= close ? close : sessionOpenMinute(session, at);
    // The double modulo keeps a pre-market bar (before the anchor) in the hour it lies in.
    const intoHour =
        (((minutesOfDay - anchor) % MINUTES_PER_HOUR) + MINUTES_PER_HOUR) %
        MINUTES_PER_HOUR;
    return ms - intoHour * MS_PER_MINUTE;
}

/**
 * @internal
 *
 * Aggregates bars of 30 minutes or shorter into hourly bars that never span two sessions: the
 * hours are counted from each day's own open (see {@link hourStartMs}). The last bucket of a
 * session can cover less than an hour (15:30 to 16:00 ET), and so can the newest one. Bars
 * without usable prices are skipped ({@link aggregateBarsByPeriod}).
 *
 * @param bars - Source bars, oldest first.
 * @param session - The listing's session schedule.
 */
export function aggregateBarsToHourly(
    bars: readonly Bar[],
    session: MarketSessionSpec
): Bar[] {
    return aggregateBarsByPeriod(bars, time => hourStartMs(time, session));
}
