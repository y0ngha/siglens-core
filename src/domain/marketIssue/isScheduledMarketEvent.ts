import { MARKET_ISSUE_SCHEDULED_EVENT_NAMES } from '@/domain/marketIssue/constants';
import type { MarketWrapMarket } from '@/domain/marketWrap/types';

/**
 * Whether a calendar event is one of the major scheduled events of `market` that
 * pass the reaction gate of `evaluateMarketIssue` without a price move (the
 * `scheduled` input): FOMC, CPI and the jobs report for `'us'`; the Bank of Korea
 * rate decision (금통위) and FOMC for `'kr'`.
 *
 * Matches `MARKET_ISSUE_SCHEDULED_EVENT_NAMES` as case-insensitive substrings of
 * `eventName`. An empty name is never scheduled.
 *
 * @param market - Which market's list applies.
 * @param eventName - The calendar's name of the event.
 * @returns `true` when the event is on the market's list.
 */
export function isScheduledMarketEvent(
    market: MarketWrapMarket,
    eventName: string
): boolean {
    const name = eventName.trim().toLowerCase();
    if (name === '') return false;
    return MARKET_ISSUE_SCHEDULED_EVENT_NAMES[market].some(listed =>
        name.includes(listed)
    );
}
