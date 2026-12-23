import { classifyStackOrder } from '@/domain/analysis/trendStructure';
import {
    MA_DEFAULT_PERIODS,
    MFI_BALANCE_LEVEL,
    MFI_OVERBOUGHT_LEVEL,
    MFI_OVERSOLD_LEVEL,
} from '@/domain/indicators/constants';
import type { OscillatorZone } from '@/domain/indicators/oscillatorZones';
import { rsiZone } from '@/domain/indicators/rsiZone';
import {
    CMF_BULLISH_CROSS_LEVEL,
    TREND_EMA_PERIOD,
} from '@/domain/signals/constants';
import { trendOf } from '@/domain/signals/trend';
import type {
    Bar,
    BollingerResult,
    IndicatorResult,
    MaStackDirection,
    TrendState,
} from '@/domain/types';

/** Which side of a line a value is on; `'at'` is exactly on it. */
export type LineSide = 'above' | 'below' | 'at';

/**
 * Where a close sits in its Bollinger Bands. A close exactly on a band is inside it, and a
 * close exactly on the middle line counts as the upper half.
 */
export type BollingerPosition =
    'above_upper' | 'upper_half' | 'lower_half' | 'below_lower';

/**
 * MFI reading: overbought at 80 or more, oversold at 20 or less, otherwise which side of 50
 * it is on (`'balanced'` is exactly 50). Above 50, money flow on up bars exceeds money flow
 * on down bars.
 */
export type MoneyFlowState =
    'overbought' | 'inflow' | 'balanced' | 'outflow' | 'oversold';

/** Consecutive bars in the same state. */
export interface StateRun<S extends string> {
    readonly state: S;
    /** Number of bars in the run, at least 1. */
    readonly bars: number;
}

/**
 * State history of each reading, oldest run first; the last run is the current state.
 *
 * A list covers only the bars after the last bar whose reading is unknown (warm-up, a
 * missing or non-finite value): runs before such a gap are dropped, not joined across it. It
 * is `[]` when the reading is unknown on the last bar. The first run of a list starts where
 * that coverage starts, so it may have begun earlier: read its `bars` as "at least".
 */
export interface IndicatorStateRuns {
    /** Close against the simple moving average of each requested period. */
    readonly priceVsMa: Readonly<Record<number, readonly StateRun<LineSide>[]>>;
    /**
     * `classifyTrend`, per bar. Where the EMA slope cannot be measured, `classifyTrend`
     * answers `'sideways'`; here the bar is unknown, so a short history gives `[]`.
     */
    readonly trend: readonly StateRun<TrendState>[];
    /** `classifyMaStack`, per bar, over the periods that have a value on the last bar. */
    readonly maStack: readonly StateRun<MaStackDirection>[];
    /** MACD histogram against 0: `'above'` means MACD is above its signal line. */
    readonly macdHistogram: readonly StateRun<LineSide>[];
    readonly rsi: readonly StateRun<OscillatorZone>[];
    readonly bollinger: readonly StateRun<BollingerPosition>[];
    /** Chaikin Money Flow against 0: `'above'` is accumulation, `'below'` distribution. */
    readonly cmf: readonly StateRun<LineSide>[];
    readonly mfi: readonly StateRun<MoneyFlowState>[];
}

type Reading = number | null | undefined;

const MACD_ZERO_LINE = 0;

const isFiniteReading = (n: Reading): n is number =>
    typeof n === 'number' && Number.isFinite(n);

function sideOf(value: Reading, line: Reading): LineSide | null {
    if (!isFiniteReading(value) || !isFiniteReading(line)) return null;
    if (value === line) return 'at';
    return value > line ? 'above' : 'below';
}

function bollingerPositionOf(
    close: number,
    band: BollingerResult | undefined
): BollingerPosition | null {
    const middleSide = sideOf(close, band?.middle);
    const upperSide = sideOf(close, band?.upper);
    const lowerSide = sideOf(close, band?.lower);
    if (middleSide === null || upperSide === null || lowerSide === null) {
        return null;
    }
    if (upperSide === 'above') return 'above_upper';
    if (lowerSide === 'below') return 'below_lower';
    return middleSide === 'below' ? 'lower_half' : 'upper_half';
}

function moneyFlowStateOf(mfi: Reading): MoneyFlowState | null {
    if (!isFiniteReading(mfi)) return null;
    if (mfi >= MFI_OVERBOUGHT_LEVEL) return 'overbought';
    if (mfi <= MFI_OVERSOLD_LEVEL) return 'oversold';
    if (mfi === MFI_BALANCE_LEVEL) return 'balanced';
    return mfi > MFI_BALANCE_LEVEL ? 'inflow' : 'outflow';
}

/**
 * Collapses per-bar states (oldest first) into runs. Only the bars after the last `null`
 * count: a run never bridges a bar whose state is unknown.
 */
function runsOf<S extends string>(
    states: readonly (S | null)[]
): readonly StateRun<S>[] {
    const known = states
        .slice(states.lastIndexOf(null) + 1)
        .filter((state): state is S => state !== null);
    const starts = known.flatMap((state, i) =>
        i === 0 || state !== known[i - 1] ? [i] : []
    );
    return starts.map((start, k) => ({
        state: known[start],
        bars: (starts[k + 1] ?? known.length) - start,
    }));
}

/**
 * How long each indicator reading has been in its current state, and the states before it.
 *
 * Every bar is classified with the rule that classifies the latest bar (`classifyTrend`,
 * `classifyMaStack`, `rsiZone`, the MFI and Bollinger lines), so the last run's `state` is
 * what those functions answer for `bars` (except a trend that cannot be measured, see
 * {@link IndicatorStateRuns}), and its `bars` says for how many bars it has held.
 * The last bar counts even while it is still filling: a state that flipped on it has
 * `bars: 1` and can flip back before the close.
 *
 * Values are classified as given. A consumer that displays rounded values should pass
 * rounded series, so a displayed `70.0` is never called neutral.
 *
 * Descriptive only: how long a state has lasted is not a forecast of how long it will last.
 *
 * @param bars - OHLCV bars, oldest first.
 * @param indicators - `calculateIndicators` of the same `bars`.
 * @param maPeriods - Moving-average periods for `priceVsMa` and `maStack`, shortest first.
 *   A period `indicators.ma` does not have gives `[]`.
 * @returns The runs of each reading over all of `bars`.
 *
 * @example
 * ```ts
 * const { cmf } = computeIndicatorStateRuns(bars, calculateIndicators(bars));
 * // [{ state: 'above', bars: 12 }, { state: 'below', bars: 3 }]
 * // distribution for 3 bars, after 12 bars of accumulation
 * ```
 */
export function computeIndicatorStateRuns(
    bars: readonly Bar[],
    indicators: IndicatorResult,
    maPeriods: readonly number[] = MA_DEFAULT_PERIODS
): IndicatorStateRuns {
    const last = bars.length - 1;
    const maAt = (period: number, i: number): Reading =>
        indicators.ma[period]?.[i];
    // The stack compares one fixed set of periods on every bar. A long average that is
    // still warming up would otherwise change the comparison, and look like a flip, on the
    // bar where it appears.
    const stackPeriods = maPeriods.filter(period =>
        isFiniteReading(maAt(period, last))
    );
    const stackAt = (i: number): MaStackDirection | null => {
        const values = stackPeriods
            .map(period => maAt(period, i))
            .filter(isFiniteReading);
        return values.length === stackPeriods.length
            ? classifyStackOrder(values)
            : null;
    };
    const trendEma = indicators.ema[TREND_EMA_PERIOD] ?? [];
    return {
        priceVsMa: Object.fromEntries(
            maPeriods.map(period => [
                period,
                runsOf(
                    bars.map((bar, i) => sideOf(bar.close, maAt(period, i)))
                ),
            ])
        ),
        trend: runsOf(bars.map((bar, i) => trendOf(bar.close, trendEma, i))),
        maStack: runsOf(bars.map((_, i) => stackAt(i))),
        macdHistogram: runsOf(
            bars.map((_, i) =>
                sideOf(indicators.macd[i]?.histogram, MACD_ZERO_LINE)
            )
        ),
        rsi: runsOf(
            bars.map((_, i) => {
                const rsi = indicators.rsi[i];
                return isFiniteReading(rsi) ? rsiZone(rsi) : null;
            })
        ),
        bollinger: runsOf(
            bars.map((bar, i) =>
                bollingerPositionOf(bar.close, indicators.bollinger[i])
            )
        ),
        cmf: runsOf(
            bars.map((_, i) =>
                sideOf(indicators.cmf[i], CMF_BULLISH_CROSS_LEVEL)
            )
        ),
        mfi: runsOf(bars.map((_, i) => moneyFlowStateOf(indicators.mfi[i]))),
    };
}
