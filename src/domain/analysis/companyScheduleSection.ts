import { isIsoDate } from '@/domain/agent/calendarPeriods';
import { weekdayName } from '@/domain/agent/turnClock';
import { MS_PER_DAY } from '@/domain/constants/time';
import { ANALYSIS_EVENT_HORIZON_MS } from '@/domain/expectations/analysisMarketContext';
import { localSessionParts } from '@/domain/session';
import type { MarketEvent, MarketSessionSpec, Timeframe } from '@/domain/types';

/** @internal Heading of the company-schedule section. */
export const COMPANY_SCHEDULE_HEADER = '## Company Schedule';

/** @internal Inputs of {@link formatCompanyScheduleSection}. */
export interface CompanyScheduleInput {
    /** `YYYY-MM-DD` report dates of this company, past and upcoming, any order. */
    readonly earningsDates: readonly string[] | undefined;
    readonly timeframe: Timeframe;
    /** The analysis instant. */
    readonly now: Date;
    /** Decides which calendar date `now` falls on; without a scheduled one it is the UTC date. */
    readonly session: MarketSessionSpec | undefined;
    /** The events the prompt prints: a report dated today points at the earnings news among them. */
    readonly printedEvents: readonly MarketEvent[];
}

/** UTC midnight of the calendar date an instant falls on in the listing's own time zone. */
function localDayMs(at: Date, session: MarketSessionSpec | undefined): number {
    const timeZone = session?.kind === 'scheduled' ? session.timeZone : 'UTC';
    const { year, month, day } = localSessionParts(at, timeZone);
    return Date.UTC(year, month - 1, day);
}

/**
 * @internal
 *
 * The next earnings report as a `## Company Schedule` section, or `''` when no report date falls
 * from today through the chart's horizon (`ANALYSIS_EVENT_HORIZON_MS` read as calendar days).
 *
 * The line carries the date and never a count of days: the analysis is served from the cache past
 * midnight, where "in N days" would be wrong and the date still holds. A string that is not a
 * real `YYYY-MM-DD` date is skipped.
 *
 * A report dated today is stated neither as upcoming nor as out. An `earnings` event of that day
 * among the printed ones does not settle it: the category also covers previews and the results of
 * peers (see `isCompanyEarningsEvent`), so the line only points at that news.
 */
export function formatCompanyScheduleSection({
    earningsDates = [],
    timeframe,
    now,
    session,
    printedEvents,
}: CompanyScheduleInput): string {
    const fromMs = localDayMs(now, session);
    const horizonDays = ANALYSIS_EVENT_HORIZON_MS[timeframe] / MS_PER_DAY;
    // `YYYY-MM-DD` strings sort in calendar order.
    const next = earningsDates
        .filter(isIsoDate)
        .toSorted()
        .find(date => Date.parse(date) >= fromMs);
    if (
        next === undefined ||
        (Date.parse(next) - fromMs) / MS_PER_DAY > horizonDays
    ) {
        return '';
    }
    const hasNewsToday = printedEvents.some(
        ({ category, publishedAt }) =>
            category === 'earnings' &&
            localDayMs(publishedAt, session) === fromMs
    );
    const report = `- Earnings report: ${next}`;
    const line =
        Date.parse(next) > fromMs
            ? `${report} (${weekdayName(new Date(next), 'UTC')}). It is inside this chart's horizon. Refer to it by this date; the time of day is not known.`
            : hasNewsToday
              ? `${report} (today). ## Market Events prints earnings news dated that day, which may be the report or a preview of it; the time of day is not known.`
              : `${report} (today). It may already be out; the time of day is not known.`;
    return [COMPANY_SCHEDULE_HEADER, line].join('\n');
}
