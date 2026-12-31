import { describe, expect, it } from 'vitest';
import { aggregateBarsToHourly } from '@/domain/analysis/aggregateBarsToHourly';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar } from '@/domain/types';
import {
    intradayBars,
    KRX_SESSION,
    type ScheduledSession,
} from './fixtures/sessionBars';

const US = US_EQUITY_SESSION as ScheduledSession;
const iso = (bar: Bar): string =>
    new Date(bar.time * 1000).toISOString().slice(0, 16);
const bar = (at: string, close = 100): Bar => ({
    time: Date.parse(at) / 1000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 10,
});

describe('aggregateBarsToHourly', () => {
    it('counts the hours from the open and closes the last one at the bell', () => {
        const source = intradayBars({
            spec: US,
            from: '2026-12-21',
            to: '2026-12-22',
            stepMinutes: 30,
        });
        const hourly = aggregateBarsToHourly(source, US);
        expect(hourly).toHaveLength(14);
        expect(hourly.slice(0, 2).map(iso)).toEqual([
            '2026-12-21T14:30',
            '2026-12-21T15:30',
        ]);
        // 15:30-16:00 ET holds one source bar; the next session starts its own hour.
        expect(iso(hourly[6])).toBe('2026-12-21T20:30');
        expect(hourly[6].volume).toBe(source[12].volume);
        expect(iso(hourly[7])).toBe('2026-12-22T14:30');
        expect(hourly[0]).toMatchObject({
            open: source[0].open,
            close: source[1].close,
            high: Math.max(source[0].high, source[1].high),
            low: Math.min(source[0].low, source[1].low),
        });
    });

    it('keeps the 09:30 anchor across the daylight-saving change', () => {
        const hourly = aggregateBarsToHourly(
            intradayBars({
                spec: US,
                from: '2026-10-30',
                to: '2026-11-02',
                stepMinutes: 30,
            }),
            US
        );
        expect([iso(hourly[0]), iso(hourly[7])]).toEqual([
            '2026-10-30T13:30',
            '2026-11-02T14:30',
        ]);
    });

    it('starts at the delayed open of a late session', () => {
        const hourly = aggregateBarsToHourly(
            intradayBars({
                spec: KRX_SESSION,
                from: '2026-12-22',
                to: '2026-12-22',
                stepMinutes: 15,
            }),
            KRX_SESSION
        );
        expect(iso(hourly[0])).toBe('2026-12-22T01:00');
    });

    it('never mixes an after-hours bar into the last regular hour, and keeps pre-market hours apart', () => {
        const hourly = aggregateBarsToHourly(
            [
                bar('2026-12-22T14:00:00Z'),
                bar('2026-12-22T14:30:00Z'),
                bar('2026-12-22T20:30:00Z'),
                bar('2026-12-22T21:00:00Z'),
            ],
            US
        );
        expect(hourly.map(iso)).toEqual([
            '2026-12-22T13:30',
            '2026-12-22T14:30',
            '2026-12-22T20:30',
            '2026-12-22T21:00',
        ]);
    });

    it('uses the weekday close of a spec without an exchange calendar', () => {
        const { closeMinuteFor: _calendar, ...plain } = US;
        const hourly = aggregateBarsToHourly(
            [bar('2026-12-22T20:30:00Z'), bar('2026-12-22T21:00:00Z')],
            plain
        );
        expect(hourly).toHaveLength(2);
    });

    it('puts a point stamped between minutes into the hour it lies in', () => {
        const merged = (session: ScheduledSession | typeof CRYPTO_SESSION) =>
            aggregateBarsToHourly(
                [
                    bar('2026-12-21T05:00:00Z', 100),
                    bar('2026-12-21T05:37:12Z', 105),
                ],
                session
            );
        [KRX_SESSION, CRYPTO_SESSION].forEach(session =>
            expect(merged(session)).toEqual([
                {
                    time: Date.parse('2026-12-21T05:00:00Z') / 1000,
                    open: 100,
                    high: 106,
                    low: 99,
                    close: 105,
                    volume: 20,
                },
            ])
        );
    });

    it('uses UTC clock hours on a 24/7 market', () => {
        const hourly = aggregateBarsToHourly(
            [
                bar('2026-12-22T10:30:00Z'),
                bar('2026-12-22T10:45:00Z'),
                bar('2026-12-22T11:00:00Z'),
            ],
            CRYPTO_SESSION
        );
        expect(hourly.map(iso)).toEqual([
            '2026-12-22T10:00',
            '2026-12-22T11:00',
        ]);
    });

    it('returns nothing for no bars', () => {
        expect(aggregateBarsToHourly([], US)).toEqual([]);
    });
});
