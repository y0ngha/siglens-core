import { describe, expect, it } from 'vitest';
import {
    fiftyTwoWeekRange,
    loadedWindowSpan,
} from '@/domain/analysis/loadedWindow';
import { sessionKeyFor } from '@/domain/analysis/marketReference';
import { US_EQUITY_SESSION } from '@/domain/session';
import { FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS } from '@/domain/signals/constants';
import type { Bar } from '@/domain/types';
import { intradayBars, type ScheduledSession } from './fixtures/sessionBars';

const DAY = 86_400;
const LAST = Date.parse('2026-12-22T00:00:00Z') / 1000;
const US_KEY = sessionKeyFor('equity', 'USD');

/** A flat bar `daysAgo` before the last one. */
const at = (daysAgo: number, high = 101, low = 99): Bar => ({
    time: LAST - daysAgo * DAY,
    open: 100,
    high,
    low,
    close: 100,
    volume: 1,
});

describe('loadedWindowSpan', () => {
    it('counts the trading days of an intraday chart', () => {
        const bars = intradayBars({
            spec: US_EQUITY_SESSION as ScheduledSession,
            from: '2026-12-17',
            to: '2026-12-21',
            stepMinutes: 60,
        });
        const span = (b: Bar[]) =>
            loadedWindowSpan(b, '1Hour', 'equity', US_KEY);
        // Thursday, Friday, Monday.
        expect(span(bars)).toBe('3 trading days');
        expect(span(bars.slice(0, 2))).toBe('1 trading day');
    });

    it('counts calendar days on a 24/7 market', () => {
        expect(
            loadedWindowSpan(
                [at(1), at(0)],
                '1Hour',
                'crypto',
                sessionKeyFor('crypto', 'USD')
            )
        ).toBe('2 days');
    });

    it.each([
        [0, '1 day'],
        [20, '21 days'],
        [30, '1 month'],
        [729, '24 months'],
        [760, '2.1 years'],
        [1_826, '5 years'],
    ])('a daily chart reaching back %i days spans %s', (days, expected) => {
        const bars = days === 0 ? [at(0)] : [at(days), at(0)];
        expect(loadedWindowSpan(bars, '1Day', 'equity', US_KEY)).toBe(expected);
    });

    it('counts the whole last week of a weekly chart', () => {
        expect(loadedWindowSpan([at(0)], '1Week', 'equity', US_KEY)).toBe(
            '7 days'
        );
    });
});

describe('fiftyTwoWeekRange', () => {
    it('reads the extremes of the last 365 days, the last bar included', () => {
        const range = fiftyTwoWeekRange(
            [at(366, 900, 1), at(365, 150), at(100, 101, 50), at(0, 160)],
            'daily'
        );
        expect([range?.high.high, range?.low.low]).toEqual([160, 50]);
        expect(range?.last.time).toBe(LAST);
    });

    it('finds an extreme on the first bar of the window', () => {
        const range = fiftyTwoWeekRange([at(365, 150, 40), at(0)], 'daily');
        expect([range?.high.high, range?.low.low]).toEqual([150, 40]);
    });

    it('names the later bar on a tie', () => {
        const range = fiftyTwoWeekRange([at(360), at(10), at(0)], 'daily');
        expect([range?.high.time, range?.low.time]).toEqual([LAST, LAST]);
    });

    it('needs the coverage the 52-week signals need', () => {
        const range = (days: number) =>
            fiftyTwoWeekRange([at(days), at(0)], 'daily');
        expect(range(FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS)).not.toBeNull();
        expect(range(FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS - 1)).toBeNull();
    });

    it('reads the last 52 weekly bars, and nothing from 51', () => {
        const weeks = (n: number) =>
            Array.from({ length: n }, (_, i) =>
                at((n - 1 - i) * 7, i === 0 ? 500 : 101)
            );
        expect(fiftyTwoWeekRange(weeks(51), 'weekly')).toBeNull();
        expect(fiftyTwoWeekRange(weeks(52), 'weekly')?.high.high).toBe(500);
        expect(fiftyTwoWeekRange(weeks(53), 'weekly')?.high.high).toBe(101);
    });

    it('leaves out bars without usable prices', () => {
        const range = fiftyTwoWeekRange(
            [at(360), at(5, 999, 0), at(4, Number.NaN), at(0)],
            'daily'
        );
        expect([range?.high.high, range?.low.low]).toEqual([101, 99]);
    });

    it('is null without bars', () => {
        expect(fiftyTwoWeekRange([], 'daily')).toBeNull();
    });
});
