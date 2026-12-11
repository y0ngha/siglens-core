import { MARKET_WRAP_TIMING } from '@/domain/marketWrap/constants';
import type {
    MarketWrapMarket,
    MarketWrapSession,
} from '@/domain/marketWrap/types';
import { localSessionParts, sessionOpenMinute } from '@/domain/session';
import type { MarketSessionSpec } from '@/domain/types';

/** Why an article is or is not due at an instant. */
export type MarketWrapGateReason =
    | 'due'
    /** A spec that never closes (crypto): no session to write about. */
    | 'always_open'
    | 'weekend'
    /** The spec's `closeMinuteFor` returned `0`: the exchange is shut that day. */
    | 'holiday'
    /** Before the due time of the article. */
    | 'too_early'
    /** A pre-open note after the session already opened. */
    | 'session_started';

/** Result of `getMarketWrapSessionGate`. */
export interface MarketWrapSessionGate {
    readonly due: boolean;
    readonly reason: MarketWrapGateReason;
    /** The exchange-local calendar date of the session, `YYYY-MM-DD` (the article's unique key part). */
    readonly sessionDate: string;
    /** The regular session ends before the spec's usual close that day. */
    readonly earlyClose: boolean;
    /**
     * Exchange-local minute since midnight from which the article is due, or `null`
     * when the day has no session (weekend, holiday, always open).
     */
    readonly dueFromMinute: number | null;
}

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

/**
 * Decides whether the article of a session is due at `now`, from the exchange's
 * own `MarketSessionSpec` (its weekend days, holiday-aware `closeMinuteFor`, and
 * delayed-open `openMinuteFor`). Pure: it reads the clock only through `now`.
 *
 * The close article is due from `closeDelayMinutes` after that day's actual close
 * (an early close counts) until the end of the local day; the pre-open note from
 * `preopenLeadMinutes` before that day's actual open until the open. Weekends and
 * a `closeMinuteFor` of `0` are skipped. The gate is a window, not a trigger: a
 * cron that fires twice is made safe by the article's unique key.
 *
 * Core carries no KRX holiday list (see `KR_REGULAR_OPEN_MINUTE`): pass a spec the
 * consumer built for KRX. Without a `closeMinuteFor` every weekday counts as a
 * session.
 *
 * @param spec - The exchange's session spec (`US_EQUITY_SESSION`, or the consumer's KRX spec).
 * @param market - Whose timing applies (`'us'` or `'kr'`).
 * @param session - `'close'` for the wrap-up, `'preopen'` for the pre-open note.
 * @param now - The instant to test.
 * @returns Whether the article is due, why, the local session date and the early-close flag.
 */
export function getMarketWrapSessionGate(
    spec: MarketSessionSpec,
    market: MarketWrapMarket,
    session: MarketWrapSession,
    now: Date
): MarketWrapSessionGate {
    if (spec.kind === 'always-open') {
        return {
            due: false,
            reason: 'always_open',
            sessionDate: now.toISOString().slice(0, 10),
            earlyClose: false,
            dueFromMinute: null,
        };
    }
    const parts = localSessionParts(now, spec.timeZone);
    const sessionDate = `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
    const closed = (reason: MarketWrapGateReason): MarketWrapSessionGate => ({
        due: false,
        reason,
        sessionDate,
        earlyClose: false,
        dueFromMinute: null,
    });
    if (spec.weekendDays.includes(parts.weekdayIndex)) return closed('weekend');
    const closeMinute = spec.closeMinuteFor?.(now) ?? spec.closeMinute;
    if (closeMinute === 0) return closed('holiday');
    const earlyClose = closeMinute < spec.closeMinute;
    const timing = MARKET_WRAP_TIMING[market];
    const openMinute = sessionOpenMinute(spec, now);
    const dueFromMinute =
        session === 'close'
            ? closeMinute + timing.closeDelayMinutes
            : openMinute - timing.preopenLeadMinutes;
    const minute = parts.minutesOfDay;
    const reason: MarketWrapGateReason =
        minute < dueFromMinute
            ? 'too_early'
            : session === 'preopen' && minute >= openMinute
              ? 'session_started'
              : 'due';
    return {
        due: reason === 'due',
        reason,
        sessionDate,
        earlyClose,
        dueFromMinute,
    };
}
