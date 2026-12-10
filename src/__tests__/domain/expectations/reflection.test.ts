import { describe, expect, it } from 'vitest';
import {
    bucket5pp,
    classifyReflection,
    compareToConsensus,
} from '@/domain/expectations/reflection';

describe('classifyReflection', () => {
    it.each([
        [[0.9, 0.1], 'mostly'],
        [[0.95, 0.05], 'mostly'],
        [[0.899, 0.101], 'largely'],
        [[0.7, 0.3], 'largely'],
        [[0.2, 0.699, 0.101], 'mixed'],
        [[0.5, 0.5], 'mixed'],
        [[], 'mixed'],
        [[Number.NaN], 'mixed'],
    ])('%j → %s', (probs, expected) => {
        expect(classifyReflection(probs)).toBe(expected);
    });

    it('uses the largest probability wherever it sits', () => {
        expect(classifyReflection([0.05, 0.05, 0.9])).toBe('mostly');
    });
});

describe('compareToConsensus', () => {
    it('is above when the market value exceeds the estimate by more than the tolerance', () => {
        expect(
            compareToConsensus({ center: 3.4, estimate: 3.0, tolerance: 0.2 })
        ).toBe('above');
    });

    it('is below when it falls short by more than the tolerance', () => {
        expect(
            compareToConsensus({ center: 2.6, estimate: 3.0, tolerance: 0.2 })
        ).toBe('below');
    });

    it('is in line inside the tolerance and exactly on it', () => {
        expect(
            compareToConsensus({ center: 3.1, estimate: 3.0, tolerance: 0.2 })
        ).toBe('in_line');
        // 3.2 - 3.0 is 0.20000000000000018 in floats: still on the tolerance.
        expect(
            compareToConsensus({ center: 3.2, estimate: 3.0, tolerance: 0.2 })
        ).toBe('in_line');
        expect(
            compareToConsensus({ center: 2.8, estimate: 3.0, tolerance: 0.2 })
        ).toBe('in_line');
    });

    it('treats a negative tolerance as zero', () => {
        expect(
            compareToConsensus({ center: 3.01, estimate: 3, tolerance: -1 })
        ).toBe('above');
        expect(
            compareToConsensus({ center: 3, estimate: 3, tolerance: -1 })
        ).toBe('in_line');
    });
});

describe('bucket5pp', () => {
    it.each([
        [0, 0],
        [0.02, 0],
        [0.025, 5],
        [0.076, 10],
        [0.78, 80],
        [0.76, 75],
        [0.5, 50],
        [0.974, 95],
        [0.976, 100],
        [1, 100],
    ])('%d → %d', (prob, expected) => {
        expect(bucket5pp(prob)).toBe(expected);
    });

    it('clamps out-of-range and non-finite input', () => {
        expect(bucket5pp(-0.3)).toBe(0);
        expect(bucket5pp(1.4)).toBe(100);
        expect(bucket5pp(Number.NaN)).toBe(0);
    });
});
