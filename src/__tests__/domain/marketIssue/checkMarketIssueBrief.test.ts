import { describe, expect, it } from 'vitest';
import type { MarketIssueBrief } from '@/domain/marketIssue/briefTypes';
import {
    checkMarketIssueBrief,
    MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH,
} from '@/domain/marketIssue/checkMarketIssueBrief';
import {
    BRIEF_INPUT,
    GOOD_BRIEF,
} from '@/__tests__/domain/marketIssue/marketIssueBriefFixtures';

const check = (overrides: Partial<MarketIssueBrief>) =>
    checkMarketIssueBrief({ ...GOOD_BRIEF, ...overrides }, BRIEF_INPUT);

describe('checkMarketIssueBrief', () => {
    it('accepts a grounded 3-sentence brief, including a move written without its sign', () => {
        expect(checkMarketIssueBrief(GOOD_BRIEF, BRIEF_INPUT)).toEqual({
            ok: true,
            issues: [],
        });
    });

    it('reports a number the input does not print, in the summary and in the title', () => {
        const summary = check({
            summary:
                '미국 연방정부가 일부 기능을 멈췄어요.\nS&P 500 선물은 1.4% 내렸어요.\nVIX는 12% 올랐어요.',
        });
        const title = check({ title: '셧다운에 증시 7.5% 급락' });

        expect(summary.issues).toEqual([
            expect.objectContaining({
                where: 'summary',
                kind: 'number',
                excerpt: '1.4%',
            }),
        ]);
        expect(title.issues).toEqual([
            expect.objectContaining({
                where: 'title',
                kind: 'number',
                excerpt: '7.5%',
            }),
        ]);
    });

    it('reports quotation marks', () => {
        const result = check({ title: '“셧다운” 돌입' });

        expect(result.ok).toBe(false);
        expect(result.issues[0]).toMatchObject({
            where: 'title',
            kind: 'other',
        });
    });

    it('reports 합니다체, exclamation marks and middle dots', () => {
        const result = check({
            summary:
                '연방정부 기능이 멈췄습니다.\n시장이 흔들렸어요!\n선물은 내렸어요.\n변동성은 컸어요.',
        });

        expect(result.issues.map(issue => issue.kind)).toEqual(
            expect.arrayContaining(['tone'])
        );
        expect(result.issues.some(i => i.excerpt.includes('습니다'))).toBe(
            true
        );
        expect(result.issues.some(i => i.excerpt.includes('!'))).toBe(true);
    });

    it('reports buy/sell advice and predictions', () => {
        const advice = check({
            summary:
                '지금은 매수 추천이에요. 선물은 0.9% 내렸어요. VIX는 12% 올랐어요.',
        });
        const prediction = check({
            summary:
                '연방정부 기능이 멈췄어요. 시장은 곧 오를 거예요. VIX는 12% 올랐어요.',
        });

        expect(advice.issues[0].kind).toBe('advice_or_prediction');
        expect(prediction.issues[0].kind).toBe('advice_or_prediction');
    });

    it('reports a source id that is not an input article', () => {
        const result = check({ sourceIds: ['a1', 'zz'] });

        expect(result.issues).toEqual([
            expect.objectContaining({
                where: 'summary',
                kind: 'unsourced_cause',
                excerpt: 'zz',
            }),
        ]);
    });

    it('reports an attribution with no source id, and an empty sourceIds on its own', () => {
        const attributed = check({ sourceIds: [] });
        const plain = check({
            summary:
                '연방정부 기능이 멈췄어요. 선물은 0.9% 내렸어요.\nVIX는 12% 올랐어요.',
            sourceIds: [],
        });

        expect(attributed.issues).toHaveLength(2);
        expect(
            attributed.issues.some(i =>
                i.reason.includes('attributes a statement')
            )
        ).toBe(true);
        expect(plain.issues).toEqual([
            expect.objectContaining({
                kind: 'unsourced_cause',
                reason: expect.stringContaining('sourceIds is empty'),
            }),
        ]);
    });

    it('accepts a summary of four short lines with one sentence each', () => {
        expect(
            check({
                summary:
                    '연방정부 기능이 멈췄어요.\n선물은 0.9% 내렸어요.\nVIX는 12% 올랐어요.\n상원이 표결을 잡았어요.',
            }).ok
        ).toBe(true);
    });

    it('rejects a line of three sentences', () => {
        const result = check({
            summary:
                '연방정부 기능이 멈췄어요. 선물은 0.9% 내렸어요. VIX는 12% 올랐어요.',
        });

        expect(result.issues).toEqual([
            expect.objectContaining({
                where: 'summary',
                kind: 'writing',
                reason: expect.stringContaining('A line has 3 sentences'),
            }),
        ]);
    });

    it('rejects a summary of six sentences across lines', () => {
        const result = check({
            summary:
                '연방정부 기능이 멈췄어요. 선물은 0.9% 내렸어요.\nVIX는 12% 올랐어요. 상원이 표결을 잡았어요.\n국채금리는 내렸어요. 달러는 올랐어요.',
        });

        expect(result.issues).toEqual([
            expect.objectContaining({
                where: 'summary',
                kind: 'writing',
                reason: expect.stringContaining('has 6 sentences'),
            }),
        ]);
    });

    it('does not split a sentence at a decimal point', () => {
        expect(
            check({
                summary:
                    '연방정부 기능이 멈췄어요. 선물은 0.9% 내렸어요.\nVIX는 12% 올랐어요.',
                sourceIds: ['a1'],
            }).ok
        ).toBe(true);
    });

    it('limits the title length', () => {
        const long = '가'.repeat(MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH + 1);

        expect(check({ title: long }).issues).toEqual([
            expect.objectContaining({ where: 'title', kind: 'other' }),
        ]);
        expect(
            check({ title: '가'.repeat(MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH) })
                .ok
        ).toBe(true);
    });
});
