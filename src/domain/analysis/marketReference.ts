import type {
    AssetClass,
    Bar,
    CamarillaPivotLevels,
    CurrencyCode,
    FibonacciProjection,
    HorizonKey,
    HorizonReference,
    IndicatorResult,
    MarketReference,
    MarketSessionSpec,
    PriceVsLevel,
    ReferenceLevel,
    SMCResult,
    SMCSwingPoint,
    StandardPivotLevels,
    Timeframe,
    TrendStructure,
} from '@/domain/types';
import {
    HORIZON_WINDOWS_BY_TIMEFRAME,
    HORIZON_MA_PERIODS,
    ADX_TRENDING_THRESHOLD,
    EFFICIENCY_RATIO_TRENDING_THRESHOLD,
    RATIO_TO_PERCENT,
    EMA_STACK_SHORT_PERIOD,
    EMA_STACK_LONG_PERIOD,
    TREND_STRUCTURE_MA_MEDIUM_PERIOD,
    TREND_STRUCTURE_MA_LONG_PERIOD,
} from '@/domain/analysis/marketReferenceConstants';
import {
    AT_PRICE_BAR_RANGE_FRACTION,
    collectIndicatorLevels,
    splitBySide,
    roundNumberLevels,
    makeReferenceLevel,
    lastFiniteNumber,
    meanBarRangePercent,
} from '@/domain/analysis/referenceLevels';
import { hasUsablePrices } from '@/domain/analysis/analysisUtils';
import { isLastPeriodBarFinished } from '@/domain/analysis/barPeriods';
import { etCalendarDate } from '@/domain/marketCalendar';
import { anchoredVwap } from '@/domain/analysis/anchoredVwap';
import {
    computeDominantFibonacciProjection,
    computeAbcExtension,
} from '@/domain/analysis/fibLevels';
import {
    computeStandardPivot,
    computeCamarillaPivot,
    computeFibonacciPivot,
    computeWoodiePivot,
    computeDeMarkPivot,
    STANDARD_PIVOT_KEYS,
    CAMARILLA_LEVEL_KEYS,
} from '@/domain/analysis/pivotLevels';
import {
    efficiencyRatio,
    classifyEmaStack,
    classifySwingStructure,
} from '@/domain/analysis/trendStructure';
import {
    KST_OFFSET_HOURS,
    MS_PER_SECOND,
    SECONDS_PER_DAY,
    SECONDS_PER_HOUR,
} from '@/domain/constants/time';
import {
    calculateVolumeProfile,
    volumeProfileRowsFor,
} from '@/domain/indicators/volume-profile';
import { VP_MIN_BARS } from '@/domain/indicators/constants';
import { localSessionParts } from '@/domain/session';
import { findLastIndex } from '@/domain/arrayCompat';
import { maxOf, minOf } from '@/domain/extent';

const EFFICIENCY_PERIOD = 20;

/** @internal Maps a bar to a key shared by every bar of the same trading session. */
export type SessionKey = (bar: Bar) => number;

const DATE_KEY_YEAR_FACTOR = 10_000;
const DATE_KEY_MONTH_FACTOR = 100;

/** Crypto trades a UTC day. */
const utcSessionDay: SessionKey = bar => Math.floor(bar.time / SECONDS_PER_DAY);

/** KRX sessions (09:00–15:30 KST) fall inside one KST calendar date. */
const kstSessionDay: SessionKey = bar =>
    Math.floor(
        (bar.time + KST_OFFSET_HOURS * SECONDS_PER_HOUR) / SECONDS_PER_DAY
    );

/**
 * U.S. sessions fall inside one **Eastern** calendar date. A UTC date split them: after-hours
 * bars run to 20:00 ET, which is 00:00–01:00 UTC the next day, so a chart that includes
 * extended hours had the evening tail of one session counted into the next.
 */
const etSessionDay: SessionKey = bar => {
    const { year, month, day } = etCalendarDate(
        new Date(bar.time * MS_PER_SECOND)
    );
    return year * DATE_KEY_YEAR_FACTOR + month * DATE_KEY_MONTH_FACTOR + day;
};

/** @internal The session calendar of the listing: supplied, never inferred from the symbol. */
export const sessionKeyFor = (
    assetClass: AssetClass,
    currency: CurrencyCode
): SessionKey => {
    if (assetClass === 'crypto') return utcSessionDay;
    return currency === 'KRW' ? kstSessionDay : etSessionDay;
};

/**
 * The market clock a daily chart needs to tell a finished last bar from a forming one:
 * the listing's session schedule and the instant the analysis is made at. Supplied by the
 * caller — domain code never reads the wall clock.
 */
export interface MarketReferenceClock {
    readonly session: MarketSessionSpec;
    readonly now: Date;
}

/**
 * Whether a daily chart's last bar is a finished session at `clock.now`.
 *
 * Daily bars are stamped at UTC midnight of their trading date, which is compared with the
 * session's own local date: an earlier date is a finished session (a weekend, a pre-open
 * Monday, or a feed that has not produced today's bar yet), today's bar is finished only at
 * or after that day's close (the exchange calendar's half-day close counts). Without a clock
 * — or on a 24/7 session, whose daily bar closes at the UTC boundary and is never "done" at
 * an arbitrary instant — it reports `false`, the prior behaviour.
 *
 * @internal
 */
export function isLastDailyBarFinished(
    lastBar: Bar,
    clock: MarketReferenceClock | undefined
): boolean {
    if (clock === undefined || clock.session.kind === 'always-open') {
        return false;
    }
    const { session, now } = clock;
    const barDate = new Date(lastBar.time * MS_PER_SECOND);
    const barKey =
        barDate.getUTCFullYear() * DATE_KEY_YEAR_FACTOR +
        (barDate.getUTCMonth() + 1) * DATE_KEY_MONTH_FACTOR +
        barDate.getUTCDate();
    const local = localSessionParts(now, session.timeZone);
    const localKey =
        local.year * DATE_KEY_YEAR_FACTOR +
        local.month * DATE_KEY_MONTH_FACTOR +
        local.day;
    if (barKey !== localKey) return barKey < localKey;
    const closeMinute = session.closeMinuteFor?.(now) ?? session.closeMinute;
    return local.minutesOfDay >= closeMinute;
}

/**
 * The bar floor pivots are computed from: on a daily or weekly chart the last **finished** period —
 * the last bar once its session has closed (see {@link isLastDailyBarFinished}), the bar
 * before it while that bar is still forming — otherwise the previous **session**.
 *
 * Pivots used to come from the previous bar on every timeframe. Standard and Camarilla
 * pivots are defined on the prior session's high/low/close, and on an intraday chart the
 * previous bar is a sliver of that — its pivot point lands on top of the price (`Pivot PP
 * … 0.01% away` on hourly AAPL) and its "S3" can sit above the price. Those levels then
 * became the nearest support/resistance the prompt handed to the model for stops.
 * Aggregating the prior session's bars restores the levels traders actually watch.
 *
 * Bars without usable prices are left out of the aggregate: one NaN high made the session
 * high NaN, every pivot NaN, and every pivot level then fell out of both sides silently.
 */
function pivotSourceBar(
    bars: readonly Bar[],
    timeframe: Timeframe,
    sessionKey: SessionKey,
    clock: MarketReferenceClock | undefined
): Bar | null {
    if (timeframe === '1Day' || timeframe === '1Week') {
        // A finished last bar IS the last finished session: taking the bar before it
        // printed the previous session's pivots on every post-close analysis. On a weekly
        // chart the same rule reads "the last finished week": the classic pivots of the last
        // completed week, whose bar is the last one only once the week is over.
        const last = bars.at(-1);
        const lastFinished =
            last !== undefined &&
            (timeframe === '1Day'
                ? isLastDailyBarFinished(last, clock)
                : isLastPeriodBarFinished(last, 'week', clock));
        if (last !== undefined && lastFinished) {
            return hasUsablePrices(last) ? last : null;
        }
        if (bars.length < 2) return null;
        const prior = bars[bars.length - 2];
        return hasUsablePrices(prior) ? prior : null;
    }
    if (bars.length < 2) return null;

    const lastDay = sessionKey(bars[bars.length - 1]);
    const priorEnd = findLastIndex(bars, b => sessionKey(b) !== lastDay);
    if (priorEnd < 0) return null;
    const priorDay = sessionKey(bars[priorEnd]);
    const priorStart =
        findLastIndex(
            bars,
            (b, i) => i < priorEnd && sessionKey(b) !== priorDay
        ) + 1;
    const session = bars
        .slice(priorStart, priorEnd + 1)
        .filter(hasUsablePrices);
    if (session.length === 0) return null;
    return {
        time: session[0].time,
        open: session[0].open,
        high: maxOf(session.map(b => b.high)),
        low: minOf(session.map(b => b.low)),
        close: session[session.length - 1].close,
        volume: session.reduce((sum, b) => sum + b.volume, 0),
    };
}
const MIN_EFFICIENCY_PERIOD = 2;
const FIB_RATIO_DECIMAL_PLACES = 1;

/**
 * @internal `0.618` → `61.8%`, `1.0` → `100%` (no trailing `.0`) — the one
 * ratio label format shared by the `Fib …%` level rows and the prompt's
 * `Fib table:`/`Fib ABC table:` lines, so all three always read alike.
 */
export const formatFibRatio = (ratio: number): string => {
    const text = (ratio * RATIO_TO_PERCENT).toFixed(FIB_RATIO_DECIMAL_PLACES);
    return `${text.endsWith('.0') ? text.slice(0, -2) : text}%`;
};

// `price === level` resolves to 'above' (tie-breaking — PriceVsLevel has no 'at').
const priceVs = (price: number, level: number | null): PriceVsLevel =>
    level == null ? 'unknown' : price >= level ? 'above' : 'below';

/**
 * Anchored-VWAP reference level for one anchor swing (0 or 1 levels): empty when
 * there is no anchor or the AVWAP is undefined for the anchored range.
 */
function resolveAvwapLevel(
    bars: Bar[],
    swing: SMCSwingPoint | null,
    label: string,
    currentPrice: number
): ReferenceLevel[] {
    if (swing === null) return [];
    const value = anchoredVwap(bars, swing.index);
    return value != null
        ? [makeReferenceLevel(value, label, 'avwap', currentPrice)]
        : [];
}

// ema/ma/adx read their latest value from the GLOBAL `indicators` (full-history
// series — e.g. MA200 needs the full lookback, so a per-window recompute would be
// wrong), so priceVsMA60/priceVsMA200/emaStack/adx are identical across horizons.
// Only swingStructure (window-filtered swings) and efficiencyRatio differ per horizon.
function buildStructure(
    barWindow: Bar[],
    indicators: IndicatorResult,
    currentPrice: number,
    windowSwingHighs: readonly SMCSwingPoint[],
    windowSwingLows: readonly SMCSwingPoint[]
): TrendStructure {
    const closes = barWindow.map(b => b.close);
    const er = efficiencyRatio(
        closes,
        Math.min(
            EFFICIENCY_PERIOD,
            Math.max(MIN_EFFICIENCY_PERIOD, closes.length - 1)
        )
    );
    const ema9 = lastFiniteNumber(indicators.ema[EMA_STACK_SHORT_PERIOD] ?? []);
    const ema20 = lastFiniteNumber(indicators.ema[EMA_STACK_LONG_PERIOD] ?? []);
    const ma60 = lastFiniteNumber(
        indicators.ma[TREND_STRUCTURE_MA_MEDIUM_PERIOD] ?? []
    );
    const ma200 = lastFiniteNumber(
        indicators.ma[TREND_STRUCTURE_MA_LONG_PERIOD] ?? []
    );
    const adx = lastFiniteNumber(indicators.dmi.map(d => d.adx));
    const trending =
        (adx != null && adx >= ADX_TRENDING_THRESHOLD) ||
        (er != null && er >= EFFICIENCY_RATIO_TRENDING_THRESHOLD);
    return {
        priceVsMA60: priceVs(currentPrice, ma60),
        priceVsMA200: priceVs(currentPrice, ma200),
        emaStack:
            ema9 != null && ema20 != null
                ? classifyEmaStack(currentPrice, ema9, ema20)
                : 'mixed',
        swingStructure: classifySwingStructure(
            windowSwingHighs.map(s => s.price),
            windowSwingLows.map(s => s.price)
        ),
        adx,
        efficiencyRatio: er,
        regime: trending ? 'trending' : 'ranging',
    };
}

/**
 * A reference level must be a quotable price. Fibonacci and ABC extensions
 * (`high − ratio·range`) go negative on a deep down-leg, and any other family
 * can in principle emit 0; such a value is not a level, so it never reaches
 * `splitBySide` (and from there the prompt lists, stop candidates and agent
 * tools). `toLevel` applies the same rule to indicator levels, and the wider-structure
 * landmarks reuse this predicate.
 *
 * @internal
 */
export const isPositiveLevel = (level: ReferenceLevel): boolean =>
    Number.isFinite(level.price) && level.price > 0;

/**
 * @internal The swing highs and lows of a trailing window that starts at bar `startIndex`: the
 * one window filter the horizon blocks and the wider-structure landmarks share.
 */
export const swingsWithinWindow = (
    smc: SMCResult,
    startIndex: number
): Pick<SMCResult, 'swingHighs' | 'swingLows'> => ({
    swingHighs: smc.swingHighs.filter(s => s.index >= startIndex),
    swingLows: smc.swingLows.filter(s => s.index >= startIndex),
});

/** @internal The `Fib …%` and `Fib ext …%` levels of one Fibonacci projection (none without one). */
export const fibProjectionLevels = (
    fib: FibonacciProjection | null,
    currentPrice: number
): ReferenceLevel[] =>
    fib
        ? [
              ...fib.retracements.map(r =>
                  makeReferenceLevel(
                      r.price,
                      `Fib ${formatFibRatio(r.ratio)}`,
                      'fib_retracement',
                      currentPrice
                  )
              ),
              ...fib.extensions.map(e =>
                  makeReferenceLevel(
                      e.price,
                      `Fib ext ${formatFibRatio(e.ratio)}`,
                      'fib_extension',
                      currentPrice
                  )
              ),
          ]
        : [];

/** @internal The `Swing high` and `Swing low` levels of a window's swings, highs first. */
export const swingReferenceLevels = (
    swingHighs: readonly SMCSwingPoint[],
    swingLows: readonly SMCSwingPoint[],
    currentPrice: number
): ReferenceLevel[] => [
    ...swingHighs.map(s =>
        makeReferenceLevel(s.price, 'Swing high', 'swing_high', currentPrice)
    ),
    ...swingLows.map(s =>
        makeReferenceLevel(s.price, 'Swing low', 'swing_low', currentPrice)
    ),
];

function buildHorizon(
    bars: Bar[],
    indicators: IndicatorResult,
    key: HorizonKey,
    timeframe: Timeframe,
    windowBars: number,
    standardPivot: StandardPivotLevels | null,
    camarillaPivot: CamarillaPivotLevels | null,
    atPriceBandPercent: number
): HorizonReference {
    const barsLen = bars.length;
    const windowLen = Math.min(windowBars, barsLen);
    const barWindow = windowLen > 0 ? bars.slice(barsLen - windowLen) : [];
    const startIndex = barsLen - windowLen;
    const lastBar = windowLen > 0 ? barWindow[windowLen - 1] : null;
    const currentPrice = lastBar?.close ?? 0;

    const { swingHighs: windowSwingHighs, swingLows: windowSwingLows } =
        swingsWithinWindow(indicators.smc, startIndex);
    // A window shorter than the profile's usual minimum (the short horizon is 20-26 bars
    // against 30) used to yield `null` always. It now builds from its own full window,
    // with proportionally fewer rows; a window cut short by missing bars still gets none,
    // and the medium and long horizons keep the default minimum and row count.
    const vpMinBars = Math.min(windowBars, VP_MIN_BARS);
    const windowVp =
        windowLen > 0
            ? calculateVolumeProfile(
                  barWindow,
                  volumeProfileRowsFor(windowLen),
                  vpMinBars
              )
            : null;
    const periods = HORIZON_MA_PERIODS[key];

    const windowSmc = {
        ...indicators.smc,
        swingHighs: windowSwingHighs,
        swingLows: windowSwingLows,
    };
    // The window's dominant swing pair, so the three horizons can resolve to different legs.
    const fib = computeDominantFibonacciProjection(windowSmc);
    const fibLevels = fibProjectionLevels(fib, currentPrice);

    // ABC extension — a separate, longer-tail swing triplet from the same
    // window: only renders once a real retracement
    // swing (C) has confirmed after B, so it is `null` far more often than
    // `fib` above.
    const abc = computeAbcExtension(windowSmc);
    const abcExtensionLevels: ReferenceLevel[] = abc
        ? abc.extensions.map(e =>
              makeReferenceLevel(
                  e.price,
                  `Fib ABC ext ${formatFibRatio(e.ratio)}`,
                  'fib_abc_extension',
                  currentPrice
              )
          )
        : [];

    const standardPivotLevels: ReferenceLevel[] = standardPivot
        ? STANDARD_PIVOT_KEYS.map(k =>
              makeReferenceLevel(
                  standardPivot[k],
                  `Pivot ${k.toUpperCase()}`,
                  'pivot_standard',
                  currentPrice
              )
          )
        : [];
    const camarillaLevels: ReferenceLevel[] = camarillaPivot
        ? CAMARILLA_LEVEL_KEYS.map(k =>
              makeReferenceLevel(
                  camarillaPivot[k],
                  `Camarilla ${k.toUpperCase()}`,
                  'pivot_camarilla',
                  currentPrice
              )
          )
        : [];
    const swingLevels = swingReferenceLevels(
        windowSwingHighs,
        windowSwingLows,
        currentPrice
    );

    // Anchor AVWAP to the window's most significant (price-extreme) swings:
    // the highest-priced swing high and the lowest-priced swing low.
    const anchorHigh =
        windowSwingHighs.length > 0
            ? windowSwingHighs.reduce((a, b) => (b.price > a.price ? b : a))
            : null;
    const anchorLow =
        windowSwingLows.length > 0
            ? windowSwingLows.reduce((a, b) => (b.price < a.price ? b : a))
            : null;
    const avwapLevels: ReferenceLevel[] = [
        ...resolveAvwapLevel(
            bars,
            anchorHigh,
            'AVWAP (swing high)',
            currentPrice
        ),
        ...resolveAvwapLevel(
            bars,
            anchorLow,
            'AVWAP (swing low)',
            currentPrice
        ),
    ];

    // Fibonacci/Woodie/DeMark pivots live ONLY
    // in the `Pivot table:` line, not in this capped nearest-level list —
    // `splitBySide`'s ~6/side cap meant Standard/Camarilla (the levels
    // traders actually watch) were competing with, and sometimes losing to,
    // three more pivot families for the same handful of slots.
    const levels: ReferenceLevel[] = [
        ...collectIndicatorLevels(
            currentPrice,
            indicators,
            {
                volumeProfile: windowVp,
                maPeriods: periods.ma,
                emaPeriods: periods.ema,
            },
            timeframe
        ),
        ...roundNumberLevels(currentPrice),
        ...fibLevels,
        ...abcExtensionLevels,
        ...standardPivotLevels,
        ...camarillaLevels,
        ...swingLevels,
        ...avwapLevels,
    ];

    return {
        window: {
            bars: windowLen,
            fromTime: barWindow[0]?.time ?? null,
            toTime: lastBar?.time ?? null,
        },
        levels:
            currentPrice > 0
                ? splitBySide(
                      levels.filter(isPositiveLevel),
                      currentPrice,
                      atPriceBandPercent
                  )
                : { support: [], resistance: [] },
        structure: buildStructure(
            barWindow,
            indicators,
            currentPrice,
            windowSwingHighs,
            windowSwingLows
        ),
        fibProjection: fib,
        abcExtension: abc,
    };
}

/**
 * Assemble a deterministic multi-horizon advisory reference from precomputed
 * indicators and bars. Each horizon (short / medium / long) uses a trailing
 * window sized per timeframe (capped at `bars.length`) and surfaces a
 * horizon-specific set of moving averages, recomputing levels and trend
 * structure over its own lookback window. Advisory context only — never a
 * directional prediction.
 *
 * Levels closer to the price than half the recent mean bar range are flagged `atPrice` and
 * kept outside the per-side cap (see `splitBySide`).
 *
 * @param bars - OHLCV bars, oldest-first.
 * @param indicators - Precomputed indicator suite aligned with `bars`.
 * @param timeframe - Bar resolution driving per-horizon window sizing.
 * @param options - Listing facts that pick the pivot session calendar: crypto uses the UTC
 *   day, a `KRW` listing the KST date, anything else the U.S. Eastern date. Defaults to a
 *   USD equity.
 * @returns The short/medium/long horizon references.
 */
export function computeMarketReference(
    bars: Bar[],
    indicators: IndicatorResult,
    timeframe: Timeframe,
    options: {
        assetClass?: AssetClass;
        currency?: CurrencyCode;
        /**
         * Session schedule and the analysis instant. On `1Day` it decides whether the last
         * bar is a finished session (pivots come from it) or still forming (pivots come
         * from the bar before). Omitted, the daily pivots keep using the bar before.
         */
        clock?: MarketReferenceClock;
    } = {}
): MarketReference {
    const w = HORIZON_WINDOWS_BY_TIMEFRAME[timeframe];
    const pivotBar = pivotSourceBar(
        bars,
        timeframe,
        sessionKeyFor(
            options.assetClass ?? 'equity',
            options.currency ?? 'USD'
        ),
        options.clock
    );
    // Computed once and shared by every horizon plus `pivots` below — pivotBar is the
    // same prior-session bar regardless of horizon, so this used to be recomputed 4x.
    const standardPivot = pivotBar ? computeStandardPivot(pivotBar) : null;
    const camarillaPivot = pivotBar ? computeCamarillaPivot(pivotBar) : null;
    const atPriceBandPercent =
        meanBarRangePercent(bars) * AT_PRICE_BAR_RANGE_FRACTION;
    const horizon = (key: HorizonKey): HorizonReference =>
        buildHorizon(
            bars,
            indicators,
            key,
            timeframe,
            w[key],
            standardPivot,
            camarillaPivot,
            atPriceBandPercent
        );
    return {
        short: horizon('short'),
        medium: horizon('medium'),
        long: horizon('long'),
        pivots: {
            standard: standardPivot,
            camarilla: camarillaPivot,
            fibonacci: pivotBar ? computeFibonacciPivot(pivotBar) : null,
            woodie: pivotBar ? computeWoodiePivot(pivotBar) : null,
            demark: pivotBar ? computeDeMarkPivot(pivotBar) : null,
        },
    };
}
