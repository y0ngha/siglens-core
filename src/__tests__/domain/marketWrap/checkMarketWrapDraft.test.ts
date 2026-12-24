import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import type {
    MarketWrapInput,
    MarketWrapNarrative,
    MarketWrapParagraph,
} from '@/domain/marketWrap/types';
import {
    GOOD_NARRATIVE,
    WRAP_INPUT,
    WRAP_INPUT_WITH_EXPECTATIONS,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

function withParagraph(
    index: number,
    patch: Partial<MarketWrapParagraph>
): MarketWrapNarrative {
    return {
        ...GOOD_NARRATIVE,
        paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
            i === index ? { ...p, ...patch } : p
        ),
    };
}

function withSummary(summary: string): MarketWrapNarrative {
    return { ...GOOD_NARRATIVE, summary };
}

describe('checkMarketWrapDraft', () => {
    it('passes a draft whose numbers, sources and tone are all fine', () => {
        const result = checkMarketWrapDraft(GOOD_NARRATIVE, WRAP_INPUT);
        expect(result).toEqual({ ok: true, issues: [] });
    });

    describe('writing rules', () => {
        it('reports a paragraph of more than two sentences in a line', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '나스닥은 올랐어요. 다우는 내렸어요. 러셀은 올랐어요. 금리는 내렸어요.',
                }),
                WRAP_INPUT
            );

            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 0,
                    kind: 'writing',
                    reason: expect.stringContaining('has 4 sentences'),
                }),
            ]);
        });

        it('reports a banned inflated word and a too-long sentence', () => {
            const banned = checkMarketWrapDraft(
                withSummary('나스닥은 폭등했어요.'),
                WRAP_INPUT
            );
            const long = checkMarketWrapDraft(
                withParagraph(1, { body: `${'가'.repeat(165)}해요.` }),
                WRAP_INPUT
            );

            expect(banned.issues).toEqual([
                expect.objectContaining({ where: 'summary', kind: 'tone' }),
            ]);
            expect(long.issues).toEqual([
                expect.objectContaining({ where: 1, kind: 'writing' }),
            ]);
        });

        it('accepts line breaks inside a paragraph', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '나스닥은 0.2% 올랐어요.\n업종은 엇갈렸어요.',
                }),
                WRAP_INPUT
            );

            expect(result.issues.filter(i => i.kind === 'tone')).toEqual([]);
        });
    });

    describe('numbers', () => {
        it('accepts 0.2% for an input change of +0.16% (rounding to the stated precision)', () => {
            const result = checkMarketWrapDraft(
                withSummary('나스닥은 0.2% 올랐어요. 다우는 내렸어요.'),
                WRAP_INPUT
            );
            expect(result.issues.filter(i => i.kind === 'number')).toEqual([]);
        });

        it('rejects 0.7% for an input change of +0.16%', () => {
            const result = checkMarketWrapDraft(
                withSummary('나스닥은 0.7% 올랐어요. 다우는 내렸어요.'),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 'summary',
                    kind: 'number',
                    excerpt: '0.7%',
                }),
            ]);
        });

        it('ignores the date 12월 9일 (short integers)', () => {
            const result = checkMarketWrapDraft(
                withSummary(
                    '12월 9일 미국 증시는 엇갈렸어요. 다우는 내렸어요.'
                ),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });

        it('ignores the index name in 러셀 2000 but still checks a value after it', () => {
            const named = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '러셀 2000이 올랐어요. 기술 업종도 올랐어요.',
                }),
                WRAP_INPUT
            );
            expect(named.ok).toBe(true);

            const valued = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '러셀 2000은 2,400.00에 마감했어요. 기술 업종도 올랐어요.',
                }),
                WRAP_INPUT
            );
            expect(valued.issues).toEqual([
                expect.objectContaining({
                    where: 1,
                    kind: 'number',
                    excerpt: '2,400.00',
                }),
            ]);
        });

        it('flags a computed spread between two printed yields', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '10년 금리가 2년 금리보다 0.07%p 높았어요. 로이터는 수요 전망이 좋다고 전했어요.',
                }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 0,
                    kind: 'number',
                    excerpt: '0.07%',
                }),
            ]);
        });

        it('flags a number from the wrong place in the draft, naming the paragraph', () => {
            const result = checkMarketWrapDraft(
                withParagraph(2, {
                    body: '12월 10일에는 소비자물가지수가 3.7% 오를 것으로 발표돼요. 오라클은 장 마감 후에 실적을 발표해요.',
                }),
                WRAP_INPUT
            );
            expect(
                result.issues.map(i => [i.where, i.kind, i.excerpt])
            ).toEqual([[2, 'number', '3.7%']]);
        });
    });

    describe('amounts written without a space', () => {
        const input: MarketWrapInput = {
            ...WRAP_INPUT,
            articles: WRAP_INPUT.articles.map((article, index) =>
                index === 0
                    ? {
                          ...article,
                          summary: '연기금이 1조2986억원 순매수했어요.',
                      }
                    : article
            ),
        };
        const numbersOf = (amount: string) =>
            checkMarketWrapDraft(
                withParagraph(0, { body: `연기금은 ${amount} 순매수했어요.` }),
                input
            )
                .issues.filter(({ kind }) => kind === 'number')
                .map(({ excerpt }) => excerpt);

        it.each(['1조2986억원', '1조2,986억원', '1조 2,986억원'])(
            'reads %s as the printed 1조2986억원',
            amount => {
                expect(numbersOf(amount)).toEqual([]);
            }
        );

        it.each(['목표가는 2만5,000원이에요.', '목표가는 2만 5,000원이에요.'])(
            'reads an amount in units as the printed plain number: %s',
            body => {
                const plain: MarketWrapInput = {
                    ...WRAP_INPUT,
                    articles: WRAP_INPUT.articles.map(article => ({
                        ...article,
                        summary: '목표가는 25,000원이에요.',
                    })),
                };

                expect(
                    checkMarketWrapDraft(
                        withParagraph(0, { body }),
                        plain
                    ).issues.filter(({ kind }) => kind === 'number')
                ).toEqual([]);
            }
        );

        it('still flags an amount the input does not print', () => {
            expect(numbersOf('1조 2,987억원')).toEqual(['2,987억']);
        });
    });

    describe('signed input values written as words', () => {
        const DOWN_INPUT: MarketWrapInput = {
            ...WRAP_INPUT,
            indices: [
                ...WRAP_INPUT.indices,
                {
                    label: '다우',
                    value: '44,310.52',
                    changePct: '-0.45%',
                    note: null,
                },
            ],
            treasury: [
                ...WRAP_INPUT.treasury,
                {
                    label: '미국 10년 국채 금리 변동',
                    value: '4.12%',
                    changePct: '+0.03%p',
                    note: null,
                },
            ],
            nextSession: {
                ...WRAP_INPUT.nextSession,
                economic: [{ label: '소비자물가지수', detail: '22:30' }],
            },
        };

        function numberIssuesOf(summary: string) {
            return checkMarketWrapDraft(
                withSummary(summary),
                DOWN_INPUT
            ).issues.filter(i => i.kind === 'number');
        }

        it('accepts 0.45% 내렸어요 for an input change of -0.45%', () => {
            expect(numberIssuesOf('다우는 0.45% 내렸어요.')).toEqual([]);
        });

        it('leaves the direction word to the reviewer: 0.45% 올랐어요 passes the number check', () => {
            expect(numberIssuesOf('다우는 0.45% 올랐어요.')).toEqual([]);
        });

        it('still flags a number the input never prints', () => {
            expect(numberIssuesOf('다우는 0.46% 내렸어요.')).toEqual([
                expect.objectContaining({ kind: 'number', excerpt: '0.46%' }),
            ]);
        });

        it('accepts a clock time printed in the input and written in the draft', () => {
            const result = checkMarketWrapDraft(
                withParagraph(2, {
                    body: '12월 10일 22:30에 소비자물가지수 발표가 예정돼 있어요. 오라클은 장 마감 후에 실적을 발표해요.',
                }),
                DOWN_INPUT
            );
            expect(result.issues).toEqual([]);
        });

        it('accepts 0.03%포인트 for a printed +0.03%p', () => {
            expect(numberIssuesOf('10년 금리는 0.03%포인트 올랐어요.')).toEqual(
                []
            );
        });
    });

    describe('quotation characters', () => {
        it.each(['“', '”', '"', '「', '」', '『', '』', '‘'])(
            'flags %s',
            quote => {
                const result = checkMarketWrapDraft(
                    withParagraph(0, {
                        body: `반도체가 올랐어요. 로이터는 ${quote}수요가 좋다${quote}고 전했어요.`,
                    }),
                    WRAP_INPUT
                );
                expect(
                    result.issues.some(i => i.where === 0 && i.kind === 'other')
                ).toBe(true);
            }
        );

        it('does not flag an apostrophe inside an outlet name', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '반도체가 올랐어요. Barron’s는 수요가 좋다고 전했어요.',
                    sourceIds: ['a1'],
                }),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });
    });

    describe('sources', () => {
        it('flags a source id the input does not have', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, { sourceIds: ['a1', 'zzz'] }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 0,
                    kind: 'unsourced_cause',
                    excerpt: 'zzz',
                }),
            ]);
        });

        it('flags an attribution in a paragraph that cites no article', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, { sourceIds: [] }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ where: 0, kind: 'unsourced_cause' }),
            ]);
        });

        describe('the outlet a sentence names', () => {
            const sourceIssuesOf = (
                body: string,
                sourceIds: string[],
                input: MarketWrapInput = WRAP_INPUT
            ) =>
                checkMarketWrapDraft(
                    withParagraph(0, { body, sourceIds }),
                    input
                ).issues.filter(({ kind }) => kind === 'unsourced_cause');

            it('flags an outlet none of whose articles the paragraph cites', () => {
                const body = '블룸버그는 반도체 수요가 좋아졌다고 전했어요.';

                expect(sourceIssuesOf(body, ['a1'])).toEqual([
                    {
                        where: 0,
                        kind: 'unsourced_cause',
                        excerpt: body,
                        reason: 'The sentence names 블룸버그, but the paragraph cites only 로이터. If it reports an article of 블룸버그 (a2), add that id to sourceIds; otherwise name the outlet of the article it reports.',
                    },
                ]);
            });

            it.each([
                [
                    'an outlet whose article is cited',
                    '로이터에 따르면 반도체주가 올랐어요.',
                ],
                [
                    'a cited outlet that quotes another',
                    '로이터가 블룸버그를 인용해 전했어요. 로이터와 블룸버그는 같은 소식을 보도했어요.',
                ],
                [
                    'an outlet name that is not the reporter',
                    '보도에 따르면 블룸버그는 이날 새 지수를 내놨어요.',
                ],
                [
                    'an outlet name inside another word',
                    '뉴블룸버그는 이날 상장한다고 밝혔어요.',
                ],
            ])('accepts %s', (_name, body) => {
                expect(sourceIssuesOf(body, ['a1'])).toEqual([]);
            });

            it.each([
                '블룸버그에 따르면 유가가 내렸어요.',
                '블룸버그 보도에 따르면 유가가 내렸어요.',
                '유가가 내렸다고 블룸버그가 보도했어요.',
            ])('takes the outlet of "%s" as the reporter', body => {
                expect(sourceIssuesOf(body, ['a1'])).toHaveLength(1);
            });

            it('leaves ids the input does not have to the source check', () => {
                expect(
                    sourceIssuesOf('블룸버그는 유가가 내렸다고 전했어요.', [
                        'zzz',
                    ]).map(({ excerpt }) => excerpt)
                ).toEqual(['zzz']);
            });

            it.each([
                ['an article without an outlet name', ''],
                ['another article under a shorter name', 'CNBC'],
            ])(
                'accepts the short name of a cited outlet beside %s',
                (_name, publisher) => {
                    const input: MarketWrapInput = {
                        ...WRAP_INPUT,
                        articles: [
                            { ...WRAP_INPUT.articles[0], publisher },
                            {
                                ...WRAP_INPUT.articles[1],
                                publisher: 'CNBC Television',
                            },
                        ],
                    };

                    expect(
                        sourceIssuesOf(
                            'CNBC는 유가가 내렸다고 전했어요.',
                            [WRAP_INPUT.articles[1].id],
                            input
                        )
                    ).toEqual([]);
                }
            );

            it('still reports a wrong outlet when a cited article has no outlet name', () => {
                const input: MarketWrapInput = {
                    ...WRAP_INPUT,
                    articles: [
                        ...WRAP_INPUT.articles,
                        {
                            ...WRAP_INPUT.articles[0],
                            id: 'blank',
                            publisher: '',
                        },
                    ],
                };

                expect(
                    sourceIssuesOf(
                        '블룸버그는 유가가 내렸다고 전했어요.',
                        ['a1', 'blank'],
                        input
                    )
                ).toHaveLength(1);
            });

            it('knows the outlet of a cited remark', () => {
                const input: MarketWrapInput = {
                    ...WRAP_INPUT,
                    remarks: [
                        {
                            speaker: '홍길동',
                            role: '총재',
                            event: null,
                            items: [
                                {
                                    summary: '물가를 지켜보겠다고 했어요.',
                                    outlet: 'CNBC',
                                    sourceId: 'r1',
                                },
                            ],
                        },
                    ],
                };
                const body = 'CNBC에 따르면 홍길동 총재는 물가를 언급했어요.';

                expect(sourceIssuesOf(body, ['r1'], input)).toEqual([]);
                expect(
                    sourceIssuesOf(
                        body.replace('홍길동 총재는 ', ''),
                        ['a1'],
                        input
                    )
                ).toHaveLength(1);
            });
        });

        it('does not demand sources from the summary', () => {
            const result = checkMarketWrapDraft(
                withSummary(
                    '로이터에 따르면 시장이 엇갈렸어요. 다우는 내렸어요.'
                ),
                WRAP_INPUT
            );
            expect(result.issues.filter(i => i.where === 'summary')).toEqual(
                []
            );
        });
    });

    describe('banned phrases', () => {
        it.each([
            '지금 매수하세요.',
            '매도를 추천해요.',
            '비중을 늘리는 게 좋아요.',
            '이 종목은 사야 해요.',
            '내일도 오를 거예요.',
            '반드시 반등해요.',
            '올해 안에 회복될 가능성이 높아요.',
        ])('flags advice or a prediction: %s', sentence => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body: `기술 업종이 올랐어요. ${sentence}` }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 1,
                    kind: 'advice_or_prediction',
                }),
            ]);
        });

        it('does not flag descriptive uses of the same words (매수세, 순매수)', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술 업종에 매수세가 몰렸어요. 외국인은 순매수였어요.',
                }),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });

        it.each([
            ['!', '기술 업종이 크게 올랐어요!'],
            ['—', '기술 업종이 올랐어요 — 에너지는 내렸어요.'],
            ['·', '기술·에너지 업종이 움직였어요.'],
        ])('flags %s as tone', (_mark, body) => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ where: 1, kind: 'tone' }),
            ]);
        });
    });

    describe('pipeline wording and aggregator outlets', () => {
        it.each([
            '배당 데이터를 불러오지 못했어요.',
            '실적 일정은 표에서 뺐어요.',
            '받지 못한 자료는 생략했어요.',
        ])('flags pipeline wording as other: %s', sentence => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body: `기술 업종이 올랐어요. ${sentence}` }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ where: 1, kind: 'other' }),
            ]);
        });

        it.each([
            '정부 셧다운으로 실업수당 청구 건수가 발표되지 않았어요.',
            'FOMC 의사록 자료가 없어서 관망했어요.',
            '기업 자료가 부족한 소형주는 변동이 컸어요.',
            '고용 지표가 발표되지 않아 공식 데이터가 없는 상황이에요.',
            '정부가 제공한 자료에 따르면 물가 상승세가 둔해졌어요.',
            '거래소에서 제공된 자료에 따르면 거래량이 늘었어요.',
            '공시에 입력된 데이터 기준으로 배당 일정이 잡혔어요.',
            '거래소가 제공한 데이터를 보면 거래가 몰렸어요.',
        ])('does not flag a legitimate market fact: %s', sentence => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body: `기술 업종이 올랐어요. ${sentence}` }),
                WRAP_INPUT
            );
            expect(
                result.issues.filter(issue => issue.kind === 'other')
            ).toEqual([]);
        });

        it('does not flag ordinary wording that mentions no missing data', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술 업종이 올랐어요. 에너지 업종은 내렸어요.',
                }),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });

        it.each(['네이버 뉴스는', 'Naver News에 따르면', '구글 뉴스에서'])(
            'flags an aggregator named as the outlet: %s',
            outlet => {
                const result = checkMarketWrapDraft(
                    withParagraph(1, {
                        body: `기술 업종이 올랐어요. ${outlet} 실적 기대가 컸다고 전했어요.`,
                    }),
                    WRAP_INPUT
                );
                expect(result.issues).toContainEqual(
                    expect.objectContaining({
                        where: 1,
                        kind: 'unsourced_cause',
                    })
                );
            }
        );
    });

    describe('raw unit letters after a number', () => {
        it.each([
            '신규 실업수당 청구는 193K로 발표됐어요.',
            '연속 실업수당 청구는 1,661K예요.',
            '재정수지는 183B 적자예요.',
            '거래량은 2.5M주예요.',
        ])('flags %s as other', sentence => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body: sentence }),
                WRAP_INPUT
            );
            expect(result.issues).toContainEqual(
                expect.objectContaining({
                    where: 1,
                    kind: 'other',
                    reason: expect.stringContaining('raw unit letter'),
                })
            );
            expect(result.ok).toBe(false);
        });

        it.each([
            '3M은 실적을 발표했어요.',
            '401K 가입자가 늘었어요.',
            '신규 실업수당 청구는 19만 3,000건이에요.',
            'FOMC는 3개월마다 열려요.',
            'A1B 상품은 거래돼요.',
        ])('does not flag %s', sentence => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body: sentence }),
                WRAP_INPUT
            );
            expect(
                result.issues.filter(issue =>
                    issue.reason.includes('raw unit letter')
                )
            ).toEqual([]);
        });
    });

    it('still flags an amount right after a proper noun in the allowlist', () => {
        const result = checkMarketWrapDraft(
            withParagraph(1, { body: '3M은 193K를 냈어요.' }),
            WRAP_INPUT
        );
        expect(
            result.issues.filter(issue =>
                issue.reason.includes('raw unit letter')
            )
        ).toHaveLength(1);
    });

    describe('names with a middle dot', () => {
        it('stays strict: a name copied with a middle dot is flagged', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '반도체가 올랐어요. 로이터·블룸버그는 수요가 좋다고 전했어요.',
                    sourceIds: ['a1'],
                }),
                WRAP_INPUT
            );
            expect(result.issues.map(i => i.kind)).toEqual(['tone']);
        });

        it('accepts the same name written with a space', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '반도체가 올랐어요. 로이터 블룸버그는 수요가 좋다고 전했어요.',
                    sourceIds: ['a1'],
                }),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });
    });

    describe('합니다체', () => {
        it.each([
            '기술 업종이 올랐습니다.',
            '에너지 업종은 약세입니다.',
            '다우는 내렸습니다. 나스닥은 올랐어요.',
            '시장이 상승합니다.',
            '유가가 내립니다.',
        ])('flags %s', body => {
            const result = checkMarketWrapDraft(
                withParagraph(1, { body }),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ where: 1, kind: 'tone' }),
            ]);
        });

        it('does not flag 해요체 sentences that contain 니다-like syllables', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '아니다 싶은 흐름이었어요. 기술 업종은 올랐어요.',
                }),
                WRAP_INPUT
            );
            expect(result.ok).toBe(true);
        });
    });

    describe('topic uniqueness', () => {
        it('reports a second paragraph with the same topic, asking to merge', () => {
            const result = checkMarketWrapDraft(
                {
                    ...GOOD_NARRATIVE,
                    paragraphs: [
                        ...GOOD_NARRATIVE.paragraphs,
                        {
                            topic: 'drivers',
                            body: '러셀 2000은 1.2% 올랐어요.',
                            sourceIds: [],
                        },
                    ],
                },
                WRAP_INPUT
            );

            expect(result.ok).toBe(false);
            expect(result.issues).toEqual([
                {
                    where: 3,
                    kind: 'writing',
                    excerpt: 'drivers',
                    reason: expect.stringContaining(
                        'Merge this paragraph into the earlier paragraph'
                    ),
                },
            ]);
        });

        it('accepts every topic once', () => {
            expect(checkMarketWrapDraft(GOOD_NARRATIVE, WRAP_INPUT).ok).toBe(
                true
            );
        });

        it('reports a connective chain in a paragraph as a writing issue', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술 업종은 올랐고 에너지 업종은 내렸으며 러셀 2000은 올랐고 금은 올랐어요.',
                }),
                WRAP_INPUT
            );

            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 1,
                    kind: 'writing',
                    reason: expect.stringContaining('chains 3 clauses'),
                }),
            ]);
        });
    });

    describe('expectations', () => {
        const expectationParagraph: MarketWrapParagraph = {
            topic: 'expectations',
            body: '선물 가격에는 25bp 인상 확률 75%가 반영돼 있어요. 예측시장 참가자들은 65%로 봐요.',
            sourceIds: [],
        };
        const narrative: MarketWrapNarrative = {
            ...GOOD_NARRATIVE,
            paragraphs: [...GOOD_NARRATIVE.paragraphs, expectationParagraph],
        };

        it('accepts the probabilities printed in the expectations as grounded', () => {
            const result = checkMarketWrapDraft(
                narrative,
                WRAP_INPUT_WITH_EXPECTATIONS
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });

        it('flags the same probabilities when the input has no expectations', () => {
            const result = checkMarketWrapDraft(narrative, WRAP_INPUT);
            expect(
                result.issues.map(issue => [issue.kind, issue.excerpt])
            ).toEqual(
                expect.arrayContaining([
                    ['number', '75%'],
                    ['number', '65%'],
                ])
            );
        });

        it('flags a probability the expectations do not print', () => {
            const result = checkMarketWrapDraft(
                {
                    ...narrative,
                    paragraphs: [
                        ...GOOD_NARRATIVE.paragraphs,
                        {
                            ...expectationParagraph,
                            body: '인상 확률은 80%예요.',
                        },
                    ],
                },
                WRAP_INPUT_WITH_EXPECTATIONS
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ kind: 'number', excerpt: '80%' }),
            ]);
        });
    });

    describe('structure', () => {
        it('flags fewer than three paragraphs', () => {
            const result = checkMarketWrapDraft(
                {
                    ...GOOD_NARRATIVE,
                    paragraphs: GOOD_NARRATIVE.paragraphs.slice(0, 2),
                },
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({ where: 'summary', kind: 'other' }),
            ]);
        });
    });

    it('reports every problem of a draft with several', () => {
        const result = checkMarketWrapDraft(
            withParagraph(1, { body: '기술 업종이 올랐습니다! 9.9%였어요.' }),
            WRAP_INPUT
        );
        const kinds = result.issues.map(i => i.kind).toSorted();
        expect(kinds).toEqual(['number', 'tone', 'tone']);
        expect(result.ok).toBe(false);
    });

    describe('summary repeating a paragraph', () => {
        const DRIVERS =
            '반도체 관련주가 올랐어요. 로이터는 반도체 수요 전망이 좋아졌기 때문이라고 전했어요.';

        it('reports a summary copied word for word from a paragraph', () => {
            const result = checkMarketWrapDraft(
                withSummary(DRIVERS),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 'summary',
                    kind: 'writing',
                    reason: expect.stringContaining('repeats paragraph 0'),
                }),
            ]);
        });

        it('reports a near copy that differs by punctuation and one word', () => {
            const result = checkMarketWrapDraft(
                withSummary(
                    '로이터는, 반도체 수요 전망이 좋아졌기 때문이라고 전했어요!'
                ),
                WRAP_INPUT
            );
            expect(result.issues.filter(i => i.kind === 'writing')).toEqual([
                expect.objectContaining({
                    where: 'summary',
                    reason: expect.stringContaining('repeats paragraph 0'),
                }),
            ]);
        });

        it('reports containment of a longer paragraph sentence', () => {
            const result = checkMarketWrapDraft(
                withSummary('기술 업종이 올랐고 에너지 업종은 내렸어요.'),
                WRAP_INPUT
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    kind: 'writing',
                    reason: expect.stringContaining('repeats paragraph 1'),
                }),
            ]);
        });

        it('accepts a gist that shares only a few words with a paragraph', () => {
            const result = checkMarketWrapDraft(
                withSummary(
                    '12월 9일 미국 증시는 엇갈렸고 반도체 관련주가 강했어요.'
                ),
                WRAP_INPUT
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });

        it('reports a copied sentence that contains a decimal number', () => {
            const sentence = '나스닥은 0.45% 올랐어요.';
            const result = checkMarketWrapDraft(
                {
                    ...withParagraph(0, { body: sentence }),
                    summary: sentence,
                },
                WRAP_INPUT
            );
            expect(result.issues).toContainEqual(
                expect.objectContaining({
                    where: 'summary',
                    kind: 'writing',
                    reason: expect.stringContaining('repeats paragraph 0'),
                })
            );
        });

        it('does not call a short generic sentence inside a long one a repeat', () => {
            const result = checkMarketWrapDraft(
                {
                    ...withParagraph(0, {
                        body: '미국 증시는 크게 올랐고 나스닥과 다우도 함께 올랐어요.',
                    }),
                    summary: '미국 증시는 크게 올랐어요.',
                },
                WRAP_INPUT
            );
            expect(
                result.issues.filter(i => i.reason.includes('repeats'))
            ).toEqual([]);
        });

        it('reports containment at exactly the 10-character minimum, not at 9', () => {
            const at10 = checkMarketWrapDraft(
                {
                    ...withParagraph(0, {
                        body: '나스닥이 크게 올랐어요 다우도.',
                    }),
                    summary: '나스닥이 크게 올랐어요.',
                },
                WRAP_INPUT
            );
            const at9 = checkMarketWrapDraft(
                {
                    ...withParagraph(0, { body: '나스닥이 올랐어요 다우도.' }),
                    summary: '나스닥이 올랐어요.',
                },
                WRAP_INPUT
            );
            expect(
                at10.issues.filter(i =>
                    i.reason.includes('repeats paragraph 0')
                )
            ).toHaveLength(1);
            expect(
                at9.issues.filter(i => i.reason.includes('repeats'))
            ).toEqual([]);
        });

        it('ignores short generic sentences', () => {
            const result = checkMarketWrapDraft(
                withSummary('올랐어요.'),
                WRAP_INPUT
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });
    });

    describe('a figure in both the summary and a paragraph', () => {
        const repeatsOf = (summary: string, body: string) =>
            checkMarketWrapDraft(
                { ...withParagraph(0, { body }), summary },
                WRAP_INPUT
            ).issues.filter(({ reason }) =>
                reason.includes('which a paragraph prints too')
            );

        it.each([
            [
                'a percentage',
                '나스닥이 0.16% 올랐어요.',
                '0.16% 오른 건 나스닥이에요.',
                '0.16%',
            ],
            [
                'a whole percentage',
                '인상 확률은 85%예요.',
                '선물은 85%를 가리켜요.',
                '85%',
            ],
            [
                'an amount, whatever its spacing',
                '기관이 1조 5,424억원 순매수했어요.',
                '순매수는 기관이 1조5424억 원이에요.',
                '1조5424억',
            ],
            [
                'an index level',
                '코스피가 5,246.90에 마감했어요.',
                '종가는 5,246.90이에요.',
                '5246.90',
            ],
        ])('reports %s as writing', (_name, summary, body, figure) => {
            expect(repeatsOf(summary, body)).toEqual([
                expect.objectContaining({
                    where: 'summary',
                    kind: 'writing',
                    reason: expect.stringContaining(
                        `The summary prints ${figure},`
                    ),
                }),
            ]);
        });

        it('reports several repeated figures once', () => {
            const issues = repeatsOf(
                '나스닥은 0.16%, 다우는 0.45% 움직였어요.',
                '다우 0.45%, 나스닥 0.16%였어요.'
            );

            expect(issues).toHaveLength(1);
            expect(issues[0].reason).toContain('0.16%, 0.45%');
        });

        it.each([
            [
                'a date, a time and a count',
                '12월 9일 밤 10시 30분에 7개 종목이 움직였어요.',
                '7개 종목은 12월 9일 밤 10시 30분에 정해져요.',
            ],
            [
                'an index name',
                'S&P 500과 러셀 2000이 올랐어요.',
                '러셀 2000과 S&P 500은 강했어요.',
            ],
            [
                'another figure',
                '나스닥이 0.16% 올랐어요.',
                '다우는 0.45% 내렸어요.',
            ],
            [
                'percent against percentage points',
                '나스닥이 0.03% 올랐어요.',
                '금리는 0.03%포인트 올랐어요.',
            ],
        ])('does not report %s', (_name, summary, body) => {
            expect(repeatsOf(summary, body)).toEqual([]);
        });
    });

    describe('sectors paragraph listing the table', () => {
        const labels = [
            '기술',
            '에너지',
            '금융',
            '헬스케어',
            '산업재',
            '소재',
            '유틸리티',
        ];
        const input: MarketWrapInput = {
            ...WRAP_INPUT,
            sectors: labels.map(label => ({
                label,
                value: '100.00',
                changePct: '+0.10%',
                note: null,
            })),
        };

        it('reports a sectors_stocks paragraph naming more than 6 sectors', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술, 에너지, 금융, 헬스케어, 산업재, 소재, 유틸리티가 모두 올랐어요.',
                }),
                input
            );
            expect(result.issues).toEqual([
                expect.objectContaining({
                    where: 1,
                    kind: 'writing',
                    reason: expect.stringContaining('names 7 sectors'),
                }),
            ]);
        });

        it('does not count a label inside a longer matched label', () => {
            const nested: MarketWrapInput = {
                ...input,
                sectors: [
                    '기술',
                    '정보기술',
                    '에너지',
                    '금융',
                    '헬스케어',
                    '산업재',
                    '소재',
                ].map(label => ({
                    label,
                    value: '100.00',
                    changePct: '+0.10%',
                    note: null,
                })),
            };
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '정보기술, 에너지, 금융, 헬스케어, 산업재, 소재가 올랐어요.',
                }),
                nested
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });

        it('does not count a label that starts another word', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술주, 금융시장, 기술적 흐름, 에너지, 헬스케어, 산업재, 소재, 유틸리티가 올랐어요.',
                }),
                input
            );
            expect(
                result.issues.filter(i => i.reason.includes('names'))
            ).toEqual([]);
        });

        it('accepts exactly 6 sectors', () => {
            const result = checkMarketWrapDraft(
                withParagraph(1, {
                    body: '기술, 에너지, 금융, 헬스케어, 산업재, 소재가 올랐어요.',
                }),
                input
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });

        it('does not apply to other topics', () => {
            const result = checkMarketWrapDraft(
                withParagraph(0, {
                    body: '기술, 에너지, 금융, 헬스케어, 산업재, 소재, 유틸리티가 올랐어요.',
                    sourceIds: [],
                }),
                input
            );
            expect(result).toEqual({ ok: true, issues: [] });
        });
    });
});
