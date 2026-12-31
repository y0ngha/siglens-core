import { describe, expect, it } from 'vitest';
import {
    computeIntradaySession,
    type IntradaySessionReading,
} from '@/domain/analysis/intradaySession';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar, Timeframe } from '@/domain/types';
import {
    intradayBars,
    KRX_SESSION,
    type ScheduledSession,
} from './fixtures/sessionBars';

const US = US_EQUITY_SESSION as ScheduledSession;

const iso = (unixSeconds: number): string =>
    new Date(unixSeconds * 1000).toISOString().slice(0, 16);
const dateUtc = (bar: Bar): string => iso(bar.time).slice(0, 10);

/** U.S. bars from Monday 2026-12-14, cut at `now`. */
const usBars = (now: string, stepMinutes = 30, from = '2026-12-14'): Bar[] =>
    intradayBars({
        spec: US,
        from,
        to: now.slice(0, 10),
        stepMinutes,
        now: new Date(now),
    });

function read(
    bars: readonly Bar[],
    now: string,
    timeframe: Timeframe = '30Min',
    session: ScheduledSession = US
): IntradaySessionReading {
    const reading = computeIntradaySession(bars, timeframe, {
        session,
        now: new Date(now),
    });
    if (reading === null) throw new Error('the fixture holds no session');
    return reading;
}

// Tuesday 2026-12-22, 12:10 ET: bars 09:30 ... 12:00, the last one forming.
const NOW = '2026-12-22T17:10:00Z';

describe('computeIntradaySession', () => {
    it('reads the current session and the one before it from the bars', () => {
        const bars = usBars(NOW);
        const today = bars.filter(b => dateUtc(b) === '2026-12-22');
        const prior = bars.filter(b => dateUtc(b) === '2026-12-21');
        const r = read(bars, NOW);
        expect(r).toMatchObject({
            date: '2026-12-22',
            closed: false,
            barsLoaded: 6,
            barsTotal: 13,
            lastBarInProgress: true,
            open: { price: today[0].open, barTime: today[0].time },
            prior: {
                date: '2026-12-21',
                high: Math.max(...prior.map(b => b.high)),
                low: Math.min(...prior.map(b => b.low)),
                close: prior[prior.length - 1].close,
                adjacent: true,
            },
        });
        expect(r.high.price).toBe(Math.max(...today.map(b => b.high)));
        expect(today.find(b => b.high === r.high.price)?.time).toBe(
            r.high.barTime
        );
        expect(r.low.price).toBe(Math.min(...today.map(b => b.low)));
        expect(today.find(b => b.low === r.low.price)?.time).toBe(
            r.low.barTime
        );
    });

    it('is closed exactly at the bell, and stays closed over the weekend', () => {
        const bars = usBars('2026-12-18T23:00:00Z');
        expect(read(bars, '2026-12-18T20:59:00Z').closed).toBe(false);
        const atBell = read(bars, '2026-12-18T21:00:00Z');
        expect(atBell).toMatchObject({
            closed: true,
            lastBarInProgress: false,
        });
        expect(read(bars, '2026-12-19T15:00:00Z').closed).toBe(true);
    });

    it('counts a half day by its own close', () => {
        const now = '2026-12-24T17:10:00Z';
        const r = read(usBars(now), now);
        expect(r.barsTotal).toBe(7);
        expect(read(usBars(now), '2026-12-24T18:00:00Z').closed).toBe(true);
    });

    it('counts the shortened last hourly bar', () => {
        expect(read(usBars(NOW, 60), NOW, '1Hour').barsTotal).toBe(7);
    });

    it('keeps the open and the prior session across the daylight-saving change', () => {
        const now = '2026-11-02T16:00:00Z';
        const r = read(usBars(now, 30, '2026-10-26'), now);
        expect(iso(r.open.barTime)).toBe('2026-11-02T14:30');
        expect(r.prior).toMatchObject({ date: '2026-10-30', adjacent: true });
        expect(r.volumePace?.sessions).toBe(5);
    });

    it('treats a holiday between two sessions as no gap in the data', () => {
        const now = '2026-12-28T16:00:00Z';
        expect(read(usBars(now), now).prior).toMatchObject({
            date: '2026-12-24',
            adjacent: true,
        });
    });

    it('sees a scheduled session that has no loaded bar', () => {
        const bars = usBars(NOW).filter(b => dateUtc(b) !== '2026-12-21');
        expect(read(bars, NOW).prior).toMatchObject({
            date: '2026-12-18',
            adjacent: false,
        });
    });

    it('claims neither a missing session nor a bar total without an exchange calendar', () => {
        const { closeMinuteFor: _calendar, ...plain } = US;
        const bars = usBars(NOW).filter(b => dateUtc(b) !== '2026-12-21');
        const r = read(bars, NOW, '30Min', plain);
        expect(r.prior?.adjacent).toBe(true);
        expect(r.barsTotal).toBeNull();
    });

    it('reads a Korean session on its own date, a late open included', () => {
        const krx = (now: string) =>
            read(
                intradayBars({
                    spec: KRX_SESSION,
                    from: '2026-12-14',
                    to: now.slice(0, 10),
                    stepMinutes: 30,
                    now: new Date(now),
                }),
                now,
                '30Min',
                KRX_SESSION
            );
        const late = krx('2026-12-22T03:10:00Z');
        expect(late).toMatchObject({ date: '2026-12-22', barsTotal: 11 });
        expect(iso(late.open.barTime)).toBe('2026-12-22T01:00');
        const afterHoliday = krx('2026-12-28T03:10:00Z');
        expect(afterHoliday.barsTotal).toBe(13);
        expect(afterHoliday.prior).toMatchObject({
            date: '2026-12-24',
            adjacent: true,
        });
    });

    it('ignores bars outside the regular session, on a weekend and without usable prices', () => {
        const bars = usBars(NOW);
        const stray = (at: string, over: Partial<Bar> = {}): Bar => ({
            ...bars[0],
            time: Date.parse(at) / 1000,
            high: 9_999,
            ...over,
        });
        const withStrays = [
            ...bars,
            stray('2026-12-19T15:00:00Z'),
            stray('2026-12-22T14:00:00Z'),
            stray('2026-12-22T21:30:00Z'),
            stray('2026-12-22T17:00:00Z', { low: 0 }),
        ].toSorted((a, b) => a.time - b.time);
        expect(read(withStrays, NOW)).toEqual(read(bars, NOW));
    });

    it('has no prior session when only one is loaded', () => {
        const r = read(usBars(NOW, 30, '2026-12-22'), NOW);
        expect(r.prior).toBeNull();
        expect(r.volumePace).toBeNull();
    });

    it('is absent on a 24/7 market, on longer timeframes and without a regular bar', () => {
        const clock = { session: US, now: new Date(NOW) };
        const bars = usBars(NOW);
        expect(
            computeIntradaySession(bars, '30Min', {
                ...clock,
                session: CRYPTO_SESSION,
            })
        ).toBeNull();
        (['4Hour', '1Day', '1Week'] as const).forEach(timeframe =>
            expect(computeIntradaySession(bars, timeframe, clock)).toBeNull()
        );
        expect(computeIntradaySession([], '30Min', clock)).toBeNull();
    });

    describe('opening range', () => {
        it('spans the first 30 minutes on a shorter chart', () => {
            const bars = usBars(NOW, 5);
            const window = bars
                .filter(b => dateUtc(b) === '2026-12-22')
                .slice(0, 6);
            expect(read(bars, NOW, '5Min').openingRange).toEqual({
                minutes: 30,
                high: Math.max(...window.map(b => b.high)),
                low: Math.min(...window.map(b => b.low)),
                status: 'complete',
            });
        });

        it('is the first bar on an hourly chart', () => {
            const bars = usBars(NOW, 60);
            const first = bars.find(b => dateUtc(b) === '2026-12-22');
            expect(read(bars, NOW, '1Hour').openingRange).toEqual({
                minutes: 60,
                high: first?.high,
                low: first?.low,
                status: 'complete',
            });
        });

        it('is complete once the clock reaches the end of the window', () => {
            const at = (now: string) =>
                read(usBars(now, 5), now, '5Min').openingRange?.status;
            expect(at('2026-12-22T14:59:00Z')).toBe('forming');
            expect(at('2026-12-22T15:00:00Z')).toBe('complete');
        });

        it('is null when the opening bar is not loaded, whatever else is', () => {
            const bars = usBars(NOW, 5).filter(
                b =>
                    dateUtc(b) !== '2026-12-22' ||
                    iso(b.time) >= '2026-12-22T14:35'
            );
            expect(read(bars, NOW, '5Min').openingRange).toBeNull();
        });
    });

    describe('cumulative volume', () => {
        /** Every bar trades 100, today's trade 150, so the ratio is 1.5 whenever the ranges match. */
        const flat = (bars: Bar[]): Bar[] =>
            bars.map(b => ({
                ...b,
                volume: dateUtc(b) === '2026-12-22' ? 150 : 100,
            }));

        it('compares through the last finished bar and counts the sessions', () => {
            const pace = read(flat(usBars(NOW)), NOW).volumePace;
            expect(pace?.ratio).toBeCloseTo(1.5, 9);
            expect(pace?.sessions).toBe(6);
            expect(iso(pace?.throughBarTime ?? 0)).toBe('2026-12-22T16:30');
        });

        it('needs three earlier sessions', () => {
            const pace = (from: string) =>
                read(usBars(NOW, 30, from), NOW).volumePace;
            expect(pace('2026-12-17')?.sessions).toBe(3);
            expect(pace('2026-12-18')).toBeNull();
        });

        it('leaves out a half day that closed before the compared bar', () => {
            const pace = (now: string) =>
                read(usBars(now, 30, '2026-12-21'), now).volumePace;
            // Mon-Thu are loaded; Thursday 12-24 closed at 13:00 ET.
            expect(pace('2026-12-28T18:00:00Z')?.sessions).toBe(4);
            expect(pace('2026-12-28T18:30:00Z')?.sessions).toBe(3);
        });

        it('leaves out a session with a hole before the compared minute', () => {
            const bars = flat(usBars(NOW)).filter(
                b =>
                    dateUtc(b) !== '2026-12-17' ||
                    iso(b.time) !== '2026-12-17T15:30'
            );
            const pace = read(bars, NOW).volumePace;
            expect(pace?.sessions).toBe(5);
            expect(pace?.ratio).toBeCloseTo(1.5, 9);
        });

        it('leaves out an oldest session that was loaded from mid-session', () => {
            const bars = flat(usBars(NOW)).slice(1);
            const pace = read(bars, NOW).volumePace;
            expect(pace?.sessions).toBe(5);
            expect(pace?.ratio).toBeCloseTo(1.5, 9);
        });

        it('leaves out a session that stops before the compared minute', () => {
            const bars = flat(usBars(NOW)).filter(
                b =>
                    dateUtc(b) !== '2026-12-17' ||
                    iso(b.time) < '2026-12-17T15:00'
            );
            const pace = read(bars, NOW).volumePace;
            expect(pace?.sessions).toBe(5);
            expect(pace?.ratio).toBeCloseTo(1.5, 9);
        });

        it("is null with a hole in the current session's own bars", () => {
            const bars = flat(usBars(NOW)).filter(
                b => iso(b.time) !== '2026-12-22T15:30'
            );
            expect(read(bars, NOW).volumePace).toBeNull();
        });

        it('is null before the first bar has finished', () => {
            const now = '2026-12-22T14:40:00Z';
            expect(read(usBars(now), now).volumePace).toBeNull();
        });

        it('is null when nothing traded in the earlier sessions', () => {
            const bars = usBars(NOW).map(b => ({ ...b, volume: 0 }));
            expect(read(bars, NOW).volumePace).toBeNull();
        });

        it("is null when today's volume is not a number, and drops an earlier session whose volume is not", () => {
            const broken = (date: string) =>
                usBars(NOW).map(b =>
                    dateUtc(b) === date ? { ...b, volume: Number.NaN } : b
                );
            expect(read(broken('2026-12-22'), NOW).volumePace).toBeNull();
            expect(read(broken('2026-12-18'), NOW).volumePace?.sessions).toBe(
                5
            );
        });
    });
});
