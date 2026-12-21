import { describe, expect, it } from 'vitest';
import { selectWideStructureLevels } from '@/domain/analysis/wideStructureLevels';
import {
    HORIZON_WINDOWS_BY_TIMEFRAME,
    MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE,
    WIDE_STRUCTURE_DEDUPE_ATR,
    WIDE_STRUCTURE_MIN_ATR_DISTANCE,
    WIDE_STRUCTURE_TIMEFRAMES,
} from '@/domain/analysis/marketReferenceConstants';
import type { PriceQuoting } from '@/domain/analysis/promptFormat';
import {
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
} from '@/domain/indicators/constants';
import type {
    Bar,
    HorizonReference,
    IndicatorResult,
    MarketReference,
    ReferenceLevel,
    SMCSwingPoint,
    Timeframe,
} from '@/domain/types';

const USD: PriceQuoting = { dp: 2, krxTick: null };
const CLOSE = 100;
/** `flatBars` has a constant 2-point range and an unchanged close: ATR(14) = 2 exactly. */
const ATR = 2;
const FLOOR = WIDE_STRUCTURE_MIN_ATR_DISTANCE * ATR;
const BAND = WIDE_STRUCTURE_DEDUPE_ATR * ATR;

function flatBars(count: number): Bar[] {
    return Array.from({ length: count }, (_, i) => ({
        time: 1700000000 + i * 86400,
        open: CLOSE,
        high: CLOSE + ATR / 2,
        low: CLOSE - ATR / 2,
        close: CLOSE,
        volume: 1000,
    }));
}

const high = (price: number, index = 5): SMCSwingPoint => ({
    index,
    price,
    type: 'high',
});
const low = (price: number, index = 5): SMCSwingPoint => ({
    index,
    price,
    type: 'low',
});

function indicators(
    swingHighs: SMCSwingPoint[] = [],
    swingLows: SMCSwingPoint[] = [],
    ma: Record<number, (number | null)[]> = {}
): IndicatorResult {
    return {
        ...EMPTY_INDICATOR_RESULT,
        ma,
        smc: { ...EMPTY_SMC_RESULT, swingHighs, swingLows },
    };
}

function printedLevel(price: number): ReferenceLevel {
    return {
        price,
        label: 'Printed',
        kind: 'round',
        distancePercent: price - CLOSE,
    };
}

/** A market reference whose only printed levels are the given ones (in the short horizon). */
function reference(
    resistance: ReferenceLevel[] = [],
    support: ReferenceLevel[] = []
): MarketReference {
    const horizon = (levels: HorizonReference['levels']): HorizonReference => ({
        window: { bars: 20, fromTime: null, toTime: null },
        levels,
        structure: {
            priceVsMA60: 'unknown',
            priceVsMA200: 'unknown',
            emaStack: 'mixed',
            swingStructure: 'mixed',
            adx: null,
            efficiencyRatio: null,
            regime: 'ranging',
        },
    });
    const empty = horizon({ support: [], resistance: [] });
    return {
        short: horizon({ support, resistance }),
        medium: empty,
        long: empty,
    };
}

const BARS = flatBars(30);

function select(
    ind: IndicatorResult,
    ref: MarketReference = reference(),
    bars: Bar[] = BARS,
    timeframe: Timeframe = '1Day'
) {
    return selectWideStructureLevels(bars, ind, timeframe, ref, USD);
}

const prices = (levels: readonly ReferenceLevel[] | undefined): number[] =>
    (levels ?? []).map(l => l.price);

describe('selectWideStructureLevels', () => {
    describe('timeframes', () => {
        const timeframes = Object.keys(
            WIDE_STRUCTURE_TIMEFRAMES
        ) as Timeframe[];

        it('covers every timeframe in the set table', () => {
            expect(timeframes).toHaveLength(7);
        });

        it.each(timeframes.filter(tf => WIDE_STRUCTURE_TIMEFRAMES[tf]))(
            'builds a list on %s',
            tf => {
                expect(
                    select(indicators([high(110)]), reference(), BARS, tf)
                ).not.toBeNull();
            }
        );

        it.each(timeframes.filter(tf => !WIDE_STRUCTURE_TIMEFRAMES[tf]))(
            'builds no list on %s',
            tf => {
                expect(
                    select(indicators([high(110)]), reference(), BARS, tf)
                ).toBeNull();
            }
        );

        it('limits the set to 1Hour, 4Hour, 1Day and 1Week', () => {
            expect(
                timeframes.filter(tf => WIDE_STRUCTURE_TIMEFRAMES[tf])
            ).toEqual(['1Hour', '4Hour', '1Day', '1Week']);
        });
    });

    describe('unknown inputs give no list', () => {
        it('returns null when ATR(14) cannot be measured (too few bars)', () => {
            expect(
                select(indicators([high(110)]), reference(), flatBars(14))
            ).toBeNull();
        });

        it('returns null when ATR(14) is zero', () => {
            const still = flatBars(30).map(b => ({
                ...b,
                high: CLOSE,
                low: CLOSE,
            }));
            expect(
                select(indicators([high(110)]), reference(), still)
            ).toBeNull();
        });

        it('returns null when the last close is not positive', () => {
            const bars = [...flatBars(29), { ...flatBars(1)[0], close: 0 }];
            expect(
                select(indicators([high(110)]), reference(), bars)
            ).toBeNull();
        });

        it('returns null when the last close is not finite', () => {
            const bars = [
                ...flatBars(29),
                { ...flatBars(1)[0], close: Number.POSITIVE_INFINITY },
            ];
            expect(
                select(indicators([high(110)]), reference(), bars)
            ).toBeNull();
        });

        it('returns null when there are no bars', () => {
            expect(select(indicators([high(110)]), reference(), [])).toBeNull();
        });
    });

    describe('result shape', () => {
        it('carries the close, the ATR and the long window length', () => {
            const wide = select(indicators([high(110)]));
            expect(wide?.close).toBe(CLOSE);
            expect(wide?.atr).toBeCloseTo(ATR, 10);
            expect(wide?.windowBars).toBe(BARS.length);
        });

        it('caps the window length at the long horizon window', () => {
            const long = HORIZON_WINDOWS_BY_TIMEFRAME['1Week'].long;
            const wide = select(
                indicators([high(110)]),
                reference(),
                flatBars(long + 10),
                '1Week'
            );
            expect(wide?.windowBars).toBe(long);
        });

        it('keeps an empty side as an empty list, not a missing list', () => {
            const wide = select(indicators([high(110)]));
            expect(wide?.support).toEqual([]);
            expect(prices(wide?.resistance)).toEqual([110]);
        });
    });

    describe('distance floor', () => {
        it('keeps a resistance exactly at the floor', () => {
            expect(
                prices(select(indicators([high(CLOSE + FLOOR)]))?.resistance)
            ).toEqual([CLOSE + FLOOR]);
        });

        it('drops a resistance just inside the floor', () => {
            expect(
                select(indicators([high(CLOSE + FLOOR - 0.01)]))?.resistance
            ).toEqual([]);
        });

        it('keeps a support exactly at the floor', () => {
            expect(
                prices(select(indicators([], [low(CLOSE - FLOOR)]))?.support)
            ).toEqual([CLOSE - FLOOR]);
        });

        it('drops a support just inside the floor', () => {
            expect(
                select(indicators([], [low(CLOSE - FLOOR + 0.01)]))?.support
            ).toEqual([]);
        });
    });

    describe('order and cap', () => {
        it('orders each side nearest first', () => {
            const wide = select(
                indicators([high(120), high(108), high(90), high(85)])
            );
            expect(prices(wide?.resistance)).toEqual([108, 120]);
            expect(prices(wide?.support)).toEqual([90, 85]);
        });

        it(`keeps at most ${MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE} per side, the nearest ones`, () => {
            const wide = select(
                indicators([
                    high(130),
                    high(110),
                    high(120),
                    high(105),
                    high(140),
                ])
            );
            expect(prices(wide?.resistance)).toEqual([105, 110, 120]);
            expect(wide?.resistance).toHaveLength(
                MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE
            );
        });
    });

    describe('dedupe', () => {
        it('skips a candidate exactly the band away from a printed level on its side', () => {
            const wide = select(
                indicators([high(110 + BAND), high(115)]),
                reference([printedLevel(110)])
            );
            expect(prices(wide?.resistance)).toEqual([115]);
        });

        it('keeps a candidate just beyond the band from a printed level', () => {
            const wide = select(
                indicators([high(110 + BAND + 0.01)]),
                reference([printedLevel(110)])
            );
            expect(prices(wide?.resistance)).toEqual([110 + BAND + 0.01]);
        });

        it('dedupes a support against the printed supports, not the resistances', () => {
            const wide = select(
                indicators([], [low(90)]),
                reference([printedLevel(110)], [printedLevel(90 + BAND)])
            );
            expect(wide?.support).toEqual([]);
        });

        it('ignores a printed level of the other side', () => {
            const wide = select(
                indicators([], [low(90)]),
                reference([printedLevel(90)])
            );
            expect(prices(wide?.support)).toEqual([90]);
        });

        it('skips a candidate exactly the band away from a landmark already kept', () => {
            const wide = select(indicators([high(110), high(110 + BAND)]));
            expect(prices(wide?.resistance)).toEqual([110]);
        });

        it('keeps a candidate just beyond the band from a kept landmark', () => {
            const wide = select(
                indicators([high(110), high(110 + BAND + 0.01)])
            );
            expect(prices(wide?.resistance)).toEqual([110, 110 + BAND + 0.01]);
        });

        it('keeps one entry per printed price, with the first label of the pool', () => {
            const wide = select(
                indicators([high(110.001)], [], { 120: [110.004] })
            );
            expect(wide?.resistance).toEqual([
                expect.objectContaining({ price: 110, label: 'Swing high' }),
            ]);
        });

        it('does not count a skipped candidate toward the cap', () => {
            const wide = select(
                indicators([high(105), high(106), high(110), high(120)]),
                reference([printedLevel(105)])
            );
            expect(prices(wide?.resistance)).toEqual([106, 110, 120]);
        });
    });

    describe('pool', () => {
        // One side of swings at a time: a swing high and a swing low together form a
        // Fibonacci leg whose levels would join the pool.
        it('takes swing highs, one below the close as support', () => {
            const wide = select(indicators([high(110), high(90)]));
            expect(wide?.resistance).toEqual([
                expect.objectContaining({
                    price: 110,
                    label: 'Swing high',
                    kind: 'swing_high',
                }),
            ]);
            expect(wide?.support).toEqual([
                expect.objectContaining({ price: 90, label: 'Swing high' }),
            ]);
        });

        it('takes swing lows, one above the close as resistance', () => {
            const wide = select(indicators([], [low(110), low(85)]));
            expect(wide?.resistance).toEqual([
                expect.objectContaining({ price: 110, label: 'Swing low' }),
            ]);
            expect(wide?.support).toEqual([
                expect.objectContaining({
                    price: 85,
                    label: 'Swing low',
                    kind: 'swing_low',
                }),
            ]);
        });

        it('takes only the swings of the long window', () => {
            const long = HORIZON_WINDOWS_BY_TIMEFRAME['1Day'].long;
            const bars = flatBars(long + 10);
            const start = bars.length - long;
            const wide = select(
                indicators([high(110, start - 1), high(115, start)]),
                reference(),
                bars
            );
            expect(prices(wide?.resistance)).toEqual([115]);
        });

        it('takes the latest finite MA120 and MA200', () => {
            const wide = select(
                indicators([], [], {
                    120: [80, 108, null],
                    200: [125],
                })
            );
            expect(wide?.resistance).toEqual([
                expect.objectContaining({
                    price: 108,
                    label: 'MA120',
                    kind: 'ma',
                }),
                expect.objectContaining({
                    price: 125,
                    label: 'MA200',
                    kind: 'ma',
                }),
            ]);
        });

        it('leaves out moving averages other than MA120 and MA200', () => {
            const wide = select(indicators([], [], { 60: [110], 20: [90] }));
            expect(wide?.resistance).toEqual([]);
            expect(wide?.support).toEqual([]);
        });

        it('skips a moving average with no finite value', () => {
            const wide = select(
                indicators([], [], { 120: [null, Number.NaN] })
            );
            expect(wide?.resistance).toEqual([]);
            expect(wide?.support).toEqual([]);
        });

        it("takes the retracements and extensions of the window's dominant Fibonacci leg", () => {
            // Up leg 80 (bar 5) → 120 (bar 15): 38.2% at 104.72 and 61.8% at 95.28 (both
            // beyond the 4-point floor), 50% at 100 (inside it), extensions above the swing high.
            const wide = select(indicators([high(120, 15)], [low(80, 5)]));
            expect(wide?.resistance[0]).toEqual(
                expect.objectContaining({
                    price: 104.72,
                    label: 'Fib 38.2%',
                    kind: 'fib_retracement',
                })
            );
            expect(wide?.support[0]).toEqual(
                expect.objectContaining({ price: 95.28, label: 'Fib 61.8%' })
            );
        });

        it('takes the Fibonacci extensions once the nearer levels are printed', () => {
            // Down leg 120 (bar 5) → 80 (bar 15): retracements 95.28 and 89.44 and the swing
            // low 80 lie below the close; printing them leaves the extensions below 80.
            const wide = select(
                indicators([high(120, 5)], [low(80, 15)]),
                reference([], [95.28, 89.44, 80].map(printedLevel))
            );
            expect(wide?.support).toEqual([
                expect.objectContaining({
                    price: 69.12,
                    label: 'Fib ext 127.2%',
                    kind: 'fib_extension',
                }),
                expect.objectContaining({
                    price: 55.28,
                    label: 'Fib ext 161.8%',
                    kind: 'fib_extension',
                }),
                expect.objectContaining({ kind: 'fib_extension' }),
            ]);
        });
    });

    describe('prices', () => {
        it('uses the printed price and measures the distance from it', () => {
            const wide = select(indicators([high(110.004)]));
            expect(wide?.resistance[0]?.price).toBe(110);
            expect(wide?.resistance[0]?.distancePercent).toBeCloseTo(10, 10);
        });

        it('applies the distance floor to the printed price, not the raw one', () => {
            // 103.996 is inside the floor raw (3.996 < 4) and prints as 104.00, exactly on it.
            const wide = select(indicators([high(CLOSE + FLOOR - 0.004)]));
            expect(prices(wide?.resistance)).toEqual([CLOSE + FLOOR]);
        });

        it('snaps a Korean price to its tick before the floor', () => {
            const krw: PriceQuoting = { dp: 0, krxTick: 'share' };
            const candidate = indicators([high(CLOSE + FLOOR - 0.4)]);
            // 103.6 won prints as 104 on the 1-won tick and reaches the floor; in dollars it stays 103.60.
            expect(
                prices(
                    selectWideStructureLevels(
                        BARS,
                        candidate,
                        '1Day',
                        reference(),
                        krw
                    )?.resistance
                )
            ).toEqual([CLOSE + FLOOR]);
            expect(prices(select(candidate)?.resistance)).toEqual([]);
        });

        it('drops a zero, a negative and a non-finite price', () => {
            const wide = select(
                indicators([], [low(0), low(-5), low(Number.NaN), low(90)])
            );
            expect(prices(wide?.support)).toEqual([90]);
        });

        it('drops a positive price that prints as zero', () => {
            const wide = select(indicators([], [low(0.004), low(90)]));
            expect(prices(wide?.support)).toEqual([90]);
        });
    });
});
