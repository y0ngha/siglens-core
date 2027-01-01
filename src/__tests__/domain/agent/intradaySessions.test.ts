import { describe, expect, it } from 'vitest';
import {
    computeSessionWindowStats,
    SESSION_WINDOW_SESSIONS,
    summarizeIntradaySessions,
    type SessionWindowOptions,
} from '@/domain/agent/intradaySessions';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar, MarketSessionSpec } from '@/domain/types';

const NY = 'America/New_York';
const SEOUL = 'Asia/Seoul';
const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;
const HALF_DAY_CLOSE = 13 * 60;

/** Epoch seconds of a wall clock whose UTC offset the test states itself. */
const at = (date: string, clock: string, offset: string): number =>
    Date.parse(`${date}T${clock}:00${offset}`) / 1000;
const instant = (date: string, clock: string, offset: string): Date =>
    new Date(at(date, clock, offset) * 1000);

const bar = (time: number, volume: number, price = 100): Bar => ({
    time,
    open: price,
    high: price + 1,
    low: price - 1,
    close: price + 0.5,
    volume,
});

/** New York standard time starts on 2026-11-01; every fixture date is in Oct-Nov 2026. */
const nyOffset = (date: string): string =>
    date < '2026-11-01' ? '-04:00' : '-05:00';

/** One regular session: bar i has volume `volume` and price 100 + i. */
const nySession = (
    date: string,
    stepMinutes: number,
    volume: number,
    closeMinute = CLOSE
): Bar[] => {
    const openAt = at(date, '09:30', nyOffset(date));
    return Array.from({ length: (closeMinute - OPEN) / stepMinutes }, (_, i) =>
        bar(openAt + i * stepMinutes * 60, volume, 100 + i)
    );
};

/** Ten sessions around the end of daylight time on Sunday 2026-11-01. */
const DST_DATES = [
    '2026-10-26',
    '2026-10-27',
    '2026-10-28',
    '2026-10-29',
    '2026-10-30',
    '2026-11-02',
    '2026-11-03',
    '2026-11-04',
    '2026-11-05',
    '2026-11-06',
];
/** Ten sessions of 5-minute bars; session n (from 1) trades n × 100 a bar. */
const FIVE_MINUTE = DST_DATES.flatMap((date, i) =>
    nySession(date, 5, (i + 1) * 100)
);
const AFTER_CLOSE = instant('2026-11-06', '16:30', '-05:00');

/** Twenty sessions to the half day of 2026-11-27; Thanksgiving (11-26) is closed. */
const NOVEMBER_DATES = [
    '2026-10-30',
    '2026-11-02',
    '2026-11-03',
    '2026-11-04',
    '2026-11-05',
    '2026-11-06',
    '2026-11-09',
    '2026-11-10',
    '2026-11-11',
    '2026-11-12',
    '2026-11-13',
    '2026-11-16',
    '2026-11-17',
    '2026-11-18',
    '2026-11-19',
    '2026-11-20',
    '2026-11-23',
    '2026-11-24',
    '2026-11-25',
    '2026-11-27',
];
const FIFTEEN_MINUTE = NOVEMBER_DATES.flatMap((date, i) =>
    nySession(
        date,
        15,
        (i + 1) * 10,
        date === '2026-11-27' ? HALF_DAY_CLOSE : CLOSE
    )
);

const windowOf = (
    bars: readonly Bar[],
    options: Partial<SessionWindowOptions>
) => {
    const stats = computeSessionWindowStats(bars, {
        timeZone: NY,
        from: '09:30',
        to: '10:00',
        sessions: 10,
        now: AFTER_CLOSE,
        sessionSpec: US_EQUITY_SESSION,
        ...options,
    });
    if (stats === null) throw new Error('expected window stats');
    return stats;
};

describe('summarizeIntradaySessions', () => {
    it('totals each of ten 5-minute sessions across the end of daylight time', () => {
        const sessions = summarizeIntradaySessions(FIVE_MINUTE, {
            timeZone: NY,
            sessions: 10,
            now: AFTER_CLOSE,
            sessionSpec: US_EQUITY_SESSION,
        });
        expect(sessions.map(s => s.date)).toEqual(DST_DATES);
        expect(sessions.map(s => s.volume)).toEqual(
            DST_DATES.map((_, i) => 78 * (i + 1) * 100)
        );
        expect(sessions.every(s => !s.inProgress)).toBe(true);
        expect(sessions[5]).toEqual({
            date: '2026-11-02',
            open: 100,
            high: 178,
            low: 99,
            close: 177.5,
            volume: 46_800,
            firstBarAt: at('2026-11-02', '09:30', '-05:00'),
            lastBarAt: at('2026-11-02', '15:55', '-05:00'),
            bars: 78,
            inProgress: false,
        });
    });

    it('keeps only the newest sessions of twenty 15-minute ones, the half day last', () => {
        const sessions = summarizeIntradaySessions(FIFTEEN_MINUTE, {
            timeZone: NY,
            sessions: 2,
            now: instant('2026-11-27', '13:00', '-05:00'),
            sessionSpec: US_EQUITY_SESSION,
        });
        expect(sessions).toMatchObject([
            { date: '2026-11-25', bars: 26, volume: 26 * 190 },
            {
                date: '2026-11-27',
                bars: 14,
                volume: 14 * 200,
                inProgress: false,
            },
        ]);
    });

    it('is in progress until the half-day close, and only on the newest session', () => {
        const sessions = summarizeIntradaySessions(FIFTEEN_MINUTE, {
            timeZone: NY,
            sessions: 2,
            now: instant('2026-11-27', '12:59', '-05:00'),
            sessionSpec: US_EQUITY_SESSION,
        });
        expect(sessions.map(s => s.inProgress)).toEqual([false, true]);
    });

    it.each([undefined, CRYPTO_SESSION])(
        'runs a session until local midnight without a scheduled session (%o)',
        sessionSpec => {
            const inProgressAt = (now: Date) =>
                summarizeIntradaySessions(FIVE_MINUTE, {
                    timeZone: NY,
                    sessions: 1,
                    now,
                    sessionSpec,
                })[0].inProgress;
            expect(inProgressAt(instant('2026-11-06', '23:59', '-05:00'))).toBe(
                true
            );
            expect(inProgressAt(instant('2026-11-07', '00:00', '-05:00'))).toBe(
                false
            );
        }
    );

    it('is in progress until the data reaches the close', () => {
        const inProgressWith = (dataAsOf?: Date) =>
            summarizeIntradaySessions(FIVE_MINUTE, {
                timeZone: NY,
                sessions: 1,
                now: AFTER_CLOSE,
                dataAsOf,
                sessionSpec: US_EQUITY_SESSION,
            })[0].inProgress;
        expect(inProgressWith(instant('2026-11-06', '15:59', '-05:00'))).toBe(
            true
        );
        expect(inProgressWith(instant('2026-11-06', '16:00', '-05:00'))).toBe(
            false
        );
        expect(inProgressWith()).toBe(false);
    });

    it('throws RangeError on an invalid `dataAsOf`', () => {
        expect(() =>
            summarizeIntradaySessions([], {
                timeZone: NY,
                sessions: 1,
                now: AFTER_CLOSE,
                dataAsOf: new Date(Number.NaN),
            })
        ).toThrow(RangeError);
    });

    it('uses the regular close when the calendar calls a day with bars closed', () => {
        const spec: MarketSessionSpec = {
            ...US_EQUITY_SESSION,
            closeMinuteFor: () => 0,
        } as MarketSessionSpec;
        const inProgressAt = (clock: string) =>
            summarizeIntradaySessions(FIVE_MINUTE, {
                timeZone: NY,
                sessions: 1,
                now: instant('2026-11-06', clock, '-05:00'),
                sessionSpec: spec,
            })[0].inProgress;
        expect(inProgressAt('15:59')).toBe(true);
        expect(inProgressAt('16:00')).toBe(false);
    });

    it('leaves out bars with a non-finite time, price or volume', () => {
        const [first, second, ...rest] = nySession('2026-11-06', 5, 100);
        const sessions = summarizeIntradaySessions(
            [
                { ...first, time: Number.NaN },
                { ...second, volume: Number.NaN },
                { ...rest[0], high: Number.POSITIVE_INFINITY },
                ...rest.slice(1),
            ],
            { timeZone: NY, sessions: 1, now: AFTER_CLOSE }
        );
        expect(sessions).toMatchObject([
            { bars: 75, volume: 7_500, open: 103 },
        ]);
    });

    it('is empty without bars', () => {
        expect(
            summarizeIntradaySessions([], {
                timeZone: NY,
                sessions: 5,
                now: AFTER_CLOSE,
            })
        ).toEqual([]);
    });

    it.each([0, -1, 1.5, Number.NaN])(
        'is empty when sessions is %s',
        sessions => {
            expect(
                summarizeIntradaySessions(FIVE_MINUTE, {
                    timeZone: NY,
                    sessions,
                    now: AFTER_CLOSE,
                })
            ).toEqual([]);
        }
    );

    it.each([
        ['with bars', FIVE_MINUTE],
        ['without bars', []],
    ])('throws RangeError on an unknown time zone %s', (_, bars) => {
        expect(() =>
            summarizeIntradaySessions(bars, {
                timeZone: 'Nowhere/Zone',
                sessions: 1,
                now: AFTER_CLOSE,
            })
        ).toThrow(RangeError);
    });
});

describe('computeSessionWindowStats', () => {
    it('totals the same wall-clock window on both sides of a clock change', () => {
        const { sessions } = windowOf(FIVE_MINUTE, {});
        expect(sessions.map(s => s.date)).toEqual(DST_DATES);
        expect(sessions.map(s => s.volume)).toEqual(
            DST_DATES.map((_, i) => 6 * (i + 1) * 100)
        );
        expect(sessions.map(s => s.firstBarAt)).toEqual(
            DST_DATES.map(date => at(date, '09:30', nyOffset(date)))
        );
        expect(sessions.every(s => s.complete)).toBe(true);
    });

    it('excludes a bar that starts at `to` and reports where the extremes were set', () => {
        const { sessions } = windowOf(FIVE_MINUTE, { sessions: 1 });
        expect(sessions).toEqual([
            {
                date: '2026-11-06',
                sessionDate: '2026-11-06',
                marketMinutes: 30,
                sessionOffsetMinutes: 0,
                bars: 6,
                volume: 6_000,
                open: 100,
                high: 106,
                highAt: at('2026-11-06', '09:55', '-05:00'),
                low: 99,
                lowAt: at('2026-11-06', '09:30', '-05:00'),
                close: 105.5,
                firstBarAt: at('2026-11-06', '09:30', '-05:00'),
                lastBarAt: at('2026-11-06', '09:55', '-05:00'),
                complete: true,
            },
        ]);
    });

    it('compares the newest window with the average and with the one before', () => {
        // 1000 against the mean of 100..900 (500) and against 900.
        expect(windowOf(FIVE_MINUTE, {}).comparison).toEqual({
            volumeVsAverage: 2,
            volumeVsPrevious: 1.11,
            sessionsCompared: 9,
            previousDate: '2026-11-05',
        });
    });

    it('has nothing to compare with one session', () => {
        expect(windowOf(FIVE_MINUTE, { sessions: 1 }).comparison).toEqual({
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 0,
            previousDate: null,
        });
    });

    it('gives no ratio on a base volume of 0', () => {
        const bars = [
            ...nySession('2026-11-05', 5, 0),
            ...nySession('2026-11-06', 5, 100),
        ];
        expect(windowOf(bars, {}).comparison).toMatchObject({
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 1,
            previousDate: '2026-11-05',
        });
    });

    it('keeps a session whose window bars are missing and leaves it out of the average', () => {
        const from = at('2026-11-05', '09:30', '-05:00');
        const bars = FIVE_MINUTE.filter(
            b => b.time < from || b.time >= from + 30 * 60
        );
        const { sessions, comparison } = windowOf(bars, {});
        expect(sessions[8]).toEqual({
            date: '2026-11-05',
            sessionDate: '2026-11-05',
            marketMinutes: 30,
            sessionOffsetMinutes: 0,
            bars: 0,
            volume: null,
            open: null,
            high: null,
            highAt: null,
            low: null,
            lowAt: null,
            close: null,
            firstBarAt: null,
            lastBarAt: null,
            complete: true,
        });
        // 1000 against the mean of 100..800 (450) and against 800.
        expect(comparison).toEqual({
            volumeVsAverage: 2.22,
            volumeVsPrevious: 1.25,
            sessionsCompared: 8,
            previousDate: '2026-11-04',
        });
    });

    it('stays complete and compared without its last bar, which `bars` shows', () => {
        const missing = at('2026-11-06', '09:55', '-05:00');
        const { sessions, comparison } = windowOf(
            FIVE_MINUTE.filter(b => b.time !== missing),
            {}
        );
        expect(sessions.at(-1)).toMatchObject({ bars: 5, complete: true });
        // 5 × 1000 against the mean of 6 × 100..900 (3000) and against 5400.
        expect(comparison).toEqual({
            volumeVsAverage: 1.67,
            volumeVsPrevious: 0.93,
            sessionsCompared: 9,
            previousDate: '2026-11-05',
        });
    });

    it('counts a bar that `to` falls inside whole', () => {
        const now = instant('2026-11-06', '09:40', '-05:00');
        const { sessions } = windowOf(
            FIFTEEN_MINUTE.filter(b => b.time * 1000 < now.getTime()),
            { to: '09:40', sessions: 1, now }
        );
        expect(sessions).toMatchObject([
            {
                date: '2026-11-06',
                marketMinutes: 10,
                bars: 1,
                volume: 60,
                complete: true,
            },
        ]);
    });

    it('is complete from the end of the window on', () => {
        const completeAt = (clock: string) =>
            windowOf(FIVE_MINUTE, {
                sessions: 1,
                now: instant('2026-11-06', clock, '-05:00'),
            }).sessions[0].complete;
        expect(completeAt('09:59')).toBe(false);
        expect(completeAt('10:00')).toBe(true);
    });

    it('does not compare a finished window without bars', () => {
        const from = at('2026-11-06', '09:30', '-05:00');
        const { sessions, comparison } = windowOf(
            FIVE_MINUTE.filter(b => b.time < from || b.time >= from + 30 * 60),
            {}
        );
        expect(sessions.at(-1)).toMatchObject({ bars: 0, complete: true });
        expect(comparison).toEqual({
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 0,
            previousDate: null,
        });
    });

    describe('with a delayed feed', () => {
        const krx: MarketSessionSpec = {
            kind: 'scheduled',
            timeZone: SEOUL,
            openMinute: 9 * 60,
            closeMinute: 15 * 60 + 30,
            weekendDays: [0, 6],
        };
        const dates = ['2026-11-04', '2026-11-05', '2026-11-06'];
        const now = instant('2026-11-06', '13:00', '+09:00');
        const dataAsOf = instant('2026-11-06', '12:40', '+09:00');
        /** 15-minute bars of volume 300; the 12:30 one holds 10 of its 15 minutes. */
        const bars = dates
            .flatMap(date =>
                Array.from({ length: 26 }, (_, i) =>
                    bar(at(date, '09:00', '+09:00') + i * 900, 300)
                )
            )
            .filter(b => b.time * 1000 < dataAsOf.getTime())
            .map((b, i, all) =>
                i === all.length - 1 ? { ...b, volume: 200 } : b
            );
        const options = {
            timeZone: SEOUL,
            from: '11:30',
            to: '12:45',
            now,
            sessionSpec: krx,
        };

        it('is not complete until the data reaches the end of the window', () => {
            const { sessions, comparison } = windowOf(bars, {
                ...options,
                dataAsOf,
            });
            expect(sessions.at(-1)).toMatchObject({
                date: '2026-11-06',
                bars: 5,
                volume: 1_400,
                complete: false,
            });
            expect(comparison).toEqual({
                volumeVsAverage: null,
                volumeVsPrevious: null,
                sessionsCompared: 0,
                previousDate: null,
            });
        });

        it('reads the bars as complete up to `now` when `dataAsOf` is omitted', () => {
            const { sessions, comparison } = windowOf(bars, options);
            expect(sessions.at(-1)?.complete).toBe(true);
            expect(comparison.volumeVsAverage).toBe(0.93);
        });

        it('does not take `dataAsOf` past `now`', () => {
            const { sessions } = windowOf(bars, {
                ...options,
                to: '13:15',
                dataAsOf: instant('2026-11-06', '14:00', '+09:00'),
            });
            expect(sessions.at(-1)?.complete).toBe(false);
        });
    });

    it('compares nothing while the newest window is running', () => {
        const { sessions, comparison } = windowOf(
            FIVE_MINUTE.filter(
                b => b.time < at('2026-11-06', '09:45', '-05:00')
            ),
            { now: instant('2026-11-06', '09:45', '-05:00') }
        );
        expect(sessions.at(-1)).toMatchObject({
            date: '2026-11-06',
            bars: 3,
            complete: false,
        });
        expect(comparison).toEqual({
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 0,
            previousDate: null,
        });
    });

    describe('which dates have a window', () => {
        it('starts with the window at its first minute, not before', () => {
            const newestAt = (clock: string) =>
                windowOf(FIVE_MINUTE, {
                    from: '15:00',
                    to: '16:00',
                    now: instant('2026-11-06', clock, '-05:00'),
                }).sessions.at(-1)?.date;
            expect(newestAt('14:59')).toBe('2026-11-05');
            expect(newestAt('15:00')).toBe('2026-11-06');
        });

        it.each([
            // The New York open is 23:30 in Seoul from 2026-11-02, 22:30 before.
            {
                from: '23:30',
                to: '00:00',
                date: '2026-11-02',
                bars: 6,
                // The October windows started an hour into the session.
                sessionsCompared: 0,
                volumeVsAverage: null,
                volumeVsPrevious: null,
            },
            {
                from: '22:30',
                to: '23:30',
                date: '2026-10-30',
                bars: 12,
                sessionsCompared: 4,
                volumeVsAverage: 2,
                volumeVsPrevious: 1.25,
            },
        ])(
            'keeps last night as the newest window at noon in Seoul ($from)',
            ({ from, to, date, bars, ...ratios }) => {
                const now = instant('2026-11-03', '12:00', '+09:00');
                const { sessions, comparison } = windowOf(
                    FIVE_MINUTE.filter(b => b.time * 1000 < now.getTime()),
                    { timeZone: SEOUL, from, to, now }
                );
                expect(sessions.at(-1)).toMatchObject({
                    date,
                    bars,
                    complete: true,
                });
                expect(comparison).toMatchObject(ratios);
            }
        );

        it('includes a day the calendar wrongly calls closed when it has bars', () => {
            const sessionSpec: MarketSessionSpec = {
                kind: 'scheduled',
                timeZone: NY,
                openMinute: OPEN,
                closeMinute: CLOSE,
                weekendDays: [0, 6],
                closeMinuteFor: now =>
                    now >= instant('2026-11-06', '00:00', '-05:00') ? 0 : CLOSE,
            };
            const { sessions, comparison } = windowOf(
                FIVE_MINUTE.filter(
                    b => b.time < at('2026-11-06', '11:00', '-05:00')
                ),
                {
                    from: '15:00',
                    to: '15:20',
                    now: instant('2026-11-06', '15:10', '-05:00'),
                    sessionSpec,
                }
            );
            expect(sessions.at(-1)).toMatchObject({
                date: '2026-11-06',
                marketMinutes: 20,
                bars: 0,
                complete: false,
            });
            expect(comparison).toMatchObject({
                volumeVsAverage: null,
                volumeVsPrevious: null,
            });
        });

        it('leaves out weekends and holidays without bars, and keeps a trading day without them', () => {
            const { sessions } = windowOf(
                FIFTEEN_MINUTE.filter(
                    b =>
                        b.time < at('2026-11-24', '00:00', '-05:00') ||
                        b.time >= at('2026-11-25', '00:00', '-05:00')
                ),
                {
                    sessions: 5,
                    now: instant('2026-11-29', '12:00', '-05:00'),
                }
            );
            expect(sessions.map(s => [s.date, s.bars])).toEqual([
                ['2026-11-20', 2],
                ['2026-11-23', 2],
                ['2026-11-24', 0],
                ['2026-11-25', 2],
                ['2026-11-27', 2],
            ]);
        });

        it('keeps a window outside the regular session only for its bars', () => {
            const auction = bar(at('2026-11-05', '16:00', '-05:00'), 7);
            const bars = [...FIVE_MINUTE, auction].sort(
                (a, b) => a.time - b.time
            );
            expect(
                windowOf(bars, { from: '16:00', to: '16:05' }).sessions
            ).toMatchObject([
                {
                    date: '2026-11-05',
                    sessionDate: '2026-11-05',
                    marketMinutes: 0,
                    volume: 7,
                },
            ]);
        });

        it('returns only windows with bars without a session', () => {
            const from = at('2026-11-05', '09:30', '-05:00');
            const { sessions, latestSessionDate } = windowOf(
                FIVE_MINUTE.filter(
                    b => b.time < from || b.time >= from + 30 * 60
                ),
                { sessions: 2, sessionSpec: undefined }
            );
            expect(sessions.map(s => [s.date, s.sessionOffsetMinutes])).toEqual(
                [
                    ['2026-11-04', null],
                    ['2026-11-06', null],
                ]
            );
            expect(latestSessionDate).toBeNull();
        });

        it('leaves out a window that starts before the first bar passed in', () => {
            const { sessions, comparison } = windowOf(
                FIVE_MINUTE.filter(
                    b => b.time >= at('2026-11-05', '09:45', '-05:00')
                ),
                { sessions: 2 }
            );
            expect(sessions.map(s => s.date)).toEqual(['2026-11-06']);
            expect(comparison.volumeVsPrevious).toBeNull();
        });

        it('measures the first bar against the open when the window starts earlier', () => {
            const early = {
                from: '09:00',
                to: '10:00',
                now: instant('2026-10-26', '12:00', '-04:00'),
            };
            expect(windowOf(FIVE_MINUTE, early).sessions).toMatchObject([
                { date: '2026-10-26', marketMinutes: 30, bars: 6 },
            ]);
            expect(windowOf(FIVE_MINUTE.slice(1), early).sessions).toEqual([]);
        });
    });

    describe('at the session close', () => {
        const halfDay = {
            from: '12:30',
            to: '13:30',
            sessions: 2,
            now: instant('2026-11-27', '13:00', '-05:00'),
        };

        it('ends the window at the half-day close', () => {
            expect(windowOf(FIFTEEN_MINUTE, halfDay).sessions).toMatchObject([
                { date: '2026-11-25', bars: 4, complete: true },
                { date: '2026-11-27', bars: 2, complete: true },
            ]);
        });

        it('is not complete a minute before the half-day close', () => {
            const now = instant('2026-11-27', '12:59', '-05:00');
            expect(
                windowOf(FIFTEEN_MINUTE, { ...halfDay, now }).sessions.at(-1)
                    ?.complete
            ).toBe(false);
        });

        it('does not compare a shortened window with whole ones', () => {
            const { sessions, comparison } = windowOf(FIFTEEN_MINUTE, {
                ...halfDay,
                sessions: 10,
            });
            expect(sessions.map(s => s.marketMinutes)).toEqual([
                ...Array<number>(9).fill(60),
                30,
            ]);
            expect(comparison).toEqual({
                volumeVsAverage: null,
                volumeVsPrevious: null,
                sessionsCompared: 0,
                previousDate: null,
            });
        });

        it('cannot tell the half day is over without the session', () => {
            const { sessions, latestSessionDate } = windowOf(FIFTEEN_MINUTE, {
                ...halfDay,
                sessionSpec: undefined,
            });
            expect(sessions.map(s => s.complete)).toEqual([true, false]);
            expect(latestSessionDate).toBeNull();
        });

        it('has no window after the close of a half day', () => {
            expect(
                windowOf(FIFTEEN_MINUTE, {
                    ...halfDay,
                    from: '14:00',
                    to: '15:00',
                    now: instant('2026-11-27', '16:00', '-05:00'),
                }).sessions.map(s => s.date)
            ).toEqual(['2026-11-24', '2026-11-25']);
        });

        /** Each session's last 30 minutes trade 1000 a bar, the rest 200. */
        const closingRush = NOVEMBER_DATES.flatMap(date => {
            const session = nySession(
                date,
                5,
                200,
                date === '2026-11-27' ? HALF_DAY_CLOSE : CLOSE
            );
            return session.map((b, i) =>
                i >= session.length - 6 ? { ...b, volume: 1_000 } : b
            );
        });

        it('does not compare the end of a half day with ordinary middays', () => {
            const { sessions, comparison } = windowOf(closingRush, {
                from: '12:30',
                to: '13:00',
                now: halfDay.now,
            });
            expect(sessions.slice(-2)).toMatchObject([
                { volume: 1_200, marketMinutes: 30, sessionOffsetMinutes: 180 },
                { volume: 6_000, marketMinutes: 30, sessionOffsetMinutes: 180 },
            ]);
            expect(comparison).toEqual({
                volumeVsAverage: null,
                volumeVsPrevious: null,
                sessionsCompared: 0,
                previousDate: null,
            });
        });

        it("does not average a half day's closing window into an ordinary midday", () => {
            // The Monday after the half day: 12:30-13:00 is midday again, and
            // Friday's same clock window was that session's closing rush.
            const monday = nySession('2026-11-30', 5, 200, CLOSE);
            const bars = [
                ...closingRush,
                ...monday.map((b, i) =>
                    i >= monday.length - 6 ? { ...b, volume: 1_000 } : b
                ),
            ];
            const { sessions, comparison } = windowOf(bars, {
                from: '12:30',
                to: '13:00',
                now: instant('2026-11-30', '16:30', '-05:00'),
            });
            expect(sessions.slice(-2)).toMatchObject([
                { date: '2026-11-27', volume: 6_000 },
                { date: '2026-11-30', volume: 1_200 },
            ]);
            expect(comparison).toEqual({
                volumeVsAverage: 1,
                volumeVsPrevious: 1,
                sessionsCompared: 8,
                previousDate: '2026-11-25',
            });
        });

        it('compares windows that all run to their own close', () => {
            const { comparison } = windowOf(closingRush, {
                from: '15:30',
                to: '16:00',
                now: instant('2026-11-25', '16:00', '-05:00'),
            });
            expect(comparison).toEqual({
                volumeVsAverage: 1,
                volumeVsPrevious: 1,
                sessionsCompared: 9,
                previousDate: '2026-11-24',
            });
        });
    });

    describe('in a zone other than the exchange', () => {
        const now = instant('2026-11-28', '12:00', '+09:00');

        it('dates a window that crosses midnight by its start', () => {
            const { sessions } = windowOf(FIFTEEN_MINUTE, {
                timeZone: SEOUL,
                from: '23:30',
                to: '01:15',
                sessions: 3,
                now,
            });
            expect(sessions).toMatchObject([
                { date: '2026-11-24', bars: 7, complete: true },
                { date: '2026-11-25', bars: 7, complete: true },
                {
                    date: '2026-11-27',
                    bars: 7,
                    firstBarAt: at('2026-11-27', '23:30', '+09:00'),
                    lastBarAt: at('2026-11-28', '01:00', '+09:00'),
                    complete: true,
                },
            ]);
        });

        it('includes the start and excludes the end after midnight', () => {
            const { sessions } = windowOf(FIFTEEN_MINUTE, {
                timeZone: SEOUL,
                from: '23:45',
                to: '00:15',
                sessions: 1,
                now,
            });
            expect(sessions).toMatchObject([
                {
                    bars: 2,
                    firstBarAt: at('2026-11-27', '23:45', '+09:00'),
                    lastBarAt: at('2026-11-28', '00:00', '+09:00'),
                },
            ]);
        });

        it('reads `00:00` as the midnight that ends the day', () => {
            const { sessions } = windowOf(FIFTEEN_MINUTE, {
                timeZone: SEOUL,
                from: '23:30',
                to: '00:00',
                sessions: 1,
                now,
            });
            expect(sessions).toMatchObject([
                { date: '2026-11-27', bars: 2, complete: true },
            ]);
        });

        it('names the exchange date of a window that overlaps no session', () => {
            const auction = bar(at('2026-11-05', '16:00', '-05:00'), 7);
            const { sessions } = windowOf(
                [...FIVE_MINUTE, auction].sort((a, b) => a.time - b.time),
                { timeZone: SEOUL, from: '06:00', to: '06:05', sessions: 1 }
            );
            expect(sessions).toMatchObject([
                {
                    date: '2026-11-06',
                    sessionDate: '2026-11-05',
                    marketMinutes: 0,
                    sessionOffsetMinutes: null,
                    volume: 7,
                },
            ]);
        });

        it('names the first of two sessions a window overlaps', () => {
            const noon = instant('2026-11-03', '12:00', '-05:00');
            const { sessions, latestSessionDate } = windowOf(
                FIVE_MINUTE.filter(
                    b =>
                        b.time >= at('2026-11-02', '09:30', '-05:00') &&
                        b.time * 1000 < noon.getTime()
                ),
                { from: '15:00', to: '10:00', sessions: 1, now: noon }
            );
            expect(sessions).toMatchObject([
                {
                    date: '2026-11-02',
                    sessionDate: '2026-11-02',
                    marketMinutes: 90,
                    sessionOffsetMinutes: 330,
                    // 12 bars of 600 on Monday and 6 of 700 on Tuesday.
                    bars: 18,
                    volume: 11_400,
                    lastBarAt: at('2026-11-03', '09:55', '-05:00'),
                    complete: true,
                },
            ]);
            expect(latestSessionDate).toBe('2026-11-03');
        });

        it('names the next exchange date for an overnight window in the exchange zone', () => {
            const { sessions } = windowOf(FIVE_MINUTE, {
                from: '23:30',
                to: '10:00',
                sessions: 1,
                now: instant('2026-11-03', '12:00', '-05:00'),
            });
            expect(sessions).toMatchObject([
                {
                    date: '2026-11-02',
                    sessionDate: '2026-11-03',
                    marketMinutes: 30,
                    sessionOffsetMinutes: 0,
                    bars: 6,
                },
            ]);
        });

        it('names the exchange date of a window after midnight', () => {
            const { sessions } = windowOf(FIFTEEN_MINUTE, {
                timeZone: SEOUL,
                from: '00:00',
                to: '02:00',
                sessions: 4,
                now,
            });
            // Thursday in New York is Thanksgiving, so Friday morning in Seoul has no window.
            expect(sessions.map(s => [s.date, s.sessionDate])).toEqual([
                ['2026-11-24', '2026-11-23'],
                ['2026-11-25', '2026-11-24'],
                ['2026-11-26', '2026-11-25'],
                ['2026-11-28', '2026-11-27'],
            ]);
        });

        it.each([
            { from: '00:00', to: '23:59' },
            { from: '05:00', to: '23:45' },
        ])(
            'is not complete while a later open falls inside $from-$to',
            ({ from, to }) => {
                const noon = instant('2026-11-03', '12:00', '+09:00');
                const { sessions } = windowOf(
                    FIVE_MINUTE.filter(b => b.time * 1000 < noon.getTime()),
                    { timeZone: SEOUL, from, to, now: noon }
                );
                expect(sessions.at(-1)).toMatchObject({
                    date: '2026-11-03',
                    sessionDate: '2026-11-02',
                    complete: false,
                });
            }
        );

        const evening = { timeZone: SEOUL, from: '22:30', to: '00:30' };

        it('does not compare across the end of daylight time', () => {
            const bars = DST_DATES.flatMap(date => nySession(date, 5, 100));
            const until = (date: string) =>
                windowOf(bars, {
                    ...evening,
                    now: instant(date, '12:00', '+09:00'),
                });
            const first = until('2026-11-03');
            expect(first.sessions.map(s => s.marketMinutes)).toEqual([
                120, 120, 120, 120, 120, 60,
            ]);
            expect(first.comparison.volumeVsAverage).toBeNull();
            expect(until('2026-11-04').comparison).toEqual({
                volumeVsAverage: 1,
                volumeVsPrevious: 1,
                sessionsCompared: 1,
                previousDate: '2026-11-02',
            });
        });

        describe('when the window keeps its length but moves inside the session', () => {
            /** 1000 a bar in the first 30 minutes, 200 after. */
            const openingRush = (date: string, offset: string) =>
                Array.from({ length: 78 }, (_, i) =>
                    bar(
                        at(date, '09:30', offset) + i * 300,
                        i < 6 ? 1_000 : 200
                    )
                );
            const autumn = DST_DATES.flatMap(date =>
                openingRush(date, nyOffset(date))
            );
            const none = {
                volumeVsAverage: null,
                volumeVsPrevious: null,
                sessionsCompared: 0,
                previousDate: null,
            };

            it('does not compare the open with an hour after it in November', () => {
                const { sessions, comparison } = windowOf(autumn, {
                    timeZone: SEOUL,
                    from: '23:30',
                    to: '00:00',
                    now: instant('2026-11-03', '12:00', '+09:00'),
                });
                expect(
                    sessions.map(s => [s.marketMinutes, s.sessionOffsetMinutes])
                ).toEqual([
                    ...Array.from({ length: 5 }, () => [30, 60]),
                    [30, 0],
                ]);
                expect(comparison).toEqual(none);
            });

            it('does not compare an hour in with the open in March', () => {
                const spring = [
                    ...[
                        '2026-03-02',
                        '2026-03-03',
                        '2026-03-04',
                        '2026-03-05',
                        '2026-03-06',
                    ].flatMap(date => openingRush(date, '-05:00')),
                    ...openingRush('2026-03-09', '-04:00'),
                ];
                const { sessions, comparison } = windowOf(spring, {
                    timeZone: SEOUL,
                    from: '23:30',
                    to: '00:00',
                    now: instant('2026-03-10', '12:00', '+09:00'),
                });
                expect(sessions.map(s => s.volume)).toEqual([
                    ...Array<number>(5).fill(6_000),
                    1_200,
                ]);
                expect(comparison).toEqual(none);
            });

            it('compares the sessions after the change with each other', () => {
                expect(
                    windowOf(autumn, {
                        timeZone: SEOUL,
                        from: '23:30',
                        to: '01:00',
                        now: instant('2026-11-05', '12:00', '+09:00'),
                    }).comparison
                ).toEqual({
                    volumeVsAverage: 1,
                    volumeVsPrevious: 1,
                    sessionsCompared: 2,
                    previousDate: '2026-11-03',
                });
            });
        });

        it('shows that the newest window is older than the latest session', () => {
            const { sessions, latestSessionDate } = windowOf(FIVE_MINUTE, {
                timeZone: SEOUL,
                from: '22:30',
                to: '23:30',
            });
            expect(sessions.at(-1)?.sessionDate).toBe('2026-10-30');
            expect(latestSessionDate).toBe('2026-11-06');
        });

        it('does not compare across the start of daylight time', () => {
            const springBars = [
                ['2026-03-05', '-05:00'],
                ['2026-03-06', '-05:00'],
                ['2026-03-09', '-04:00'],
            ].flatMap(([date, offset]) =>
                Array.from({ length: 78 }, (_, i) =>
                    bar(at(date, '09:30', offset) + i * 300, 100)
                )
            );
            const { sessions, comparison } = windowOf(springBars, {
                ...evening,
                now: instant('2026-03-10', '12:00', '+09:00'),
            });
            expect(sessions.map(s => [s.marketMinutes, s.complete])).toEqual([
                [60, true],
                [60, true],
                [120, true],
            ]);
            expect(comparison.volumeVsAverage).toBeNull();
        });
    });

    describe('around the clock', () => {
        /** 5-minute bars of volume 1 from 2026-10-30 to 2026-11-03, New York midnights. */
        const start = at('2026-10-30', '00:00', '-04:00');
        const end = at('2026-11-03', '00:00', '-05:00');
        const bars = Array.from({ length: (end - start) / 300 }, (_, i) =>
            bar(start + i * 300, 1)
        );

        const now = instant('2026-11-03', '00:00', '-05:00');

        it('counts a repeated hour twice', () => {
            const { sessions, comparison } = windowOf(bars, {
                from: '01:00',
                to: '02:00',
                now,
                sessionSpec: CRYPTO_SESSION,
            });
            expect(
                sessions.map(s => [s.date, s.bars, s.marketMinutes, s.complete])
            ).toEqual([
                ['2026-10-30', 12, 60, true],
                ['2026-10-31', 12, 60, true],
                ['2026-11-01', 24, 120, true],
                ['2026-11-02', 12, 60, true],
            ]);
            // The 120-minute window is not averaged in.
            expect(comparison).toEqual({
                volumeVsAverage: 1,
                volumeVsPrevious: 1,
                sessionsCompared: 2,
                previousDate: '2026-10-31',
            });
        });

        it('keeps a window without bars when the market never closes', () => {
            const hole = at('2026-11-02', '01:00', '-05:00');
            const { sessions } = windowOf(
                bars.filter(b => b.time < hole || b.time >= hole + 3600),
                {
                    from: '01:00',
                    to: '02:00',
                    now,
                    sessions: 1,
                    sessionSpec: CRYPTO_SESSION,
                }
            );
            expect(sessions).toMatchObject([
                { date: '2026-11-02', sessionDate: '2026-11-02', bars: 0 },
            ]);
        });

        it('has no session offset and no latest session when the market never closes', () => {
            const { sessions, latestSessionDate } = windowOf(bars, {
                from: '01:00',
                to: '02:00',
                now,
                sessions: 1,
                sessionSpec: CRYPTO_SESSION,
            });
            expect(sessions).toMatchObject([
                { date: '2026-11-02', bars: 12, sessionOffsetMinutes: null },
            ]);
            expect(latestSessionDate).toBeNull();
        });

        describe('on the day an hour is skipped', () => {
            const spring = at('2026-03-07', '00:00', '-05:00');
            const springEnd = at('2026-03-10', '00:00', '-04:00');
            const springBars = Array.from(
                { length: (springEnd - spring) / 300 },
                (_, i) => bar(spring + i * 300, 1)
            );
            const springWindow = (
                from: string,
                to: string,
                at_: Date = new Date(springEnd * 1000)
            ) =>
                windowOf(
                    springBars.filter(b => b.time * 1000 < at_.getTime()),
                    { from, to, now: at_, sessionSpec: CRYPTO_SESSION }
                ).sessions.map(s => [s.date, s.bars, s.complete]);

            it('adds nothing for the skipped hour', () => {
                expect(springWindow('01:30', '03:30')).toEqual([
                    ['2026-03-07', 24, true],
                    ['2026-03-08', 12, true],
                    ['2026-03-09', 24, true],
                ]);
            });

            it('ends a window at the change when `to` is skipped', () => {
                expect(
                    springWindow(
                        '01:00',
                        '02:00',
                        instant('2026-03-08', '01:10', '-05:00')
                    ).at(-1)
                ).toEqual(['2026-03-08', 2, false]);
                expect(
                    springWindow(
                        '01:00',
                        '02:00',
                        instant('2026-03-08', '03:00', '-04:00')
                    ).at(-1)
                ).toEqual(['2026-03-08', 12, true]);
            });

            it('has no window that falls wholly into the skipped hour', () => {
                expect(
                    springWindow('02:00', '03:00').map(([date]) => date)
                ).toEqual(['2026-03-07', '2026-03-09']);
            });
        });

        it('returns a midnight-crossing window from its start on', () => {
            const crossing = (clock: string) => {
                const until = instant('2026-11-02', clock, '-05:00');
                return windowOf(
                    bars.filter(b => b.time * 1000 < until.getTime()),
                    {
                        from: '23:30',
                        to: '01:15',
                        sessions: 1,
                        now: until,
                        sessionSpec: CRYPTO_SESSION,
                    }
                ).sessions;
            };
            expect(crossing('12:00')).toMatchObject([
                { date: '2026-11-01', bars: 21, complete: true },
            ]);
            expect(crossing('23:45')).toMatchObject([
                { date: '2026-11-02', bars: 3, complete: false },
            ]);
        });
    });

    describe('with `dates`', () => {
        const none = {
            volumeVsAverage: null,
            volumeVsPrevious: null,
            sessionsCompared: 0,
            previousDate: null,
        };
        const withoutWindowBars = (date: string): Bar[] => {
            const from = at(date, '09:30', nyOffset(date));
            return FIVE_MINUTE.filter(
                b => b.time < from || b.time >= from + 30 * 60
            );
        };
        const datesAndBars = (stats: ReturnType<typeof windowOf>) =>
            stats.sessions.map(s => [s.date, s.sessionDate, s.bars]);

        it('returns only the requested sessions, oldest first, without repeats', () => {
            const { sessions } = windowOf(FIVE_MINUTE, {
                dates: ['2026-11-06', '2026-10-27', '2026-11-06'],
            });
            expect(sessions.map(s => [s.sessionDate, s.volume])).toEqual([
                ['2026-10-27', 1_200],
                ['2026-11-06', 6_000],
            ]);
        });

        it('compares two sessions that are not the latest', () => {
            const { sessions, comparison, latestSessionDate } = windowOf(
                FIVE_MINUTE,
                { dates: ['2026-10-28', '2026-11-04'] }
            );
            expect(sessions.map(s => s.volume)).toEqual([1_800, 4_800]);
            expect(comparison).toEqual({
                volumeVsAverage: 2.67,
                volumeVsPrevious: 2.67,
                sessionsCompared: 1,
                previousDate: '2026-10-28',
            });
            expect(latestSessionDate).toBe('2026-11-06');
        });

        it('averages the earlier two of three sessions', () => {
            // 5400 against the mean of 600 and 1800 and against 1800.
            expect(
                windowOf(FIVE_MINUTE, {
                    dates: ['2026-10-26', '2026-10-28', '2026-11-05'],
                }).comparison
            ).toEqual({
                volumeVsAverage: 4.5,
                volumeVsPrevious: 3,
                sessionsCompared: 2,
                previousDate: '2026-10-28',
            });
        });

        it('has nothing to compare one session with', () => {
            const stats = windowOf(FIVE_MINUTE, { dates: ['2026-11-04'] });
            expect(datesAndBars(stats)).toEqual([
                ['2026-11-04', '2026-11-04', 6],
            ]);
            expect(stats.comparison).toEqual(none);
        });

        it('leaves out a holiday and a weekend day', () => {
            expect(
                datesAndBars(
                    windowOf(FIFTEEN_MINUTE, {
                        dates: ['2026-11-25', '2026-11-26', '2026-11-28'],
                        now: instant('2026-11-29', '12:00', '-05:00'),
                    })
                )
            ).toEqual([['2026-11-25', '2026-11-25', 2]]);
        });

        it('keeps a trading day without bars and leaves it out of the comparison', () => {
            const { sessions, comparison } = windowOf(
                withoutWindowBars('2026-11-04'),
                { dates: ['2026-11-03', '2026-11-04', '2026-11-05'] }
            );
            expect(sessions[1]).toEqual({
                date: '2026-11-04',
                sessionDate: '2026-11-04',
                marketMinutes: 30,
                sessionOffsetMinutes: 0,
                bars: 0,
                volume: null,
                open: null,
                high: null,
                highAt: null,
                low: null,
                lowAt: null,
                close: null,
                firstBarAt: null,
                lastBarAt: null,
                complete: true,
            });
            // 5400 against 4200.
            expect(comparison).toEqual({
                volumeVsAverage: 1.29,
                volumeVsPrevious: 1.29,
                sessionsCompared: 1,
                previousDate: '2026-11-03',
            });
        });

        it('compares the later sessions when the oldest one has no bars', () => {
            const stats = windowOf(withoutWindowBars('2026-11-03'), {
                dates: ['2026-11-03', '2026-11-04', '2026-11-06'],
            });
            expect(stats.sessions.map(s => s.bars)).toEqual([0, 6, 6]);
            expect(stats.comparison).toEqual({
                volumeVsAverage: 1.25,
                volumeVsPrevious: 1.25,
                sessionsCompared: 1,
                previousDate: '2026-11-04',
            });
        });

        describe('while the latest window is running', () => {
            const now = instant('2026-11-06', '09:45', '-05:00');
            const bars = FIVE_MINUTE.filter(b => b.time * 1000 < now.getTime());

            it('gives no ratio when the latest session is requested', () => {
                const { sessions, comparison } = windowOf(bars, {
                    dates: ['2026-11-05', '2026-11-06'],
                    now,
                });
                expect(sessions.map(s => s.complete)).toEqual([true, false]);
                expect(comparison).toEqual(none);
            });

            it('compares the requested sessions that are over', () => {
                // 4800 against 4200.
                expect(
                    windowOf(bars, { dates: ['2026-11-03', '2026-11-04'], now })
                        .comparison
                ).toEqual({
                    volumeVsAverage: 1.14,
                    volumeVsPrevious: 1.14,
                    sessionsCompared: 1,
                    previousDate: '2026-11-03',
                });
            });
        });

        it('leaves out a session whose window has not started and a date to come', () => {
            const sessionsAt = (clock: string) =>
                windowOf(FIVE_MINUTE, {
                    from: '15:00',
                    to: '16:00',
                    dates: ['2026-11-05', '2026-11-06', '2026-11-09'],
                    now: instant('2026-11-06', clock, '-05:00'),
                }).sessions.map(s => s.sessionDate);
            expect(sessionsAt('14:59')).toEqual(['2026-11-05']);
            expect(sessionsAt('15:00')).toEqual(['2026-11-05', '2026-11-06']);
        });

        it('matches `sessionDate` for a window in a zone ahead of the exchange', () => {
            expect(
                datesAndBars(
                    windowOf(FIFTEEN_MINUTE, {
                        timeZone: SEOUL,
                        from: '00:00',
                        to: '02:00',
                        dates: ['2026-11-24', '2026-11-27'],
                        now: instant('2026-11-28', '12:00', '+09:00'),
                    })
                )
            ).toEqual([
                ['2026-11-25', '2026-11-24', 8],
                ['2026-11-28', '2026-11-27', 8],
            ]);
        });

        it('matches `sessionDate` for a window that crosses midnight into the next session', () => {
            expect(
                datesAndBars(
                    windowOf(FIVE_MINUTE, {
                        from: '23:30',
                        to: '10:00',
                        dates: ['2026-11-02', '2026-11-04'],
                    })
                )
            ).toEqual([
                ['2026-11-01', '2026-11-02', 6],
                ['2026-11-03', '2026-11-04', 6],
            ]);
        });

        describe('with the zones furthest apart', () => {
            const AHEAD = 'Pacific/Kiritimati'; // UTC+14
            const BEHIND = 'Etc/GMT+12'; // UTC-12
            const sessionIn = (
                timeZone: string,
                openMinute: number,
                closeMinute: number
            ): MarketSessionSpec => ({
                kind: 'scheduled',
                timeZone,
                openMinute,
                closeMinute,
                weekendDays: [0, 6],
            });

            it('finds a session three days after the window starts', () => {
                expect(
                    datesAndBars(
                        windowOf(
                            [bar(at('2026-11-05', '00:30', '+14:00'), 5)],
                            {
                                timeZone: BEHIND,
                                from: '23:30',
                                to: '23:00',
                                dates: ['2026-11-05'],
                                sessionSpec: sessionIn(AHEAD, 30, 60),
                            }
                        )
                    )
                ).toEqual([['2026-11-02', '2026-11-05', 1]]);
            });

            it('finds a session two days before the window starts', () => {
                expect(
                    datesAndBars(
                        windowOf(
                            [bar(at('2026-11-03', '22:00', '-12:00'), 5)],
                            {
                                timeZone: AHEAD,
                                from: '00:00',
                                to: '01:00',
                                dates: ['2026-11-03'],
                                sessionSpec: sessionIn(
                                    BEHIND,
                                    22 * 60,
                                    23 * 60
                                ),
                            }
                        )
                    )
                ).toEqual([['2026-11-05', '2026-11-03', 1]]);
            });
        });

        it('returns both windows that reach the same session first', () => {
            const { sessions } = windowOf(FIVE_MINUTE, {
                from: '12:00',
                to: '11:00',
                dates: ['2026-11-02'],
            });
            expect(sessions).toMatchObject([
                {
                    date: '2026-11-01',
                    sessionDate: '2026-11-02',
                    sessionOffsetMinutes: 0,
                    volume: 10_800,
                },
                {
                    date: '2026-11-02',
                    sessionDate: '2026-11-02',
                    sessionOffsetMinutes: 150,
                    volume: 41_400,
                },
            ]);
        });

        it('reaches past the ten newest windows', () => {
            const options = { now: instant('2026-11-27', '16:30', '-05:00') };
            const dates = ['2026-10-30', '2026-11-03'];
            expect(
                windowOf(FIFTEEN_MINUTE, options).sessions[0].sessionDate
            ).toBe('2026-11-13');
            const { sessions, comparison } = windowOf(FIFTEEN_MINUTE, {
                ...options,
                dates,
            });
            expect(sessions.map(s => [s.sessionDate, s.volume])).toEqual([
                ['2026-10-30', 20],
                ['2026-11-03', 60],
            ]);
            expect(comparison).toEqual({
                volumeVsAverage: 3,
                volumeVsPrevious: 3,
                sessionsCompared: 1,
                previousDate: '2026-10-30',
            });
        });

        it('leaves out dates before the first bar', () => {
            expect(
                datesAndBars(
                    windowOf(FIFTEEN_MINUTE, {
                        dates: ['2020-01-02', '2026-10-29', '2026-10-30'],
                    })
                )
            ).toEqual([['2026-10-30', '2026-10-30', 2]]);
        });

        it('leaves out a date whose window starts trading before the first bar, even with bars inside it', () => {
            expect(
                datesAndBars(
                    windowOf(
                        FIVE_MINUTE.filter(
                            b => b.time >= at('2026-11-05', '09:45', '-05:00')
                        ),
                        { dates: ['2026-11-05', '2026-11-06'] }
                    )
                )
            ).toEqual([['2026-11-06', '2026-11-06', 6]]);
        });

        it('returns no sessions when every date is before the first bar', () => {
            const stats = windowOf(FIVE_MINUTE, { dates: ['2020-01-02'] });
            expect(stats.sessions).toEqual([]);
            expect(stats.comparison).toEqual(none);
        });

        it('returns no sessions without bars', () => {
            expect(windowOf([], { dates: ['2026-11-06'] })).toEqual({
                sessions: [],
                comparison: none,
                latestSessionDate: null,
            });
        });

        it.each([0, SESSION_WINDOW_SESSIONS.max + 1, Number.NaN])(
            'ignores `sessions` of %s',
            sessions => {
                expect(
                    windowOf(FIVE_MINUTE, {
                        sessions,
                        dates: ['2026-11-05', '2026-11-06'],
                    }).sessions.map(s => s.sessionDate)
                ).toEqual(['2026-11-05', '2026-11-06']);
            }
        );

        it('counts distinct dates against the maximum', () => {
            expect(DST_DATES).toHaveLength(SESSION_WINDOW_SESSIONS.max);
            expect(
                windowOf(FIVE_MINUTE, {
                    dates: [...DST_DATES, DST_DATES[0]],
                }).sessions.map(s => s.sessionDate)
            ).toEqual(DST_DATES);
        });

        it.each([
            ['an empty list', { dates: [] }],
            [
                'too many distinct dates',
                { dates: [...DST_DATES, '2026-11-09'] },
            ],
            ['a wrong shape', { dates: ['2026-11-05', '2026-11-6'] }],
            ['a date that does not exist', { dates: ['2026-11-31'] }],
            ['an invalid window', { dates: ['2026-11-05'], from: '9:30' }],
        ])('is null for %s', (_, options) => {
            expect(
                computeSessionWindowStats(FIVE_MINUTE, {
                    timeZone: NY,
                    from: '09:30',
                    to: '10:00',
                    sessions: 5,
                    now: AFTER_CLOSE,
                    sessionSpec: US_EQUITY_SESSION,
                    ...options,
                })
            ).toBeNull();
        });

        it.each([
            ['a nested array', ['2026-11-06']],
            ['a number', 20261106],
            ['null', null],
        ])('is null when an element is %s', (_, element) => {
            expect(
                computeSessionWindowStats(FIVE_MINUTE, {
                    timeZone: NY,
                    from: '09:30',
                    to: '10:00',
                    sessions: 5,
                    dates: [
                        '2026-11-05',
                        element,
                    ] as unknown as readonly string[],
                    now: AFTER_CLOSE,
                    sessionSpec: US_EQUITY_SESSION,
                })
            ).toBeNull();
        });

        describe('omitted', () => {
            const newestTwo = {
                sessions: [
                    {
                        date: '2026-11-05',
                        sessionDate: '2026-11-05',
                        marketMinutes: 30,
                        sessionOffsetMinutes: 0,
                        bars: 6,
                        volume: 5_400,
                        open: 100,
                        high: 106,
                        highAt: at('2026-11-05', '09:55', '-05:00'),
                        low: 99,
                        lowAt: at('2026-11-05', '09:30', '-05:00'),
                        close: 105.5,
                        firstBarAt: at('2026-11-05', '09:30', '-05:00'),
                        lastBarAt: at('2026-11-05', '09:55', '-05:00'),
                        complete: true,
                    },
                    {
                        date: '2026-11-06',
                        sessionDate: '2026-11-06',
                        marketMinutes: 30,
                        sessionOffsetMinutes: 0,
                        bars: 6,
                        volume: 6_000,
                        open: 100,
                        high: 106,
                        highAt: at('2026-11-06', '09:55', '-05:00'),
                        low: 99,
                        lowAt: at('2026-11-06', '09:30', '-05:00'),
                        close: 105.5,
                        firstBarAt: at('2026-11-06', '09:30', '-05:00'),
                        lastBarAt: at('2026-11-06', '09:55', '-05:00'),
                        complete: true,
                    },
                ],
                comparison: {
                    volumeVsAverage: 1.11,
                    volumeVsPrevious: 1.11,
                    sessionsCompared: 1,
                    previousDate: '2026-11-05',
                },
                latestSessionDate: '2026-11-06',
            };

            it.each([
                ['left out', {}],
                ['`undefined`', { dates: undefined }],
            ])('returns the newest windows when %s', (_, options) => {
                // Serialized, so that the order of the fields is pinned too.
                expect(
                    JSON.stringify(
                        windowOf(FIVE_MINUTE, { sessions: 2, ...options })
                    )
                ).toBe(JSON.stringify(newestTwo));
            });

            it('matches the result for the same two dates', () => {
                expect(
                    windowOf(FIVE_MINUTE, {
                        dates: ['2026-11-05', '2026-11-06'],
                    })
                ).toEqual(newestTwo);
            });
        });
    });

    it('leaves out bars with a non-finite value', () => {
        const [first, ...rest] = nySession('2026-11-06', 5, 100);
        const { sessions } = windowOf(
            [
                ...nySession('2026-11-05', 5, 100),
                { ...first, volume: Number.NaN },
                ...rest,
            ],
            { sessions: 1 }
        );
        expect(sessions).toMatchObject([{ bars: 5, volume: 500 }]);
    });

    it('has no sessions without bars', () => {
        expect(windowOf([], {})).toEqual({
            sessions: [],
            comparison: {
                volumeVsAverage: null,
                volumeVsPrevious: null,
                sessionsCompared: 0,
                previousDate: null,
            },
            latestSessionDate: null,
        });
    });

    it.each([
        { from: '9:30' },
        { from: '24:00' },
        { to: '10:60' },
        { to: '' },
        { from: '10:00', to: '10:00' },
        { sessions: SESSION_WINDOW_SESSIONS.min - 1 },
        { sessions: SESSION_WINDOW_SESSIONS.max + 1 },
        { sessions: 1.5 },
    ])('is null for %o', options => {
        expect(
            computeSessionWindowStats(FIVE_MINUTE, {
                timeZone: NY,
                from: '09:30',
                to: '10:00',
                sessions: 5,
                now: AFTER_CLOSE,
                ...options,
            })
        ).toBeNull();
    });

    it.each([
        ['with bars', FIVE_MINUTE],
        ['without bars', []],
    ])('throws RangeError on an unknown time zone %s', (_, bars) => {
        expect(() => windowOf(bars, { timeZone: 'Nowhere/Zone' })).toThrow(
            RangeError
        );
    });
});
