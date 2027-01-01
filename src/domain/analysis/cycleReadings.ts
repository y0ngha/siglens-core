import { NOT_FINAL_NOTE } from '@/domain/analysis/barProgress';
import { detectTrend } from '@/domain/analysis/indicatorTrendTag';
import {
    CYCLE_LOOKBACK_BARS,
    MA_CYCLE_PERIODS,
} from '@/domain/analysis/cycleConstants';
import {
    lastValueOf,
    MACD_CYCLE_EMA_LONG,
    MACD_CYCLE_EMA_MID,
    MACD_CYCLE_EMA_SHORT,
    macdCycleStageOf,
    maCycleStageOf,
} from '@/domain/analysis/indicatorState';
import {
    formatNullableNumber,
    formatQuotedPrice,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';
import type {
    Bar,
    CycleCardKind,
    CycleHistory,
    CyclePrintContext,
    CycleLineSlope,
    CycleReading,
    CycleSnapshot,
    CycleSnapshots,
    CycleStage,
    IndicatorResult,
    MaAlignment,
    MaAlignmentReading,
    MaCycleLineName,
    MaCycleRole,
    MaCycleStage,
    RawStrategyResult,
    Skill,
    Trend,
} from '@/domain/types';

/**
 * @internal The trend a stage stands for, from the strategy skills' own tables: 1 and 6 are
 * the rising side, 3 and 4 the falling side, 2 and 5 transitions with no side.
 */
export const CYCLE_STAGE_TREND: Readonly<Record<CycleStage, Trend>> = {
    1: 'bullish',
    2: 'neutral',
    3: 'bearish',
    4: 'bearish',
    5: 'neutral',
    6: 'bullish',
};

/** The stage names the strategy skills' stage tables use. */
const CYCLE_STAGE_NAME: Readonly<Record<CycleStage, string>> = {
    1: 'Stable Uptrend',
    2: 'Decline Transition 1',
    3: 'Decline Transition 2',
    4: 'Stable Downtrend',
    5: 'Rise Transition 1',
    6: 'Rise Transition 2',
};

const CYCLE_TITLE: Readonly<Record<CycleCardKind, string>> = {
    ma_cycle: `MA cycle (${Object.values(MA_CYCLE_PERIODS)
        .map(period => `MA${period}`)
        .join('/')})`,
    macd_cycle: 'MACD cycle (EMA9/21/60)',
};

const STAGE_COUNT = 6;

interface StageRun {
    readonly stage: CycleStage;
    readonly bars: number;
    /** Index in the window of the run's first bar with a stage. */
    readonly first: number;
}

/**
 * @internal The stage history of a window of per-bar stages (oldest first, the current bar
 * last): bars with no stage (a transition) neither end a run nor count as a change; `previousStage`
 * is the stage of the run before the current one; `barsInStage` counts the bars with a stage in
 * the current run and is `null` when the run starts at the first bar of the window;
 * `barsSinceStageChange` counts every bar after the run's first one and is `null` without a
 * previous stage; `progression`
 * is `'forward'` when previous → current is the next step of 1→2→…→6→1, `'reverse'` the previous
 * step. `stages` is the whole series; the window is its last `lookback` bars.
 */
export function cycleHistory(
    stages: readonly (CycleStage | null)[],
    lookback: number
): CycleHistory {
    const window = stages.slice(-lookback);
    const runs = window.reduce<readonly StageRun[]>((acc, stage, i) => {
        if (stage === null) return acc;
        const last = acc.at(-1);
        return last !== undefined && last.stage === stage
            ? [...acc.slice(0, -1), { ...last, bars: last.bars + 1 }]
            : [...acc, { stage, bars: 1, first: i }];
    }, []);
    const current = runs.at(-1);
    const previous = runs.at(-2)?.stage ?? null;
    const step =
        current === undefined || previous === null
            ? 0
            : (((current.stage - previous) % STAGE_COUNT) + STAGE_COUNT) %
              STAGE_COUNT;
    return {
        previousStage: previous,
        barsInStage:
            current === undefined || current.first === 0 ? null : current.bars,
        barsSinceStageChange:
            current === undefined || previous === null
                ? null
                : window.length - 1 - current.first,
        progression: step === 1 ? 'forward' : step === 5 ? 'reverse' : null,
        stageChanges: Math.max(0, runs.length - 1),
    };
}

/** The per-bar stages of the last `CYCLE_LOOKBACK_BARS` bars of `barCount`, oldest first. */
const windowStages = (
    barCount: number,
    stageAt: (index: number) => CycleStage | null
): readonly (CycleStage | null)[] => {
    const size = Math.min(CYCLE_LOOKBACK_BARS, barCount);
    return Array.from({ length: size }, (_, k) => stageAt(barCount - size + k));
};

/** A reading with what the end of its prompt line needs about the window it was read from. */
const snapshotOf = (
    reading: CycleReading,
    stages: readonly (CycleStage | null)[]
): CycleSnapshot => ({
    reading,
    stagedBars: stages.filter(stage => stage !== null).length,
    coversLookback: stages.length === CYCLE_LOOKBACK_BARS && stages[0] !== null,
});

const slopeOf = (
    series: (number | null)[] | undefined,
    sampleCount: number
): CycleLineSlope => detectTrend(series ?? [], sampleCount);

const printedPrice = (value: number | null, quoting: PriceQuoting): number =>
    Number(formatQuotedPrice(value, quoting));

const printedDifference = (value: number, dp: number): number =>
    Number(formatNullableNumber(value, dp));

function maCycleSnapshot(
    indicators: IndicatorResult,
    print: CyclePrintContext
): CycleSnapshot | null {
    const { short, medium, long } = MA_CYCLE_PERIODS;
    const series = indicators.ma;
    const current = maCycleStageOf(
        lastValueOf(series[short]),
        lastValueOf(series[medium]),
        lastValueOf(series[long])
    );
    if (current === null) return null;
    const barCount = series[short]?.length ?? 0;
    const stages = windowStages(
        barCount,
        i =>
            maCycleStageOf(
                series[short]?.[i] ?? null,
                series[medium]?.[i] ?? null,
                series[long]?.[i] ?? null
            )?.stage ?? null
    );
    const price = (period: number): number =>
        printedPrice(lastValueOf(series[period]), print.quoting);
    return snapshotOf(
        {
            kind: 'ma_cycle',
            stage: current.stage,
            ...cycleHistory(stages, CYCLE_LOOKBACK_BARS),
            values: {
                ma5: price(short),
                ma20: price(medium),
                ma60: price(long),
            },
            order: current.order,
            slopes: {
                ma5: slopeOf(series[short], print.trendSampleCount),
                ma20: slopeOf(series[medium], print.trendSampleCount),
                ma60: slopeOf(series[long], print.trendSampleCount),
            },
        },
        stages
    );
}

function macdCycleSnapshot(
    indicators: IndicatorResult,
    print: CyclePrintContext
): CycleSnapshot | null {
    const series = indicators.ema;
    const [short, mid, long] = [
        lastValueOf(series[MACD_CYCLE_EMA_SHORT]),
        lastValueOf(series[MACD_CYCLE_EMA_MID]),
        lastValueOf(series[MACD_CYCLE_EMA_LONG]),
    ];
    if (short === null || mid === null || long === null) return null;
    const stage = macdCycleStageOf(short, mid, long);
    if (stage === null) return null;
    const barCount = series[MACD_CYCLE_EMA_SHORT]?.length ?? 0;
    const at = (period: number, i: number): number | null =>
        series[period]?.[i] ?? null;
    const stages = windowStages(barCount, i => {
        const [s, m, l] = [
            at(MACD_CYCLE_EMA_SHORT, i),
            at(MACD_CYCLE_EMA_MID, i),
            at(MACD_CYCLE_EMA_LONG, i),
        ];
        return s === null || m === null || l === null
            ? null
            : macdCycleStageOf(s, m, l);
    });
    const slope = (period: number): CycleLineSlope =>
        slopeOf(series[period], print.trendSampleCount);
    return snapshotOf(
        {
            kind: 'macd_cycle',
            stage,
            ...cycleHistory(stages, CYCLE_LOOKBACK_BARS),
            values: {
                upper: printedDifference(short - mid, print.differenceDp),
                middle: printedDifference(short - long, print.differenceDp),
                lower: printedDifference(mid - long, print.differenceDp),
            },
            slopes: {
                ema9: slope(MACD_CYCLE_EMA_SHORT),
                ema21: slope(MACD_CYCLE_EMA_MID),
                ema60: slope(MACD_CYCLE_EMA_LONG),
            },
        },
        stages
    );
}

/**
 * @internal Both cycles of a chart, read once: the prompt prints the end of its two cycle lines
 * from them ({@link formatCycleTiming}) and {@link buildCycleCards} makes the cards from them.
 */
export function readCycles(
    indicators: IndicatorResult,
    print: CyclePrintContext
): CycleSnapshots {
    return {
        ma_cycle: maCycleSnapshot(indicators, print),
        macd_cycle: macdCycleSnapshot(indicators, print),
    };
}

/**
 * Whether the window says anything about when the stage began; the line and the card's summary
 * both decide by this. It does not when no bar of it has a stage: a non-finite close older than
 * the window leaves only the stage before it.
 */
const hasStageTiming = (snapshot: CycleSnapshot): boolean =>
    snapshot.stagedBars > 0;

/**
 * @internal The end of a cycle line, after `; stage N`: since when the chart has been in the
 * stage, or that no change lies in the bars looked at. "The last 120 bars" is said only when the
 * window's first bar already had a stage; while the averages were still warming up inside the
 * window it names the bars that have one. `undefined` without a reading (the line reads `N/A`),
 * and when the window has no timing to give ({@link hasStageTiming}).
 */
export function formatCycleTiming(
    snapshot: CycleSnapshot | null,
    lastBarInProgress: boolean
): string | undefined {
    if (snapshot === null || !hasStageTiming(snapshot)) return undefined;
    const { reading, stagedBars, coversLookback } = snapshot;
    const { previousStage, barsSinceStageChange: since } = reading;
    if (previousStage === null || since === undefined || since === null) {
        return coversLookback
            ? `, no stage change in the last ${CYCLE_LOOKBACK_BARS} bars`
            : `, no stage change in the ${stagedBars === 1 ? '1 bar that has' : `${stagedBars} bars that have`} a stage`;
    }
    if (since === 0) {
        return `, entered on this bar from stage ${previousStage}${lastBarInProgress ? ` ${NOT_FINAL_NOTE}` : ''}`;
    }
    return `, entered ${since} ${since === 1 ? 'bar' : 'bars'} ago from stage ${previousStage}`;
}

const MA_CYCLE_LINE_NAME: Readonly<Record<MaCycleRole, MaCycleLineName>> = {
    short: `MA${MA_CYCLE_PERIODS.short}`,
    medium: `MA${MA_CYCLE_PERIODS.medium}`,
    long: `MA${MA_CYCLE_PERIODS.long}`,
};

/** Only the two fully stacked stages have a side; `CYCLE_STAGE_TREND` answers a different question. */
const MA_STAGE_ALIGNMENT: Readonly<Record<CycleStage, MaAlignment>> = {
    1: 'bullish',
    2: 'mixed',
    3: 'mixed',
    4: 'bearish',
    5: 'mixed',
    6: 'mixed',
};

/** The MA cycle at the last of the first `end` bars, each average summed from its own closes alone. */
function maStageAt(bars: readonly Bar[], end: number): MaCycleStage | null {
    // Not `calculateMA`: its running sum keeps rounding noise from every earlier close, which
    // after an extreme fall in price is large enough to hide a tie.
    const maOf = (period: number): number | null => {
        if (end < period) return null;
        const closes = bars.slice(end - period, end).map(bar => bar.close);
        const average = closes.reduce((sum, close) => sum + close, 0) / period;
        return Number.isFinite(average) ? average : null;
    };
    const { short, medium, long } = MA_CYCLE_PERIODS;
    return maCycleStageOf(maOf(short), maOf(medium), maOf(long));
}

/**
 * The order of MA5, MA20 and MA60 at the last bar, the MA-cycle stage that order gives, whether
 * the lines are fully aligned, and since when the chart has been in that stage. The stage comes
 * from the same table as the analysis prompt's `MA cycle` line and the MA cycle card. The
 * averages are summed here from the last closes alone, so an older non-finite close or the
 * rounding noise of a long series, either of which can change the card, does not reach this
 * reading.
 *
 * `alignment` is `bullish` only for stage 1 and `bearish` only for stage 4. Stages 3 and 6 count
 * as falling and rising on the cycle card's `trend`, but their lines are not aligned, so they
 * read `mixed` here.
 *
 * `previousStage` and `barsSinceStageChange` look back over the last `CYCLE_LOOKBACK_BARS` bars,
 * like the card. Both are `null` when no earlier stage lies inside them: when the stage began is
 * then not known.
 *
 * @param bars - Bars oldest-first, any timeframe. The last bar counts as given, so a bar that is
 *   still forming gives a reading that can still change.
 * @returns The reading, or `null` with fewer than 60 bars, a non-finite average, or two averages
 *   that are equal apart from floating-point noise.
 */
export function readMaAlignment(
    bars: readonly Bar[]
): MaAlignmentReading | null {
    const current = maStageAt(bars, bars.length);
    if (current === null) return null;
    const { previousStage, barsSinceStageChange } = cycleHistory(
        windowStages(bars.length, i => maStageAt(bars, i + 1)?.stage ?? null),
        CYCLE_LOOKBACK_BARS
    );
    return {
        stage: current.stage,
        order: current.order.map(role => MA_CYCLE_LINE_NAME[role]),
        alignment: MA_STAGE_ALIGNMENT[current.stage],
        previousStage,
        barsSinceStageChange,
    };
}

const PROGRESSION_TEXT = {
    forward: 'forward (the next stage of the cycle)',
    reverse: 'reverse (the previous stage of the cycle)',
} as const;

/**
 * @internal The English canonical line of a cycle card (`StrategyResult.summary`): the facts
 * the reading holds, no verdict. The duration and the change count are left out when the window
 * has no timing to give ({@link hasStageTiming}). Display text in the reader's language is rendered from
 * `StrategyResult.cycle`.
 */
export function describeCycleReading(snapshot: CycleSnapshot): string {
    const { reading } = snapshot;
    const lines = Object.entries(reading.values).map(
        ([key, value]) => `${key} ${value}`
    );
    const order =
        reading.order === undefined
            ? ''
            : ` Order high to low: ${reading.order.map(role => `MA${MA_CYCLE_PERIODS[role]}`).join(' > ')}.`;
    const previous =
        reading.previousStage === null
            ? 'No earlier stage in the window.'
            : `Previous stage ${reading.previousStage}${reading.progression === null ? '' : `, ${PROGRESSION_TEXT[reading.progression]}`}.`;
    const duration =
        reading.barsInStage === null
            ? `The stage has held since the start of the available window (at most ${CYCLE_LOOKBACK_BARS} bars).`
            : `${reading.barsInStage} bars in the stage.`;
    const timing = hasStageTiming(snapshot)
        ? ` ${duration} ${reading.stageChanges} stage changes in the last ${CYCLE_LOOKBACK_BARS} bars.`
        : '';
    return `${CYCLE_TITLE[reading.kind]}: stage ${reading.stage} (${CYCLE_STAGE_NAME[reading.stage]}).${order} ${previous}${timing} Values: ${lines.join(', ')}.`;
}

/**
 * @internal One cycle card per injected strategy skill that carries a cycle `computed_card`
 * tag and whose stage line is not `N/A`, in the skills' order. `strategyName` is the skill's
 * name, `trend` follows the stage, `summary` is {@link describeCycleReading}, `candidateIds`
 * is empty. `cycles` is the chart's {@link readCycles}, the same one the prompt lines end with.
 */
export function buildCycleCards(
    skills: readonly Skill[],
    cycles: CycleSnapshots
): readonly RawStrategyResult[] {
    return skills.flatMap(skill => {
        const kind = skill.computedCard;
        if (
            skill.type !== 'strategy' ||
            (kind !== 'ma_cycle' && kind !== 'macd_cycle')
        ) {
            return [];
        }
        const snapshot = cycles[kind];
        if (snapshot === null) return [];
        const cycle = snapshot.reading;
        return [
            {
                strategyName: skill.name,
                trend: CYCLE_STAGE_TREND[cycle.stage],
                summary: describeCycleReading(snapshot),
                candidateIds: [],
                cycle,
            },
        ];
    });
}
