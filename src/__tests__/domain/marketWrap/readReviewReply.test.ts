import { describe, expect, it } from 'vitest';
import { readReviewReply } from '@/domain/marketWrap/readReviewReply';

const STANDING = { excerpt: 'a', reason: 'b', kind: 'number' };
const WITHDRAWN = { excerpt: 'a', reason: 'b', kind: 'none' };

describe('readReviewReply', () => {
    it('keeps the entries that stand, in order, and drops the ones taken back', () => {
        expect(
            readReviewReply({
                issues: [WITHDRAWN, STANDING, 'junk', WITHDRAWN],
                verdict: 'fail',
            })
        ).toEqual({ entries: [STANDING, 'junk'], passed: false });
    });

    it.each([
        ['a pass with an empty list', { issues: [], verdict: 'pass' }],
        [
            'a pass after every entry was taken back',
            { issues: [WITHDRAWN], verdict: 'pass' },
        ],
        [
            'a fail about nothing but entries taken back',
            { issues: [WITHDRAWN, WITHDRAWN], verdict: 'fail' },
        ],
    ])('approves %s', (_name, reply) => {
        expect(readReviewReply(reply)).toEqual({ entries: [], passed: true });
    });

    it.each([
        [
            'a pass that still lists an issue',
            { issues: [STANDING], verdict: 'pass' },
        ],
        ['a pass that lists a broken entry', { issues: [{}], verdict: 'pass' }],
        ['a fail that lists nothing', { issues: [], verdict: 'fail' }],
        ['a missing list', { verdict: 'pass' }],
        ['a missing verdict', { issues: [WITHDRAWN] }],
        ['an unknown verdict', { issues: [], verdict: 'ok' }],
    ])('does not approve %s', (_name, reply) => {
        expect(readReviewReply(reply).passed).toBe(false);
    });
});
