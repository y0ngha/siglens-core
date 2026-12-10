import type {
    ExpectationTrackRecord,
    ExpectationTrackSummary,
} from '@/domain/expectations/types';

/**
 * Counts how past expectations resolved, so the consumer can phrase a track
 * record ("N of M inside the expected range"). Records whose `hitBucket` was
 * not measured (`null`) are left out of every count, and an outside record
 * counts toward `outsideWithBigReaction` only when its reaction was a
 * measured `true`.
 *
 * @param records - Resolved expectations, any order.
 * @returns The counts; `total === withinExpected + outside`.
 */
export function summarizeExpectationTrack(
    records: readonly ExpectationTrackRecord[]
): ExpectationTrackSummary {
    const measured = records.filter(record => record.hitBucket !== null);
    const outside = measured.filter(record => record.hitBucket === false);
    return {
        total: measured.length,
        withinExpected: measured.length - outside.length,
        outside: outside.length,
        outsideReactionMeasured: outside.filter(
            record => record.bigReaction !== null
        ).length,
        outsideWithBigReaction: outside.filter(
            record => record.bigReaction === true
        ).length,
    };
}
