import { describe, it, expect } from 'vitest';
import {
    AFTER_LAST_BAR_EVENT_LIMIT,
    MARKET_EVENT_LIMIT,
    mergeMarketEvents,
    printsRecentHighImpactEvent,
    selectMarketEvents,
    type EventChart,
} from '@/domain/analysis/marketEvents';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type {
    Bar,
    MarketEvent,
    MarketSessionSpec,
    Timeframe,
} from '@/domain/types';
import { KRX_SESSION } from './fixtures/sessionBars';

const START = 1_700_000_000;
const IV = 900; // 15분

/** 봉은 오래된 것부터. */
function makeBars(count: number): Bar[] {
    return Array.from({ length: count }, (_, i) => ({
        time: START + i * IV,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1000,
    }));
}

function event(
    barIndex: number,
    overrides: Partial<MarketEvent> = {}
): MarketEvent {
    return {
        publishedAt: new Date((START + barIndex * IV) * 1000),
        category: 'earnings',
        sentiment: 'bullish',
        impact: 'high',
        ...overrides,
    };
}

/** The events on the bars of a chart without a session. */
const onBars = (events: readonly MarketEvent[], bars: Bar[]): MarketEvent[] =>
    selectMarketEvents(events, { bars, timeframe: '15Min' }).onBars.map(
        placed => placed.event
    );

describe('selectMarketEvents', () => {
    it('봉 범위 밖 이벤트는 버린다', () => {
        const bars = makeBars(10);
        const tooOld = event(-5);
        const tooNew: MarketEvent = {
            ...event(0),
            publishedAt: new Date((START + 20 * IV) * 1000),
        };
        const inside = event(4);

        const selected = onBars([tooOld, tooNew, inside], bars);

        expect(selected).toHaveLength(1);
        expect(selected[0].publishedAt).toEqual(inside.publishedAt);
    });

    it('negligible / low 영향도는 버린다', () => {
        const bars = makeBars(10);
        const kept = [
            event(2, { impact: 'high' }),
            event(4, { impact: 'medium' }),
        ];
        const dropped = [
            event(6, { impact: 'low' }),
            event(8, { impact: 'negligible' }),
        ];

        const selected = onBars([...kept, ...dropped], bars);

        expect(selected.map(e => e.impact).toSorted()).toEqual([
            'high',
            'medium',
        ]);
    });

    it('상한 초과 시 impact 우선으로 자른다', () => {
        const bars = makeBars(30);
        // medium 을 오래된 쪽, high 를 최신 쪽에 둔다.
        const events = [
            ...Array.from({ length: 5 }, (_, i) =>
                event(i, { impact: 'medium' })
            ),
            ...Array.from({ length: 5 }, (_, i) =>
                event(10 + i, { impact: 'high' })
            ),
        ];

        const selected = onBars(events, bars);

        expect(selected).toHaveLength(MARKET_EVENT_LIMIT);
        // 최신순이 아니라 impact 가 1순위이므로 high 만 남아야 한다.
        expect(selected.every(e => e.impact === 'high')).toBe(true);
    });

    it('봉이 비었으면 빈 배열', () => {
        expect(onBars([event(0)], [])).toEqual([]);
    });

    it('반환 순서는 최신순', () => {
        const bars = makeBars(10);
        const selected = onBars([event(2), event(6), event(4)], bars);

        const times = selected.map(e => e.publishedAt.getTime());
        expect(times).toEqual([...times].toSorted((a, b) => b - a));
    });
});

/** Real length of one bar, written out so a wrong unit in the code cannot hide. */
const PERIOD_MINUTES: Record<Timeframe, number> = {
    '5Min': 5,
    '15Min': 15,
    '30Min': 30,
    '1Hour': 60,
    '4Hour': 240,
    '1Day': 24 * 60,
    '1Week': 7 * 24 * 60,
};

describe('without a session', () => {
    it.each(Object.entries(PERIOD_MINUTES) as [Timeframe, number][])(
        '%s: the last bar ends one bar length after its stamp',
        (timeframe, minutes) => {
            const time = Date.UTC(2026, 11, 14) / 1000;
            const chart = { bars: [{ ...makeBars(1)[0], time }], timeframe };
            const endMs = (time + minutes * 60) * 1000;
            const inside = event(0, { publishedAt: new Date(endMs - 1) });
            const after = event(0, { publishedAt: new Date(endMs) });
            const expected = {
                onBars: [{ event: inside, barIndex: 0 }],
                afterLastBar: [after],
            };
            expect(selectMarketEvents([after, inside], chart)).toEqual(
                expected
            );
            expect(
                selectMarketEvents([after, inside], {
                    ...chart,
                    session: CRYPTO_SESSION,
                })
            ).toEqual(expected);
        }
    );

    it('news in a gap between two bars stays on the bar before it', () => {
        const [first, second] = makeBars(2);
        const bars = [first, { ...second, time: second.time + 10 * IV }];
        const { onBars: placed } = selectMarketEvents([event(5)], {
            bars,
            timeframe: '15Min',
        });
        expect(placed.map(({ barIndex }) => barIndex)).toEqual([0]);
    });
});

describe('with a session: a bar ends at the close of its session', () => {
    const barsAt = (...stamps: string[]): Bar[] =>
        stamps.map(stamp => ({
            ...makeBars(1)[0],
            time: Date.parse(stamp) / 1000,
        }));
    /** Bars back from the last one (`0` is the last bar), or `after`. */
    const placeOf = (
        iso: string,
        chart: Omit<EventChart, 'session'> & { session?: MarketSessionSpec }
    ): number | 'after' => {
        const { onBars: placed, afterLastBar } = selectMarketEvents(
            [event(0, { publishedAt: new Date(iso) })],
            { session: US_EQUITY_SESSION, ...chart }
        );
        return afterLastBar.length === 1
            ? 'after'
            : chart.bars.length - 1 - placed[0].barIndex;
    };

    // 2026-12-18 is a Friday; New York is at UTC-5.
    describe('1Day', () => {
        const friday = barsAt('2026-12-17T00:00Z', '2026-12-18T00:00Z');
        const monday = barsAt('2026-12-18T00:00Z', '2026-12-21T00:00Z');
        const daily = (iso: string, bars: Bar[], session?: MarketSessionSpec) =>
            placeOf(iso, {
                bars,
                timeframe: '1Day',
                ...(session === undefined ? {} : { session }),
            });

        it.each([
            ['the bell', '2026-12-18T20:59:59Z', 0],
            ['the first instant after it', '2026-12-18T21:00:00Z', 'after'],
            ['earnings at 16:05 ET', '2026-12-18T21:05:00Z', 'after'],
            ['08:00 ET, before the open', '2026-12-18T13:00:00Z', 0],
            ['16:05 ET the evening before', '2026-12-17T21:05:00Z', 0],
            ['the session before', '2026-12-17T18:00:00Z', 1],
        ] as const)('%s', (_, iso, place) => {
            expect(daily(iso, friday)).toBe(place);
        });

        it('weekend and Friday-night news belongs to Monday once its bar is loaded', () => {
            expect(daily('2026-12-19T15:00:00Z', monday)).toBe(0);
            expect(daily('2026-12-18T21:05:00Z', monday)).toBe(0);
            expect(daily('2026-12-18T20:00:00Z', monday)).toBe(1);
        });

        it('a half day ends at 13:00 ET', () => {
            const halfDay = barsAt('2026-12-23T00:00Z', '2026-12-24T00:00Z');
            expect(daily('2026-12-24T17:59:59Z', halfDay)).toBe(0);
            expect(daily('2026-12-24T18:00:00Z', halfDay)).toBe('after');
        });

        it('Korea: 08:00 KST the next morning is after the bar, 15:29 KST is on it', () => {
            expect(daily('2026-12-18T06:29:00Z', friday, KRX_SESSION)).toBe(0);
            expect(daily('2026-12-18T06:30:00Z', friday, KRX_SESSION)).toBe(
                'after'
            );
            expect(daily('2026-12-18T23:00:00Z', friday, KRX_SESSION)).toBe(
                'after'
            );
        });
    });

    it.each([
        ['1Hour', ['2026-12-18T19:30Z', '2026-12-18T20:30Z']],
        ['4Hour', ['2026-12-18T14:30Z', '2026-12-18T18:30Z']],
    ] as [Timeframe, string[]][])(
        "%s: the close cuts the session's last bar short",
        (timeframe, stamps) => {
            const chart = { bars: barsAt(...stamps), timeframe };
            expect(placeOf('2026-12-18T20:59:00Z', chart)).toBe(0);
            expect(placeOf('2026-12-18T21:05:00Z', chart)).toBe('after');
        }
    );

    it('overnight news belongs to the first bar of the next session', () => {
        const chart = {
            bars: barsAt(
                '2026-12-17T20:30Z',
                '2026-12-18T14:30Z',
                '2026-12-18T15:30Z'
            ),
            timeframe: '1Hour' as const,
        };
        expect(placeOf('2026-12-17T21:05:00Z', chart)).toBe(1);
        expect(placeOf('2026-12-18T13:00:00Z', chart)).toBe(1);
        expect(placeOf('2026-12-17T20:59:00Z', chart)).toBe(2);
    });

    it('extended-hours bars run their whole length past the close', () => {
        const chart = {
            bars: barsAt('2026-12-18T20:30Z'),
            timeframe: '1Hour' as const,
        };
        expect(
            placeOf('2026-12-18T21:05:00Z', {
                ...chart,
                includesExtendedHours: true,
            })
        ).toBe(0);
    });

    it("1Week: the week ends with its last session's close", () => {
        const bars = barsAt('2026-12-07T00:00Z', '2026-12-14T00:00Z');
        const weekly = (iso: string, series = bars) =>
            placeOf(iso, { bars: series, timeframe: '1Week' });
        expect(weekly('2026-12-16T22:00:00Z')).toBe(0);
        expect(weekly('2026-12-18T20:59:00Z')).toBe(0);
        expect(weekly('2026-12-19T15:00:00Z')).toBe('after');
        expect(weekly('2026-12-12T15:00:00Z')).toBe(0);
        // Christmas closes the Friday of this week: it ends with the half day before.
        const holidayWeek = barsAt('2026-12-21T00:00Z');
        expect(weekly('2026-12-24T17:59:00Z', holidayWeek)).toBe(0);
        expect(weekly('2026-12-24T18:00:00Z', holidayWeek)).toBe('after');
    });
});

describe('events after the last bar', () => {
    const after = (events: MarketEvent[]) =>
        selectMarketEvents(events, { bars: makeBars(3), timeframe: '15Min' })
            .afterLastBar;

    it('are cut by impact first and listed newest first', () => {
        const earnings = event(10, { impact: 'high' });
        const [a, b, c] = [11, 12, 13].map(i => event(i, { impact: 'medium' }));
        const selected = after([a, earnings, c, b]);
        expect(selected).toHaveLength(AFTER_LAST_BAR_EVENT_LIMIT);
        expect(selected).toEqual([c, b, earnings]);
    });

    it('leave out low and negligible impact', () => {
        expect(
            after([
                event(10, { impact: 'low' }),
                event(11, { impact: 'negligible' }),
            ])
        ).toEqual([]);
    });
});

describe('mergeMarketEvents', () => {
    const titled = (headline?: string) => event(1, { headline });

    it('returns the candidates untouched without fresh events, repeats included', () => {
        const candidates = [event(1), event(1)];
        expect(mergeMarketEvents(candidates, [])).toBe(candidates);
    });

    it.each([
        ['neither has a headline', [event(1)], [event(1)], [event(1)]],
        ['the same headline', [titled('A')], [titled(' A\n')], [titled('A')]],
        [
            'only the candidate has one',
            [titled('A')],
            [event(1)],
            [titled('A')],
        ],
        [
            'only the fresh one has one',
            [event(1)],
            [titled('A')],
            [titled('A')],
        ],
        [
            'a blank headline counts as none',
            [titled('\u200B')],
            [titled('A')],
            [titled('A')],
        ],
    ])('one event: %s', (_, candidates, fresh, merged) => {
        expect(mergeMarketEvents(candidates, fresh)).toEqual(merged);
    });

    it('different headlines at the same time are different events', () => {
        expect(
            mergeMarketEvents([titled('A')], [titled('B'), titled('B')])
        ).toEqual([titled('A'), titled('B')]);
    });

    it('a headline goes to its own twin before it fills an untitled one', () => {
        expect(
            mergeMarketEvents([event(1), titled('A')], [titled('A')])
        ).toEqual([event(1), titled('A')]);
        expect(
            mergeMarketEvents([titled('A'), event(1)], [titled('B')])
        ).toEqual([titled('A'), titled('B')]);
    });

    it.each([
        ['category', { category: 'guidance' }],
        ['sentiment', { sentiment: 'bearish' }],
        ['impact', { impact: 'medium' }],
        ['publish time', { publishedAt: event(2).publishedAt }],
    ] as [string, Partial<MarketEvent>][])(
        'keeps both when the %s differs',
        (_, overrides) => {
            const fresh = event(1, overrides);
            expect(mergeMarketEvents([event(1)], [fresh])).toEqual([
                event(1),
                fresh,
            ]);
        }
    );
});

describe('printsRecentHighImpactEvent', () => {
    const read = (entry: MarketEvent, count = 10): boolean =>
        printsRecentHighImpactEvent(
            selectMarketEvents([entry], {
                bars: makeBars(count),
                timeframe: '15Min',
            }),
            count
        );

    it('is true from the third-last bar on and after the last bar', () => {
        expect(read(event(7))).toBe(true);
        expect(read(event(20))).toBe(true);
    });

    it('is false one bar earlier and for medium impact', () => {
        expect(read(event(6))).toBe(false);
        expect(read(event(9, { impact: 'medium' }))).toBe(false);
        expect(read(event(20, { impact: 'medium' }))).toBe(false);
    });

    it('counts every bar of a shorter series', () => {
        expect(read(event(0), 2)).toBe(true);
    });
});
