import { describe, expect, it } from 'vitest';
import { calculateIndicators } from '@/domain/indicators';
import { mulberry32 } from '@/domain/outcomes/weekClusterBootstrap';
import { detectSignals } from '@/domain/signals';
import {
    detectRsiBearishDivergence,
    detectRsiBullishDivergence,
    findRsiDivergences,
} from '@/domain/signals/anticipation';
import { DIVERGENCE_LOOKBACK_BARS } from '@/domain/signals/constants';
import type { Bar, RsiDivergenceKind } from '@/domain/types';
import { randomWalkBars } from '@/__tests__/helpers/randomWalk';

const START_TIME = 1_000;
const NEUTRAL_RSI = 50;

interface SwingFixture {
    index: number;
    price: number;
    rsi: number | null;
}

/** Flat 100-102 bars with the given swing lows and highs cut into them. */
function chart(
    lows: readonly SwingFixture[],
    highs: readonly SwingFixture[]
): { bars: Bar[]; rsi: (number | null)[] } {
    const indices = Array.from(
        { length: DIVERGENCE_LOOKBACK_BARS },
        (_, i) => i
    );
    return {
        bars: indices.map(i => ({
            time: START_TIME + i,
            open: 101,
            high: highs.find(s => s.index === i)?.price ?? 102,
            low: lows.find(s => s.index === i)?.price ?? 100,
            close: 101,
            volume: 1,
        })),
        rsi: indices.map(i => {
            const swing = [...lows, ...highs].find(s => s.index === i);
            return swing === undefined ? NEUTRAL_RSI : swing.rsi;
        }),
    };
}

const BULLISH_LOWS = [
    { index: 5, price: 90, rsi: 25.25 },
    { index: 17, price: 85, rsi: 35.5 },
];
const BEARISH_HIGHS = [
    { index: 6, price: 110, rsi: 70.75 },
    { index: 16, price: 115, rsi: 60.5 },
];
const BULLISH_DIVERGENCE = {
    kind: 'bullish',
    first: { time: 1_005, price: 90, rsi: 25.25 },
    second: { time: 1_017, price: 85, rsi: 35.5 },
};
const BEARISH_DIVERGENCE = {
    kind: 'bearish',
    first: { time: 1_006, price: 110, rsi: 70.75 },
    second: { time: 1_016, price: 115, rsi: 60.5 },
};

describe('findRsiDivergences', () => {
    it('reads a bullish divergence from the lows of its two swings', () => {
        const { bars, rsi } = chart(BULLISH_LOWS, []);
        expect(findRsiDivergences(bars, rsi)).toEqual([BULLISH_DIVERGENCE]);
    });

    it('reads a bearish divergence from the highs of its two swings', () => {
        const { bars, rsi } = chart([], BEARISH_HIGHS);
        expect(findRsiDivergences(bars, rsi)).toEqual([BEARISH_DIVERGENCE]);
    });

    it('returns bullish before bearish when both are on the chart', () => {
        const { bars, rsi } = chart(BULLISH_LOWS, BEARISH_HIGHS);
        expect(findRsiDivergences(bars, rsi)).toEqual([
            BULLISH_DIVERGENCE,
            BEARISH_DIVERGENCE,
        ]);
    });

    it.each([0, 1])('skips a pair whose RSI is null at swing %i', nullAt => {
        const lows = BULLISH_LOWS.map((swing, i) =>
            i === nullAt ? { ...swing, rsi: null } : swing
        );
        const { bars, rsi } = chart(lows, BEARISH_HIGHS);
        expect(findRsiDivergences(bars, rsi)).toEqual([BEARISH_DIVERGENCE]);
    });

    it('still reports a pair after the warm-up when the first bars of the window have no RSI', () => {
        const { bars, rsi } = chart(BULLISH_LOWS, BEARISH_HIGHS);
        // The bullish pair starts at bar 5, the bearish one at bar 6: only the first is cut.
        const warmingUp = rsi.map((value, i) => (i <= 5 ? null : value));
        expect(findRsiDivergences(bars, warmingUp)).toEqual([
            BEARISH_DIVERGENCE,
        ]);
    });

    it('is empty with fewer bars than the lookback', () => {
        const { bars, rsi } = chart(BULLISH_LOWS, []);
        // Dropping the oldest bar keeps both swings: only the bar count changes.
        expect(findRsiDivergences(bars.slice(1), rsi.slice(1))).toEqual([]);
        expect(findRsiDivergences([], [])).toEqual([]);
    });
});

describe('findRsiDivergences against the RSI divergence signals', () => {
    const BAR_COUNT = 60;
    const SIGMA = 0.01;
    /** Random-walk seeds grouped by the divergence signal their chart fires. */
    const BULLISH_SEEDS = [4, 15, 31, 35, 46, 59, 65, 87];
    const BEARISH_SEEDS = [30, 33, 37, 45, 67, 83, 124, 126];
    const QUIET_SEEDS = [1, 2, 3, 5, 6, 7, 8, 9];

    const cases: [number, RsiDivergenceKind[]][] = [
        ...BULLISH_SEEDS.map((seed): [number, RsiDivergenceKind[]] => [
            seed,
            ['bullish'],
        ]),
        ...BEARISH_SEEDS.map((seed): [number, RsiDivergenceKind[]] => [
            seed,
            ['bearish'],
        ]),
        ...QUIET_SEEDS.map((seed): [number, RsiDivergenceKind[]] => [seed, []]),
    ];

    it.each(cases)('agrees on the chart of seed %i: %j', (seed, expected) => {
        const bars = randomWalkBars(mulberry32(seed), BAR_COUNT, SIGMA);
        const indicators = calculateIndicators(bars);
        const kinds = findRsiDivergences(bars, indicators.rsi).map(d => d.kind);
        const signalTypes = detectSignals(bars, indicators).map(s => s.type);

        expect(kinds).toEqual(expected);
        expect(kinds.includes('bullish')).toBe(
            detectRsiBullishDivergence(bars, indicators) !== null
        );
        expect(kinds.includes('bearish')).toBe(
            detectRsiBearishDivergence(bars, indicators) !== null
        );
        expect(kinds.includes('bullish')).toBe(
            signalTypes.includes('rsi_bullish_divergence')
        );
        expect(kinds.includes('bearish')).toBe(
            signalTypes.includes('rsi_bearish_divergence')
        );
    });
});
