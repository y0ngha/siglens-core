import { maxOf } from '@/domain/extent';
import type {
    CompareToConsensusInput,
    ConsensusComparison,
    ExpectationReflection,
} from '@/domain/expectations/types';

/** Highest outcome probability from which the market "mostly" reflects it. */
const MOSTLY_MIN_PROB = 0.9;
/** Highest outcome probability from which the market "largely" reflects it. */
const LARGELY_MIN_PROB = 0.7;
/** Rounding step of {@link bucket5pp}, in percentage points. */
const BUCKET_STEP_PP = 5;
/** Digits kept before comparing a gap with a tolerance, to absorb float noise. */
const GAP_PRECISION = 1e9;

/**
 * Says how much of an outcome the market already reflects, from the outcome
 * probabilities of one expectation: the most likely outcome at 90% or more is
 * `'mostly'`, 70% up to 90% is `'largely'`, anything lower (or no usable
 * probability) is `'mixed'`.
 *
 * @param probs - Outcome probabilities in `[0, 1]`; non-finite values are ignored.
 * @returns The reflection class.
 */
export function classifyReflection(
    probs: readonly number[]
): ExpectationReflection {
    const top = maxOf(probs.filter(Number.isFinite));
    if (top >= MOSTLY_MIN_PROB) return 'mostly';
    if (top >= LARGELY_MIN_PROB) return 'largely';
    return 'mixed';
}

/**
 * Compares the market-implied value with the consensus estimate: `'above'`
 * when `center` exceeds `estimate` by more than `tolerance`, `'below'` when it
 * falls short by more than `tolerance`, otherwise `'in_line'` (a gap equal to
 * the tolerance is in line). Callers pass finite numbers; a non-finite input
 * compares as `'in_line'`, so the caller must not call it without both values.
 *
 * @param input - The market value, the consensus and the tolerance (same unit; a negative tolerance counts as 0).
 * @returns Where the market value sits against the consensus.
 */
export function compareToConsensus({
    center,
    estimate,
    tolerance,
}: CompareToConsensusInput): ConsensusComparison {
    const gap = Math.round((center - estimate) * GAP_PRECISION) / GAP_PRECISION;
    const limit = Math.max(0, tolerance);
    if (gap > limit) return 'above';
    if (gap < -limit) return 'below';
    return 'in_line';
}

/**
 * Rounds a probability to the nearest 5 percentage points, the precision the
 * site shows (a half rounds up: 0.025 becomes 5).
 *
 * @param prob - Probability in `[0, 1]`; values outside are clamped, non-finite counts as 0.
 * @returns A multiple of 5 from 0 to 100, as a percent integer.
 */
export function bucket5pp(prob: number): number {
    if (!Number.isFinite(prob)) return 0;
    const percent = Math.min(100, Math.max(0, prob * 100));
    return Math.round(percent / BUCKET_STEP_PP) * BUCKET_STEP_PP;
}
