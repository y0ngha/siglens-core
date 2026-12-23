import { describe, expect, it } from 'vitest';
import {
    computeRelativeVolume,
    volumeVsAverage,
} from '@/domain/analysis/relativeVolume';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar } from '@/domain/types';

const DAY = 86_400;
const HOUR = 3_600;
const sec = (iso: string) => Date.parse(iso) / 1000;

/** Bars ending at `lastTime`: 20 bars of 1,000, then 3,000, then 200 in the last bar. */
const series = (lastTime: number, step: number, count = 22): Bar[] =>
    Array.from({ length: count }, (_, i) => ({
        time: lastTime - (count - 1 - i) * step,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: i === count - 1 ? 200 : i === count - 2 ? 3_000 : 1_000,
    }));
const us = (iso: string) => ({
    session: US_EQUITY_SESSION,
    now: new Date(iso),
});

/** The 3,000 bar over twenty 1,000 bars. */
const PREVIOUS_BAR = 3;
/** The 200 bar over nineteen 1,000 bars and the 3,000 one. */
const LAST_BAR = 200 / 1_100;

describe('computeRelativeVolume', () => {
    // 2026-12-22 is a Tuesday; ET is UTC-5.
    const TUESDAY = sec('2026-12-22T00:00:00Z');

    describe('1Day', () => {
        it("skips today's bar while the regular session is still filling it", () => {
            expect(
                computeRelativeVolume(
                    series(TUESDAY, DAY),
                    '1Day',
                    us('2026-12-22T15:00:00Z')
                )
            ).toBeCloseTo(PREVIOUS_BAR, 9);
        });

        it("reads today's bar once the session has closed", () => {
            expect(
                computeRelativeVolume(
                    series(TUESDAY, DAY),
                    '1Day',
                    us('2026-12-22T21:00:00Z')
                )
            ).toBeCloseTo(LAST_BAR, 9);
        });

        it('honours an early close: 13:00 ET on 2026-12-24', () => {
            const bars = series(sec('2026-12-24T00:00:00Z'), DAY);
            expect(
                computeRelativeVolume(bars, '1Day', us('2026-12-24T17:59:00Z'))
            ).toBeCloseTo(PREVIOUS_BAR, 9);
            expect(
                computeRelativeVolume(bars, '1Day', us('2026-12-24T18:00:00Z'))
            ).toBeCloseTo(LAST_BAR, 9);
        });

        it('reads the last bar when it is from an earlier session', () => {
            expect(
                computeRelativeVolume(
                    series(TUESDAY - DAY, DAY),
                    '1Day',
                    us('2026-12-22T15:00:00Z')
                )
            ).toBeCloseTo(LAST_BAR, 9);
        });
    });

    describe('intraday', () => {
        const opened = sec('2026-12-22T15:30:00Z'); // 10:30 ET

        it('skips the bar until its own length has passed', () => {
            const bars = series(opened, HOUR);
            expect(
                computeRelativeVolume(bars, '1Hour', us('2026-12-22T16:29:59Z'))
            ).toBeCloseTo(PREVIOUS_BAR, 9);
            expect(
                computeRelativeVolume(bars, '1Hour', us('2026-12-22T16:30:00Z'))
            ).toBeCloseTo(LAST_BAR, 9);
        });

        it('a bar cut short by the close is finished at the close', () => {
            // The 13:30 ET 4Hour bar nominally runs to 17:30.
            const bars = series(sec('2026-12-22T18:30:00Z'), 4 * HOUR);
            expect(
                computeRelativeVolume(bars, '4Hour', us('2026-12-22T20:59:00Z'))
            ).toBeCloseTo(PREVIOUS_BAR, 9);
            expect(
                computeRelativeVolume(bars, '4Hour', us('2026-12-22T21:00:00Z'))
            ).toBeCloseTo(LAST_BAR, 9);
        });

        it('an extended-hours bar still filling is skipped although the regular session is closed', () => {
            // 08:00 ET pre-market and 17:00 ET after-hours bars.
            const pre = series(sec('2026-12-22T13:00:00Z'), HOUR);
            expect(
                computeRelativeVolume(pre, '1Hour', us('2026-12-22T13:05:00Z'))
            ).toBeCloseTo(PREVIOUS_BAR, 9);
            expect(
                computeRelativeVolume(pre, '1Hour', us('2026-12-22T14:00:00Z'))
            ).toBeCloseTo(LAST_BAR, 9);
            const after = series(sec('2026-12-22T22:00:00Z'), HOUR);
            expect(
                computeRelativeVolume(
                    after,
                    '1Hour',
                    us('2026-12-22T22:30:00Z')
                )
            ).toBeCloseTo(PREVIOUS_BAR, 9);
        });
    });

    it('1Week: the current week is finished after its last session', () => {
        // Week of Monday 2026-12-14; its last session closes Friday 21:00 UTC.
        const bars = series(sec('2026-12-14T00:00:00Z'), 7 * DAY);
        expect(
            computeRelativeVolume(bars, '1Week', us('2026-12-18T20:00:00Z'))
        ).toBeCloseTo(PREVIOUS_BAR, 9);
        expect(
            computeRelativeVolume(bars, '1Week', us('2026-12-18T21:00:00Z'))
        ).toBeCloseTo(LAST_BAR, 9);
    });

    it('24/7 session: a daily bar never closes, an hourly one does', () => {
        const at = (iso: string) => ({
            session: CRYPTO_SESSION,
            now: new Date(iso),
        });
        expect(
            computeRelativeVolume(
                series(TUESDAY, DAY),
                '1Day',
                at('2026-12-22T23:00:00Z')
            )
        ).toBeCloseTo(PREVIOUS_BAR, 9);
        expect(
            computeRelativeVolume(
                series(TUESDAY, HOUR),
                '1Hour',
                at('2026-12-22T01:00:00Z')
            )
        ).toBeCloseTo(LAST_BAR, 9);
    });

    describe('no reading', () => {
        const closed = us('2026-12-22T21:00:00Z');
        const open = us('2026-12-22T15:00:00Z');

        it('needs 21 finished bars', () => {
            expect(
                computeRelativeVolume(series(TUESDAY, DAY, 21), '1Day', closed)
            ).not.toBeNull();
            expect(
                computeRelativeVolume(series(TUESDAY, DAY, 21), '1Day', open)
            ).toBeNull();
            expect(
                computeRelativeVolume(series(TUESDAY, DAY, 20), '1Day', closed)
            ).toBeNull();
            expect(computeRelativeVolume([], '1Day', closed)).toBeNull();
        });

        it('is null when the average is 0 or a volume in the window is not finite', () => {
            const bars = series(TUESDAY, DAY);
            expect(
                computeRelativeVolume(
                    bars.map(b => ({ ...b, volume: 0 })),
                    '1Day',
                    closed
                )
            ).toBeNull();
            expect(
                computeRelativeVolume(
                    bars.map((b, i) => (i === 5 ? { ...b, volume: NaN } : b)),
                    '1Day',
                    closed
                )
            ).toBeNull();
        });
    });

    it('does not mutate its input', () => {
        const bars = series(TUESDAY, DAY);
        const copy = structuredClone(bars);
        computeRelativeVolume(bars, '1Day', us('2026-12-22T15:00:00Z'));
        expect(bars).toEqual(copy);
    });
});

describe('volumeVsAverage', () => {
    const prior = Array.from({ length: 20 }, () => 1_000);

    it('averages only the trailing 20 of a longer history', () => {
        expect(volumeVsAverage(1_500, [9e9, ...prior])).toBeCloseTo(1.5, 9);
    });

    it('is null for a missing last volume or a gap inside the window', () => {
        expect(volumeVsAverage(null, prior)).toBeNull();
        expect(volumeVsAverage(undefined, prior)).toBeNull();
        expect(volumeVsAverage(1_500, [...prior.slice(1), null])).toBeNull();
        // A gap older than the window does not matter.
        expect(volumeVsAverage(1_500, [null, ...prior])).toBeCloseTo(1.5, 9);
    });
});
