import type { Bar, IndicatorResult, TrendState } from '@/domain/types';
import {
    TREND_EMA_PERIOD,
    TREND_SLOPE_LOOKBACK,
    TREND_SLOPE_THRESHOLD,
} from '@/domain/signals/constants';

/**
 * @internal The {@link classifyTrend} rule on one bar: `ema[index]` against
 * `ema[index - TREND_SLOPE_LOOKBACK]` and `close`. `null` when either EMA value or the
 * close is missing or not finite, or the earlier EMA is 0.
 */
export function trendOf(
    close: number | undefined,
    ema: readonly (number | null)[],
    index: number
): TrendState | null {
    if (index < TREND_SLOPE_LOOKBACK) return null;
    const current = ema[index];
    const previous = ema[index - TREND_SLOPE_LOOKBACK];
    if (current === null || !Number.isFinite(current)) return null;
    if (previous === null || !Number.isFinite(previous) || previous === 0) {
        return null;
    }
    if (close === undefined || !Number.isFinite(close)) return null;

    const slope = (current - previous) / previous;
    if (slope >= TREND_SLOPE_THRESHOLD && close > current) return 'uptrend';
    if (slope <= -TREND_SLOPE_THRESHOLD && close < current) return 'downtrend';
    return 'sideways';
}

/**
 * Classify the prevailing trend state from EMA slope and recent close.
 *
 * Uses the EMA at the configured `TREND_EMA_PERIOD` and looks back
 * `TREND_SLOPE_LOOKBACK` bars to compute a relative slope. Returns:
 * - `'uptrend'` when the slope ≥ `+TREND_SLOPE_THRESHOLD` AND the last close
 *   is above the EMA.
 * - `'downtrend'` when the slope ≤ `-TREND_SLOPE_THRESHOLD` AND the last
 *   close is below the EMA.
 * - `'sideways'` otherwise (including warm-up windows where the required
 *   EMA period is not yet populated).
 *
 * @param bars - OHLCV bars sorted oldest-first.
 * @param indicators - Indicator suite produced by {@link calculateIndicators}.
 * @returns The classified trend state.
 *
 * @see detectSignals
 */
export function classifyTrend(
    bars: Bar[],
    indicators: IndicatorResult
): TrendState {
    const ema = indicators.ema[TREND_EMA_PERIOD];
    if (ema === undefined) return 'sideways';
    return trendOf(bars.at(-1)?.close, ema, ema.length - 1) ?? 'sideways';
}
