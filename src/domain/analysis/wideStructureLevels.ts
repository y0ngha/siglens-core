import {
    fibProjectionLevels,
    isPositiveLevel,
    swingReferenceLevels,
    swingsWithinWindow,
} from '@/domain/analysis/marketReference';
import {
    HORIZON_MA_PERIODS,
    HORIZON_WINDOWS_BY_TIMEFRAME,
    MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE,
    WIDE_STRUCTURE_DEDUPE_ATR,
    WIDE_STRUCTURE_MIN_ATR_DISTANCE,
    WIDE_STRUCTURE_TIMEFRAMES,
} from '@/domain/analysis/marketReferenceConstants';
import { computeDominantFibonacciProjection } from '@/domain/analysis/fibLevels';
import {
    printedLevelsOnSide,
    printedPrice,
} from '@/domain/analysis/printedReferenceLevels';
import type { PriceQuoting } from '@/domain/analysis/promptFormat';
import {
    lastFiniteNumber,
    makeReferenceLevel,
} from '@/domain/analysis/referenceLevels';
import { calculateATR } from '@/domain/indicators/atr';
import { ATR_DEFAULT_PERIOD } from '@/domain/indicators/constants';
import type {
    Bar,
    IndicatorResult,
    MarketReference,
    ReferenceLevel,
    Timeframe,
    WideStructureLevels,
} from '@/domain/types';

/**
 * The long-window candidates: every swing high and low of the window, the retracement and
 * extension levels of the window's dominant Fibonacci leg (not the ABC projection), and the
 * latest finite MA120 and MA200. Labels and kinds are the horizon blocks' own.
 */
function longWindowCandidates(
    bars: readonly Bar[],
    indicators: IndicatorResult,
    windowLen: number,
    close: number
): ReferenceLevel[] {
    const swings = swingsWithinWindow(indicators.smc, bars.length - windowLen);
    const fib = computeDominantFibonacciProjection({
        ...indicators.smc,
        ...swings,
    });
    const movingAverages = HORIZON_MA_PERIODS.long.ma.flatMap(period => {
        const value = lastFiniteNumber(indicators.ma[period] ?? []);
        return value === null
            ? []
            : [makeReferenceLevel(value, `MA${period}`, 'ma', close)];
    });
    return [
        ...swingReferenceLevels(swings.swingHighs, swings.swingLows, close),
        ...fibProjectionLevels(fib, close),
        ...movingAverages,
    ];
}

/**
 * One side, nearest first: candidates at least the floor away, skipping any within the dedupe
 * band of a printed level on that side or of a landmark already kept, up to the cap.
 */
function pickSide(
    candidates: readonly ReferenceLevel[],
    printed: readonly ReferenceLevel[],
    atr: number
): ReferenceLevel[] {
    const band = WIDE_STRUCTURE_DEDUPE_ATR * atr;
    const kept: ReferenceLevel[] = [];
    // CP-5: each step reads the landmarks kept so far.
    for (const candidate of candidates) {
        if (kept.length === MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE) break;
        const nearOneOf = (levels: readonly ReferenceLevel[]): boolean =>
            levels.some(l => Math.abs(l.price - candidate.price) <= band);
        if (nearOneOf(printed) || nearOneOf(kept)) continue;
        kept.push(candidate);
    }
    return kept;
}

/**
 * @internal
 * Landmarks beyond the printed level lists, from the long horizon window, for the prompt's
 * `### Wider Structure` block.
 *
 * **Why.** Each horizon prints its six nearest levels per side, so on longer timeframes the
 * farthest printed level sits near the price and the lists say nothing about the range
 * beyond it. These landmarks name that wider range. No committed base-rate table covers them,
 * so the prompt claims no hold rate for them: context, never a plan price. So they stay out
 * of `MarketReference`, `printedLevelsOnSide`, the stop and target spacing, stop
 * reconciliation and the plan checks.
 *
 * **Rule.** Candidates are the long window's swings, its dominant Fibonacci leg and the latest
 * MA120 / MA200, each at its printed price (DOM-8; a price that does not print as a finite
 * positive number is dropped). A candidate above the close is resistance, below it support,
 * and it must lie at least {@link WIDE_STRUCTURE_MIN_ATR_DISTANCE} ATR(14) from the close
 * (inclusive). Nearest first, one within {@link WIDE_STRUCTURE_DEDUPE_ATR} ATR (inclusive) of
 * a printed level on its side or of a landmark already kept is skipped, which also keeps one
 * entry per printed price; at most {@link MAX_WIDE_STRUCTURE_LEVELS_PER_SIDE} per side. The
 * first candidate of a tie keeps its label (swings, then Fibonacci, then moving averages).
 *
 * @returns `null` outside {@link WIDE_STRUCTURE_TIMEFRAMES}, and when the last close is not a
 *   finite positive number or ATR(14) is unmeasurable or not positive (unknown, not empty).
 *   A side with no landmark is an empty array.
 */
export function selectWideStructureLevels(
    bars: readonly Bar[],
    indicators: IndicatorResult,
    timeframe: Timeframe,
    reference: MarketReference,
    quoting: PriceQuoting
): WideStructureLevels | null {
    if (!WIDE_STRUCTURE_TIMEFRAMES[timeframe]) return null;
    const close = bars.at(-1)?.close;
    if (close === undefined || !Number.isFinite(close) || !(close > 0)) {
        return null;
    }
    const atr = calculateATR(bars, ATR_DEFAULT_PERIOD).at(-1) ?? null;
    if (atr === null || !Number.isFinite(atr) || !(atr > 0)) return null;

    const windowBars = Math.min(
        HORIZON_WINDOWS_BY_TIMEFRAME[timeframe].long,
        bars.length
    );
    const floor = WIDE_STRUCTURE_MIN_ATR_DISTANCE * atr;
    const printedCandidates = longWindowCandidates(
        bars,
        indicators,
        windowBars,
        close
    )
        .filter(isPositiveLevel)
        .flatMap(level => {
            const price = printedPrice(level.price, quoting);
            return price === null || !(price > 0)
                ? []
                : [makeReferenceLevel(price, level.label, level.kind, close)];
        });
    const resistance = printedCandidates
        .filter(l => l.price - close >= floor)
        .toSorted((a, b) => a.price - b.price);
    const support = printedCandidates
        .filter(l => close - l.price >= floor)
        .toSorted((a, b) => b.price - a.price);
    return {
        windowBars,
        close,
        atr,
        resistance: pickSide(
            resistance,
            printedLevelsOnSide(reference, 'resistance', quoting),
            atr
        ),
        support: pickSide(
            support,
            printedLevelsOnSide(reference, 'support', quoting),
            atr
        ),
    };
}
