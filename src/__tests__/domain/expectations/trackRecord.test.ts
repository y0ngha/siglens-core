import { describe, expect, it } from 'vitest';
import { summarizeExpectationTrack } from '@/domain/expectations/trackRecord';

describe('summarizeExpectationTrack', () => {
    it('counts an empty record list as zeros', () => {
        expect(summarizeExpectationTrack([])).toEqual({
            total: 0,
            withinExpected: 0,
            outside: 0,
            outsideReactionMeasured: 0,
            outsideWithBigReaction: 0,
        });
    });

    it('splits measured records into inside and outside, and outside by reaction', () => {
        expect(
            summarizeExpectationTrack([
                { hitBucket: true, bigReaction: true },
                { hitBucket: true, bigReaction: null },
                { hitBucket: false, bigReaction: true },
                { hitBucket: false, bigReaction: false },
                { hitBucket: false, bigReaction: null },
            ])
        ).toEqual({
            total: 5,
            withinExpected: 2,
            outside: 3,
            outsideReactionMeasured: 2,
            outsideWithBigReaction: 1,
        });
    });

    it('leaves unmeasured records out of every count', () => {
        expect(
            summarizeExpectationTrack([
                { hitBucket: null, bigReaction: true },
                { hitBucket: null, bigReaction: null },
                { hitBucket: true, bigReaction: false },
            ])
        ).toEqual({
            total: 1,
            withinExpected: 1,
            outside: 0,
            outsideReactionMeasured: 0,
            outsideWithBigReaction: 0,
        });
    });

    it('does not count a big reaction inside the range', () => {
        expect(
            summarizeExpectationTrack([{ hitBucket: true, bigReaction: true }])
                .outsideWithBigReaction
        ).toBe(0);
    });
});
