import { beforeAll, describe, expect, it } from 'vitest';
import {
    hurstRegimeSide,
    readRegimeAgreement,
    readRegressionLevel,
    varianceRatioRegimeSide,
} from '@/domain/analysis/skillGatingPredicates';
import { priceQuoting } from '@/domain/analysis/promptFormat';
import { EMPTY_INDICATOR_RESULT } from '@/domain/indicators/constants';
import {
    meanRevertingCloses,
    type RegimeRead,
    shareOf,
    simulateRegimeReads,
    trendingCloses,
} from '@/__tests__/helpers/randomWalk';

// How often pure noise is read as a regime. The thresholds were chosen on n = 20,000 walks
// (the rates in the constants' comments); this smaller run holds them. With n = 4,000 a rate
// near 12% has a standard error of about 0.5 points, so 2 points of tolerance is wide enough
// for another seed and narrow enough to fail when a margin moves by one step.
const SEED = 20261231;
const WALKS = 4_000;
const TOLERANCE = 0.02;

const PRINT = {
    quoting: priceQuoting(100, 'USD', 'equity', 'share'),
    differenceDp: 2,
};

const regressionGateFires = ({ r2, slope }: RegimeRead): boolean =>
    readRegressionLevel({
        indicators: { ...EMPTY_INDICATOR_RESULT, regression: [{ slope, r2 }] },
        signals: [],
        timeframe: '1Day',
        detectedCandles: [],
        patternCandidates: [],
        price: 100,
        atrPercent: 1,
        print: PRINT,
    }) !== null;

const expectRate = (actual: number, documented: number): void => {
    expect(actual).toBeGreaterThan(documented - TOLERANCE);
    expect(actual).toBeLessThan(documented + TOLERANCE);
};

/** The regime the prompt's `- Regime:` line would name for one series, or `null`. */
const namedRegime = ({ hurst, varianceRatio }: RegimeRead) =>
    readRegimeAgreement(hurst, varianceRatio).regime;

describe('regime thresholds on pure random walks', () => {
    let reads: RegimeRead[] = [];
    beforeAll(() => {
        reads = simulateRegimeReads(SEED, WALKS);
    });

    const momentsOf = (
        pick: (read: RegimeRead) => number
    ): { mean: number; sd: number } => {
        const values = reads.map(pick);
        const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
        const variance =
            values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
        return { mean, sd: Math.sqrt(variance) };
    };

    it('is reproducible for a seed and differs between seeds', () => {
        expect(simulateRegimeReads(SEED, 3)).toEqual(reads.slice(0, 3));
        expect(simulateRegimeReads(SEED + 1, 3)).not.toEqual(reads.slice(0, 3));
    });

    // The moments quoted in the constants' comments and docs/DOMAIN.md. 0.01 is at least three
    // standard errors of the Hurst and Variance Ratio moments at this n, 0.02 about four of
    // the wider R² mean.
    it.each([
        ['Hurst mean', () => momentsOf(r => r.hurst).mean, 0.549, 0.01],
        ['Hurst sd', () => momentsOf(r => r.hurst).sd, 0.161, 0.01],
        ['VR mean', () => momentsOf(r => r.varianceRatio).mean, 0.983, 0.01],
        ['VR sd', () => momentsOf(r => r.varianceRatio).sd, 0.128, 0.01],
        ['R² mean', () => momentsOf(r => r.r2).mean, 0.44, 0.02],
    ])('%s is the documented one', (_, measure, documented, tolerance) => {
        expect(Math.abs(measure() - documented)).toBeLessThan(tolerance);
    });

    it('the Hurst gate fires on about 12.3% of walks', () => {
        expectRate(
            shareOf(reads, r => hurstRegimeSide(r.hurst) !== null),
            0.123
        );
    });

    it('the Variance Ratio gate fires on about 12.2% of walks', () => {
        expectRate(
            shareOf(
                reads,
                r => varianceRatioRegimeSide(r.varianceRatio) !== null
            ),
            0.122
        );
    });

    it('the R² gate fires on about 15.7% of walks', () => {
        expectRate(shareOf(reads, regressionGateFires), 0.157);
    });

    it('the regime line names a regime on about 6.5% of walks, below the 10% target', () => {
        const named = shareOf(reads, r => namedRegime(r) !== null);
        expectRate(named, 0.065);
        expect(named).toBeLessThan(0.1);
    });
});

// The other half of the calibration: a rule strict enough for noise must still see structure.
describe('the regime line on structured series', () => {
    it.each([
        ['AR(1) 0.5 returns', 'trending', trendingCloses(0.5), 0.686],
        ['OU 0.5 log-price', 'mean_reverting', meanRevertingCloses(0.5), 0.668],
    ] as const)(
        '%s: names %s at the documented rate, on at least half of the series and never the other side',
        (_, expected, generate, documented) => {
            const regimes = simulateRegimeReads(SEED, WALKS, generate).map(
                namedRegime
            );
            const named = regimes.filter(r => r !== null);
            // The documented figure (measured at n = 20,000) within the suite's tolerance,
            // and a floor that keeps the line reachable whatever the figure becomes.
            expectRate(named.length / WALKS, documented);
            expect(named.length / WALKS).toBeGreaterThanOrEqual(0.5);
            expect(new Set(named)).toEqual(new Set([expected]));
        }
    );
});
