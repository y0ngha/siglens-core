import { describe, expect, it } from 'vitest';
import {
    ARTICLE_MAX_CONNECTIVES_PER_SENTENCE,
    ARTICLE_MAX_SENTENCE_LENGTH,
    ARTICLE_MAX_SENTENCES_PER_LINE,
    ARTICLE_MAX_SENTENCES_PER_TEXT,
    ARTICLE_REVIEWER_WRITING_RULES,
    ARTICLE_WRITER_WRITING_RULES,
    countClauseConnectives,
    downgradeSentenceCountKind,
    englishGlossIssues,
    normalizeArticleText,
    splitSentences,
    writingIssues,
} from '@/domain/articleWriting/writingRules';

const issuesOf = (text: string) => writingIssues({ where: 'x', text });

describe('splitSentences', () => {
    it('splits on a sentence end followed by a space', () => {
        expect(splitSentences('나스닥은 올랐어요. 다우는 내렸어요.')).toEqual([
            '나스닥은 올랐어요.',
            '다우는 내렸어요.',
        ]);
    });

    it('does not split a decimal number', () => {
        expect(
            splitSentences('나스닥은 0.45% 올랐어요. 다우는 1.2% 내렸어요.')
        ).toEqual(['나스닥은 0.45% 올랐어요.', '다우는 1.2% 내렸어요.']);
    });

    it.each([
        'U.S. 증시는 올랐어요.',
        'Apple Inc. 주가는 올랐어요.',
        'Nvidia Corp. 실적이 나왔어요.',
        '1. 지수가 올랐어요.',
    ])('does not split at an abbreviation or list number (%s)', text => {
        expect(splitSentences(text)).toHaveLength(1);
    });

    it('splits after a number that ends a sentence', () => {
        expect(splitSentences('지수는 S&P 500. 다음은 나스닥이에요.')).toEqual([
            '지수는 S&P 500.',
            '다음은 나스닥이에요.',
        ]);
    });

    it('does not split a number inside S&P 500 followed by words', () => {
        expect(splitSentences('S&P 500 지수는 0.3% 올랐어요.')).toHaveLength(1);
    });

    it('treats every line as its own unit and drops empty lines', () => {
        expect(
            splitSentences('지수가 올랐어요\n\n  업종은 엇갈렸어요  ')
        ).toEqual(['지수가 올랐어요', '업종은 엇갈렸어요']);
    });

    it('handles ? and a trailing piece without a terminator', () => {
        expect(splitSentences('왜 올랐을까요? 금리가 내려서요')).toEqual([
            '왜 올랐을까요?',
            '금리가 내려서요',
        ]);
    });
});

describe('normalizeArticleText', () => {
    it('keeps a single newline and trims spaces around it', () => {
        expect(
            normalizeArticleText('  지수가 올랐어요.  \n  업종은 엇갈렸어요. ')
        ).toBe('지수가 올랐어요.\n업종은 엇갈렸어요.');
    });

    it('collapses three or more newlines to a blank line', () => {
        expect(normalizeArticleText('가\n\n\n\n나')).toBe('가\n\n나');
        expect(normalizeArticleText('가\n \n \n나')).toBe('가\n\n나');
    });

    it('turns CRLF into LF', () => {
        expect(normalizeArticleText('가\r\n나\r다')).toBe('가\n나\n다');
    });
});

describe('writingIssues', () => {
    it('accepts one or two sentences per line, however many lines', () => {
        expect(issuesOf('나스닥은 0.45% 오르고 다우는 내렸어요.')).toEqual([]);
        expect(issuesOf('가 올랐어요. 나 내렸어요.')).toEqual([]);
        expect(
            issuesOf('가 올랐어요.\n나 내렸어요.\n다 보합이에요.\n라 올랐어요.')
        ).toEqual([]);
    });

    it('reports a line of three sentences', () => {
        expect(ARTICLE_MAX_SENTENCES_PER_LINE).toBe(2);
        const issues = issuesOf('가 올랐어요. 나 내렸어요. 다 보합이에요.');

        expect(issues).toHaveLength(1);
        expect(issues[0]).toMatchObject({
            where: 'x',
            kind: 'writing',
            excerpt: '다 보합이에요.',
            reason: expect.stringContaining('A line has 3 sentences'),
        });
    });

    it('accepts five sentences in total and reports six', () => {
        expect(ARTICLE_MAX_SENTENCES_PER_TEXT).toBe(5);
        expect(
            issuesOf(
                '가 올랐어요. 나 내렸어요.\n다 보합이에요. 라 올랐어요.\n마 내렸어요.'
            )
        ).toEqual([]);

        const issues = issuesOf(
            '가 올랐어요. 나 내렸어요.\n다 보합이에요. 라 올랐어요.\n마 내렸어요. 바 올랐어요.'
        );
        expect(issues).toHaveLength(1);
        expect(issues[0]).toMatchObject({
            kind: 'writing',
            excerpt: '바 올랐어요.',
            reason: expect.stringContaining('has 6 sentences'),
        });
    });

    it('does not count decimals or abbreviations as extra sentences', () => {
        expect(
            issuesOf(
                'U.S. 증시에서 나스닥은 0.45% 올랐고 S&P 500은 0.3% 올랐고 다우는 1.2% 내렸어요.'
            )
        ).toEqual([]);
    });

    it('reports a sentence over the length limit and accepts one at the limit', () => {
        const atLimit = '가'.repeat(ARTICLE_MAX_SENTENCE_LENGTH - 1) + '.';
        const over = '가'.repeat(ARTICLE_MAX_SENTENCE_LENGTH) + '.';

        expect(issuesOf(atLimit)).toEqual([]);
        expect(issuesOf(over)).toEqual([
            expect.objectContaining({
                kind: 'writing',
                reason: expect.stringContaining('at most 140'),
            }),
        ]);
    });

    it('measures each sentence, not the whole text', () => {
        const sentence = '가'.repeat(100) + '.';

        expect(issuesOf(`${sentence} ${sentence}`)).toEqual([]);
    });

    it.each([
        '폭등',
        '폭락',
        '폭증',
        '급변',
        '역대급',
        '패닉',
        '초토화',
        '대혼란',
        '충격적',
    ])('blocks the inflated word %s as tone', word => {
        const issues = issuesOf(`지수가 ${word} 흐름을 보였어요.`);

        expect(issues).toHaveLength(1);
        expect(issues[0].kind).toBe('tone');
    });

    it.each([
        '충격에 빠졌어요',
        '주목할 만한',
        '눈여겨볼',
        '눈여겨봐야',
        '다양한',
        '여러 가지',
        '충격을 줬어요',
        '충격을 주었어요',
        '충격을 준',
        '충격을 주며',
        '충격을 주고',
    ])('reports %s as a soft writing issue', word => {
        const issues = issuesOf(`지수가 ${word} 흐름을 보였어요.`);

        expect(issues).toHaveLength(1);
        expect(issues[0].kind).toBe('writing');
    });

    it.each([
        '올랐다고 할 수 있어요',
        '오른 셈이에요',
        '내린 셈이에요',
        '이라고 할 수 있어요',
    ])('reports the hedging tail %s as soft', tail => {
        const issues = issuesOf(`지수가 ${tail}.`);

        expect(issues).toHaveLength(1);
        expect(issues[0].kind).toBe('writing');
    });

    it('does not read 충격을 주식 as 충격을 주다', () => {
        expect(issuesOf('충격을 주식시장이 흡수했어요.')).toEqual([]);
    });

    it.each([
        '공급 충격이 시장에 반영됐다고 전했어요.',
        '지수가 급락했어요.',
        '지수가 급등했어요.',
        '변동성이 커진 셈은 아니에요.',
        '매수세가 이어졌어요.',
    ])('leaves plain market wording alone (%s)', text => {
        expect(issuesOf(text)).toEqual([]);
    });
});

describe('prompt blocks', () => {
    it('states the same limits the checks enforce', () => {
        expect(ARTICLE_WRITER_WRITING_RULES).toContain('one or two sentences');
        expect(ARTICLE_WRITER_WRITING_RULES).toContain(
            'at most five sentences'
        );
        expect(ARTICLE_WRITER_WRITING_RULES).toContain('under about 100');
        expect(ARTICLE_WRITER_WRITING_RULES).toContain('single newline (\\n)');
        expect(ARTICLE_WRITER_WRITING_RULES).toContain('폭등');
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain(
            'only for clear cases'
        );
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain(
            'When in doubt, do not report'
        );
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain('choppy paragraph');
    });

    it('asks to join only related facts and to break lines at a subject shift', () => {
        expect(ARTICLE_WRITER_WRITING_RULES).toContain(
            'Join only facts that belong together'
        );
        expect(ARTICLE_WRITER_WRITING_RULES).toContain(
            'at most two clauses joined by a connective'
        );
        expect(ARTICLE_WRITER_WRITING_RULES).toContain(
            'only when they are the same kind'
        );
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain(
            'Unrelated facts chained into one sentence'
        );
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain(
            'A subject shift without a line break'
        );
    });

    it('says up versus down is a contrast, not mixed kinds, in both blocks', () => {
        expect(ARTICLE_WRITER_WRITING_RULES).toContain(
            'Up versus down is not a kind'
        );
        expect(ARTICLE_WRITER_WRITING_RULES).toContain('are a contrast');
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain(
            'never up versus down'
        );
        expect(ARTICLE_REVIEWER_WRITING_RULES).toContain('not mixed kinds');
    });

    it('reports banned wording under tone and the rest under writing', () => {
        const [tone, writing] = ARTICLE_REVIEWER_WRITING_RULES.split(
            'Report under writing (soft):'
        );
        expect(tone).toContain('Report under tone (blocking):');
        expect(tone).toContain('폭등');
        expect(tone).not.toContain('다양한');
        expect(writing).toContain('choppy paragraph');
        expect(writing).toContain('다양한');
        expect(writing).not.toContain('폭등');
    });
});

describe('countClauseConnectives', () => {
    it.each([
        ['나스닥은 올랐고 다우는 내렸어요.', 1],
        ['금리는 내렸고, 달러는 올랐어요.', 1],
        ['유가는 3%대였고 금은 올랐어요.', 1],
        ['시장은 보합이고 거래량은 적어요.', 1],
        ['지표가 나오고 시장이 움직였어요.', 1],
        ['지표가 발표되고, 시장이 움직였어요.', 1],
        ['업종은 올랐으며 지수는 내렸어요.', 1],
        ['지수는 오르며 업종은 엇갈렸어요.', 1],
        ['금리는 내리면서 달러는 올랐어요.', 1],
        ['지수는 올랐지만 거래량은 줄었어요.', 1],
        ['지수는 오르는데 거래량은 줄었어요.', 1],
        ['지수는 좋은데 거래량은 적어요.', 1],
        ['지수는 상승세인데 거래량은 적어요.', 1],
        ['선물은 내렸고 VIX는 올랐으며 금리는 내렸고 금은 올랐어요.', 3],
        [
            '미국 10년 국채 금리는 4.21%, 2년은 3.58%였고, 금은 0.52% 올랐고, 비트코인은 2.41% 내렸어요.',
            2,
        ],
        ['재고가 늘었고 광고 수요가 줄었으며 신고가가 나왔어요.', 2],
        ['하지만 금리는 올랐고 달러는 내렸어요.', 1],
        ['그런데 금리는 올랐어요.', 0],
        ['그러나, 금리는 올랐고 달러는 내렸어요.', 1],
        ['그리고 따라서 또한 지수는 올랐어요.', 0],
        ['삼성전자하고 SK하이닉스는 올랐어요.', 0],
        ['삼성전자는 상승하고, SK하이닉스는 내렸어요.', 1],
        ['사고, 금리는 올랐어요.', 0],
    ])('counts %s as %i', (sentence, expected) => {
        expect(countClauseConnectives(sentence)).toBe(expected);
    });

    it.each([
        '원유 재고는 120만 배럴 줄었어요.',
        '재고, 광고, 최고 같은 말은 연결어가 아니에요.',
        '나스닥은 최고치를 새로 썼어요.',
        '엔비디아는 신고가를 기록했어요.',
        '신고 건수는 늘었어요.',
        '보고 있어요.',
        '실적 보고서가 나왔어요.',
        '금리는 계속 내리고 있어요.',
        '그리고 지수는 올랐어요.',
        '사고 건수는 늘었어요.',
        '삼성전자하고 SK하이닉스는 올랐어요.',
        '지수가 올랐어요.',
        '공고를 냈어요.',
        '며칠 동안 올랐어요.',
    ])('does not count anything in %s', sentence => {
        expect(countClauseConnectives(sentence)).toBe(0);
    });

    it('counts a noun before a comma as zero but a verb before a comma as one', () => {
        expect(countClauseConnectives('재고, 금리는 올랐어요.')).toBe(0);
        expect(countClauseConnectives('최고, 신고, 예고, 보고, 광고')).toBe(0);
        expect(countClauseConnectives('금리는 올랐고, 달러는 올랐어요.')).toBe(
            1
        );
    });

    it('counts one 고 once even when a stem and a comma both match', () => {
        expect(
            countClauseConnectives('지표가 나오고, 시장이 움직였어요.')
        ).toBe(1);
    });
});

describe('connective chains in writingIssues', () => {
    it('accepts a sentence with two connectives', () => {
        expect(
            issuesOf('나스닥은 올랐고 다우는 내렸으며 러셀은 보합이에요.')
        ).toEqual([]);
        expect(ARTICLE_MAX_CONNECTIVES_PER_SENTENCE).toBe(2);
    });

    it('reports a sentence with three connectives, with the sentence as excerpt', () => {
        const sentence =
            'S&P 500 선물은 내렸고 VIX는 올랐으며 금리는 내렸고 금은 올랐어요.';
        const issues = issuesOf(sentence);

        expect(issues).toEqual([
            {
                where: 'x',
                kind: 'writing',
                excerpt: sentence.slice(0, 40),
                reason: expect.stringContaining('chains 3 clauses'),
            },
        ]);
    });

    it('counts per sentence, not per text', () => {
        expect(
            issuesOf(
                '나스닥은 올랐고 다우는 내렸어요.\n금은 올랐고 유가는 내렸어요.'
            )
        ).toEqual([]);
    });

    it('does not report nouns that end in 고 even when there are many', () => {
        expect(
            issuesOf('재고와 광고와 최고치와 신고가와 보고서가 모두 나왔어요.')
        ).toEqual([]);
    });
});

describe('downgradeSentenceCountKind', () => {
    it.each([
        ['other', 'The summary has 4 sentences, more than allowed.'],
        ['other', 'Too many sentences in the paragraph.'],
        ['tone', 'More than three sentences in one paragraph'],
        ['other', 'The sentence is too long.'],
    ] as const)('downgrades %s "%s" to writing', (kind, message) => {
        expect(downgradeSentenceCountKind(kind, message)).toBe('writing');
    });

    it.each([
        ['other', 'The draft mentions an unrelated company.'],
        ['tone', 'Uses an exclamation mark and 합니다체.'],
        ['other', 'Dates 3 sessions ago are wrong.'],
    ] as const)('keeps %s "%s"', (kind, message) => {
        expect(downgradeSentenceCountKind(kind, message)).toBe(kind);
    });

    it('keeps the kind when the reason also makes another claim', () => {
        expect(
            downgradeSentenceCountKind(
                'other',
                'Number not in data; summary has 4 sentences'
            )
        ).toBe('other');
    });

    it('never touches another kind', () => {
        expect(downgradeSentenceCountKind('number', 'has 4 sentences')).toBe(
            'number'
        );
    });
});

describe('englishGlossIssues', () => {
    const gloss = (...texts: string[]) =>
        englishGlossIssues(
            texts.map((text, index) => ({ where: index, text }))
        );

    it('allows one English gloss in the whole article', () => {
        expect(gloss('연방기금금리(federal funds rate)는 기준이에요.')).toEqual(
            []
        );
    });

    it('reports every gloss after the first, at its own unit, as a soft writing issue', () => {
        const issues = gloss(
            '연방기금금리(federal funds rate)는 기준이에요.',
            '지급준비금(reserve balances)은 예치금이에요.',
            '공개시장운영(open market operations)을 해요.'
        );
        expect(issues).toEqual([
            expect.objectContaining({
                where: 1,
                kind: 'writing',
                excerpt: '(reserve balances)',
            }),
            expect.objectContaining({
                where: 2,
                kind: 'writing',
                excerpt: '(open market operations)',
            }),
        ]);
    });

    it('does not count an all-caps abbreviation, a one-letter flag or a Korean parenthetical', () => {
        expect(
            gloss(
                '연방공개시장위원회(FOMC)가 열려요.',
                '소비자물가지수(CPI)와 소비자심리지수(CCSI)도 있어요.',
                '수치(p)는 잠정치예요. 금리(기준금리)는 같아요.'
            )
        ).toEqual([]);
    });
});
