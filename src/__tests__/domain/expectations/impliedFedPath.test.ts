import { describe, expect, it } from 'vitest';
import { impliedFedPath } from '@/domain/expectations/impliedFedPath';
import type {
    FedFundsContract,
    FedPathMeeting,
} from '@/domain/expectations/types';

function probOf(meeting: FedPathMeeting, lower: number): number {
    return meeting.outcomes.find(o => o.lower === lower)?.prob ?? 0;
}

function sumProbs(meeting: FedPathMeeting): number {
    return meeting.outcomes.reduce((sum, o) => sum + o.prob, 0);
}

describe('impliedFedPath', () => {
    describe('ZQ prices observed 2026-12-10 (validation)', () => {
        /**
         * Real prices of 2026-12-10: Jan 2027 contract 95.84 (4.16%), Feb 2027
         * 95.675 (4.325%). The Jan 27 meeting is late in its month (4 of 31 days
         * after it), so the post-meeting rate is read from February: 4.325%.
         *
         * The EFFR is an assumed input, not observed here. With EFFR 4.13 the
         * expected change is (4.325 - 4.13) / 0.25 = 0.78 steps, a 78% chance
         * of a 25bp hike. The EFFR the two contracts imply is the one that makes
         * the January average consistent: 27 days at x and 4 days at 4.325
         * average 4.16, so x = (4.16 * 31 - 4.325 * 4) / 27 = 4.1355 and the
         * expected change is (4.325 - 4.1355) / 0.25 = 0.758 steps (76%).
         */
        const contracts: FedFundsContract[] = [
            { month: '2027-01', price: 95.84 },
            { month: '2027-02', price: 95.675 },
        ];
        const path = impliedFedPath({
            contracts,
            meetings: ['2027-01-27'],
            currentTarget: { lower: 4, upper: 4.25 },
            effr: 4.13,
        });

        it('gives 78% for a 25bp hike with EFFR 4.13 and 76% with the implied EFFR', () => {
            expect(path).not.toBeNull();
            expect(Math.abs(probOf(path![0], 4.25) - 0.78)).toBeLessThan(0.005);
            const implied = impliedFedPath({
                contracts,
                meetings: ['2027-01-27'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.1355,
            });
            expect(Math.abs(probOf(implied![0], 4.25) - 0.76)).toBeLessThan(
                0.005
            );
        });

        it('reads the late meeting from the next month and labels both ranges', () => {
            expect(path![0].meeting).toBe('2027-01-27');
            expect(path![0].expectedRate).toBeCloseTo(4.325, 10);
            expect(path![0].outcomes).toEqual([
                { lower: 4, upper: 4.25, prob: expect.any(Number) },
                { lower: 4.25, upper: 4.5, prob: expect.any(Number) },
            ]);
        });

        it('does not need the late meeting month contract', () => {
            const withoutJan = impliedFedPath({
                contracts: [{ month: '2027-02', price: 95.675 }],
                meetings: ['2027-01-27'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.13,
            });
            expect(probOf(withoutJan![0], 4.25)).toBeCloseTo(
                probOf(path![0], 4.25),
                10
            );
        });
    });

    describe('mid-month meeting', () => {
        // Meeting on the 10th of a 30-day month; r_month 4.30, r_pre 4.125:
        // r_post = (4.30 * 30 - 4.125 * 10) / 20 = 4.3875.
        const path = impliedFedPath({
            contracts: [{ month: '2027-04', price: 95.7 }],
            meetings: ['2027-04-10'],
            currentTarget: { lower: 4, upper: 4.25 },
            effr: 4.125,
        });

        it('applies r_post = (r_month * N - r_pre * d) / (N - d)', () => {
            expect(path![0].expectedRate).toBeCloseTo(4.3875, 10);
            // (4.3875 - 4.125) / 0.25 = 1.05 steps: 95% of +1, 5% of +2.
            expect(probOf(path![0], 4.25)).toBeCloseTo(0.95, 10);
            expect(probOf(path![0], 4.5)).toBeCloseTo(0.05, 10);
            expect(probOf(path![0], 4)).toBe(0);
        });
    });

    describe('a month with no meeting', () => {
        it('needs no contract for it and ignores extra contracts', () => {
            // 2027-03-17 is mid-month (N - d = 14): only the March contract is read.
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-03', price: 95.75 },
                    { month: '2027-02', price: 10 },
                    { month: '2027-07', price: 10 },
                ],
                meetings: ['2027-03-17'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            // r_post = (4.25 * 31 - 4.25 * 17) / 14 = 4.25: no change.
            expect(path).toHaveLength(1);
            expect(path![0].expectedRate).toBeCloseTo(4.25, 10);
            expect(path![0].outcomes).toEqual([
                { lower: 4, upper: 4.25, prob: 1 },
            ]);
        });

        it('uses the previous month average as the anchor when EFFR is unknown', () => {
            // Feb (no undecided meeting) averages 4.125; March meeting on the 17th, March 4.20:
            // r_post = (4.20 * 31 - 4.125 * 17) / 14 = 4.2910714...
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-02', price: 95.875 },
                    { month: '2027-03', price: 95.8 },
                ],
                meetings: ['2027-03-17'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: null,
            });
            expect(path![0].expectedRate).toBeCloseTo(
                (4.2 * 31 - 4.125 * 17) / 14,
                10
            );
        });
    });

    describe('late meeting', () => {
        it('takes the post rate from the next month contract, not its own month', () => {
            // Own month would give a wild 5.0; the next month says 4.25.
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-04', price: 95.0 },
                    { month: '2027-05', price: 95.75 },
                ],
                meetings: ['2027-04-29'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.125,
            });
            expect(path![0].expectedRate).toBeCloseTo(4.25, 10);
            // (4.25 - 4.125) / 0.25 = 0.5.
            expect(probOf(path![0], 4)).toBeCloseTo(0.5, 10);
            expect(probOf(path![0], 4.25)).toBeCloseTo(0.5, 10);
        });

        it('is null when the next month has no contract', () => {
            expect(
                impliedFedPath({
                    contracts: [{ month: '2027-04', price: 95.7 }],
                    meetings: ['2027-04-29'],
                    currentTarget: { lower: 4, upper: 4.25 },
                    effr: 4.25,
                })
            ).toBeNull();
        });

        it('is null when a late meeting is followed by a meeting next month', () => {
            expect(
                impliedFedPath({
                    contracts: [
                        { month: '2027-04', price: 95.7 },
                        { month: '2027-05', price: 95.7 },
                    ],
                    meetings: ['2027-04-29', '2027-05-12'],
                    currentTarget: { lower: 4, upper: 4.25 },
                    effr: 4.25,
                })
            ).toBeNull();
        });

        it('is null for a meeting on the last day of a month with no usable next month', () => {
            const base = {
                meetings: ['2024-01-31'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            };
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2024-01', price: 95.75 }],
                })
            ).toBeNull();
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [
                        { month: '2024-01', price: 95.75 },
                        { month: '2024-02', price: 95.75 },
                    ],
                    meetings: ['2024-01-31', '2024-02-14'],
                })
            ).toBeNull();
        });

        it('uses the next month for a meeting on the last day when that month has no meeting', () => {
            const path = impliedFedPath({
                contracts: [{ month: '2024-02', price: 95.5 }],
                meetings: ['2024-01-31'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            expect(path![0].expectedRate).toBeCloseTo(4.5, 10);
            expect(Number.isFinite(path![0].expectedRate)).toBe(true);
        });

        it('counts 29 days in a leap-year February', () => {
            // 2028-02-29 is the last day: N - d = 0 → needs March.
            const last = impliedFedPath({
                contracts: [{ month: '2028-03', price: 95.75 }],
                meetings: ['2028-02-29'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            expect(last![0].expectedRate).toBeCloseTo(4.25, 10);
            // 2028-02-20: N = 29, d = 20, N - d = 9 → own month:
            // (4.30 * 29 - 4.25 * 20) / 9 = 4.3611...
            const early = impliedFedPath({
                contracts: [{ month: '2028-02', price: 95.7 }],
                meetings: ['2028-02-20'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            expect(early![0].expectedRate).toBeCloseTo(
                (4.3 * 29 - 4.25 * 20) / 9,
                10
            );
        });

        it('uses its own month for an early-month meeting even when the next month exists', () => {
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-04', price: 95.7 },
                    { month: '2027-05', price: 90 },
                ],
                meetings: ['2027-04-05'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            // (4.30 * 30 - 4.25 * 5) / 25 = 4.31.
            expect(path![0].expectedRate).toBeCloseTo(4.31, 10);
        });

        it('treats exactly 7 days after the meeting as not late', () => {
            // N = 31, d = 24: N - d = 7 → own month formula.
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-01', price: 95.75 },
                    { month: '2027-02', price: 90 },
                ],
                meetings: ['2027-01-24'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.25,
            });
            expect(path![0].expectedRate).toBeCloseTo(4.25, 10);
        });
    });

    describe('missing data', () => {
        const base = {
            currentTarget: { lower: 4, upper: 4.25 },
            effr: 4.125,
        };

        it('is null when the meeting month contract is missing', () => {
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2027-02', price: 95.7 }],
                    meetings: ['2027-03-17'],
                })
            ).toBeNull();
        });

        it('is null when the next month contract of a late meeting and its own month are both missing', () => {
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [],
                    meetings: ['2027-01-27'],
                })
            ).toBeNull();
        });

        it('is null when one of several meetings has no contract', () => {
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2027-03', price: 95.75 }],
                    meetings: ['2027-03-17', '2027-04-28'],
                })
            ).toBeNull();
        });

        it('is null with no EFFR and no contract for the month before the first meeting', () => {
            expect(
                impliedFedPath({
                    ...base,
                    effr: null,
                    contracts: [{ month: '2027-03', price: 95.75 }],
                    meetings: ['2027-03-17'],
                })
            ).toBeNull();
        });

        it('is null for a non-finite EFFR', () => {
            expect(
                impliedFedPath({
                    contracts: [{ month: '2027-03', price: 95.75 }],
                    meetings: ['2027-03-10'],
                    currentTarget: { lower: 4, upper: 4.25 },
                    effr: Number.NaN,
                })
            ).toBeNull();
        });

        it('is null for a non-finite price, a bad date or two meetings in a month', () => {
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2027-03', price: Number.NaN }],
                    meetings: ['2027-03-17'],
                })
            ).toBeNull();
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2027-02', price: 95.75 }],
                    meetings: ['2027-02-30'],
                })
            ).toBeNull();
            expect(
                impliedFedPath({
                    ...base,
                    contracts: [{ month: '2027-03', price: 95.75 }],
                    meetings: ['2027-03-10', '2027-03-17'],
                })
            ).toBeNull();
        });

        it('is an empty path when there is no meeting', () => {
            expect(
                impliedFedPath({ ...base, contracts: [], meetings: [] })
            ).toEqual([]);
        });
    });

    describe('probabilities', () => {
        it('sum to 1 for every meeting, including a cut', () => {
            const path = impliedFedPath({
                contracts: [
                    { month: '2027-03', price: 95.9 },
                    { month: '2027-04', price: 96.1 },
                    { month: '2027-05', price: 96.1 },
                ],
                meetings: ['2027-03-17', '2027-04-28'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.125,
            });
            for (const meeting of path!) {
                expect(Math.abs(sumProbs(meeting) - 1)).toBeLessThan(1e-12);
            }
        });

        it('splits a cut between the two neighbouring ranges below', () => {
            // r_post = (4.00 * 31 - 4.125 * 17) / 14 = 3.8482...: -1.107 steps.
            const path = impliedFedPath({
                contracts: [{ month: '2027-03', price: 96 }],
                meetings: ['2027-03-17'],
                currentTarget: { lower: 4, upper: 4.25 },
                effr: 4.125,
            });
            const steps = ((4 * 31 - 4.125 * 17) / 14 - 4.125) / 0.25;
            expect(steps).toBeLessThan(-1);
            expect(probOf(path![0], 3.5)).toBeCloseTo(-1 - steps, 10);
            expect(probOf(path![0], 3.75)).toBeCloseTo(2 + steps, 10);
        });
    });

    describe('chain over two meetings', () => {
        // Jan 27 is late: r_1 = Feb average 4.25 (+0.5 step from EFFR 4.125).
        // Mar 17: N = 31, d = 17, r_month 4.20 → r_2 = (4.20 * 31 - 4.25 * 17) / 14.
        const path = impliedFedPath({
            contracts: [
                { month: '2027-02', price: 95.75 },
                { month: '2027-03', price: 95.8 },
            ],
            meetings: ['2027-03-17', '2027-01-27'],
            currentTarget: { lower: 4, upper: 4.25 },
            effr: 4.125,
        });
        const r2 = (4.2 * 31 - 4.25 * 17) / 14;
        const e2 = (r2 - 4.25) / 0.25;

        it('orders meetings by date and carries the first post rate into the second', () => {
            expect(path!.map(m => m.meeting)).toEqual([
                '2027-01-27',
                '2027-03-17',
            ]);
            expect(path![0].expectedRate).toBeCloseTo(4.25, 10);
            expect(path![1].expectedRate).toBeCloseTo(r2, 10);
        });

        it('convolves the two splits over target ranges', () => {
            // Meeting 1: 4.00 → 0.5, 4.25 → 0.5. e2 is about -0.443:
            // step -1 with prob -e2, step 0 with prob 1 + e2.
            const down = -e2;
            const stay = 1 + e2;
            const second = path![1];
            expect(probOf(second, 3.75)).toBeCloseTo(0.5 * down, 10);
            expect(probOf(second, 4)).toBeCloseTo(0.5 * stay + 0.5 * down, 10);
            expect(probOf(second, 4.25)).toBeCloseTo(0.5 * stay, 10);
            expect(sumProbs(second)).toBeCloseTo(1, 10);
        });

        it('keeps the expected target consistent with the expected rate change', () => {
            const second = path![1];
            const meanLower = second.outcomes.reduce(
                (sum, o) => sum + o.lower * o.prob,
                0
            );
            expect(meanLower - 4).toBeCloseTo(r2 - 4.125, 6);
        });
    });
});
