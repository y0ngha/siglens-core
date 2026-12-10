import { describe, expect, it } from 'vitest';
import { decideMarketWrapOutcome } from '@/domain/marketWrap/decideMarketWrapOutcome';
import type {
    MarketWrapCheck,
    MarketWrapIssue,
    MarketWrapReview,
} from '@/domain/marketWrap/types';

const ISSUE: MarketWrapIssue = {
    where: 0,
    kind: 'number',
    excerpt: '1.1%',
    reason: 'not printed',
};

const CHECK_OK: MarketWrapCheck = { ok: true, issues: [] };
const CHECK_FAIL: MarketWrapCheck = { ok: false, issues: [ISSUE] };
const REVIEW_PASS: MarketWrapReview = { verdict: 'pass', issues: [] };
const REVIEW_FAIL: MarketWrapReview = { verdict: 'fail', issues: [ISSUE] };
const REVIEW_FAIL_EMPTY: MarketWrapReview = { verdict: 'fail', issues: [] };

describe('decideMarketWrapOutcome', () => {
    it.each([
        ['check ok, review pass', CHECK_OK, REVIEW_PASS, 'publish'],
        ['check ok, review fail with issues', CHECK_OK, REVIEW_FAIL, 'rewrite'],
        ['check failed, review pass', CHECK_FAIL, REVIEW_PASS, 'rewrite'],
        [
            'check failed, review fail with issues',
            CHECK_FAIL,
            REVIEW_FAIL,
            'rewrite',
        ],
        [
            'check failed, review fail without issues',
            CHECK_FAIL,
            REVIEW_FAIL_EMPTY,
            'rewrite',
        ],
        [
            'check ok, review fail without issues (unreadable review)',
            CHECK_OK,
            REVIEW_FAIL_EMPTY,
            'data_only',
        ],
    ] as const)('%s -> %s', (_name, check, review, expected) => {
        expect(decideMarketWrapOutcome(check, review)).toBe(expected);
    });

    it('does not publish a pass that lists issues', () => {
        expect(
            decideMarketWrapOutcome(CHECK_OK, {
                verdict: 'pass',
                issues: [ISSUE],
            })
        ).toBe('rewrite');
    });
});

describe('decideMarketWrapOutcome with writing (soft) issues', () => {
    const WRITING: MarketWrapIssue = {
        where: 0,
        kind: 'writing',
        excerpt: '가 올랐어요.',
        reason: 'too many sentences',
    };
    const writingCheck: MarketWrapCheck = { ok: false, issues: [WRITING] };
    const writingReview: MarketWrapReview = {
        verdict: 'fail',
        issues: [WRITING],
    };
    const TONE: MarketWrapIssue = { ...WRITING, kind: 'tone' };

    it.each([
        ['writing from the check, review pass', writingCheck, REVIEW_PASS],
        ['writing from the review, check ok', CHECK_OK, writingReview],
        ['writing from both', writingCheck, writingReview],
    ] as const)('%s: rewrite on a non-final attempt', (_n, check, review) => {
        expect(decideMarketWrapOutcome(check, review)).toBe('rewrite');
        expect(
            decideMarketWrapOutcome(check, review, { finalAttempt: false })
        ).toBe('rewrite');
    });

    it.each([
        ['writing from the check, review pass', writingCheck, REVIEW_PASS],
        ['writing from the review, check ok', CHECK_OK, writingReview],
        ['writing from both', writingCheck, writingReview],
    ] as const)('%s: publish on the final attempt', (_n, check, review) => {
        expect(
            decideMarketWrapOutcome(check, review, { finalAttempt: true })
        ).toBe('publish');
    });

    it.each([
        [
            'a blocking kind in the check',
            { ok: false, issues: [WRITING, ISSUE] },
            REVIEW_PASS,
        ],
        [
            'a blocking kind in the review',
            writingCheck,
            { verdict: 'fail', issues: [WRITING, TONE] },
        ],
        ['a number issue alone', CHECK_OK, REVIEW_FAIL],
    ] as const)('%s still blocks the final attempt', (_n, check, review) => {
        expect(
            decideMarketWrapOutcome(check, review, { finalAttempt: true })
        ).toBe('rewrite');
    });

    it('never publishes on an unreadable review, even with only writing issues', () => {
        expect(
            decideMarketWrapOutcome(writingCheck, REVIEW_FAIL_EMPTY, {
                finalAttempt: true,
            })
        ).toBe('rewrite');
    });

    it('keeps data_only for an unreadable review with a clean check on the final attempt', () => {
        expect(
            decideMarketWrapOutcome(CHECK_OK, REVIEW_FAIL_EMPTY, {
                finalAttempt: true,
            })
        ).toBe('data_only');
    });

    it('publishes a clean draft on the final attempt', () => {
        expect(
            decideMarketWrapOutcome(CHECK_OK, REVIEW_PASS, {
                finalAttempt: true,
            })
        ).toBe('publish');
    });
});
