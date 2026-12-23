import { describe, expect, it } from 'vitest';
import {
    computeIndicatorStateRuns,
    type StateRun,
} from '@/domain/analysis/indicatorStateRuns';
import { classifyMaStack } from '@/domain/analysis/trendStructure';
import { calculateIndicators } from '@/domain/indicators';
import {
    EMPTY_INDICATOR_RESULT,
    MA_DEFAULT_PERIODS,
    MFI_BALANCE_LEVEL,
    MFI_OVERBOUGHT_LEVEL,
    MFI_OVERSOLD_LEVEL,
} from '@/domain/indicators/constants';
import { classifyOscillatorZones } from '@/domain/indicators/oscillatorZones';
import {
    TREND_EMA_PERIOD,
    TREND_SLOPE_LOOKBACK,
} from '@/domain/signals/constants';
import { classifyTrend } from '@/domain/signals/trend';
import type { Bar, IndicatorResult } from '@/domain/types';

const DAY = 86_400;
const START = 1_700_000_000;

const barsOf = (closes: readonly number[]): Bar[] =>
    closes.map((close, i) => ({
        time: START + i * DAY,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
        volume: 1_000 + (i % 7) * 100,
    }));
/** Bars whose close never matters to the reading under test. */
const flatBars = (count: number): Bar[] =>
    barsOf(Array.from({ length: count }, () => 100));

const indicatorsOf = (over: Partial<IndicatorResult>): IndicatorResult => ({
    ...EMPTY_INDICATOR_RESULT,
    ...over,
});
/** `[state, bars]` pairs, easier to read in an assertion. */
const pairs = <S extends string>(runs: readonly StateRun<S>[]) =>
    runs.map(({ state, bars }) => [state, bars]);

const cmfRuns = (cmf: (number | null)[]) =>
    pairs(
        computeIndicatorStateRuns(flatBars(cmf.length), indicatorsOf({ cmf }))
            .cmf
    );

describe('computeIndicatorStateRuns', () => {
    describe('runs', () => {
        it('lists the runs oldest first with their lengths', () => {
            expect(cmfRuns([0.1, 0.2, -0.1, -0.2, -0.3, 0.4])).toEqual([
                ['above', 2],
                ['below', 3],
                ['above', 1],
            ]);
        });

        it('starts after the warm-up bars', () => {
            expect(cmfRuns([null, null, 0.1, 0.2])).toEqual([['above', 2]]);
        });

        it.each([null, Number.NaN])(
            'does not bridge a bar whose reading is %s',
            gap => {
                expect(cmfRuns([0.1, 0.2, gap, 0.3, -0.1])).toEqual([
                    ['above', 1],
                    ['below', 1],
                ]);
            }
        );

        it('is empty when the last bar has no reading', () => {
            expect(cmfRuns([0.1, 0.2, null])).toEqual([]);
        });

        it('is empty for every reading without bars', () => {
            expect(
                computeIndicatorStateRuns([], indicatorsOf({}), [5])
            ).toEqual({
                priceVsMa: { 5: [] },
                trend: [],
                maStack: [],
                macdHistogram: [],
                rsi: [],
                bollinger: [],
                cmf: [],
                mfi: [],
            });
        });
    });

    describe('priceVsMa', () => {
        const runs = (
            closes: readonly number[],
            ma: Record<number, (number | null)[]>,
            periods?: readonly number[]
        ) =>
            computeIndicatorStateRuns(
                barsOf(closes),
                indicatorsOf({ ma }),
                periods
            ).priceVsMa;

        it('compares each close with the average of the same bar', () => {
            const result = runs(
                [10, 12, 9, 8],
                { 5: [9, 11, 10, 10], 20: [11, 11, 8, 8] },
                [5, 20]
            );
            expect(pairs(result[5])).toEqual([
                ['above', 2],
                ['below', 2],
            ]);
            expect(pairs(result[20])).toEqual([
                ['below', 1],
                ['above', 2],
                ['at', 1],
            ]);
        });

        it('gives an empty list for a period the indicators do not have', () => {
            expect(runs([10], { 5: [9] }, [5, 7])[7]).toEqual([]);
        });

        it('reads the default periods when none are given', () => {
            expect(Object.keys(runs([10], {})).map(Number)).toEqual([
                ...MA_DEFAULT_PERIODS,
            ]);
        });
    });

    describe('maStack', () => {
        const stack = (ma: Record<number, (number | null)[]>, count: number) =>
            pairs(
                computeIndicatorStateRuns(
                    flatBars(count),
                    indicatorsOf({ ma }),
                    [5, 20, 60]
                ).maStack
            );

        it('starts where the longest average starts, so its first value is not a flip', () => {
            // 5 > 20 on every bar; with 60 the order is bullish only on the last one.
            expect(
                stack(
                    {
                        5: [30, 30, 30, 30],
                        20: [20, 20, 20, 20],
                        60: [null, null, 25, 10],
                    },
                    4
                )
            ).toEqual([
                ['mixed', 1],
                ['bullish', 1],
            ]);
        });

        it('ignores an average that has no value on the last bar', () => {
            expect(
                stack(
                    {
                        5: [10, 10, 10],
                        20: [20, 20, 20],
                        60: [null, null, null],
                    },
                    3
                )
            ).toEqual([['bearish', 3]]);
        });

        it('is empty with a single usable average', () => {
            expect(stack({ 5: [10, 10] }, 2)).toEqual([]);
        });
    });

    describe('trend', () => {
        it('reads each bar against the EMA of its own lookback', () => {
            // Flat for the lookback, then the EMA jumps 10% for 3 bars, returns for 2 and
            // drops 10% for 4. The close stays beyond the EMA on the side it moved to.
            const moves = [110, 110, 110, 100, 100, 90, 90, 90, 90];
            const ema = [
                ...Array.from({ length: TREND_SLOPE_LOOKBACK }, () => 100),
                ...moves,
            ];
            const closes = ema.map(value => value + Math.sign(value - 100));
            const { trend } = computeIndicatorStateRuns(
                barsOf(closes),
                indicatorsOf({ ema: { [TREND_EMA_PERIOD]: ema } })
            );
            expect(pairs(trend)).toEqual([
                ['uptrend', 3],
                ['sideways', 2],
                ['downtrend', 4],
            ]);
        });

        it('is empty while the EMA slope cannot be measured, instead of sideways', () => {
            const closes = Array.from({ length: 20 }, () => 100);
            expect(
                computeIndicatorStateRuns(
                    barsOf(closes),
                    indicatorsOf({ ema: { [TREND_EMA_PERIOD]: closes } })
                ).trend
            ).toEqual([]);
        });

        it('is empty without the trend EMA', () => {
            expect(
                computeIndicatorStateRuns(
                    flatBars(30),
                    indicatorsOf({ ema: {} })
                ).trend
            ).toEqual([]);
        });
    });

    describe('macdHistogram', () => {
        it('reads the side of zero', () => {
            const histogram = [0.5, -0.0001, -2, 0];
            const macd = histogram.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                pairs(
                    computeIndicatorStateRuns(
                        flatBars(4),
                        indicatorsOf({ macd })
                    ).macdHistogram
                )
            ).toEqual([
                ['above', 1],
                ['below', 2],
                ['at', 1],
            ]);
        });
    });

    describe('bollinger', () => {
        const band = { upper: 110, middle: 100, lower: 90 };
        const positions = (
            closes: readonly number[],
            bands: IndicatorResult['bollinger']
        ) =>
            pairs(
                computeIndicatorStateRuns(
                    barsOf(closes),
                    indicatorsOf({ bollinger: bands })
                ).bollinger
            );

        it('separates outside the bands from the two halves inside, edges included', () => {
            const closes = [111, 110, 100, 99, 90, 89];
            expect(
                positions(
                    closes,
                    closes.map(() => band)
                )
            ).toEqual([
                ['above_upper', 1],
                ['upper_half', 2],
                ['lower_half', 2],
                ['below_lower', 1],
            ]);
        });

        it.each(['upper', 'middle', 'lower'] as const)(
            'has no position without the %s line',
            line => {
                expect(positions([100], [{ ...band, [line]: null }])).toEqual(
                    []
                );
            }
        );
    });

    describe('mfi', () => {
        it('reads the zones inclusively and the side of 50 between them', () => {
            const mfi = [
                MFI_OVERBOUGHT_LEVEL,
                MFI_OVERBOUGHT_LEVEL - 0.1,
                MFI_BALANCE_LEVEL + 0.1,
                MFI_BALANCE_LEVEL,
                MFI_BALANCE_LEVEL - 0.1,
                MFI_OVERSOLD_LEVEL + 0.1,
                MFI_OVERSOLD_LEVEL,
            ];
            expect(
                pairs(
                    computeIndicatorStateRuns(
                        flatBars(mfi.length),
                        indicatorsOf({ mfi })
                    ).mfi
                )
            ).toEqual([
                ['overbought', 1],
                ['inflow', 2],
                ['balanced', 1],
                ['outflow', 2],
                ['oversold', 1],
            ]);
        });
    });

    describe('agreement with the latest-bar classifiers', () => {
        // Two swings on a rising then falling base, so every reading flips at least once.
        const closes = Array.from(
            { length: 420 },
            (_, i) =>
                100 +
                (i < 280 ? i * 0.4 : 112 - (i - 280) * 0.7) +
                Math.sin(i / 9) * 8
        );
        const bars = barsOf(closes);

        it.each([260, 300, 340, 380, 420])(
            'has the same current state on the first %i bars',
            count => {
                const window = bars.slice(0, count);
                const indicators = calculateIndicators(window);
                const runs = computeIndicatorStateRuns(window, indicators);
                const { zones } = classifyOscillatorZones({
                    rsi: indicators.rsi.at(-1) ?? null,
                    mfi: indicators.mfi.at(-1) ?? null,
                    stochasticK: null,
                    williamsR: null,
                    cci: null,
                });
                expect(runs.trend.at(-1)?.state).toBe(
                    classifyTrend(window, indicators)
                );
                expect(runs.maStack.at(-1)?.state).toBe(
                    classifyMaStack(indicators)
                );
                expect(runs.rsi.at(-1)?.state).toBe(zones.rsi);
                const mfiState = runs.mfi.at(-1)?.state;
                expect(
                    mfiState === 'overbought' || mfiState === 'oversold'
                        ? mfiState
                        : 'neutral'
                ).toBe(zones.mfi);
            }
        );

        it('extends or flips the last run when a bar is added, and leaves the older runs alone', () => {
            const at = (count: number) => {
                const window = bars.slice(0, count);
                return computeIndicatorStateRuns(
                    window,
                    calculateIndicators(window)
                ).priceVsMa[20];
            };
            const before = at(419);
            const after = at(420);
            const grown = before.map((run, i) =>
                i === before.length - 1 ? { ...run, bars: run.bars + 1 } : run
            );
            expect([
                JSON.stringify(grown),
                JSON.stringify([...before, { ...after.at(-1), bars: 1 }]),
            ]).toContain(JSON.stringify(after));
        });

        it('covers every bar from the first reading to the last', () => {
            const indicators = calculateIndicators(bars);
            const { rsi, priceVsMa } = computeIndicatorStateRuns(
                bars,
                indicators
            );
            const covered = (runs: readonly StateRun<string>[]) =>
                runs.reduce((sum, run) => sum + run.bars, 0);
            expect(covered(rsi)).toBe(
                indicators.rsi.filter(value => value !== null).length
            );
            expect(covered(priceVsMa[200])).toBe(bars.length - 199);
        });
    });
});
