import { HURST_WINDOW } from '@/domain/indicators/constants';
import { calculateHurst } from '@/domain/indicators/hurst';
import { calculateRegression } from '@/domain/indicators/regression';
import { calculateVarianceRatio } from '@/domain/indicators/varianceRatio';
import { mulberry32 } from '@/domain/outcomes/weekClusterBootstrap';
import type { Bar } from '@/domain/types';

/** Per-bar σ of the simulated log-returns. Hurst, VR and R² barely depend on it. */
const RETURN_SIGMA = 0.01;
const START_PRICE = 100;

/** One standard normal draw (Box-Muller) from a uniform `[0, 1)` source. */
const gaussian = (random: () => number): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** Draws `length` closes from a uniform source. */
export type CloseGenerator = (random: () => number, length: number) => number[];

/** Closes built from log-returns; `next` gets the previous return and log-price, both 0 at first. */
const closesFrom =
    (
        next: (noise: number, prevReturn: number, logPrice: number) => number
    ): CloseGenerator =>
    (random, length) => {
        const closes = [START_PRICE];
        let logPrice = 0;
        let prevReturn = 0;
        while (closes.length < length) {
            prevReturn = next(
                RETURN_SIGMA * gaussian(random),
                prevReturn,
                logPrice
            );
            logPrice += prevReturn;
            closes.push(START_PRICE * Math.exp(logPrice));
        }
        return closes;
    };

/** Price steps inside one simulated bar: enough for a realistic high-low range. */
const TICKS_PER_BAR = 10;
const BAR_SECONDS = 300;

/**
 * `count` OHLC bars of a driftless geometric random walk whose close-to-close log-return has
 * standard deviation `sigma`. Each bar is {@link TICKS_PER_BAR} Gaussian steps, so its range (and
 * the ATR) follows from the same walk.
 */
export function randomWalkBars(
    random: () => number,
    count: number,
    sigma: number
): Bar[] {
    const tickSigma = sigma / Math.sqrt(TICKS_PER_BAR);
    const bars: Bar[] = [];
    let price = START_PRICE;
    for (let i = 0; i < count; i += 1) {
        const open = price;
        let high = open;
        let low = open;
        for (let tick = 0; tick < TICKS_PER_BAR; tick += 1) {
            price *= Math.exp(tickSigma * gaussian(random));
            high = Math.max(high, price);
            low = Math.min(low, price);
        }
        bars.push({
            time: i * BAR_SECONDS,
            open,
            high,
            low,
            close: price,
            volume: 1000,
        });
    }
    return bars;
}

/** A driftless geometric random walk with Gaussian log-returns: no regime at all. */
export const randomWalkCloses = closesFrom(noise => noise);

/** A trending series: each log-return carries `phi` of the previous one (AR(1)). */
export const trendingCloses = (phi: number): CloseGenerator =>
    closesFrom((noise, prevReturn) => phi * prevReturn + noise);

/** A mean-reverting series: the log-price moves back by `theta` of its distance each bar (OU). */
export const meanRevertingCloses = (theta: number): CloseGenerator =>
    closesFrom((noise, _, logPrice) => noise - theta * logPrice);

/** What the engine reads on the last bar of one simulated chart. */
export interface RegimeRead {
    hurst: number;
    varianceRatio: number;
    r2: number;
    slope: number;
}

const finite = (value: number | null | undefined): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error('the simulated window gave no finite estimate');
    }
    return value;
};

/**
 * The regime estimates of `count` independent series (random walks by default), computed by the
 * product's own functions at their default windows. Each series has exactly the closes the longest window
 * (Hurst) needs, so every estimate is read on the last bar as the engine reads it.
 */
export function simulateRegimeReads(
    seed: number,
    count: number,
    generate: CloseGenerator = randomWalkCloses
): RegimeRead[] {
    const random = mulberry32(seed);
    return Array.from({ length: count }, () => {
        const closes = generate(random, HURST_WINDOW + 1);
        const regression = calculateRegression(closes).at(-1);
        return {
            hurst: finite(calculateHurst(closes).at(-1)),
            varianceRatio: finite(calculateVarianceRatio(closes).at(-1)),
            r2: finite(regression?.r2),
            slope: finite(regression?.slope),
        };
    });
}

/** Share of `reads` for which `test` holds. */
export const shareOf = (
    reads: readonly RegimeRead[],
    test: (read: RegimeRead) => boolean
): number => reads.filter(test).length / reads.length;
