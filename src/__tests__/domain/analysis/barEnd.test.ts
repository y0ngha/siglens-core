import { describe, expect, it } from 'vitest';
import { barEndMs } from '@/domain/analysis/barEnd';
import { isLastBarFinished } from '@/domain/analysis/relativeVolume';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { MarketSessionSpec, Timeframe } from '@/domain/types';

const endOf = (
    stamp: string,
    timeframe: Timeframe,
    session?: MarketSessionSpec,
    includesExtendedHours?: boolean
): string =>
    new Date(
        barEndMs({ time: Date.parse(stamp) / 1000 }, timeframe, session, {
            includesExtendedHours,
        })
    ).toISOString();

describe('barEndMs', () => {
    it.each([
        ['1Day', '2026-12-18T00:00Z', '2026-12-18T21:00:00.000Z'],
        ['1Day', '2026-12-24T00:00Z', '2026-12-24T18:00:00.000Z'],
        ['1Day', '2026-07-01T00:00Z', '2026-07-01T20:00:00.000Z'],
        ['1Week', '2026-12-21T00:00Z', '2026-12-24T18:00:00.000Z'],
        ['4Hour', '2026-12-18T18:30Z', '2026-12-18T21:00:00.000Z'],
        ['1Hour', '2026-12-18T14:30Z', '2026-12-18T15:30:00.000Z'],
        // Pre-market bar, and the closing-auction bar stamped at the bell.
        ['1Hour', '2026-12-18T12:00Z', '2026-12-18T13:00:00.000Z'],
        ['5Min', '2026-12-18T21:00Z', '2026-12-18T21:00:00.000Z'],
    ] as [Timeframe, string, string][])(
        'U.S. %s bar of %s ends at %s',
        (timeframe, stamp, end) => {
            expect(endOf(stamp, timeframe, US_EQUITY_SESSION)).toBe(end);
        }
    );

    it('runs the whole length with extended hours, on a 24/7 market and without a session', () => {
        const stamp = '2026-12-18T20:30Z';
        const end = '2026-12-18T21:30:00.000Z';
        expect(endOf(stamp, '1Hour', US_EQUITY_SESSION, true)).toBe(end);
        expect(endOf(stamp, '1Hour', CRYPTO_SESSION)).toBe(end);
        expect(endOf(stamp, '1Hour')).toBe(end);
    });

    it('24/7: a daily bar ends with its UTC date and a weekly one at the next Monday, wherever it is stamped', () => {
        const stamp = '2026-12-16T15:00Z';
        expect(endOf(stamp, '1Day', CRYPTO_SESSION)).toBe(
            '2026-12-17T00:00:00.000Z'
        );
        expect(endOf(stamp, '1Week', CRYPTO_SESSION)).toBe(
            '2026-12-21T00:00:00.000Z'
        );
        expect(endOf(stamp, '1Day')).toBe('2026-12-17T15:00:00.000Z');
    });

    it('a week with no session ends as it starts, not at the close of the week before', () => {
        const closedWeek: MarketSessionSpec = {
            ...US_EQUITY_SESSION,
            closeMinuteFor: (at: Date) =>
                at >= new Date('2026-12-14T00:00Z') &&
                at < new Date('2026-12-21T00:00Z')
                    ? 0
                    : 960,
        } as MarketSessionSpec;
        expect(endOf('2026-12-14T00:00Z', '1Week', closedWeek)).toBe(
            '2026-12-14T00:00:00.000Z'
        );
    });

    it('falls back to the bar length when the spec schedules no session at all', () => {
        const never: MarketSessionSpec = {
            ...US_EQUITY_SESSION,
            weekendDays: [0, 1, 2, 3, 4, 5, 6],
        } as MarketSessionSpec;
        expect(endOf('2026-12-14T00:00Z', '1Day', never)).toBe(
            '2026-12-15T00:00:00.000Z'
        );
        expect(endOf('2026-12-14T00:00Z', '1Week', never)).toBe(
            '2026-12-21T00:00:00.000Z'
        );
    });

    it('is the instant the bar stops being in progress', () => {
        const bar = {
            time: Date.UTC(2026, 11, 18) / 1000,
            open: 1,
            high: 1,
            low: 1,
            close: 1,
            volume: 1,
        };
        const finishedAt = (ms: number): boolean =>
            isLastBarFinished(bar, '1Day', {
                session: US_EQUITY_SESSION,
                now: new Date(ms),
            });
        const end = barEndMs(bar, '1Day', US_EQUITY_SESSION);
        expect([finishedAt(end - 1), finishedAt(end)]).toEqual([false, true]);
    });
});
