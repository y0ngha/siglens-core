import { describe, expect, it } from 'vitest';
import {
    buildCycleCards,
    CYCLE_STAGE_TREND,
    cycleHistory,
    describeCycleReading,
    formatCycleTiming,
    readCycles,
    readMaAlignment,
} from '@/domain/analysis/cycleReadings';
import { NOT_FINAL_NOTE } from '@/domain/analysis/barProgress';
import { CYCLE_LOOKBACK_BARS } from '@/domain/analysis/cycleConstants';
import {
    buildIndicatorStateSection,
    macdCycleStageOf,
    maCycleStageOf,
} from '@/domain/analysis/indicatorState';
import { priceQuoting } from '@/domain/analysis/promptFormat';
import { calculateMA } from '@/domain/indicators/ma';
import { EMPTY_INDICATOR_RESULT } from '@/domain/indicators/constants';
import type {
    Bar,
    CycleCardKind,
    CycleReading,
    CycleSnapshot,
    CycleStage,
    IndicatorResult,
    Skill,
} from '@/domain/types';

const PRINT = {
    quoting: priceQuoting(100, 'USD', 'equity', 'share'),
    differenceDp: 2,
    trendSampleCount: 7,
} as const;

// ── Stage history ───────────────────────────────────────────────────────────

const N = null;
const history = (stages: readonly (CycleStage | null)[], lookback = 120) =>
    cycleHistory(stages, lookback);

describe('cycleHistory', () => {
    it('counts the bars of the current run and the stage before it', () => {
        expect(history([1, 1, 2, 2, 2])).toEqual({
            previousStage: 1,
            barsInStage: 3,
            barsSinceStageChange: 2,
            progression: 'forward',
            stageChanges: 1,
        });
    });

    it('is null for the duration when the run reaches the first bar of the series', () => {
        expect(history([2, 2, 2])).toEqual({
            previousStage: null,
            barsInStage: null,
            barsSinceStageChange: null,
            progression: null,
            stageChanges: 0,
        });
    });

    it('is null for the duration when the run reaches the first bar of the window, a stage older than the lookback', () => {
        const stages = Array.from({ length: 200 }, () => 4 as CycleStage);
        expect(history(stages, 120)).toMatchObject({
            barsInStage: null,
            previousStage: null,
        });
        // The run starts on the first bar inside the window: its length is known.
        const started = [...Array(80).fill(3), ...Array(120).fill(4)];
        expect(history(started, 120)).toMatchObject({ barsInStage: null });
        const oneInside = [...Array(80).fill(3), 5, ...Array(119).fill(4)];
        expect(history(oneInside, 120)).toMatchObject({
            barsInStage: 119,
            previousStage: 5,
        });
    });

    it('cuts the window by bar count, the current bar included, whatever the stage values before it', () => {
        const stages = [...Array(10).fill(1), ...Array(120).fill(2)];
        expect(history(stages, 120).stageChanges).toBe(0);
        const longer = [...Array(10).fill(1), ...Array(119).fill(2)];
        expect(history(longer, 120).stageChanges).toBe(1);
    });

    it('ignores bars with no stage: they neither end a run nor count as a change', () => {
        expect(history([1, 1, N, N, 1, 2, N, 2])).toEqual({
            previousStage: 1,
            barsInStage: 2,
            barsSinceStageChange: 2,
            progression: 'forward',
            stageChanges: 1,
        });
        expect(history([1, N, 1, N, N, 1, 2, 2, 2])).toMatchObject({
            previousStage: 1,
            barsInStage: 3,
            stageChanges: 1,
        });
    });

    it('counts the bars since the stage began: 0 on the last bar, every later bar included', () => {
        const since = (stages: readonly (CycleStage | null)[]) =>
            history(stages).barsSinceStageChange;
        expect(since([6, 6, 1])).toBe(0);
        expect(since([6, 1, 1])).toBe(1);
        // A bar with no stage inside the run is a bar since the change, not a bar in the stage.
        expect(history([6, 1, N, 1])).toMatchObject({
            barsInStage: 2,
            barsSinceStageChange: 2,
        });
        // The change is dated to the first bar that has the new stage.
        expect(since([6, N, 1])).toBe(0);
    });

    it('does not know when the stage began without an earlier stage in the window', () => {
        // The averages were still warming up: the count of bars is known, the start is not.
        expect(history([N, N, 1, 1])).toMatchObject({
            previousStage: null,
            barsInStage: 2,
            barsSinceStageChange: null,
        });
        // The earlier stage is one bar older than the window, then just inside it.
        expect(history([6, 1, 1, 1], 3).barsSinceStageChange).toBeNull();
        expect(history([6, 1, 1, 1], 4).barsSinceStageChange).toBe(2);
    });

    it('counts every change between consecutive stages', () => {
        expect(history([1, 2, 1, 2, 3, 3])).toMatchObject({
            stageChanges: 4,
            previousStage: 2,
            barsInStage: 2,
        });
        expect(history([N, N, N])).toEqual({
            previousStage: null,
            barsInStage: null,
            barsSinceStageChange: null,
            progression: null,
            stageChanges: 0,
        });
        expect(history([])).toMatchObject({ stageChanges: 0 });
    });

    it.each([
        [1, 2, 'forward'],
        [2, 3, 'forward'],
        [6, 1, 'forward'],
        [2, 1, 'reverse'],
        [1, 6, 'reverse'],
        [4, 3, 'reverse'],
        [1, 3, null],
        [1, 4, null],
        [5, 1, null],
    ] as const)('progression %s -> %s is %s', (from, to, progression) => {
        expect(history([from, from, to, to]).progression).toBe(progression);
    });

    it('takes the lookback from the constant the line is built from', () => {
        expect(CYCLE_LOOKBACK_BARS).toBe(120);
    });
});

// ── Stage tables ────────────────────────────────────────────────────────────

describe('stage tables', () => {
    it('ma: the order of the three lines fixes the stage, a tie or a gap has none', () => {
        expect(maCycleStageOf(3, 2, 1)).toMatchObject({
            stage: 1,
            order: ['short', 'medium', 'long'],
        });
        expect(maCycleStageOf(2, 3, 1)?.stage).toBe(2);
        expect(maCycleStageOf(1, 3, 2)?.stage).toBe(3);
        expect(maCycleStageOf(1, 2, 3)?.stage).toBe(4);
        expect(maCycleStageOf(2, 1, 3)?.stage).toBe(5);
        expect(maCycleStageOf(3, 1, 2)?.stage).toBe(6);
        expect(maCycleStageOf(2, 2, 1)).toBeNull();
        expect(maCycleStageOf(3, 2, 2)).toBeNull();
        expect(maCycleStageOf(3, null, 1)).toBeNull();
    });

    it('macd: the signs of the three differences fix the stage, zero matches none', () => {
        expect(macdCycleStageOf(3, 2, 1)).toBe(1);
        expect(macdCycleStageOf(2, 3, 1)).toBe(2);
        expect(macdCycleStageOf(1, 3, 2)).toBe(3);
        expect(macdCycleStageOf(1, 2, 3)).toBe(4);
        expect(macdCycleStageOf(2, 1, 3)).toBe(5);
        expect(macdCycleStageOf(3, 1, 2)).toBe(6);
        expect(macdCycleStageOf(2, 2, 1)).toBeNull();
    });

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        'ma: %s in any of the three has no stage',
        bad => {
            expect(maCycleStageOf(bad, 2, 1)).toBeNull();
            expect(maCycleStageOf(3, bad, 1)).toBeNull();
            expect(maCycleStageOf(3, 2, bad)).toBeNull();
        }
    );

    it('macd: NaN in any of the three has no stage', () => {
        expect(macdCycleStageOf(Number.NaN, 2, 1)).toBeNull();
        expect(macdCycleStageOf(3, Number.NaN, 1)).toBeNull();
        expect(macdCycleStageOf(3, 2, Number.NaN)).toBeNull();
    });

    it('trend follows the stage tables of the strategy skills', () => {
        expect(CYCLE_STAGE_TREND).toEqual({
            1: 'bullish',
            2: 'neutral',
            3: 'bearish',
            4: 'bearish',
            5: 'neutral',
            6: 'bullish',
        });
    });
});

// ── Readings ────────────────────────────────────────────────────────────────

const series = (values: readonly number[]): (number | null)[] => [...values];

/** Per-bar MA values whose order walks through `stages` (a stage is a fixed ordering of three values). */
const MA_BY_STAGE: Readonly<Record<CycleStage, [number, number, number]>> = {
    1: [30, 20, 10],
    2: [20, 30, 10],
    3: [10, 30, 20],
    4: [10, 20, 30],
    5: [20, 10, 30],
    6: [30, 10, 20],
};

const maIndicators = (stages: readonly CycleStage[]): IndicatorResult => ({
    ...EMPTY_INDICATOR_RESULT,
    ma: {
        5: series(stages.map(s => MA_BY_STAGE[s][0])),
        20: series(stages.map(s => MA_BY_STAGE[s][1])),
        60: series(stages.map(s => MA_BY_STAGE[s][2])),
    },
});

const EMA_BY_STAGE: Readonly<Record<CycleStage, [number, number, number]>> =
    MA_BY_STAGE;

const emaIndicators = (stages: readonly CycleStage[]): IndicatorResult => ({
    ...EMPTY_INDICATOR_RESULT,
    ema: {
        9: series(stages.map(s => EMA_BY_STAGE[s][0] + 0.123)),
        21: series(stages.map(s => EMA_BY_STAGE[s][1])),
        60: series(stages.map(s => EMA_BY_STAGE[s][2])),
    },
});

/** The card's reading of `kind`, `null` where the prompt line reads `N/A`. */
const readingOf = (
    kind: CycleCardKind,
    ...input: Parameters<typeof readCycles>
): CycleReading | null => readCycles(...input)[kind]?.reading ?? null;

describe('readCycles', () => {
    it('ma_cycle: the stage of the last bar, its history, the printed values, the order and the line slopes', () => {
        const stages: CycleStage[] = [1, 1, 1, 2, 2, 3, 3, 3, 3];
        const reading = readingOf('ma_cycle', maIndicators(stages), PRINT);
        expect(reading).toEqual({
            kind: 'ma_cycle',
            stage: 3,
            previousStage: 2,
            barsInStage: 4,
            barsSinceStageChange: 3,
            progression: 'forward',
            stageChanges: 2,
            values: { ma5: 10, ma20: 30, ma60: 20 },
            order: ['medium', 'long', 'short'],
            slopes: { ma5: 'falling', ma20: 'rising', ma60: 'rising' },
        });
    });

    it('ma_cycle: the stage equals the one the prompt line prints', () => {
        const stages: CycleStage[] = [4, 4, 5, 5, 6];
        const indicators = maIndicators(stages);
        const line = buildIndicatorStateSection({
            price: 100,
            ma: indicators.ma,
            ema: {},
            maPeriods: [5, 20, 60],
            emaPeriods: [],
            macd: undefined,
            macdHistogramTrend: null,
            dmi: undefined,
            stochastic: undefined,
            ichimoku: undefined,
            bollinger: undefined,
            supertrend: undefined,
            parabolicSar: undefined,
            atr: undefined,
            quoting: PRINT.quoting,
            diffDp: 2,
            lastVolume: undefined,
            priorVolumes: [],
            rsi: undefined,
            lastBar: undefined,
            prevBar: undefined,
        })
            .split('\n')
            .find(l => l.startsWith('- MA cycle'));
        expect(line).toContain(
            `stage ${readingOf('ma_cycle', indicators, PRINT)?.stage}`
        );
    });

    it('ma_cycle: a tie or a missing line has no reading', () => {
        const tie = maIndicators([1]);
        expect(
            readingOf(
                'ma_cycle',
                { ...tie, ma: { ...tie.ma, 20: [30] } },
                PRINT
            )
        ).toBeNull();
        expect(readingOf('ma_cycle', EMPTY_INDICATOR_RESULT, PRINT)).toBeNull();
        expect(
            readingOf(
                'ma_cycle',
                { ...tie, ma: { 5: [1], 20: [N as never], 60: [3] } },
                PRINT
            )
        ).toBeNull();
    });

    it('macd_cycle: the stage, the three differences at the difference precision, and the history', () => {
        const stages: CycleStage[] = [6, 6, 1, 1, 1, 1];
        const reading = readingOf('macd_cycle', emaIndicators(stages), PRINT);
        expect(reading).toEqual({
            kind: 'macd_cycle',
            stage: 1,
            previousStage: 6,
            barsInStage: 4,
            barsSinceStageChange: 3,
            progression: 'forward',
            stageChanges: 1,
            // (EMA9 − EMA21), (EMA9 − EMA60), (EMA21 − EMA60) = 10.123, 20.123, 10
            values: { upper: 10.12, middle: 20.12, lower: 10 },
            slopes: { ema9: 'flat', ema21: 'rising', ema60: 'falling' },
        });
    });

    it('macd_cycle: no reading when a line is missing or a difference is zero', () => {
        expect(
            readingOf('macd_cycle', EMPTY_INDICATOR_RESULT, PRINT)
        ).toBeNull();
        const zero = {
            ...EMPTY_INDICATOR_RESULT,
            ema: { 9: [10], 21: [10], 60: [5] },
        };
        expect(readingOf('macd_cycle', zero, PRINT)).toBeNull();
    });

    it('reads the last 120 bars of a longer series (the window is by bar count)', () => {
        const stages = [
            ...Array<CycleStage>(130).fill(1),
            ...Array<CycleStage>(10).fill(2),
        ];
        const reading = readingOf('ma_cycle', maIndicators(stages), PRINT);
        expect(reading).toMatchObject({
            stage: 2,
            previousStage: 1,
            barsInStage: 10,
            stageChanges: 1,
        });
    });
});

describe('formatCycleTiming', () => {
    const run = (stage: CycleStage, length: number): CycleStage[] =>
        Array<CycleStage>(length).fill(stage);
    const indicatorsOf: Record<
        CycleCardKind,
        (stages: readonly CycleStage[]) => IndicatorResult
    > = { ma_cycle: maIndicators, macd_cycle: emaIndicators };
    const timing = (
        kind: CycleCardKind,
        stages: readonly CycleStage[],
        inProgress = false
    ) =>
        formatCycleTiming(
            readCycles(indicatorsOf[kind](stages), PRINT)[kind],
            inProgress
        );

    it.each(['ma_cycle', 'macd_cycle'] as const)(
        '%s: says when the stage began, or the bars without a change',
        kind => {
            expect(timing(kind, [6, 6, 1])).toBe(
                ', entered on this bar from stage 6'
            );
            expect(timing(kind, [6, 1, 1])).toBe(
                ', entered 1 bar ago from stage 6'
            );
            expect(timing(kind, [2, ...run(1, 60)])).toBe(
                ', entered 59 bars ago from stage 2'
            );
            expect(timing(kind, run(1, 120))).toBe(
                ', no stage change in the last 120 bars'
            );
            expect(timing(kind, run(1, 119))).toBe(
                ', no stage change in the 119 bars that have a stage'
            );
            expect(timing(kind, [2, ...run(1, 120)])).toBe(
                ', no stage change in the last 120 bars'
            );
        }
    );

    it('uses the singular for one bar that has a stage', () => {
        expect(timing('ma_cycle', [1])).toBe(
            ', no stage change in the 1 bar that has a stage'
        );
    });

    it('counts only the bars that have a stage while the averages warm up, in a window of full length too', () => {
        const warmingUp = (bars: number): IndicatorResult => {
            const { ma } = maIndicators(run(1, bars));
            return {
                ...EMPTY_INDICATOR_RESULT,
                ma: {
                    ...ma,
                    60: ma[60].map((value, i) => (i < 59 ? null : value)),
                },
            };
        };
        const text = (bars: number) =>
            formatCycleTiming(
                readCycles(warmingUp(bars), PRINT).ma_cycle,
                false
            );
        expect(text(100)).toBe(
            ', no stage change in the 41 bars that have a stage'
        );
        expect(text(178)).toBe(
            ', no stage change in the 119 bars that have a stage'
        );
        expect(text(179)).toBe(', no stage change in the last 120 bars');
    });

    it('is not final only for a stage entered on a bar that is still forming', () => {
        expect(timing('ma_cycle', [6, 1], true)).toBe(
            `, entered on this bar from stage 6 ${NOT_FINAL_NOTE}`
        );
        expect(timing('ma_cycle', [6, 1, 1], true)).toBe(
            ', entered 1 bar ago from stage 6'
        );
        expect(timing('ma_cycle', [1, 1], true)).toBe(
            ', no stage change in the 2 bars that have a stage'
        );
    });

    it('has nothing to say where the line reads N/A', () => {
        expect(readCycles(EMPTY_INDICATOR_RESULT, PRINT)).toEqual({
            ma_cycle: null,
            macd_cycle: null,
        });
        expect(formatCycleTiming(null, true)).toBeUndefined();
    });
});

// ── Cards ───────────────────────────────────────────────────────────────────

const strategy = (
    name: string,
    kind: Skill['computedCard'],
    type: Skill['type'] = 'strategy'
): Skill => ({
    name,
    description: 'd',
    type,
    indicators: [],
    confidenceWeight: 0.55,
    content: 'c',
    gating: { tier: 'gated', signalKind: 'event', triggers: ['golden_cross'] },
    computedCard: kind,
});

describe('buildCycleCards', () => {
    it('builds one card per tagged cycle strategy, named after the skill, with the stage trend and an English summary', () => {
        const cycles = readCycles(
            { ...maIndicators([4, 4]), ema: emaIndicators([1, 1]).ema },
            PRINT
        );
        const cards = buildCycleCards(
            [
                strategy('이동평균선 대순환 분석', 'ma_cycle'),
                strategy('MACD 대순환 분석', 'macd_cycle'),
                strategy('Other strategy', undefined),
                strategy('Indicator', 'ma_cycle', 'indicator_guide'),
                strategy('Wrong kind', 'rsi'),
            ],
            cycles
        );
        expect(cards.map(c => c.strategyName)).toEqual([
            '이동평균선 대순환 분석',
            'MACD 대순환 분석',
        ]);
        expect(cards.map(c => c.trend)).toEqual(['bearish', 'bullish']);
        expect(cards.map(c => c.cycle?.stage)).toEqual([4, 1]);
        expect(cards.every(c => c.candidateIds?.length === 0)).toBe(true);
        expect(cards[0].summary).toBe(
            describeCycleReading(cycles.ma_cycle as CycleSnapshot)
        );
    });

    it('builds nothing for a cycle whose line reads N/A', () => {
        expect(
            buildCycleCards(
                [strategy('이동평균선 대순환 분석', 'ma_cycle')],
                readCycles(EMPTY_INDICATOR_RESULT, PRINT)
            )
        ).toEqual([]);
    });

    it('describes the facts of a reading and attaches no verdict', () => {
        const describeIn = (
            reading: CycleReading,
            stagedBars = CYCLE_LOOKBACK_BARS
        ): string =>
            describeCycleReading({
                reading,
                stagedBars,
                coversLookback: stagedBars === CYCLE_LOOKBACK_BARS,
            });
        const text = describeIn({
            kind: 'ma_cycle',
            stage: 3,
            previousStage: 2,
            barsInStage: 4,
            progression: 'forward',
            stageChanges: 2,
            values: { ma5: 10, ma20: 30, ma60: 20 },
            order: ['medium', 'long', 'short'],
            slopes: { ma5: 'falling', ma20: 'rising', ma60: 'flat' },
        });
        expect(text).toBe(
            'MA cycle (MA5/MA20/MA60): stage 3 (Decline Transition 2). Order high to low: MA20 > MA60 > MA5. Previous stage 2, forward (the next stage of the cycle). 4 bars in the stage. 2 stage changes in the last 120 bars. Values: ma5 10, ma20 30, ma60 20.'
        );
        const held: CycleReading = {
            kind: 'macd_cycle',
            stage: 4,
            previousStage: null,
            barsInStage: null,
            progression: null,
            stageChanges: 0,
            values: { upper: -1.5, middle: -4, lower: -2.5 },
            slopes: { ema9: null, ema21: null, ema60: null },
        };
        expect(describeIn(held)).toBe(
            'MACD cycle (EMA9/21/60): stage 4 (Stable Downtrend). No earlier stage in the window. The stage has held since the start of the available window (at most 120 bars). 0 stage changes in the last 120 bars. Values: upper -1.5, middle -4, lower -2.5.'
        );
        // No bar of the window has a stage: neither a duration nor a count is known.
        expect(describeIn(held, 0)).toBe(
            'MACD cycle (EMA9/21/60): stage 4 (Stable Downtrend). No earlier stage in the window. Values: upper -1.5, middle -4, lower -2.5.'
        );
    });
});

// ── MA alignment ────────────────────────────────────────────────────────────

const barsOf = (closes: readonly number[]): Bar[] =>
    closes.map((close, i) => ({
        time: i * 86_400,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
    }));
/** 40 closes, then 15, then 5: enough to place MA5, MA20 and MA60 freely. */
const blocks = (long: number, medium: number, short: number): Bar[] =>
    barsOf([
        ...Array<number>(40).fill(long),
        ...Array<number>(15).fill(medium),
        ...Array<number>(5).fill(short),
    ]);

describe('readMaAlignment', () => {
    it.each([
        [1, 'bullish', ['MA5', 'MA20', 'MA60'], blocks(10, 20, 30)],
        [2, 'mixed', ['MA20', 'MA5', 'MA60'], blocks(10, 30, 20)],
        [3, 'mixed', ['MA20', 'MA60', 'MA5'], blocks(10, 30, 1)],
        [4, 'bearish', ['MA60', 'MA20', 'MA5'], blocks(30, 20, 10)],
        [5, 'mixed', ['MA60', 'MA5', 'MA20'], blocks(30, 10, 20)],
        [6, 'mixed', ['MA5', 'MA60', 'MA20'], blocks(20, 1, 30)],
    ] as const)('reads stage %i as %s', (stage, alignment, order, bars) => {
        expect(readMaAlignment(bars)).toEqual({
            stage,
            order,
            alignment,
            // 60 bars give the averages on the last bar alone.
            previousStage: null,
            barsSinceStageChange: null,
        });
    });

    it('gives the stage, the stage before it and the bars since the change of the MA cycle card on the same bars', () => {
        const bars = barsOf(
            Array.from({ length: 200 }, (_, i) => 100 + 20 * Math.sin(i / 17))
        );
        const ends = Array.from({ length: 141 }, (_, i) => 60 + i);
        const stages = ends.map(end => {
            const part = bars.slice(0, end);
            const ma = Object.fromEntries(
                [5, 20, 60].map(period => [period, calculateMA(part, period)])
            );
            const card = readingOf(
                'ma_cycle',
                { ...EMPTY_INDICATOR_RESULT, ma },
                PRINT
            );
            const reading = readMaAlignment(part);
            expect(reading?.stage).toBe(card?.stage);
            expect(reading?.previousStage).toBe(card?.previousStage);
            expect(reading?.barsSinceStageChange).toBe(
                card?.barsSinceStageChange
            );
            return reading?.stage;
        });
        expect(new Set(stages).size).toBe(6);
    });

    it('says when the stage began, over the same lookback as the card', () => {
        // Rising closes keep the chart in stage 1 over the whole lookback.
        const rising = Array.from({ length: 200 }, (_, i) => 100 + i);
        const held = readMaAlignment(barsOf(rising));
        expect(held).toMatchObject({
            stage: 1,
            previousStage: null,
            barsSinceStageChange: null,
        });
        // One close low enough to put MA5 below MA20, MA20 still above MA60.
        const turned = [...rising, 200];
        expect(readMaAlignment(barsOf(turned))).toMatchObject({
            stage: 2,
            previousStage: 1,
            barsSinceStageChange: 0,
        });
        expect(readMaAlignment(barsOf([...turned, 290]))).toMatchObject({
            stage: 2,
            previousStage: 1,
            barsSinceStageChange: 1,
        });
    });

    it('is null with 59 bars and a reading with 60', () => {
        const bars = blocks(10, 20, 30);
        expect(readMaAlignment(bars.slice(1))).toBeNull();
        expect(readMaAlignment(bars)).not.toBeNull();
    });

    it('is null without bars', () => {
        expect(readMaAlignment([])).toBeNull();
    });

    it('is null when two averages are equal', () => {
        expect(readMaAlignment(blocks(10, 10, 10))).toBeNull();
    });

    it('is null, like the card, when averages differ only by rounding noise', () => {
        const bars = barsOf([
            ...Array.from(
                { length: 140 },
                (_, i) => 100 + 20 * Math.sin(i / 7) + (i % 13) * 0.37
            ),
            ...Array<number>(60).fill(10.1),
        ]);
        const ma = Object.fromEntries(
            [5, 20, 60].map(period => [period, calculateMA(bars, period)])
        );
        // The premise: the three averages of 10.1 are not the same number.
        expect(
            new Set([5, 20, 60].map(period => ma[period].at(-1))).size
        ).toBeGreaterThan(1);
        expect(readMaAlignment(bars)).toBeNull();
        expect(
            readingOf('ma_cycle', { ...EMPTY_INDICATOR_RESULT, ma }, PRINT)
        ).toBeNull();
    });

    it('finds the tie after a price collapse whose running-sum noise hides it from the series', () => {
        const bars = barsOf([
            ...Array.from(
                { length: 140 },
                (_, i) => 3e8 * (1 + 0.2 * Math.sin(i / 7))
            ),
            ...Array<number>(60).fill(10.1),
        ]);
        const last = (period: number): number =>
            calculateMA(bars, period).at(-1) ?? Number.NaN;
        // The premise: the series' own averages miss the tie.
        expect(maCycleStageOf(last(5), last(20), last(60))).not.toBeNull();
        expect(readMaAlignment(bars)).toBeNull();
    });

    it.each([1, 2, 100])(
        'has no reading for a NaN close only inside the averages (%i bars from the end)',
        fromEnd => {
            const closes = Array.from({ length: 300 }, (_, i) => 100 + i);
            closes[closes.length - fromEnd] = Number.NaN;
            const reading = readMaAlignment(barsOf(closes));
            // Inside the 60 averaged closes there is no reading; older, it does not matter.
            if (fromEnd <= 60) expect(reading).toBeNull();
            else
                expect(reading).toEqual({
                    stage: 1,
                    order: ['MA5', 'MA20', 'MA60'],
                    alignment: 'bullish',
                    previousStage: null,
                    barsSinceStageChange: null,
                });
        }
    );

    it('does not depend on a non-finite close older than the averages', () => {
        const bars = [...barsOf([Number.NaN]), ...blocks(10, 20, 30)];
        expect(readMaAlignment(bars)?.stage).toBe(1);
    });

    it('still tells averages apart just above the tie tolerance', () => {
        expect(maCycleStageOf(100 + 2e-6, 100 + 1e-6, 100)?.stage).toBe(1);
        expect(maCycleStageOf(100 + 2e-8, 100 + 1e-8, 100)).toBeNull();
    });

    it('is null when a close makes an average non-finite', () => {
        const bars = blocks(10, 20, 30).map((bar, i) =>
            i === 57 ? { ...bar, close: Number.NaN } : bar
        );
        expect(readMaAlignment(bars)).toBeNull();
    });
});
