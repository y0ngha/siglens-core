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
