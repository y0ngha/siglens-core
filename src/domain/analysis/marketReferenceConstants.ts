import type { HorizonKey, Timeframe } from '@/domain/types';

/** @internal Trailing-bar lookback window per horizon, per timeframe (capped at bars.length). */
export const HORIZON_WINDOWS_BY_TIMEFRAME: Record<
    Timeframe,
    Record<HorizonKey, number>
> = {
    '5Min': { short: 24, medium: 78, long: 200 },
    '15Min': { short: 26, medium: 78, long: 200 },
    '30Min': { short: 26, medium: 78, long: 200 },
    '1Hour': { short: 24, medium: 72, long: 200 },
    '4Hour': { short: 20, medium: 60, long: 180 },
    '1Day': { short: 20, medium: 60, long: 200 },
    // Weekly bars: ~5 months, ~1 year, ~3 years.
    '1Week': { short: 20, medium: 52, long: 156 },
};

/** @internal Which MA/EMA periods each horizon surfaces as levels. */
export const HORIZON_MA_PERIODS: Record<
    HorizonKey,
    { ma: readonly number[]; ema: readonly number[] }
> = {
    short: { ma: [20], ema: [9, 20] },
    medium: { ma: [60], ema: [60] },
    long: { ma: [120, 200], ema: [] },
};

/** @internal ADX threshold above which a horizon is labelled trending. */
export const ADX_TRENDING_THRESHOLD = 25;
/** @internal Efficiency-ratio threshold above which a horizon is labelled trending. */
export const EFFICIENCY_RATIO_TRENDING_THRESHOLD = 0.3;

/** @internal Camarilla pivot factor: level = C ± (H−L)·1.1/divisor. */
export const CAMARILLA_FACTOR = 1.1;
/** @internal Camarilla R3/S3 divisor. */
export const CAMARILLA_R3_S3_DIVISOR = 4;
/** @internal Camarilla R4/S4 divisor. */
export const CAMARILLA_R4_S4_DIVISOR = 2;

/** @internal Max reference levels surfaced per side, per horizon (prompt-size control). */
export const MAX_REFERENCE_LEVELS_PER_SIDE = 6;

/** @internal Factor converting a fraction to a percentage (distance %, fib ratio labels). */
export const RATIO_TO_PERCENT = 100;

/**
 * @internal Timeframes whose prompt carries the wider-structure landmarks
 * (`selectWideStructureLevels`). On these the printed lists are filled by levels scaled to one
 * bar (the prior bar's pivots, bands, short averages), so the farthest printed level sits
 * close to the price. On the short intraday timeframes the same lists hold levels scaled to
 * a whole session, many bars away, so nothing is added there. No committed measurement backs
 * the split (issue #480 records the offline one).
 */
export const WIDE_STRUCTURE_TIMEFRAMES: Readonly<Record<Timeframe, boolean>> = {
    '5Min': false,
    '15Min': false,
    '30Min': false,
    '1Hour': true,
    '4Hour': true,
    '1Day': true,
    '1Week': true,
};
/** @internal A wider-structure landmark lies at least this many ATR(14) from the last close (inclusive). */
export const WIDE_STRUCTURE_MIN_ATR_DISTANCE = 2;
/**
 * @internal A wider-structure candidate within this many ATR(14) of a printed level on its
 * side, or of a landmark already kept, is skipped (inclusive).
 */
export const WIDE_STRUCTURE_DEDUPE_ATR = 0.25;
/** @internal Wider-structure landmarks kept per side, nearest first. */
export const MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE = 3;

/** @internal Short EMA period for the trend-structure EMA stack. */
export const EMA_STACK_SHORT_PERIOD = 9;
/** @internal Long EMA period for the trend-structure EMA stack. */
export const EMA_STACK_LONG_PERIOD = 20;
/** @internal MA period used as the medium trend reference (priceVsMA60). */
export const TREND_STRUCTURE_MA_MEDIUM_PERIOD = 60;
/** @internal MA period used as the long trend reference (priceVsMA200). */
export const TREND_STRUCTURE_MA_LONG_PERIOD = 200;
