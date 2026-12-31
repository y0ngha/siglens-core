import type {
    Bar,
    ConfirmedSignalType,
    CrossDirection,
    IndicatorResult,
    MACDResult,
    Signal,
} from '@/domain/types';
import {
    MFI_OVERBOUGHT_LEVEL,
    MFI_OVERSOLD_LEVEL,
    PCTB_OVERBOUGHT,
    PCTB_OVERSOLD,
    RSI_OVERBOUGHT_LEVEL,
    RSI_OVERSOLD_LEVEL,
} from '@/domain/indicators/constants';
import { calculateMA } from '@/domain/indicators/ma';
import { SECONDS_PER_DAY } from '@/domain/constants/time';
import {
    CCI_BEARISH_CROSS_LEVEL,
    CCI_BULLISH_CROSS_LEVEL,
    CCI_OVERBOUGHT_CROSS_LEVEL,
    CCI_OVERSOLD_CROSS_LEVEL,
    CMF_BEARISH_CROSS_LEVEL,
    CMF_BULLISH_CROSS_LEVEL,
    CROSS_LOOKBACK_BARS,
    DMI_ADX_TREND_THRESHOLD,
    FIFTY_TWO_WEEK_LOOKBACK_DAYS,
    FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS,
    GAP_MIN_ATR_MULT,
    GOLDEN_CROSS_FAST_PERIOD,
    GOLDEN_CROSS_SLOW_PERIOD,
    SHORT_MA_CROSS_FAST_PERIOD,
    SHORT_MA_CROSS_SLOW_PERIOD,
    SQUEEZE_MOMENTUM_ZERO_CROSS,
} from '@/domain/signals/constants';

/** @internal Detects RSI in oversold territory (bullish confirmed signal). */
export function detectRsiOversold(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const rsi = indicators.rsi;
    if (rsi.length === 0) return null;
    const lastIdx = rsi.length - 1;
    const last = rsi[lastIdx];
    if (last === null) return null;
    if (last >= RSI_OVERSOLD_LEVEL) return null;
    return {
        type: 'rsi_oversold',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/** @internal Detects RSI in overbought territory (bearish confirmed signal). */
export function detectRsiOverbought(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const rsi = indicators.rsi;
    if (rsi.length === 0) return null;
    const lastIdx = rsi.length - 1;
    const last = rsi[lastIdx];
    if (last === null) return null;
    if (last <= RSI_OVERBOUGHT_LEVEL) return null;
    return {
        type: 'rsi_overbought',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/** @internal First fast/slow line cross index within the lookback window. */
export function findCross(
    fast: (number | null)[],
    slow: (number | null)[],
    lookback: number,
    direction: CrossDirection
): number | null {
    const len = Math.min(fast.length, slow.length);
    const start = Math.max(1, len - lookback);
    for (let i = start; i < len; i++) {
        const f = fast[i];
        const s = slow[i];
        const fPrev = fast[i - 1];
        const sPrev = slow[i - 1];
        if (f === null || s === null || fPrev === null || sPrev === null)
            continue;
        if (direction === 'up' && fPrev <= sPrev && f > s) return i;
        if (direction === 'down' && fPrev >= sPrev && f < s) return i;
    }
    return null;
}

/** @internal Returns the index of the first scalar threshold cross within the lookback window. */
export function findThresholdCross(
    values: (number | null)[],
    threshold: number,
    lookback: number,
    direction: CrossDirection
): number | null {
    const len = values.length;
    const start = Math.max(1, len - lookback);
    for (let i = start; i < len; i++) {
        const v = values[i];
        const vPrev = values[i - 1];
        if (v === null || vPrev === null) continue;
        if (direction === 'up' && vPrev <= threshold && v > threshold) return i;
        if (direction === 'down' && vPrev >= threshold && v < threshold)
            return i;
    }
    return null;
}

/** Which two SMAs cross, in which direction, and the signal that reports it. */
interface SmaCrossSpec {
    readonly fastPeriod: number;
    readonly slowPeriod: number;
    readonly direction: CrossDirection;
    readonly type: ConfirmedSignalType;
}

/**
 * Shared body of the four MA-cross detectors, so the golden/death pair (50/200) and the
 * short-term pair (20/50) cannot drift apart. Needs `slowPeriod + 1` bars. The signal's
 * bias follows the cross direction (`up` is bullish), so a call site cannot pair a
 * bullish type with a downward cross by accident.
 */
function detectSmaCross(
    bars: Bar[],
    indicators: IndicatorResult,
    { fastPeriod, slowPeriod, direction, type }: SmaCrossSpec
): Signal | null {
    if (bars.length < slowPeriod + 1) return null;
    const fast = indicators.ma[fastPeriod] ?? calculateMA(bars, fastPeriod);
    const slow = indicators.ma[slowPeriod] ?? calculateMA(bars, slowPeriod);
    const crossIdx = findCross(fast, slow, CROSS_LOOKBACK_BARS, direction);
    if (crossIdx === null) return null;
    return {
        type,
        direction: direction === 'up' ? 'bullish' : 'bearish',
        phase: 'confirmed',
        detectedAt: crossIdx,
    };
}

/**
 * Detects a golden cross: SMA50 crossing above SMA200 within the last
 * `CROSS_LOOKBACK_BARS` bars (bullish confirmed signal). Needs 201 bars.
 *
 * Before C11e this id meant SMA20/SMA50; that rule is now
 * {@link detectShortMaBullishCross}.
 *
 * @internal
 */
export function detectGoldenCross(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    return detectSmaCross(bars, indicators, {
        fastPeriod: GOLDEN_CROSS_FAST_PERIOD,
        slowPeriod: GOLDEN_CROSS_SLOW_PERIOD,
        direction: 'up',
        type: 'golden_cross',
    });
}

/** @internal Detects a death cross: SMA50 crossing below SMA200 within the last `CROSS_LOOKBACK_BARS` bars (bearish). Needs 201 bars. */
export function detectDeathCross(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    return detectSmaCross(bars, indicators, {
        fastPeriod: GOLDEN_CROSS_FAST_PERIOD,
        slowPeriod: GOLDEN_CROSS_SLOW_PERIOD,
        direction: 'down',
        type: 'death_cross',
    });
}

/** @internal Detects the short-term MA bullish cross: SMA20 crossing above SMA50 within the last `CROSS_LOOKBACK_BARS` bars. Needs 51 bars. */
export function detectShortMaBullishCross(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    return detectSmaCross(bars, indicators, {
        fastPeriod: SHORT_MA_CROSS_FAST_PERIOD,
        slowPeriod: SHORT_MA_CROSS_SLOW_PERIOD,
        direction: 'up',
        type: 'short_ma_bullish_cross',
    });
}

/** @internal Detects the short-term MA bearish cross: SMA20 crossing below SMA50 within the last `CROSS_LOOKBACK_BARS` bars. Needs 51 bars. */
export function detectShortMaBearishCross(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    return detectSmaCross(bars, indicators, {
        fastPeriod: SHORT_MA_CROSS_FAST_PERIOD,
        slowPeriod: SHORT_MA_CROSS_SLOW_PERIOD,
        direction: 'down',
        type: 'short_ma_bearish_cross',
    });
}

function findMacdCross(
    points: MACDResult[],
    lookback: number,
    direction: CrossDirection
): number | null {
    return findCross(
        points.map(p => p.macd),
        points.map(p => p.signal),
        lookback,
        direction
    );
}

/** @internal Detects MACD line crossing above its signal line (bullish confirmed signal). */
export function detectMacdBullishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const idx = findMacdCross(indicators.macd, CROSS_LOOKBACK_BARS, 'up');
    if (idx === null) return null;
    return {
        type: 'macd_bullish_cross',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects MACD line crossing below its signal line (bearish confirmed signal). */
export function detectMacdBearishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const idx = findMacdCross(indicators.macd, CROSS_LOOKBACK_BARS, 'down');
    if (idx === null) return null;
    return {
        type: 'macd_bearish_cross',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects a bounce off the lower Bollinger band (bullish confirmed signal). */
export function detectBollingerLowerBounce(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const bb = indicators.bollinger;
    const barsLength = bars.length;
    if (barsLength < 2 || bb.length < 2) return null;
    const lastIdx = barsLength - 1;
    const prevBar = bars[lastIdx - 1];
    const curBar = bars[lastIdx];
    const prevBB = bb[lastIdx - 1];
    if (prevBB.lower === null) return null;
    if (prevBar.low > prevBB.lower) return null;
    if (curBar.close <= prevBar.close) return null;
    return {
        type: 'bollinger_lower_bounce',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * @internal Detects a close above the upper Bollinger band (bearish confirmed signal).
 *
 * A state, not a crossing: it checks only the last bar (`close > upper`, no previous-bar test),
 * so it fires on every bar the close stays above the band. The Keltner and Ichimoku breakouts
 * fire only on the bar that crosses. The measured base rate (`measuredSignalBaseRates`) comes
 * from this rule, so do not add a crossing test without re-measuring it.
 */
export function detectBollingerUpperBreakout(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const bb = indicators.bollinger;
    const barsLength = bars.length;
    if (barsLength === 0 || bb.length === 0) return null;
    const lastIdx = barsLength - 1;
    const curBar = bars[lastIdx];
    const curBB = bb[lastIdx];
    if (curBB.upper === null) return null;
    if (curBar.close <= curBB.upper) return null;
    return {
        type: 'bollinger_upper_breakout',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/** @internal Detects Bollinger %B crossing up through PCTB_OVERSOLD on the last bar (bullish mean-reversion confirmed signal). */
export function detectBollingerPercentBOversold(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const d = indicators.bollingerDerived;
    if (d.length < 2) return null;
    const i = d.length - 1;
    const prev = d[i - 1].pctB;
    const cur = d[i].pctB;
    if (prev === null || cur === null) return null;
    if (prev <= PCTB_OVERSOLD && cur > PCTB_OVERSOLD) {
        return {
            type: 'bollinger_percentb_oversold',
            direction: 'bullish',
            phase: 'confirmed',
            detectedAt: i,
        };
    }
    return null;
}

/** @internal Detects Bollinger %B crossing down through PCTB_OVERBOUGHT on the last bar (bearish mean-reversion confirmed signal — the validated daily-short edge). */
export function detectBollingerPercentBOverbought(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const d = indicators.bollingerDerived;
    if (d.length < 2) return null;
    const i = d.length - 1;
    const prev = d[i - 1].pctB;
    const cur = d[i].pctB;
    if (prev === null || cur === null) return null;
    if (prev >= PCTB_OVERBOUGHT && cur < PCTB_OVERBOUGHT) {
        return {
            type: 'bollinger_percentb_overbought',
            direction: 'bearish',
            phase: 'confirmed',
            detectedAt: i,
        };
    }
    return null;
}

/** @internal Detects a Supertrend flip from down to up (bullish confirmed signal). */
export function detectSupertrendBullishFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const st = indicators.supertrend;
    if (st.length < 2) return null;
    const lastIdx = st.length - 1;
    const start = Math.max(1, lastIdx - CROSS_LOOKBACK_BARS + 1);
    for (let i = start; i <= lastIdx; i++) {
        const prev = st[i - 1].trend;
        const cur = st[i].trend;
        if (prev === 'down' && cur === 'up') {
            return {
                type: 'supertrend_bullish_flip',
                direction: 'bullish',
                phase: 'confirmed',
                detectedAt: i,
            };
        }
    }
    return null;
}

/** @internal Detects a close breaking above the Ichimoku cloud (bullish confirmed signal). */
export function detectIchimokuCloudBreakout(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const ichimoku = indicators.ichimoku;
    const barsLength = bars.length;
    if (barsLength < 2 || ichimoku.length < 2) return null;
    const lastIdx = barsLength - 1;

    const prevIchi = ichimoku[lastIdx - 1];
    const curIchi = ichimoku[lastIdx];
    if (
        prevIchi.senkouA === null ||
        prevIchi.senkouB === null ||
        curIchi.senkouA === null ||
        curIchi.senkouB === null
    ) {
        return null;
    }
    const prevKumoUpper = Math.max(prevIchi.senkouA, prevIchi.senkouB);
    const curKumoUpper = Math.max(curIchi.senkouA, curIchi.senkouB);
    const prevClose = bars[lastIdx - 1].close;
    const curClose = bars[lastIdx].close;
    if (prevClose > prevKumoUpper) return null;
    if (curClose <= curKumoUpper) return null;

    return {
        type: 'ichimoku_cloud_breakout',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * The levels each CCI cross type is detected at, in the order the detector searches them, and
 * the cross direction. The first level with a cross inside the lookback wins, even when a later
 * level has an earlier cross.
 */
const CCI_CROSS_SPECS: Readonly<
    Record<
        'cci_bullish_cross' | 'cci_bearish_cross',
        {
            readonly levels: readonly number[];
            readonly direction: CrossDirection;
        }
    >
> = {
    cci_bullish_cross: {
        levels: [CCI_OVERSOLD_CROSS_LEVEL, CCI_BULLISH_CROSS_LEVEL],
        direction: 'up',
    },
    cci_bearish_cross: {
        levels: [CCI_OVERBOUGHT_CROSS_LEVEL, CCI_BEARISH_CROSS_LEVEL],
        direction: 'down',
    },
};

/**
 * @internal The bar and level of the CCI cross of `type` that the detector reports on `series`
 * within the last `lookback` bars, or `null` (also for a type that is not a CCI cross). The CCI
 * detectors, the card's hold check and the replay scripts all read the cross through this one
 * function, so they cannot pick different levels: a bar that crosses two levels at once (-150 →
 * 150 crosses -100 and +100) reports the level searched first.
 */
export function findCciCross(
    type: string,
    series: readonly (number | null)[],
    lookback: number = CROSS_LOOKBACK_BARS
): { readonly index: number; readonly level: number } | null {
    const spec =
        type === 'cci_bullish_cross' || type === 'cci_bearish_cross'
            ? CCI_CROSS_SPECS[type]
            : undefined;
    if (spec === undefined) return null;
    for (const level of spec.levels) {
        const index = findThresholdCross(
            [...series],
            level,
            lookback,
            spec.direction
        );
        if (index !== null) return { index, level };
    }
    return null;
}

/** @internal Detects CCI crossing up through an oversold/momentum level (bullish confirmed signal). */
export function detectCciBullishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const cci = indicators.cci;
    if (cci.length < 2) return null;
    const cross = findCciCross('cci_bullish_cross', cci);
    if (cross === null) return null;
    return {
        type: 'cci_bullish_cross',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: cross.index,
    };
}

/** @internal Detects +DI crossing above -DI with strong ADX (bullish confirmed signal). */
export function detectDmiBullishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const dmi = indicators.dmi;
    if (dmi.length < 2) return null;
    const diPlus = dmi.map(d => d.diPlus);
    const diMinus = dmi.map(d => d.diMinus);
    const idx = findCross(diPlus, diMinus, CROSS_LOOKBACK_BARS, 'up');
    if (idx === null) return null;
    const adxAtCross = dmi[idx].adx;
    if (adxAtCross === null || adxAtCross < DMI_ADX_TREND_THRESHOLD)
        return null;
    return {
        type: 'dmi_bullish_cross',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects CMF crossing above zero into accumulation (bullish confirmed signal). */
export function detectCmfBullishFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const cmf = indicators.cmf;
    if (cmf.length < 2) return null;
    const idx = findThresholdCross(
        cmf,
        CMF_BULLISH_CROSS_LEVEL,
        CROSS_LOOKBACK_BARS,
        'up'
    );
    if (idx === null) return null;
    return {
        type: 'cmf_bullish_flip',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects MFI crossing up out of oversold within the lookback window (bullish confirmed signal). */
export function detectMfiOversoldBounce(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    // Consistency guard: every sibling cross detector (CCI/CMF/squeeze) bails on
    // fewer than 2 samples before calling findThresholdCross. Safe at runtime
    // either way, but kept uniform so the detectors read identically.
    if (indicators.mfi.length < 2) return null;
    const idx = findThresholdCross(
        indicators.mfi,
        MFI_OVERSOLD_LEVEL,
        CROSS_LOOKBACK_BARS,
        'up'
    );
    if (idx === null) return null;
    return {
        type: 'mfi_oversold_bounce',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects MFI crossing down out of overbought within the lookback window (bearish confirmed signal). */
export function detectMfiOverboughtReversal(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    // Consistency guard: every sibling cross detector (CCI/CMF/squeeze) bails on
    // fewer than 2 samples before calling findThresholdCross. Safe at runtime
    // either way, but kept uniform so the detectors read identically.
    if (indicators.mfi.length < 2) return null;
    const idx = findThresholdCross(
        indicators.mfi,
        MFI_OVERBOUGHT_LEVEL,
        CROSS_LOOKBACK_BARS,
        'down'
    );
    if (idx === null) return null;
    return {
        type: 'mfi_overbought_reversal',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/** @internal Detects a Parabolic SAR flip from down to up (bullish confirmed signal). */
export function detectParabolicSarFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const sar = indicators.parabolicSar;
    if (sar.length < 2) return null;
    const lastIdx = sar.length - 1;
    const start = Math.max(1, lastIdx - CROSS_LOOKBACK_BARS + 1);
    for (let i = start; i <= lastIdx; i++) {
        const prev = sar[i - 1].trend;
        const cur = sar[i].trend;
        if (prev === 'down' && cur === 'up') {
            return {
                type: 'parabolic_sar_flip',
                direction: 'bullish',
                phase: 'confirmed',
                detectedAt: i,
            };
        }
    }
    return null;
}

/** @internal Detects a close breaking above the upper Keltner channel (bullish confirmed signal). */
export function detectKeltnerUpperBreakout(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const keltner = indicators.keltnerChannel;
    const barsLength = bars.length;
    if (barsLength < 2 || keltner.length < 2) return null;
    const lastIdx = barsLength - 1;
    const prevKc = keltner[lastIdx - 1];
    const curKc = keltner[lastIdx];
    if (prevKc.upper === null || curKc.upper === null) return null;
    const prevClose = bars[lastIdx - 1].close;
    const curClose = bars[lastIdx].close;
    if (prevClose > prevKc.upper) return null;
    if (curClose <= curKc.upper) return null;
    return {
        type: 'keltner_upper_breakout',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/** @internal Detects squeeze momentum crossing above zero (bullish confirmed signal). */
export function detectSqueezeMomentumBullish(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const sqz = indicators.squeezeMomentum;
    if (sqz.length < 2) return null;
    const momentum = sqz.map(s => s.momentum);
    const idx = findThresholdCross(
        momentum,
        SQUEEZE_MOMENTUM_ZERO_CROSS,
        CROSS_LOOKBACK_BARS,
        'up'
    );
    if (idx === null) return null;
    return {
        type: 'squeeze_momentum_bullish',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

// ─── Bearish mirror detectors ─────────────────────────────────────────────────
// Each function below mirrors its bullish pair above with the inequality /
// direction inverted; behaviour is otherwise identical.

/**
 * @internal Detects a close breaking below the lower Keltner channel
 * (bearish confirmed signal). Mirror of {@link detectKeltnerUpperBreakout}.
 */
export function detectKeltnerLowerBreakout(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const keltner = indicators.keltnerChannel;
    const barsLength = bars.length;
    if (barsLength < 2 || keltner.length < 2) return null;
    const lastIdx = barsLength - 1;
    const prevKc = keltner[lastIdx - 1];
    const curKc = keltner[lastIdx];
    if (!prevKc || !curKc || prevKc.lower === null || curKc.lower === null)
        return null;
    const prevClose = bars[lastIdx - 1].close;
    const curClose = bars[lastIdx].close;
    if (prevClose < prevKc.lower) return null; // 이미 아래면 신규 아님
    if (curClose >= curKc.lower) return null; // 아직 안 깨면 null
    return {
        type: 'keltner_lower_breakout',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * @internal Detects a Supertrend flip from up to down (bearish confirmed
 * signal). Mirror of {@link detectSupertrendBullishFlip}.
 */
export function detectSupertrendBearishFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const st = indicators.supertrend;
    if (st.length < 2) return null;
    const lastIdx = st.length - 1;
    const start = Math.max(1, lastIdx - CROSS_LOOKBACK_BARS + 1);
    for (let i = start; i <= lastIdx; i++) {
        const prev = st[i - 1].trend;
        const cur = st[i].trend;
        if (prev === 'up' && cur === 'down') {
            return {
                type: 'supertrend_bearish_flip',
                direction: 'bearish',
                phase: 'confirmed',
                detectedAt: i,
            };
        }
    }
    return null;
}

/**
 * @internal Detects a Parabolic SAR flip from up to down (bearish confirmed
 * signal). Mirror of {@link detectParabolicSarFlip}.
 */
export function detectParabolicSarBearishFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const sar = indicators.parabolicSar;
    if (sar.length < 2) return null;
    const lastIdx = sar.length - 1;
    const start = Math.max(1, lastIdx - CROSS_LOOKBACK_BARS + 1);
    for (let i = start; i <= lastIdx; i++) {
        const prev = sar[i - 1].trend;
        const cur = sar[i].trend;
        if (prev === 'up' && cur === 'down') {
            return {
                type: 'parabolic_sar_bearish_flip',
                direction: 'bearish',
                phase: 'confirmed',
                detectedAt: i,
            };
        }
    }
    return null;
}

/**
 * @internal Detects a close breaking below the Ichimoku cloud (bearish
 * confirmed signal). Mirror of {@link detectIchimokuCloudBreakout} — uses the
 * kumo lower edge (min of senkouA/B) and an opposite breach direction.
 */
export function detectIchimokuCloudBreakdown(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const ichimoku = indicators.ichimoku;
    const barsLength = bars.length;
    if (barsLength < 2 || ichimoku.length < 2) return null;
    const lastIdx = barsLength - 1;

    const prevIchi = ichimoku[lastIdx - 1];
    const curIchi = ichimoku[lastIdx];
    if (
        !prevIchi ||
        !curIchi ||
        prevIchi.senkouA === null ||
        prevIchi.senkouB === null ||
        curIchi.senkouA === null ||
        curIchi.senkouB === null
    ) {
        return null;
    }
    const prevKumoLower = Math.min(prevIchi.senkouA, prevIchi.senkouB);
    const curKumoLower = Math.min(curIchi.senkouA, curIchi.senkouB);
    const prevClose = bars[lastIdx - 1].close;
    const curClose = bars[lastIdx].close;
    if (prevClose < prevKumoLower) return null; // 이미 구름 아래면 신규 아님
    if (curClose >= curKumoLower) return null; // 아직 하향 이탈 안 하면 null

    return {
        type: 'ichimoku_cloud_breakdown',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * @internal Detects CCI crossing down through an overbought/momentum level
 * (bearish confirmed signal). Mirror of {@link detectCciBullishCross}.
 */
export function detectCciBearishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const cci = indicators.cci;
    if (cci.length < 2) return null;
    const cross = findCciCross('cci_bearish_cross', cci);
    if (cross === null) return null;
    return {
        type: 'cci_bearish_cross',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: cross.index,
    };
}

/**
 * @internal Detects -DI crossing above +DI with strong ADX (bearish confirmed
 * signal). Mirror of {@link detectDmiBullishCross}.
 */
export function detectDmiBearishCross(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const dmi = indicators.dmi;
    if (dmi.length < 2) return null;
    const diPlus = dmi.map(d => d.diPlus);
    const diMinus = dmi.map(d => d.diMinus);
    const idx = findCross(diMinus, diPlus, CROSS_LOOKBACK_BARS, 'up');
    if (idx === null) return null;
    const adxAtCross = dmi[idx].adx;
    if (adxAtCross === null || adxAtCross < DMI_ADX_TREND_THRESHOLD)
        return null;
    return {
        type: 'dmi_bearish_cross',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/**
 * @internal Detects CMF crossing below zero into distribution (bearish
 * confirmed signal). Mirror of {@link detectCmfBullishFlip}.
 */
export function detectCmfBearishFlip(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const cmf = indicators.cmf;
    if (cmf.length < 2) return null;
    const idx = findThresholdCross(
        cmf,
        CMF_BEARISH_CROSS_LEVEL,
        CROSS_LOOKBACK_BARS,
        'down'
    );
    if (idx === null) return null;
    return {
        type: 'cmf_bearish_flip',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

/**
 * @internal Detects squeeze momentum crossing below zero (bearish confirmed
 * signal). Mirror of {@link detectSqueezeMomentumBullish}.
 */
export function detectSqueezeMomentumBearish(
    _bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    const sqz = indicators.squeezeMomentum;
    if (sqz.length < 2) return null;
    const momentum = sqz.map(s => s.momentum);
    const idx = findThresholdCross(
        momentum,
        SQUEEZE_MOMENTUM_ZERO_CROSS,
        CROSS_LOOKBACK_BARS,
        'down'
    );
    if (idx === null) return null;
    return {
        type: 'squeeze_momentum_bearish',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: idx,
    };
}

// ─── Price-structure detectors (52-week extremes, gaps) ──────────────────────
// Read bars only (plus ATR for the gap floor). Not measured for confluence —
// `evaluateConfluence` leaves them out of its tally.

/**
 * @internal
 * Bars in the 52-week window `[last.time − 365d, last.time)`, or `null` when
 * there are fewer than 2 bars or the window's first bar is younger than
 * `FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS` — the history does not reach back a
 * year. Time-based on purpose: on any timeframe the detector fires only when
 * a year of bars is actually present.
 */
export function fiftyTwoWeekWindow(bars: readonly Bar[]): Bar[] | null {
    if (bars.length < 2) return null;
    const lastTime = bars[bars.length - 1].time;
    const from = lastTime - FIFTY_TWO_WEEK_LOOKBACK_DAYS * SECONDS_PER_DAY;
    const window = bars.filter(bar => bar.time >= from && bar.time < lastTime);
    if (window.length === 0) return null;
    const coveredFrom =
        lastTime - FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS * SECONDS_PER_DAY;
    return window[0].time <= coveredFrom ? window : null;
}

/** @internal Detects a close above every high of the prior 52 weeks (bullish confirmed signal). */
export function detectNew52WeekHigh(
    bars: Bar[],
    _indicators: IndicatorResult
): Signal | null {
    const window = fiftyTwoWeekWindow(bars);
    if (window === null) return null;
    const lastIdx = bars.length - 1;
    const priorHigh = window.reduce(
        (max, bar) => Math.max(max, bar.high),
        -Infinity
    );
    if (bars[lastIdx].close <= priorHigh) return null;
    return {
        type: 'new_52w_high',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * @internal Detects a close below every low of the prior 52 weeks (bearish
 * confirmed signal). Mirror of {@link detectNew52WeekHigh}.
 */
export function detectNew52WeekLow(
    bars: Bar[],
    _indicators: IndicatorResult
): Signal | null {
    const window = fiftyTwoWeekWindow(bars);
    if (window === null) return null;
    const lastIdx = bars.length - 1;
    const priorLow = window.reduce(
        (min, bar) => Math.min(min, bar.low),
        Infinity
    );
    if (bars[lastIdx].close >= priorLow) return null;
    return {
        type: 'new_52w_low',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/** Smallest gap that counts: `GAP_MIN_ATR_MULT × ATR` at the last bar, or 0 when ATR is unavailable. */
function minGapSize(indicators: IndicatorResult): number {
    const atr = indicators.atr[indicators.atr.length - 1];
    return typeof atr === 'number' && Number.isFinite(atr) && atr > 0
        ? GAP_MIN_ATR_MULT * atr
        : 0;
}

/** @internal Detects the last bar's low opening a gap above the previous bar's high (bullish confirmed signal). */
export function detectGapUp(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    if (bars.length < 2) return null;
    const lastIdx = bars.length - 1;
    const gap = bars[lastIdx].low - bars[lastIdx - 1].high;
    if (gap <= 0 || gap < minGapSize(indicators)) return null;
    return {
        type: 'gap_up',
        direction: 'bullish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}

/**
 * @internal Detects the last bar's high opening a gap below the previous
 * bar's low (bearish confirmed signal). Mirror of {@link detectGapUp}.
 */
export function detectGapDown(
    bars: Bar[],
    indicators: IndicatorResult
): Signal | null {
    if (bars.length < 2) return null;
    const lastIdx = bars.length - 1;
    const gap = bars[lastIdx - 1].low - bars[lastIdx].high;
    if (gap <= 0 || gap < minGapSize(indicators)) return null;
    return {
        type: 'gap_down',
        direction: 'bearish',
        phase: 'confirmed',
        detectedAt: lastIdx,
    };
}
