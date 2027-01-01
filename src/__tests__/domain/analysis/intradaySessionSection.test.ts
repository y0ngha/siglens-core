import { describe, expect, it } from 'vitest';
import {
    computeIntradaySession,
    type IntradaySessionReading,
} from '@/domain/analysis/intradaySession';
import { formatIntradaySessionBlock } from '@/domain/analysis/intradaySessionSection';
import { isRegularSessionOpen, US_EQUITY_SESSION } from '@/domain/session';
import type { Bar, EarlySessionEnd, Timeframe } from '@/domain/types';
import {
    intradayBars,
    KRX_SESSION,
    type ScheduledSession,
} from './fixtures/sessionBars';

const QUOTING = { dp: 2, krxTick: null } as const;
const HALF_HOUR = 1_800;

describe('formatIntradaySessionBlock', () => {
    const OPEN = Date.parse('2026-12-22T14:30:00Z') / 1000;
    const reading: IntradaySessionReading = {
        date: '2026-12-22',
        timeZone: 'America/New_York',
        closed: false,
        open: { price: 102, barTime: OPEN },
        openingBarLoaded: true,
        high: { price: 105, barTime: OPEN + HALF_HOUR },
        low: { price: 101, barTime: OPEN },
        barsLoaded: 6,
        barsTotal: 13,
        lastBarInProgress: true,
        prior: {
            date: '2026-12-21',
            high: 103,
            low: 98,
            close: 100,
            closingBarLoaded: false,
            earlyEndTime: null,
            adjacent: true,
        },
        openingRange: { minutes: 30, high: 104, low: 101, status: 'complete' },
        volumePace: { ratio: 1.5, sessions: 6, throughBarTime: OPEN },
        earlyEndTime: null,
        earlyEnd: null,
    };
    const DAILY = { value: 4, basis: 'daily' } as const;
    const format = (
        over: Partial<IntradaySessionReading> = {},
        price = 104.5,
        atr: Parameters<typeof formatIntradaySessionBlock>[2] = DAILY,
        dailyBars: readonly Bar[] = []
    ): string[] =>
        formatIntradaySessionBlock(
            { ...reading, ...over },
            price,
            atr,
            QUOTING,
            dailyBars
        );

    it('prints the block', () => {
        expect(format()).toEqual([
            '### Session (computed)',
            'Session 2026-12-22 (still open): 6 of 13 bars, the last one still forming. Open 102.00 (09:30 exchange time, 14:30 UTC); high 105.00 (10:00 exchange time, 15:00 UTC); low 101.00 (09:30 exchange time, 14:30 UTC).',
            'Prior session 2026-12-21: high 103.00, low 98.00, close 100.00.',
            "Opening gap: +2.00% against the prior session's last close, +0.50 times daily ATR(14) 4.00.",
            'Opening range (first 30 minutes): high 104.00, low 101.00; the snapshot price 104.50 is above it.',
            'Cumulative volume from the open through the 09:30 exchange time, 14:30 UTC bar: 1.50× the average of 6 earlier loaded sessions through the same point of their session.',
            'Descriptive only: every line in this block states what the loaded regular-session bars show; none was measured as a signal. It does not change the top-level trend, the plan, the entry zone or the stop.',
        ]);
    });

    it('says a session is closed, and prints no total it cannot prove', () => {
        expect(
            format({
                closed: true,
                lastBarInProgress: false,
                barsTotal: null,
            })[1]
        ).toContain('Session 2026-12-22 (closed): 6 bars. Open');
    });

    it.each([
        [104, 'inside'],
        [101, 'inside'],
        [104.01, 'above'],
        [100.99, 'below'],
        // Prints as 104.00, the range's own high.
        [104.004, 'inside'],
    ])('places a price of %f %s the opening range', (price, side) => {
        expect(format({}, price).join('\n')).toContain(` is ${side} it.`);
    });

    it('does not place the price against a range that is still forming', () => {
        const text = format({
            openingRange: {
                minutes: 30,
                high: 104,
                low: 101,
                status: 'forming',
            },
        }).join('\n');
        expect(text).toContain('low 101.00, still forming.');
        expect(text).not.toContain('the snapshot price');
    });

    it('says so when the opening bar is not loaded', () => {
        expect(format({ openingRange: null })).toContain(
            'Opening range: not available (the opening bar is not loaded).'
        );
    });

    it("names the chart's own ATR when there is no daily one", () => {
        expect(
            format({}, 104.5, { value: 0.5, basis: 'chart' }).join('\n')
        ).toContain(
            "+4.00 times this chart's own ATR(14) 0.500 (no daily ATR was supplied)."
        );
    });

    it.each([null, 0])(
        'prints the gap in percent alone for an ATR of %s',
        v => {
            expect(format({}, 104.5, { value: v, basis: 'chart' })).toContain(
                "Opening gap: +2.00% against the prior session's last close."
            );
        }
    );

    it('gives no gap when a session between the two is missing, and says why', () => {
        const text = format({
            prior: {
                date: '2026-12-18',
                high: 103,
                low: 98,
                close: 100,
                closingBarLoaded: false,
                earlyEndTime: null,
                adjacent: false,
            },
        }).join('\n');
        expect(text).toContain(
            'Prior session 2026-12-18 (the last one loaded: a scheduled session after it has no bars here, so no opening gap is given)'
        );
        expect(text).not.toContain('Opening gap:');
    });

    it('prints no gap against a close that rounds to nothing', () => {
        const prior = {
            date: '2026-12-21',
            high: 0.001,
            low: 0.001,
            close: 0.001,
            closingBarLoaded: false,
            earlyEndTime: null,
            adjacent: true,
        };
        expect(format({ prior }).join('\n')).not.toContain('Opening gap:');
    });

    it('leaves out the prior session and the volume line when there is none', () => {
        const text = format({ prior: null, volumePace: null }).join('\n');
        expect(text).not.toMatch(/Prior session 2|Opening gap|Cumulative/);
        expect(text).toContain('Opening range');
    });

    describe('when the bars stop early', () => {
        const EARLY: EarlySessionEnd = {
            timeZone: 'America/New_York',
            lastBarEndMinute: 930,
            lastBarEndTime: '15:30',
            closeMinute: 960,
            closeTime: '16:00',
            closesDiffer: false,
            sessions: 5,
            finishedSessions: 5,
            closingPointLoaded: false,
        };
        const PRIOR = {
            date: '2026-12-21',
            high: 103,
            low: 98,
            close: 100,
            closingBarLoaded: false,
            earlyEndTime: '15:30',
            adjacent: true,
        };
        const daily = (date: string, close: number): Bar => ({
            time: Date.parse(`${date}T00:00:00Z`) / 1000,
            open: 100,
            high: 110,
            low: 90,
            close,
            volume: 1,
        });
        const DAILY_BARS = [
            daily('2026-12-18', 90),
            daily('2026-12-21', 101),
            daily('2026-12-22', 95),
        ];

        it('says so after the prior session and names the early price as the base of the gap', () => {
            const block = format({ earlyEnd: EARLY, prior: PRIOR });
            expect(block).toHaveLength(8);
            expect(block[3]).toBe(
                "In all 5 finished sessions loaded here the bars end at 15:30 exchange time while the regular session closes at 16:00 exchange time. The bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of a finished session, say once that it runs to 15:30 exchange time; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close. The prior session's close in this block is the price of its last loaded bar, not the official close."
            );
            expect(block[4]).toBe(
                "Opening gap: +2.00% against the prior session's last loaded bar, which ends at 15:30 exchange time, not its official close, +0.50 times daily ATR(14) 4.00."
            );
        });

        it("measures the gap against the daily bar of the prior session's date", () => {
            expect(
                format(
                    { earlyEnd: EARLY, prior: PRIOR },
                    104.5,
                    DAILY,
                    DAILY_BARS
                )
            ).toContain(
                "Opening gap: +0.99% against the prior session's official close 101.00 (from the daily bars), +0.25 times daily ATR(14) 4.00."
            );
        });

        it.each([
            ['has no bar of that date', [DAILY_BARS[0], DAILY_BARS[2]]],
            [
                'has no usable price on that date',
                [daily('2026-12-21', 0), DAILY_BARS[2]],
            ],
            // It may have been read before the prior session closed.
            ['ends at that date', DAILY_BARS.slice(0, 2)],
        ])('keeps the early price when the daily series %s', (_, bars) => {
            expect(
                format({ earlyEnd: EARLY, prior: PRIOR }, 104.5, DAILY, bars)[4]
            ).toContain("+2.00% against the prior session's last loaded bar,");
        });

        it("names the end of the prior session's own bars, not the common one", () => {
            expect(
                format({
                    earlyEnd: EARLY,
                    prior: { ...PRIOR, earlyEndTime: '14:00' },
                })[4]
            ).toContain('last loaded bar, which ends at 14:00 exchange time,');
        });

        it('keeps the released wording for a prior session that reaches its close', () => {
            const block = format(
                {
                    earlyEnd: { ...EARLY, finishedSessions: 6 },
                    prior: { ...PRIOR, earlyEndTime: null },
                },
                104.5,
                DAILY,
                DAILY_BARS
            );
            expect(block[3]).toBe(
                'In 5 of the 6 finished sessions loaded here the bars end at 15:30 exchange time while the regular session closes at 16:00 exchange time. Their bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of one of those sessions, say once that it runs to 15:30 exchange time; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close.'
            );
            expect(block[4]).toBe(
                "Opening gap: +2.00% against the prior session's last close, +0.50 times daily ATR(14) 4.00."
            );
        });

        it('keeps the released wording when only the prior session ends early', () => {
            expect(format({ prior: PRIOR }, 104.5, DAILY, DAILY_BARS)).toEqual(
                format()
            );
        });

        it('does not read the daily bars when the sessions are loaded to the close', () => {
            expect(format({}, 104.5, DAILY, DAILY_BARS)).toEqual(format());
        });

        it('keeps the close of a prior session that has a point at its close', () => {
            const block = format(
                {
                    earlyEnd: { ...EARLY, closingPointLoaded: true },
                    prior: { ...PRIOR, closingBarLoaded: true },
                },
                104.5,
                DAILY,
                DAILY_BARS
            );
            expect(block[3]).toBe(
                'In all 5 finished sessions loaded here the bars end at 15:30 exchange time, apart from a price-only point at the close where one is loaded, while the regular session closes at 16:00 exchange time. The bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of a finished session, say once that it runs to 15:30 exchange time; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close.'
            );
            expect(block[4]).toBe(
                "Opening gap: +2.00% against the prior session's last close, +0.50 times daily ATR(14) 4.00."
            );
        });

        it.each([
            [
                'closed and ending with the others',
                { closed: true, earlyEndTime: '15:30' },
                'loaded here, the newest session among them, the bars end',
            ],
            [
                'closed and loaded to its close',
                { closed: true, earlyEndTime: null },
                'loaded here, the newest session not among them, the bars end',
            ],
            [
                'closed and ending at another early minute',
                { closed: true, earlyEndTime: '14:00' },
                'loaded here, the newest session not among them, the bars end',
            ],
            [
                'still open',
                { closed: false, earlyEndTime: '15:30' },
                'loaded here the bars end',
            ],
        ])(
            'says whether a newest session is counted when it is %s',
            (_, newest, expected) => {
                expect(
                    format({
                        ...newest,
                        earlyEnd: { ...EARLY, finishedSessions: 6 },
                    })[3]
                ).toContain(expected);
            }
        );

        it('does not name one close when the counted sessions close at different minutes', () => {
            expect(
                format({ earlyEnd: { ...EARLY, closesDiffer: true } })[3]
            ).toContain(
                'the regular session closes at 16:00 exchange time or later. The bars'
            );
        });

        it('says nothing about a prior close that is not printed', () => {
            expect(
                format({ earlyEnd: EARLY, prior: null }).join('\n')
            ).not.toContain("The prior session's close");
        });
    });
});

describe('the block rendered from bars', () => {
    const US = US_EQUITY_SESSION as ScheduledSession;
    const MINUTE = 60_000;

    /** Bars that trade 100 shares in every minute they cover, so equal ranges compare as 1.00. */
    const uniform = (
        spec: ScheduledSession,
        from: string,
        now: string,
        stepMinutes: number
    ): Bar[] =>
        intradayBars({
            spec,
            from,
            to: now.slice(0, 10),
            stepMinutes,
            now: new Date(now),
        }).map(bar => {
            const start = new Date(bar.time * 1000);
            // The close is what cuts a bar short: 13:00 or 16:00 ET, 15:30 KST.
            const minutes = Array.from(
                { length: stepMinutes },
                (_, m) => m
            ).filter(m =>
                isRegularSessionOpen(
                    spec,
                    new Date(start.getTime() + m * MINUTE)
                )
            ).length;
            return { ...bar, volume: 100 * minutes };
        });
    const isoOf = (bar: Bar): string =>
        new Date(bar.time * 1000).toISOString().slice(0, 16);

    const lines = (
        bars: readonly Bar[],
        now: string,
        timeframe: Timeframe,
        spec: ScheduledSession = US
    ): string[] => {
        const reading = computeIntradaySession(bars, timeframe, {
            session: spec,
            now: new Date(now),
        });
        if (reading === null) throw new Error('the fixture holds no session');
        return formatIntradaySessionBlock(
            reading,
            bars[bars.length - 1].close,
            { value: null, basis: 'chart' },
            QUOTING,
            []
        );
    };
    const startingWith = (block: string[], prefix: string): string[] =>
        block.filter(line => line.startsWith(prefix));

    it('compares equal minutes on an hourly chart around a half day', () => {
        const halfDay = '2026-11-27T18:05:00Z';
        // The half day's 12:30 bar covers 30 minutes, every earlier one 60: nothing to compare.
        expect(
            startingWith(
                lines(uniform(US, '2026-11-20', halfDay, 60), halfDay, '1Hour'),
                'Cumulative'
            )
        ).toEqual([]);
        const later = '2026-12-01T18:35:00Z';
        expect(
            startingWith(
                lines(uniform(US, '2026-11-20', later, 60), later, '1Hour'),
                'Cumulative'
            )
        ).toEqual([
            'Cumulative volume from the open through the 12:30 exchange time, 17:30 UTC bar: 1.00× the average of 5 earlier loaded sessions through the same point of their session.',
        ]);
    });

    it("calls the first loaded price that, and measures nothing from it, when today's opening bar is missing", () => {
        const now = '2026-12-22T17:10:00Z';
        const bars = uniform(US, '2026-12-14', now, 15).filter(
            b => isoOf(b) !== '2026-12-22T14:30'
        );
        const block = lines(bars, now, '15Min');
        expect(block[1]).toMatch(
            /^Session 2026-12-22 \(still open\): 10 of 26 bars, the last one still forming\. First loaded price [\d.]+ \(09:45 exchange time, 14:45 UTC\), not the session's open: the opening bar is not loaded; high /
        );
        expect(block.slice(3)).toEqual([
            'Opening range: not available (the opening bar is not loaded).',
            block[block.length - 1],
        ]);
    });

    it('does not average in a session whose bars stop early', () => {
        const now = '2026-12-22T20:05:00Z';
        const bars = uniform(US, '2026-12-14', now, 30).filter(
            b =>
                !isoOf(b).startsWith('2026-12-17') ||
                isoOf(b) < '2026-12-17T15:00'
        );
        expect(startingWith(lines(bars, now, '30Min'), 'Cumulative')).toEqual([
            'Cumulative volume from the open through the 14:30 exchange time, 19:30 UTC bar: 1.00× the average of 5 earlier loaded sessions through the same point of their session.',
        ]);
    });

    it('words a window with missing bars as missing data once the session has ended', () => {
        const now = '2026-12-22T22:00:00Z';
        const kept = ['2026-12-22T14:30', '2026-12-22T14:40'];
        const bars = uniform(US, '2026-12-22', now, 5)
            .filter(b => kept.includes(isoOf(b)))
            .map(b => ({ ...b, high: 101, low: 99 }));
        const block = lines(bars, now, '5Min');
        expect(block[1]).toContain(
            'Session 2026-12-22 (closed): 2 of 78 bars.'
        );
        expect(startingWith(block, 'Opening range')).toEqual([
            'Opening range (first 30 minutes): high 101.00, low 99.00, from the loaded bars only: some bars of that window are missing from the data.',
        ]);
    });

    describe('a closing-auction bar', () => {
        const now = '2026-12-21T06:31:00Z';
        const regular = uniform(KRX_SESSION, '2026-12-14', now, 30);
        /** One auction bar per day at 15:30 KST; `today` sizes the newest one. */
        const withAuctions = (today: number): Bar[] =>
            regular.flatMap(bar =>
                isoOf(bar).endsWith('T06:00')
                    ? [
                          bar,
                          {
                              ...bar,
                              time: bar.time + HALF_HOUR,
                              high: 200,
                              low: 150,
                              close: 160,
                              volume: isoOf(bar).startsWith('2026-12-21')
                                  ? today
                                  : 1_000,
                          },
                      ]
                    : [bar]
            );

        it("counts in the session's extremes, close and volume but not as a bar, and is finished", () => {
            const block = lines(withAuctions(5_000), now, '30Min', KRX_SESSION);
            expect(block[1]).toMatch(
                /^Session 2026-12-21 \(closed\): 13 of 13 bars\. Open .*; high 200\.00 \(15:30 exchange time, 06:30 UTC\); low /
            );
            expect(block[2]).toMatch(
                /^Prior session 2026-12-18: high 200\.00, low [\d.]+, close 160\.00\.$/
            );
            // 390 minutes at 100 shares each: (39,000 + 5,000) / (39,000 + 1,000).
            expect(startingWith(block, 'Cumulative')).toEqual([
                'Cumulative volume from the open through the 15:00 exchange time, 06:00 UTC bar: 1.10× the average of 5 earlier loaded sessions through the same point of their session.',
            ]);
        });

        it('is left out of an earlier session while the current one is still open', () => {
            const open = '2026-12-21T04:05:00Z';
            const bars = withAuctions(0).filter(
                b => b.time * 1000 < Date.parse(open)
            );
            expect(
                startingWith(lines(bars, open, '30Min', KRX_SESSION), 'Cumul')
            ).toEqual([
                'Cumulative volume from the open through the 12:30 exchange time, 03:30 UTC bar: 1.00× the average of 5 earlier loaded sessions through the same point of their session.',
            ]);
        });

        it('compares only with sessions that have one', () => {
            const bars = withAuctions(1_000).filter(
                b => isoOf(b) !== '2026-12-16T06:30'
            );
            expect(
                startingWith(lines(bars, now, '30Min', KRX_SESSION), 'Cumul')[0]
            ).toContain('1.00× the average of 4 earlier');
        });
    });

    describe('a Korean chart whose source stops at 15:00', () => {
        const now = '2026-12-21T09:00:00Z';
        const loaded = (step: number): Bar[] =>
            uniform(KRX_SESSION, '2026-12-14', now, step);
        const early = (step: number): Bar[] =>
            loaded(step).filter(bar => isoOf(bar).slice(11) < '06:00');

        it.each([
            ['5Min', 5, '72 of 78'],
            ['15Min', 15, '24 of 26'],
            ['30Min', 30, '12 of 13'],
            ['1Hour', 60, '6 of 7'],
        ] as const)(
            '%s: adds the line, whose times match the bars',
            (timeframe, step, count) => {
                const block = lines(early(step), now, timeframe, KRX_SESSION);
                expect(block[1]).toContain(
                    `Session 2026-12-21 (closed): ${count} bars.`
                );
                expect(startingWith(block, 'In all')).toEqual([
                    "In all 6 finished sessions loaded here the bars end at 15:00 exchange time while the regular session closes at 15:30 exchange time. The bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of a finished session, say once that it runs to 15:00 exchange time; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close. The prior session's close in this block is the price of its last loaded bar, not the official close.",
                ]);
            }
        );

        it('says that a newest session loaded to the close is not among them', () => {
            const bars = loaded(5).filter(
                bar =>
                    isoOf(bar).startsWith('2026-12-21') ||
                    isoOf(bar).slice(11) < '06:00'
            );
            expect(
                startingWith(lines(bars, now, '5Min', KRX_SESSION), 'In ')[0]
            ).toContain(
                'In 5 of the 6 finished sessions loaded here, the newest session not among them, the bars end at 15:00'
            );
        });

        it('counts a deviating session and keeps the notice', () => {
            const bars = loaded(5).filter(
                bar =>
                    isoOf(bar).startsWith('2026-12-16') ||
                    isoOf(bar).slice(11) < '06:00'
            );
            const block = lines(bars, now, '5Min', KRX_SESSION);
            expect(startingWith(block, 'In ')).toEqual([
                "In 5 of the 6 finished sessions loaded here, the newest session among them, the bars end at 15:00 exchange time while the regular session closes at 15:30 exchange time. Their bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of one of those sessions, say once that it runs to 15:00 exchange time; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close. The prior session's close in this block is the price of its last loaded bar, not the official close.",
            ]);
        });

        it.each([
            ['5Min', 5],
            ['15Min', 15],
            ['30Min', 30],
            ['1Hour', 60],
        ] as const)(
            '%s: a chart loaded to the close keeps its lines',
            (timeframe, step) => {
                const block = lines(loaded(step), now, timeframe, KRX_SESSION);
                expect(block.map(line => line.split(/[ :]/)[0])).toEqual([
                    '###',
                    'Session',
                    'Prior',
                    'Opening',
                    'Opening',
                    'Cumulative',
                    'Descriptive',
                ]);
                expect(startingWith(block, 'Opening gap')[0]).toMatch(
                    /^Opening gap: [+-][\d.]+% against the prior session's last close\.$/
                );
            }
        );
    });

    it('does not count a live point inside an hour that has its bar', () => {
        const now = '2026-12-21T05:37:40Z';
        const grid = uniform(KRX_SESSION, '2026-12-14', now, 60);
        const live: Bar = {
            ...grid[grid.length - 1],
            time: Date.parse('2026-12-21T05:37:12Z') / 1000,
            volume: 7,
        };
        const block = lines([...grid, live], now, '1Hour', KRX_SESSION);
        expect(block[1]).toContain(
            'Session 2026-12-21 (still open): 6 of 7 bars, the last one still forming.'
        );
        expect(startingWith(block, 'Cumulative')).toEqual([
            'Cumulative volume from the open through the 13:00 exchange time, 04:00 UTC bar: 1.00× the average of 5 earlier loaded sessions through the same point of their session.',
        ]);
    });
});
