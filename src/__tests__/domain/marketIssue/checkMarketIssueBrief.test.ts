import { describe, expect, it } from 'vitest';
import type { MarketIssueBrief } from '@/domain/marketIssue/briefTypes';
import {
    checkKoreaImplication,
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

    describe('when the summary names an outlet of the input', () => {
        const naming = (sourceIds: string[]) =>
            check({
                summary:
                    '미국 연방정부가 일부 기능을 멈췄어요.\n블룸버그는 상원이 임시 예산안 표결 일정을 잡았다고 전했어요.',
                sourceIds,
            }).issues;

        it('reports it when no article of that outlet is cited', () => {
            expect(naming(['a1'])).toEqual([
                expect.objectContaining({
                    where: 'summary',
                    kind: 'unsourced_cause',
                    reason: expect.stringContaining(
                        'The sentence names 블룸버그, but the paragraph cites only 로이터.'
                    ),
                }),
            ]);
        });

        it('accepts it when one is cited', () => {
            expect(naming(['a1', 'a2'])).toEqual([]);
        });

        it('accepts the short name of a cited outlet that another article is printed under', () => {
            const brief = {
                ...GOOD_BRIEF,
                summary:
                    '미국 연방정부가 일부 기능을 멈췄어요.\nCNBC는 시장 변동성이 커졌다고 전했어요.',
                sourceIds: ['tv'],
            };
            const input = {
                ...BRIEF_INPUT,
                articles: [
                    ...BRIEF_INPUT.articles,
                    {
                        ...BRIEF_INPUT.articles[2],
                        id: 'tv',
                        publisher: 'CNBC Television',
                    },
                ],
            };

            expect(checkMarketIssueBrief(brief, input).issues).toEqual([]);
        });

        it('finishes on an article without a publisher', () => {
            const input = {
                ...BRIEF_INPUT,
                articles: [
                    ...BRIEF_INPUT.articles,
                    { ...BRIEF_INPUT.articles[2], id: 'a4', publisher: '' },
                ],
            };

            expect(checkMarketIssueBrief(GOOD_BRIEF, input).ok).toBe(true);
        });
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

describe('checkKoreaImplication', () => {
    const korea = (koreaImplication: string | undefined) =>
        checkKoreaImplication({ ...GOOD_BRIEF, koreaImplication }, BRIEF_INPUT);

    it('has nothing to report when the field is absent', () => {
        expect(checkKoreaImplication(GOOD_BRIEF, BRIEF_INPUT)).toEqual([]);
        expect(korea(undefined)).toEqual([]);
    });

    it('accepts one or two grounded, descriptive 해요체 sentences', () => {
        expect(
            korea('S&P 500 선물이 0.9% 내려서 국내 증시 선물도 같이 내렸어요.')
        ).toEqual([]);
        expect(
            korea(
                '국내 상장 기술주도 같은 흐름에 노출되는 편이에요. 원화 환율과도 연결돼요.'
            )
        ).toEqual([]);
    });

    it('rejects an implication that hedges with "영향을 받을 수 있어요"', () => {
        expect(korea('국내 증시도 영향을 받을 수 있어요.')[0]).toMatchObject({
            where: 'koreaImplication',
            kind: 'advice_or_prediction',
        });
    });

    it.each([
        '주목할 필요가 있어요.',
        '환율 변동에 유의해야 해요.',
        '변동성에 조심해야 해요.',
        '하락에 대비해야 해요.',
        '저가 매수 기회예요.',
        '이번 하락이 기회가 될 수 있어요.',
        '이 흐름을 기회로 삼아요.',
        '코스피가 오를 수 있어요.',
        '원화가 떨어질 수 있어요.',
        '금리가 내릴 수 있어요.',
        '수출주가 상승할 수 있어요.',
        '지수가 하락할 수 있어요.',
        '국내 증시도 영향을 받을 수 있어요.',
        '환율 흐름을 살펴볼 필요가 있어요.',
        '국내 투자자도 관심을 가질 만해요.',
    ])('rejects the forecast or advice wording in %s', text => {
        expect(korea(text).length).toBeGreaterThan(0);
    });

    it.each([
        '기회비용이 커졌다고 보도했어요.',
        '투자 기회가 없었다고 전했어요.',
    ])('lets the neutral reporting in %s through', text => {
        expect(korea(text)).toEqual([]);
    });

    it('counts a 요. split as two sentences and rejects a third', () => {
        expect(korea('원화가 약해졌어요. 국내 증시도 같이 내렸어요.')).toEqual(
            []
        );
        expect(
            korea('원화가 약해졌어요. 국내 증시도 내렸어요. 수출주도 내렸어요.')
                .length
        ).toBeGreaterThan(0);
    });

    it('is not part of checkMarketIssueBrief, so a bad implication never fails the brief', () => {
        const brief = {
            ...GOOD_BRIEF,
            koreaImplication: '지금은 매수 추천이에요.',
        };

        expect(checkMarketIssueBrief(brief, BRIEF_INPUT).ok).toBe(true);
        expect(
            checkKoreaImplication(brief, BRIEF_INPUT).length
        ).toBeGreaterThan(0);
    });

    it('reports a number the input does not print', () => {
        const issues = korea('코스피도 3.5% 내렸어요.');

        expect(issues).toEqual([
            expect.objectContaining({
                where: 'koreaImplication',
                kind: 'number',
                excerpt: '3.5%',
            }),
        ]);
    });

    it('reports advice and predictions', () => {
        expect(korea('지금은 매도 추천이에요.')[0]).toMatchObject({
            where: 'koreaImplication',
            kind: 'advice_or_prediction',
        });
        expect(korea('코스피도 곧 오를 거예요.')[0]).toMatchObject({
            where: 'koreaImplication',
            kind: 'advice_or_prediction',
        });
    });

    it('reports 합니다체, quotes, em dashes and middle dots', () => {
        const kinds = (text: string) => korea(text).map(i => i.kind);

        expect(kinds('국내 증시도 영향을 받습니다.')).toContain('tone');
        expect(kinds('국내 증시는 "흔들렸어요".')).toContain('other');
        expect(kinds('국내 증시는 흔들렸어요! 원화도 약해졌어요.')).toContain(
            'tone'
        );
        expect(kinds('반도체·자동차 업종이 노출돼요.')).toContain('tone');
    });

    it('reports an outlet of the input that the brief does not cite', () => {
        const withKorea = (koreaImplication: string) =>
            checkKoreaImplication(
                { ...GOOD_BRIEF, sourceIds: ['a1'], koreaImplication },
                BRIEF_INPUT
            );

        expect(
            withKorea('블룸버그는 상원이 표결 일정을 잡았다고 전했어요.')
        ).toEqual([
            expect.objectContaining({
                where: 'koreaImplication',
                kind: 'unsourced_cause',
            }),
        ]);
        expect(
            withKorea('로이터는 연방정부 일부 기능이 멈췄다고 전했어요.')
        ).toEqual([]);
    });

    it('reports more than two sentences, and an unknown source id', () => {
        const three = korea(
            '국내 증시도 영향을 받아요. 원화도 약해졌어요. 수출주가 노출돼요.'
        );
        expect(three.some(i => i.reason.includes('at most 2'))).toBe(true);

        const unknown = checkKoreaImplication(
            {
                ...GOOD_BRIEF,
                sourceIds: ['zz'],
                koreaImplication: '국내 증시도 영향을 받아요.',
            },
            BRIEF_INPUT
        );
        expect(unknown[0]).toMatchObject({
            where: 'koreaImplication',
            kind: 'unsourced_cause',
        });
    });
});
