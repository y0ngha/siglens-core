import { describe, expect, it } from 'vitest';
import {
    computeIntradaySession,
    detectEarlySessionEnd,
    type IntradaySessionReading,
} from '@/domain/analysis/intradaySession';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar, MarketSessionSpec, Timeframe } from '@/domain/types';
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

describe('detectEarlySessionEnd', () => {
    // Six KRX sessions, Monday 2026-12-14 to Monday 2026-12-21, read after the last close.
    const AFTER = '2026-12-21T09:00:00Z';
    const krx = (step: number, now = AFTER, from = '2026-12-14'): Bar[] =>
        intradayBars({
            spec: KRX_SESSION,
            from,
            to: now.slice(0, 10),
            stepMinutes: step,
            now: new Date(now),
        });
    const clockUtc = (bar: Bar): string => iso(bar.time).slice(11);
    /** Drops what starts at or after 15:00 KST, as the recorded source does. */
    const cut = (bars: readonly Bar[]): Bar[] =>
        bars.filter(b => clockUtc(b) < '06:00');
    const detect = (
        bars: readonly Bar[],
        timeframe: Timeframe = '30Min',
        now = AFTER,
        spec: MarketSessionSpec = KRX_SESSION
    ) => detectEarlySessionEnd(bars, timeframe, spec, new Date(now));
    /** One bar stamped at 15:30 KST on `date`, price-only unless it has volume. */
    const closingPoint = (date: string, volume = 0): Bar => ({
        time: Date.parse(`${date}T06:30:00Z`) / 1000,
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume,
    });
    const withBars = (bars: readonly Bar[], extra: readonly Bar[]): Bar[] =>
        [...bars, ...extra].sort((a, b) => a.time - b.time);

    const EARLY = {
        timeZone: 'Asia/Seoul',
        lastBarEndMinute: 900,
        lastBarEndTime: '15:00',
        closeMinute: 930,
        closeTime: '15:30',
        closesDiffer: false,
        sessions: 6,
        finishedSessions: 6,
        closingPointLoaded: false,
    };

    it.each([
        ['5Min', 5, '05:55'],
        ['15Min', 15, '05:45'],
        ['30Min', 30, '05:30'],
        ['1Hour', 60, '05:00'],
    ] as const)(
        '%s: finds bars that end at 15:00 in every session, as plain JSON',
        (timeframe, step, lastStart) => {
            const bars = cut(krx(step));
            expect(clockUtc(bars[bars.length - 1])).toBe(lastStart);
            const early = detect(bars, timeframe);
            expect(early).toEqual(EARLY);
            expect(JSON.parse(JSON.stringify(early))).toEqual(early);
        }
    );

    it.each([
        ['5Min', 5],
        ['15Min', 15],
        ['30Min', 30],
        ['1Hour', 60],
    ] as const)('%s: is null when the sessions reach the close', (tf, step) =>
        expect(detect(krx(step), tf)).toBeNull()
    );

    it('needs three finished sessions', () => {
        const from = (date: string) => detect(cut(krx(30, AFTER, date)));
        expect(from('2026-12-17')?.sessions).toBe(3);
        expect(from('2026-12-18')).toBeNull();
        expect(detect([])).toBeNull();
    });

    /** The six sessions, those on `dates` loaded to the close and the others cut. */
    const fullOn = (dates: readonly string[], from?: string): Bar[] =>
        krx(30, AFTER, from).filter(
            b => dates.includes(dateUtc(b)) || clockUtc(b) < '06:00'
        );

    it('is null for a minority of early sessions among full ones', () => {
        expect(
            detect(
                fullOn(['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18'])
            )
        ).toBeNull();
    });

    it.each(['2026-12-14', '2026-12-16', '2026-12-21'])(
        'stays positive with one full session on %s and reports both counts',
        date =>
            expect(detect(fullOn([date]))).toEqual({
                ...EARLY,
                sessions: 5,
                finishedSessions: 6,
            })
    );

    it('stays positive when one session stops at another early minute', () => {
        const bars = cut(krx(30)).filter(
            b => dateUtc(b) !== '2026-12-14' || clockUtc(b) < '05:30'
        );
        expect(detect(bars)).toEqual({
            ...EARLY,
            sessions: 5,
            finishedSessions: 6,
        });
    });

    it('needs four fifths of the finished sessions', () => {
        // Four of five, then four of six.
        expect(detect(fullOn(['2026-12-16'], '2026-12-15'))).toMatchObject({
            sessions: 4,
            finishedSessions: 5,
        });
        expect(detect(fullOn(['2026-12-16', '2026-12-17']))).toBeNull();
    });

    it('needs all of three or four finished sessions', () => {
        expect(detect(fullOn([], '2026-12-16'))?.sessions).toBe(4);
        expect(detect(fullOn(['2026-12-18'], '2026-12-16'))).toBeNull();
        expect(detect(fullOn(['2026-12-18'], '2026-12-17'))).toBeNull();
    });

    it('does not read the closing point of a session that reaches the close', () => {
        const bars = withBars(fullOn(['2026-12-16']), [
            closingPoint('2026-12-16'),
        ]);
        expect(detect(bars)?.closingPointLoaded).toBe(false);
    });

    describe('around a U.S. half day (2026-12-24, 13:00 ET)', () => {
        const now = '2026-12-28T22:00:00Z';

        it('is null when every session reaches its own close', () => {
            expect(detect(usBars(now), '30Min', now, US)).toBeNull();
        });

        it('counts a full half day as a deviating session and leaves its close out', () => {
            const bars = usBars(now).filter(b => clockUtc(b) < '20:30');
            expect(bars.filter(b => dateUtc(b) === '2026-12-24')).toHaveLength(
                7
            );
            expect(detect(bars, '30Min', now, US)).toMatchObject({
                lastBarEndTime: '15:30',
                closeTime: '16:00',
                sessions: 9,
                finishedSessions: 10,
            });
            // Three early days and the half day: three of four.
            expect(
                detect(
                    bars.filter(b => dateUtc(b) >= '2026-12-22'),
                    '30Min',
                    now,
                    US
                )
            ).toBeNull();
        });

        it('is null without an exchange calendar too', () => {
            const { closeMinuteFor: _calendar, ...plain } = US;
            expect(detect(usBars(now), '30Min', now, plain)).toBeNull();
        });
    });

    it('reads a schedule without an exchange calendar', () => {
        const { closeMinuteFor: _calendar, ...plain } = KRX_SESSION;
        expect(detect(cut(krx(30)), '30Min', AFTER, plain)).toEqual(EARLY);
    });

    describe('the newest session', () => {
        const at = (now: string) => detect(cut(krx(30, now)), '30Min', now);

        it('is not counted while it is in progress', () => {
            expect(at('2026-12-21T03:10:00Z')).toEqual({
                ...EARLY,
                sessions: 5,
                finishedSessions: 5,
            });
        });

        it('counts from the minute of its close', () => {
            expect(at('2026-12-21T06:29:00Z')?.sessions).toBe(5);
            expect(at('2026-12-21T06:30:00Z')?.sessions).toBe(6);
        });

        it('is not counted when it lies after the clock', () => {
            // 18:00 KST on Friday 12-18: past the time of a close, but not of Monday's.
            expect(
                detect(cut(krx(30)), '30Min', '2026-12-18T09:00:00Z')?.sessions
            ).toBe(5);
        });
    });

    it.each([0, Number.NaN, Number.POSITIVE_INFINITY])(
        'reports a point at the close with volume %s without reading it as the close',
        volume => {
            const bars = withBars(cut(krx(30)), [
                closingPoint('2026-12-16', volume),
            ]);
            expect(detect(bars)).toEqual({
                ...EARLY,
                closingPointLoaded: true,
            });
        }
    );

    it('counts a session with volume at the close as one that reaches it', () => {
        const bars = withBars(cut(krx(30)), [closingPoint('2026-12-16', 1)]);
        expect(detect(bars)).toEqual({
            ...EARLY,
            sessions: 5,
            finishedSessions: 6,
        });
    });

    describe('a 5-minute day whose auction follows a window without trades', () => {
        const dates = [...new Set(krx(5).map(dateUtc))];
        const points = (volume: number): Bar[] =>
            dates.map(date => closingPoint(date, volume));

        it('is null when the bar at the close carries the auction volume', () => {
            expect(dates).toHaveLength(6);
            // The last continuous bar starts at 15:15 KST.
            const continuous = krx(5).filter(b => clockUtc(b) < '06:20');
            expect(
                detect(withBars(continuous, points(50_000)), '5Min')
            ).toBeNull();
        });

        it('is positive with price-only points and bars that end at 15:00', () => {
            expect(detect(withBars(cut(krx(5)), points(0)), '5Min')).toEqual({
                ...EARLY,
                closingPointLoaded: true,
            });
        });
    });

    it('is null when a session holds nothing but its closing point', () => {
        const dates = ['2026-12-14', '2026-12-15', '2026-12-16'];
        expect(
            detect(
                dates.map(date => closingPoint(date)),
                '30Min',
                '2026-12-16T09:00:00Z'
            )
        ).toBeNull();
    });

    it('takes the earliest close when the sessions close at different minutes', () => {
        const lateClose: ScheduledSession = {
            ...KRX_SESSION,
            // The first and the last counted session close one hour late.
            closeMinuteFor: day =>
                ['2026-12-14', '2026-12-21'].includes(
                    day.toISOString().slice(0, 10)
                )
                    ? 990
                    : 930,
        };
        expect(detect(cut(krx(30)), '30Min', AFTER, lateClose)).toEqual({
            ...EARLY,
            closesDiffer: true,
        });
    });

    it('places the end of a session that opens late on the same clock', () => {
        // 2026-12-22 opens at 10:00 KST.
        const now = '2026-12-22T09:00:00Z';
        expect(detect(cut(krx(60, now)), '1Hour', now)).toEqual({
            ...EARLY,
            sessions: 7,
            finishedSessions: 7,
        });
    });

    it('is null on a 24/7 market', () => {
        expect(detect(cut(krx(30)), '30Min', AFTER, CRYPTO_SESSION)).toBeNull();
    });

    it('is null on a 4-hour chart, whose bars would otherwise read as ending at 13:00', () => {
        const bars = krx(240).filter(b => clockUtc(b) === '00:00');
        expect(bars).toHaveLength(6);
        expect(detect(bars, '4Hour')).toBeNull();
    });

    it('is not moved by a live point inside an interval that has its bar', () => {
        const bars = cut(krx(5));
        const last = bars[bars.length - 1];
        // 14:57 KST, inside the 14:55 bar.
        expect(
            detect([...bars, { ...last, time: last.time + 120 }], '5Min')
        ).toEqual(EARLY);
    });

    describe('hourly bars stamped on the clock in a session that opens at 09:30', () => {
        const now = '2026-12-18T22:00:00Z';
        const half = usBars(now);
        /** 10:00, 11:00 ... 15:00 ET (15:00 to 20:00 UTC). */
        const onTheHour = half.filter(b => iso(b.time).endsWith(':00'));
        const opening = half.filter(b => clockUtc(b) === '14:30');
        const shifted = (bars: readonly Bar[], minutes: number): Bar[] =>
            bars.map(b => ({ ...b, time: b.time + minutes * 60 }));
        const atClose = shifted(
            onTheHour.filter(b => clockUtc(b) === '20:00'),
            60
        );

        it.each([
            ['09:00, 10:00 ... 15:00', shifted(opening, -30)],
            ['09:30, 10:00 ... 15:00', opening],
            ['09:00, 10:00 ... 16:00', [...shifted(opening, -30), ...atClose]],
            ['09:30, 10:00 ... 16:00', [...opening, ...atClose]],
        ])('is null for %s', (_, extra) => {
            const bars = withBars(onTheHour, extra);
            expect(bars).toHaveLength(30 + extra.length);
            expect(detect(bars, '1Hour', now, US)).toBeNull();
        });

        it('reports the true end of a chart that stops early', () => {
            const bars = withBars(
                onTheHour.filter(b => clockUtc(b) < '20:00'),
                opening
            );
            // The last bar starts at 14:00 ET.
            expect(detect(bars, '1Hour', now, US)).toMatchObject({
                lastBarEndTime: '15:00',
                closeTime: '16:00',
                sessions: 5,
                finishedSessions: 5,
            });
        });

        it('reads bars stamped from the open on the session grid', () => {
            const grid = usBars(now, 60);
            expect(detect(grid, '1Hour', now, US)).toBeNull();
            expect(
                detect(
                    grid.filter(b => clockUtc(b) < '20:30'),
                    '1Hour',
                    now,
                    US
                )
            ).toMatchObject({ lastBarEndTime: '15:30', closeTime: '16:00' });
        });
    });

    it('is what the session reading carries, next to whether the prior close is a point at the close', () => {
        const bars = cut(krx(30));
        const plain = read(bars, AFTER, '30Min', KRX_SESSION);
        expect(plain.earlyEnd).toEqual(EARLY);
        expect(plain.prior?.closingBarLoaded).toBe(false);
        expect(plain.earlyEndTime).toBe('15:00');
        const closed = read(
            withBars(bars, [closingPoint('2026-12-18')]),
            AFTER,
            '30Min',
            KRX_SESSION
        );
        expect(closed.earlyEnd?.closingPointLoaded).toBe(true);
        expect(closed.prior?.closingBarLoaded).toBe(true);
        expect(read(krx(30), AFTER, '30Min', KRX_SESSION)).toMatchObject({
            earlyEnd: null,
            earlyEndTime: null,
        });
    });

    it("reads where the prior session's own bars end, whatever the others do", () => {
        const priorEnd = (bars: readonly Bar[]) =>
            read(bars, AFTER, '30Min', KRX_SESSION).prior?.earlyEndTime;
        expect(priorEnd(cut(krx(30)))).toBe('15:00');
        expect(priorEnd(krx(30))).toBeNull();
        expect(priorEnd(fullOn(['2026-12-18']))).toBeNull();
        expect(
            priorEnd(
                krx(30).filter(
                    b => dateUtc(b) !== '2026-12-18' || clockUtc(b) < '05:00'
                )
            )
        ).toBe('14:00');
    });
});
