import { aggregateBarsToWeekly } from '@/domain/analysis/aggregateBarsToWeekly';
import {
    MS_PER_DAY,
    MS_PER_HOUR,
    MS_PER_SECOND,
    SECONDS_PER_MINUTE,
} from '@/domain/constants/time';
import {
    localSessionParts,
    nextRegularSessionBoundaryMs,
    sessionOpenMinute,
} from '@/domain/session';
import type { Bar, MarketSessionSpec } from '@/domain/types';

export type ScheduledSession = Extract<
    MarketSessionSpec,
    { kind: 'scheduled' }
>;

const KRX_OPEN = 9 * 60;
const KRX_CLOSE = 15 * 60 + 30;

/** A KRX-shaped schedule: 2026-12-25 closed, 2026-12-22 opening one hour late. */
export const KRX_SESSION: ScheduledSession = {
    kind: 'scheduled',
    timeZone: 'Asia/Seoul',
    openMinute: KRX_OPEN,
    closeMinute: KRX_CLOSE,
    weekendDays: [0, 6],
    closeMinuteFor: now => {
        const { month, day } = localSessionParts(now, 'Asia/Seoul');
        return month === 12 && day === 25 ? 0 : KRX_CLOSE;
    },
    openMinuteFor: now => {
        const { month, day } = localSessionParts(now, 'Asia/Seoul');
        return month === 12 && day === 22 ? KRX_OPEN + 60 : KRX_OPEN;
    },
};

/** Synthetic price path: a drift with two waves, so indicators and swings are all defined. */
const priceAt = (i: number, base: number): number =>
    base * (1 + i * 0.0002 + 0.02 * Math.sin(i / 9) + 0.006 * Math.sin(i / 2));

function barAt(time: number, i: number, base: number, volume: number): Bar {
    const open = priceAt(i - 0.6, base);
    const close = priceAt(i, base);
    return {
        time,
        open,
        high: Math.max(open, close) * 1.002,
        low: Math.min(open, close) * 0.998,
        close,
        volume,
    };
}

/** The `YYYY-MM-DD` sessions `spec` schedules in `[from, to]`, with the UTC ms of each open. */
function scheduledOpens(
    spec: ScheduledSession,
    from: string,
    to: string
): { date: string; openMs: number }[] {
    const start = Date.parse(`${from}T00:00:00Z`);
    const days = (Date.parse(`${to}T00:00:00Z`) - start) / MS_PER_DAY + 1;
    return Array.from({ length: days }, (_, d) => start + d * MS_PER_DAY)
        .map(dayMs => ({
            date: new Date(dayMs).toISOString().slice(0, 10),
            // One hour before UTC midnight lies after the previous close and before this open
            // for both Eastern and Korean sessions.
            openMs:
                nextRegularSessionBoundaryMs(
                    spec,
                    new Date(dayMs - MS_PER_HOUR),
                    'open'
                ) ?? Number.NaN,
        }))
        .filter(({ date, openMs }) => {
            const p = localSessionParts(new Date(openMs), spec.timeZone);
            return Date.UTC(p.year, p.month - 1, p.day) === Date.parse(date);
        });
}

/**
 * Synthetic regular-session bars of every scheduled session from `from` to `to`, the last ones
 * cut at `now` (a bar that started before `now` is present, as a live feed sends it). Volume is
 * U-shaped over the session, the way intraday volume is.
 */
export function intradayBars(input: {
    spec: ScheduledSession;
    from: string;
    to: string;
    stepMinutes: number;
    now?: Date;
    base?: number;
}): Bar[] {
    const { spec, from, to, stepMinutes, now, base = 100 } = input;
    return scheduledOpens(spec, from, to)
        .flatMap(({ openMs }) => {
            const at = new Date(openMs);
            const length =
                (spec.closeMinuteFor?.(at) ?? spec.closeMinute) -
                sessionOpenMinute(spec, at);
            const count = Math.ceil(length / stepMinutes);
            return Array.from({ length: count }, (_, i) => ({
                time:
                    openMs / MS_PER_SECOND +
                    i * stepMinutes * SECONDS_PER_MINUTE,
                volume: Math.round(10_000 + 30_000 * (i / count - 0.5) ** 2),
            }));
        })
        .filter(
            ({ time }) =>
                now === undefined || time * MS_PER_SECOND < now.getTime()
        )
        .map(({ time, volume }, i) => barAt(time, i, base, volume));
}

/** Synthetic daily bars (UTC midnight) of every scheduled session from `from` to `to`. */
export function dailySessionBars(
    spec: ScheduledSession,
    from: string,
    to: string,
    base = 100
): Bar[] {
    return scheduledOpens(spec, from, to).map(({ date }, i) =>
        barAt(
            Date.parse(`${date}T00:00:00Z`) / MS_PER_SECOND,
            i,
            base,
            1_000_000 + 1_000 * (i % 17)
        )
    );
}

/** {@link dailySessionBars} rolled into ISO weeks. */
export const weeklySessionBars = (
    spec: ScheduledSession,
    from: string,
    to: string
): Bar[] => aggregateBarsToWeekly(dailySessionBars(spec, from, to));
