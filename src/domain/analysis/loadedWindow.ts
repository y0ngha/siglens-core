import {
    hasUsablePrices,
    isUsablePrice,
} from '@/domain/analysis/analysisUtils';
import type { SessionKey } from '@/domain/analysis/marketReference';
import { isDailyOrLonger } from '@/domain/constants/market';
import { DAYS_PER_WEEK, SECONDS_PER_DAY } from '@/domain/constants/time';
import { fiftyTwoWeekWindow } from '@/domain/signals/confirmed';
import type { AssetClass, Bar, Timeframe } from '@/domain/types';

const MONTHS_PER_YEAR = 12;
/** Mean Gregorian month (365.25 / 12). */
const DAYS_PER_MONTH = 30.4375;
/** Spans from here on read better in years ("5 years", not "60 months"). */
const YEARS_FROM_MONTHS = 25;
const YEAR_DECIMALS = 1;
/** Weekly bars in 52 weeks. */
const WEEKLY_BARS_PER_YEAR = 52;

const counted = (n: number, unit: string): string =>
    `${n} ${unit}${n === 1 ? '' : 's'}`;

/**
 * @internal
 *
 * How long the loaded bars reach back, for the `## Loaded Window` heading: the distinct trading
 * days an intraday chart holds (calendar days for a 24/7 market), and days, months or years
 * between the first and the last bar on a daily or weekly chart.
 *
 * @param bars - The chart's bars, oldest first; at least one.
 * @param sessionKey - The listing's session calendar (`sessionKeyFor`).
 */
export function loadedWindowSpan(
    bars: readonly Bar[],
    timeframe: Timeframe,
    assetClass: AssetClass,
    sessionKey: SessionKey
): string {
    if (!isDailyOrLonger(timeframe)) {
        return counted(
            new Set(bars.map(sessionKey)).size,
            assetClass === 'crypto' ? 'day' : 'trading day'
        );
    }
    // The last bar covers its own day or week, so a single bar spans one, not zero.
    const days =
        Math.round(
            (bars[bars.length - 1].time - bars[0].time) / SECONDS_PER_DAY
        ) + (timeframe === '1Week' ? DAYS_PER_WEEK : 1);
    const months = Math.round(days / DAYS_PER_MONTH);
    if (days < DAYS_PER_MONTH) return counted(days, 'day');
    if (months < YEARS_FROM_MONTHS) return counted(months, 'month');
    return `${Number((months / MONTHS_PER_YEAR).toFixed(YEAR_DECIMALS))} years`;
}

/** @internal The highest high and lowest low of 52 weeks, each with the bar it came from. */
export interface FiftyTwoWeekRange {
    readonly high: Bar;
    readonly low: Bar;
    /** The newest bar the range was read from. */
    readonly last: Bar;
}

/**
 * @internal
 *
 * The 52-week range up to and including the last bar, or `null` when the history does not cover
 * it. Daily bars use the time window and the minimum coverage of the 52-week signals
 * ({@link fiftyTwoWeekWindow}); weekly bars use the last 52 of them. Bars without usable prices
 * are left out.
 *
 * @param bars - Daily or weekly bars, oldest first (an intraday chart passes its daily series).
 */
export function fiftyTwoWeekRange(
    bars: readonly Bar[],
    barKind: 'daily' | 'weekly'
): FiftyTwoWeekRange | null {
    const usable = bars.filter(hasUsablePrices);
    const last = usable.at(-1);
    if (last === undefined) return null;
    const prior =
        barKind === 'daily'
            ? fiftyTwoWeekWindow(usable)
            : usable.length >= WEEKLY_BARS_PER_YEAR
              ? usable.slice(-WEEKLY_BARS_PER_YEAR, -1)
              : null;
    if (prior === null) return null;
    const window = [...prior, last];
    // On a tie the later bar is named, like the window high and low above it.
    return {
        high: window.reduce((h, bar) => (bar.high >= h.high ? bar : h)),
        low: window.reduce((l, bar) => (bar.low <= l.low ? bar : l)),
        last,
    };
}

/** @internal Where a price stands in the 52-week range. */
export interface FiftyTwoWeekPosition {
    /** `at_*` is the extreme itself; a price that only rounds to 0 or 100 percent is `inside`. */
    readonly place:
        'above_high' | 'at_high' | 'inside' | 'at_low' | 'below_low';
    /** Whole percent of the way from the low up to the high; `null` outside the range. */
    readonly percent: number | null;
    /** The nearer extreme by that percent (above 50, below 50), or `null` at exactly 50. */
    readonly nearer: 'high' | 'low' | null;
}

const PERCENT = 100;
const MIDWAY_PERCENT = 50;

/**
 * @internal
 *
 * The position of `close` between the 52-week low and high. Pass the prices as printed, so the
 * position matches the range line above it. The distances on that line have different bases (a
 * share of the high, a share of the low), so they cannot say which extreme is nearer; this can.
 *
 * @returns `null` for a close or an extreme that is not a usable price, or a range with no width.
 */
export function fiftyTwoWeekPosition(
    high: number,
    low: number,
    close: number
): FiftyTwoWeekPosition | null {
    if (![high, low, close].every(isUsablePrice) || high <= low) return null;
    if (close > high)
        return { place: 'above_high', percent: null, nearer: 'high' };
    if (close < low)
        return { place: 'below_low', percent: null, nearer: 'low' };
    const percent = Math.round((PERCENT * (close - low)) / (high - low));
    return {
        place: close === high ? 'at_high' : close === low ? 'at_low' : 'inside',
        percent,
        nearer:
            percent === MIDWAY_PERCENT
                ? null
                : percent > MIDWAY_PERCENT
                  ? 'high'
                  : 'low',
    };
}
