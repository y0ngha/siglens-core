import { describe, expect, it } from 'vitest';
import {
    normalizeMarketWrap,
    replaceBannedPunctuation,
} from '@/domain/marketWrap/normalizeMarketWrap';
import { normalizeMarketWrapReview } from '@/domain/marketWrap/normalizeMarketWrapReview';
import {
    GOOD_NARRATIVE,
    narrativeReply,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

function paragraph(topic: string, body: string, sourceIds: unknown = []) {
    return { topic, body, sourceIds };
}

describe('normalizeMarketWrap', () => {
    it('reads a well-formed reply unchanged', () => {
        expect(normalizeMarketWrap(narrativeReply())).toEqual(GOOD_NARRATIVE);
    });

    it('reads a code-fenced reply and an already parsed object', () => {
        expect(
            normalizeMarketWrap('```json\n' + narrativeReply() + '\n```')
        ).toEqual(GOOD_NARRATIVE);
        expect(normalizeMarketWrap(GOOD_NARRATIVE)).toEqual(GOOD_NARRATIVE);
    });

    it('trims the summary and every body, and de-duplicates and trims source ids', () => {
        const result = normalizeMarketWrap({
            summary: '  요약이에요.  ',
            paragraphs: [
                paragraph('drivers', '  본문이에요. ', [' a1 ', 'a1', '', 7]),
            ],
        });
        expect(result).toEqual({
            summary: '요약이에요.',
            paragraphs: [
                { topic: 'drivers', body: '본문이에요.', sourceIds: ['a1'] },
            ],
        });
    });

    it('keeps a single newline in the summary and bodies and collapses three or more', () => {
        const result = normalizeMarketWrap({
            summary: '지수가 올랐어요. \n 업종은 엇갈렸어요.',
            paragraphs: [
                paragraph('drivers', '가 올랐어요.\n\n\n\n나 내렸어요.'),
            ],
        });
        expect(result).toEqual({
            summary: '지수가 올랐어요.\n업종은 엇갈렸어요.',
            paragraphs: [
                {
                    topic: 'drivers',
                    body: '가 올랐어요.\n\n나 내렸어요.',
                    sourceIds: [],
                },
            ],
        });
    });

    it('keeps at most six paragraphs', () => {
        const paragraphs = Array.from({ length: 9 }, (_, i) =>
            paragraph('macro', `본문 ${i}이에요.`)
        );
        const result = normalizeMarketWrap({
            summary: '요약이에요.',
            paragraphs,
        });
        expect(result?.paragraphs.map(p => p.body)).toEqual(
            paragraphs.slice(0, 6).map(p => p.body)
        );
    });

    it('keeps an expectations paragraph', () => {
        const result = normalizeMarketWrap({
            summary: '요약이에요.',
            paragraphs: [
                paragraph('expectations', '선물 가격에는 75%가 담겨 있어요.'),
            ],
        });
        expect(result?.paragraphs[0].topic).toBe('expectations');
    });

    it('drops a paragraph with an unknown topic or an empty body', () => {
        const result = normalizeMarketWrap({
            summary: '요약이에요.',
            paragraphs: [
                paragraph('gossip', '본문이에요.'),
                paragraph('macro', '   '),
                'not an object',
                paragraph('macro', '남는 본문이에요.'),
            ],
        });
        expect(result?.paragraphs).toEqual([
            { topic: 'macro', body: '남는 본문이에요.', sourceIds: [] },
        ]);
    });

    it('keeps a source id the input does not have, for the check to report', () => {
        const result = normalizeMarketWrap({
            summary: '요약이에요.',
            paragraphs: [paragraph('drivers', '본문이에요.', ['invented'])],
        });
        expect(result?.paragraphs[0].sourceIds).toEqual(['invented']);
    });

    it.each([
        [
            'an empty summary',
            { summary: '  ', paragraphs: [paragraph('macro', '본문이에요.')] },
        ],
        [
            'a missing summary',
            { paragraphs: [paragraph('macro', '본문이에요.')] },
        ],
        [
            'no usable paragraph',
            { summary: '요약이에요.', paragraphs: [paragraph('x', 'y')] },
        ],
        ['no paragraphs', { summary: '요약이에요.' }],
        ['a non-object', ['a']],
        ['null', null],
        ['unparseable text', 'sorry, I cannot do that'],
    ])('is null for %s', (_name, raw) => {
        expect(normalizeMarketWrap(raw)).toBeNull();
    });
});

describe('replaceBannedPunctuation', () => {
    it.each([
        ['선물·옵션 동시 만기예요.', '선물, 옵션 동시 만기예요.'],
        [
            '조선ㆍ방산ㆍ전력기기가 올랐어요.',
            '조선, 방산, 전력기기가 올랐어요.',
        ],
        ['나스닥 — 기술주가 이끌었어요.', '나스닥, 기술주가 이끌었어요.'],
        [
            '지수가 올랐어요―대형주 덕분이에요.',
            '지수가 올랐어요, 대형주 덕분이에요.',
        ],
        [
            '· 지수가 올랐어요 —\n업종은 엇갈렸어요.',
            '지수가 올랐어요\n업종은 엇갈렸어요.',
        ],
    ])('makes a middle dot or an em dash a comma: %s', (text, expected) => {
        expect(replaceBannedPunctuation(text)).toBe(expected);
    });

    it.each([
        ['“관세를 낮춘다”고 말했어요.', '관세를 낮춘다고 말했어요.'],
        ['"엔비디아"가 올랐어요.', '엔비디아가 올랐어요.'],
        ['「반도체」와 『조선』이에요.', '반도체와 조선이에요.'],
        ['‘깜짝 실적’을 냈어요.', '깜짝 실적을 냈어요.'],
    ])('drops quotation marks and keeps the words: %s', (text, expected) => {
        expect(replaceBannedPunctuation(text)).toBe(expected);
    });

    it('keeps an apostrophe, an exclamation mark and ordinary text', () => {
        expect(replaceBannedPunctuation('McDonald’s가 올랐어요!')).toBe(
            'McDonald’s가 올랐어요!'
        );
    });
});

describe('normalizeMarketWrap punctuation', () => {
    it('replaces banned punctuation in the summary and every body', () => {
        const result = normalizeMarketWrap({
            summary: '“선물·옵션” 만기예요.',
            paragraphs: [paragraph('drivers', '나스닥 — 기술주가 올랐어요.')],
        });
        expect(result).toEqual({
            summary: '선물, 옵션 만기예요.',
            paragraphs: [
                {
                    topic: 'drivers',
                    body: '나스닥, 기술주가 올랐어요.',
                    sourceIds: [],
                },
            ],
        });
    });
});

describe('normalizeMarketWrapReview', () => {
    const issue = {
        where: '1',
        kind: 'number',
        excerpt: '0.07%',
        reason: 'The input prints no such number.',
    };

    it('downgrades a sentence-count issue reported as other or tone to writing', () => {
        const review = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: [
                {
                    ...issue,
                    kind: 'other',
                    reason: 'The summary has 4 sentences.',
                },
                { ...issue, kind: 'tone', reason: 'Too many sentences.' },
                { ...issue, kind: 'other', reason: 'Unfit to publish.' },
            ],
        });

        expect(review.issues.map(i => i.kind)).toEqual([
            'writing',
            'writing',
            'other',
        ]);
    });

    it('does not downgrade on the excerpt alone', () => {
        const review = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: [
                {
                    ...issue,
                    kind: 'other',
                    excerpt: 'It has 3 sentences',
                    reason: 'Unfit to publish.',
                },
            ],
        });

        expect(review.issues[0].kind).toBe('other');
    });

    it('passes only a readable pass with an empty issue list', () => {
        expect(
            normalizeMarketWrapReview('{"verdict":"pass","issues":[]}')
        ).toEqual({
            verdict: 'pass',
            issues: [],
        });
    });

    it('keeps the readable issues of a fail, with where as a number', () => {
        expect(
            normalizeMarketWrapReview({
                verdict: 'fail',
                issues: [issue, { ...issue, where: 'summary' }],
            })
        ).toEqual({
            verdict: 'fail',
            issues: [
                {
                    where: 1,
                    kind: 'number',
                    excerpt: '0.07%',
                    reason: 'The input prints no such number.',
                },
                {
                    where: 'summary',
                    kind: 'number',
                    excerpt: '0.07%',
                    reason: 'The input prints no such number.',
                },
            ],
        });
    });

    it('fails a pass that still lists issues', () => {
        expect(
            normalizeMarketWrapReview({ verdict: 'pass', issues: [issue] })
                .verdict
        ).toBe('fail');
    });

    describe('entries the reviewer took back', () => {
        const withdrawn = {
            where: '0',
            excerpt: '올랐어요',
            reason: 'The table prints a rise, so the sentence is supported.',
            kind: 'none',
        };

        it('drops them and keeps the issues that stand', () => {
            expect(
                normalizeMarketWrapReview({
                    issues: [withdrawn, issue, withdrawn],
                    verdict: 'fail',
                })
            ).toEqual({
                verdict: 'fail',
                issues: [
                    {
                        where: 1,
                        kind: 'number',
                        excerpt: '0.07%',
                        reason: 'The input prints no such number.',
                    },
                ],
            });
        });

        it.each(['pass', 'fail'])(
            'approves a reply that lists nothing else and says %s',
            verdict => {
                expect(
                    normalizeMarketWrapReview({ issues: [withdrawn], verdict })
                ).toEqual({ verdict: 'pass', issues: [] });
            }
        );

        it('still fails a reply without a readable verdict', () => {
            expect(
                normalizeMarketWrapReview({ issues: [withdrawn] }).verdict
            ).toBe('fail');
        });

        it('do not count toward the cap', () => {
            const review = normalizeMarketWrapReview({
                issues: [...Array.from({ length: 20 }, () => withdrawn), issue],
                verdict: 'fail',
            });

            expect(review.issues).toHaveLength(1);
            expect(review.incomplete).toBeUndefined();
        });
    });

    it('fails a verdict of fail that lists nothing', () => {
        expect(
            normalizeMarketWrapReview({ issues: [], verdict: 'fail' })
        ).toEqual({ verdict: 'fail', issues: [] });
    });

    it('fails a pass whose only listed issue is unreadable', () => {
        expect(
            normalizeMarketWrapReview({ verdict: 'pass', issues: ['broken'] })
        ).toEqual({
            verdict: 'fail',
            issues: [],
            incomplete: true,
        });
    });

    it('marks the list incomplete only when an entry was lost', () => {
        const incompleteOf = (issues: unknown[]) =>
            normalizeMarketWrapReview({ verdict: 'fail', issues }).incomplete;

        expect(incompleteOf([issue])).toBeUndefined();
        expect(incompleteOf([issue, 'broken'])).toBe(true);
        expect(
            incompleteOf(Array.from({ length: 12 }, () => issue))
        ).toBeUndefined();
        expect(incompleteOf(Array.from({ length: 13 }, () => issue))).toBe(
            true
        );
    });

    it.each([
        ['a pass without an issue list', { verdict: 'pass' }],
        ['an unknown verdict', { verdict: 'maybe', issues: [] }],
        ['a missing verdict', { issues: [] }],
        ['an array', []],
        ['null', null],
        ['unparseable text', 'looks good to me'],
        ['an empty string', ''],
    ])('fails closed for %s', (_name, raw) => {
        expect(normalizeMarketWrapReview(raw).verdict).toBe('fail');
    });

    it('maps an unknown kind to other and an unreadable where to summary', () => {
        const result = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: [
                { where: 'later', kind: 'vibes', excerpt: 'x', reason: 'y' },
            ],
        });
        expect(result.issues).toEqual([
            { where: 'summary', kind: 'other', excerpt: 'x', reason: 'y' },
        ]);
    });

    it('accepts a numeric where and drops an issue with no text at all', () => {
        const result = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: [
                { where: 2, kind: 'tone', excerpt: 'x', reason: 'y' },
                { where: -1, kind: 'tone', excerpt: '', reason: '' },
            ],
        });
        expect(result.issues).toEqual([
            { where: 2, kind: 'tone', excerpt: 'x', reason: 'y' },
        ]);
    });

    it('keeps the writing kind instead of turning it into other', () => {
        const result = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: [
                { where: '1', kind: 'writing', excerpt: 'x', reason: 'y' },
            ],
        });
        expect(result.issues).toEqual([
            { where: 1, kind: 'writing', excerpt: 'x', reason: 'y' },
        ]);
    });

    it('caps the number and length of issues', () => {
        const many = Array.from({ length: 30 }, () => ({
            where: '0',
            kind: 'other',
            excerpt: 'e'.repeat(1000),
            reason: 'r',
        }));
        const result = normalizeMarketWrapReview({
            verdict: 'fail',
            issues: many,
        });
        expect(result.issues).toHaveLength(12);
        expect(result.issues[0].excerpt).toHaveLength(300);
    });
});
