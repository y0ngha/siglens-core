import type { Bar, IndicatorResult, Signal, Timeframe } from '@/domain/types';
import {
    detectBollingerLowerBounce,
    detectBollingerPercentBOverbought,
    detectBollingerPercentBOversold,
    detectBollingerUpperBreakout,
    detectCciBearishCross,
    detectCciBullishCross,
    detectCmfBearishFlip,
    detectCmfBullishFlip,
    detectDeathCross,
    detectDmiBearishCross,
    detectDmiBullishCross,
    detectGapDown,
    detectGapUp,
    detectGoldenCross,
    detectIchimokuCloudBreakdown,
    detectIchimokuCloudBreakout,
    detectKeltnerLowerBreakout,
    detectKeltnerUpperBreakout,
    detectMacdBearishCross,
    detectMacdBullishCross,
    detectMfiOverboughtReversal,
    detectMfiOversoldBounce,
    detectNew52WeekHigh,
    detectNew52WeekLow,
    detectParabolicSarBearishFlip,
    detectParabolicSarFlip,
    detectRsiOverbought,
    detectRsiOversold,
    detectShortMaBearishCross,
    detectShortMaBullishCross,
    detectSqueezeMomentumBearish,
    detectSqueezeMomentumBullish,
    detectSupertrendBearishFlip,
    detectSupertrendBullishFlip,
} from '@/domain/signals/confirmed';
import {
    detectBollingerSqueezeBearish,
    detectBollingerSqueezeBullish,
    detectMacdHistogramBearishConvergence,
    detectMacdHistogramBullishConvergence,
    detectResistanceProximityBearish,
    detectRsiBearishDivergence,
    detectRsiBullishDivergence,
    detectSupportProximityBullish,
} from '@/domain/signals/anticipation';

export { classifyTrend } from '@/domain/signals/trend';

type Detector = (
    bars: Bar[],
    indicators: IndicatorResult,
    timeframe?: Timeframe
) => Signal | null;

const DETECTORS: readonly Detector[] = [
    detectRsiOversold,
    detectRsiOverbought,
    detectGoldenCross,
    detectDeathCross,
    detectShortMaBullishCross,
    detectShortMaBearishCross,
    detectMacdBullishCross,
    detectMacdBearishCross,
    detectBollingerLowerBounce,
    detectBollingerUpperBreakout,
    detectBollingerPercentBOversold,
    detectBollingerPercentBOverbought,
    detectSupertrendBullishFlip,
    detectSupertrendBearishFlip,
    detectIchimokuCloudBreakout,
    detectIchimokuCloudBreakdown,
    detectCciBullishCross,
    detectCciBearishCross,
    detectDmiBullishCross,
    detectDmiBearishCross,
    detectCmfBullishFlip,
    detectCmfBearishFlip,
    detectMfiOversoldBounce,
    detectMfiOverboughtReversal,
    detectParabolicSarFlip,
    detectParabolicSarBearishFlip,
    detectKeltnerUpperBreakout,
    detectKeltnerLowerBreakout,
    detectSqueezeMomentumBullish,
    detectSqueezeMomentumBearish,
    detectNew52WeekHigh,
    detectNew52WeekLow,
    detectGapUp,
    detectGapDown,
    detectRsiBullishDivergence,
    detectRsiBearishDivergence,
    detectMacdHistogramBullishConvergence,
    detectMacdHistogramBearishConvergence,
    detectBollingerSqueezeBullish,
    detectBollingerSqueezeBearish,
    detectSupportProximityBullish,
    detectResistanceProximityBearish,
];

/**
 * Run every bundled signal detector against bars + indicators and collect
 * the non-null results.
 *
 * Combines 34 confirmed-signal detectors — bullish/bearish mirror pairs for
 * RSI overbought / oversold, golden / death cross (SMA50/SMA200), short-term MA cross (SMA20/SMA50), MACD cross, Bollinger band
 * touches, Bollinger %B mean-reversion crosses, Supertrend / Parabolic SAR
 * flips, Ichimoku breakout / breakdown,
 * CCI / DMI / CMF crosses, MFI bounce / reversal, Keltner breakouts,
 * squeeze momentum, 52-week high / low (a close past the prior year's
 * extreme, only once a year of bars is present) and gap up / down — with 8
 * anticipation-signal detectors (RSI / MACD
 * histogram divergences, Bollinger squeeze, support / resistance proximity,
 * etc.).
 *
 * @param bars - OHLCV bars sorted oldest-first.
 * @param indicators - Indicator suite produced by {@link calculateIndicators}.
 * @param options - Optional. `timeframe`: the timeframe of `bars`. On an intraday
 *   one, support / resistance proximity means within 0.5 ATR(14) of the moving
 *   average; on `1Day` and `1Week`, or when omitted, within 2% of it. No other
 *   detector reads it, so pass it whenever the bars are intraday.
 * @returns A read-only array of detected signals; empty when no detectors fire.
 *
 * @example
 * ```ts
 * const signals = detectSignals(bars, calculateIndicators(bars));
 * for (const s of signals) console.log(s.type, s.direction);
 * ```
 *
 * @see calculateIndicators
 * @see classifyTrend
 */
export function detectSignals(
    bars: Bar[],
    indicators: IndicatorResult,
    options?: { timeframe?: Timeframe }
): readonly Signal[] {
    if (bars.length === 0) return [];
    return DETECTORS.map(d => d(bars, indicators, options?.timeframe)).filter(
        (s): s is Signal => s !== null
    );
}
