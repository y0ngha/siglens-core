import { describe, expect, it } from 'vitest';
import {
    finishedSentences,
    isCutKoreanArticle,
    leadingSentences,
} from '@/domain/analysis/finishedSentences';
import type { NewsItem } from '@/domain/types';

describe('finishedSentences', () => {
    describe('끝에서 잘린 본문', () => {
        it.each([
            ['점 세 개', '지수가 올랐다. 기관은 9,560억원을...'],
            ['한 글자 줄임표', '지수가 올랐다. 기관은 9,560억원을…'],
            ['표시 없음', '지수가 올랐다. 기관은 9,560억원을'],
            ['점 두 개', '지수가 올랐다. 기관은 9,560억원을..'],
            ['점 여섯 개', '지수가 올랐다. 기관은 9,560억원을......'],
        ])('%s로 끊긴 문장을 버린다', (_, body) => {
            expect(finishedSentences(body)).toBe('지수가 올랐다.');
        });

        it('줄임표 앞의 마침표는 문장의 끝으로 센다', () => {
            expect(finishedSentences('코스피가 선방하고 있다....')).toBe(
                '코스피가 선방하고 있다.'
            );
        });
    });

    describe('여러 조각을 이어 붙인 본문', () => {
        it('조각마다 끊긴 끝을 버리고 뺀 자리를 표시한다', () => {
            expect(
                finishedSentences(
                    '지수가 올랐다. 코스피20... 삼성전자가 내렸다. SK하이닉스는...'
                )
            ).toBe('지수가 올랐다.\n[…]\n삼성전자가 내렸다.');
        });

        it('글쓴이가 쓴 한 글자 줄임표에서는 나누지 않는다', () => {
            expect(
                finishedSentences('기관 순매수…지수가 올랐다. 개인은...')
            ).toBe('기관 순매수…지수가 올랐다.');
        });
    });

    describe('문장의 끝', () => {
        it('띄어쓰기 없이 이어진 "다."도 끝으로 센다', () => {
            expect(
                finishedSentences('지수가 올랐다.개인은 샀다.기관은...')
            ).toBe('지수가 올랐다.개인은 샀다.');
        });

        it('퍼센트로 끝나는 문장도 끝으로 센다', () => {
            expect(finishedSentences('상승률은 0.97%. 개인은...')).toBe(
                '상승률은 0.97%.'
            );
        });

        it.each([
            ['소수점', '코스피가 5223.44로 0.97% 오른...'],
            ['날짜', '삼성전자는 2026. 12. 23. 이사회를...'],
            ['영어 약어', '기관은 Apple Inc. 주식을...'],
            ['문장 안의 인용', '회사는 "감산한다." 는 보도를 부인...'],
            ['인용 속의 앞 문장', '회사는 "감산은 없다. 증설한다"고...'],
            ['둥근 따옴표 속의 앞 문장', '회사는 “감산은 없다. 증설한다”고...'],
            ['여는 따옴표가 잘린 인용', '감산은 없다. 증설한다"고 했다...'],
            [
                '여는 둥근 따옴표가 잘린 인용',
                '감산은 없다. 증설한다”고 했다...',
            ],
        ])('%s은 문장의 끝이 아니다', (_, body) => {
            expect(finishedSentences(body)).toBeNull();
        });
    });

    it('온전한 문장이 하나도 없으면 null이다', () => {
        expect(finishedSentences('개인은 7853억원을...')).toBeNull();
        expect(finishedSentences('')).toBeNull();
    });

    it.each([
        ['곧은 따옴표', '회사는 "감산은 없다"고 밝혔다. 다만...'],
        ['둥근 따옴표', '회사는 “감산은 없다”고 밝혔다. 다만...'],
    ])('%s로 닫힌 인용을 담은 문장은 남긴다', (_, body) => {
        expect(finishedSentences(body)).toBe(body.replace(' 다만...', ''));
    });

    it('뒤에서 새로 열리는 인용은 앞 문장을 막지 않는다', () => {
        expect(finishedSentences('지수가 올랐다. 그는 "더 오른다"고...')).toBe(
            '지수가 올랐다.'
        );
    });
});

describe('isCutKoreanArticle', () => {
    const cut: NewsItem = {
        id: 'n1',
        symbol: 'KR',
        source: 'Naver News',
        url: 'https://example.com/n1',
        publishedAt: '2026-12-23T07:00:00Z',
        titleEn: '코스피 상승 마감',
        bodyEn: '지수가 올랐다. 기관은...',
        sourceLanguage: 'ko',
        bodyTruncated: true,
    };

    it('본문이 잘린 한국어 기사만 참이다', () => {
        expect(isCutKoreanArticle(cut)).toBe(true);
    });

    it.each([
        ['잘리지 않은 기사', { bodyTruncated: false }],
        ['잘렸는지 모르는 기사', { bodyTruncated: undefined }],
        ['영어 기사', { sourceLanguage: 'en' as const }],
        ['본문이 없는 기사', { bodyEn: null }],
    ])('%s는 거짓이다', (_, change) => {
        expect(isCutKoreanArticle({ ...cut, ...change })).toBe(false);
    });
});

describe('leadingSentences', () => {
    it('상한에 꼭 맞는 글은 그대로, 한 글자라도 넘으면 문장 경계에서 자른다', () => {
        const text = '지수가 올랐다. 기관은 샀다.';

        expect(leadingSentences(text, text.length)).toBe(text);
        expect(leadingSentences(text, text.length - 1)).toBe('지수가 올랐다.');
    });

    it('상한 자리에서 끝나는 문장까지 싣고, 한 글자 모자라면 그 앞에서 끝낸다', () => {
        const kept = 'Shares rose. Volume fell.';
        const text = `${kept} Analysts expect more.`;

        expect(leadingSentences(text, kept.length)).toBe(kept);
        expect(leadingSentences(text, kept.length - 1)).toBe('Shares rose.');
    });

    it.each([
        ['일본어', '株価は上昇した。出来高は減った。', '株価は上昇した。'],
        ['중국어', '股价上涨！成交量下降。', '股价上涨！'],
        [
            '띄어쓰기 없는 한국어',
            '지수가 올랐다.개인은 샀다.',
            '지수가 올랐다.',
        ],
        ['영어 약어', 'Apple Inc. rose. It fell later.', 'Apple Inc. rose.'],
        [
            '마침표 없는 줄',
            '코스피 마감 시황\n지수가 올랐다.',
            '코스피 마감 시황',
        ],
    ])('%s 글도 문장이나 줄의 끝에서 자른다', (_, text, expected) => {
        expect(leadingSentences(text, text.length - 1)).toBe(expected);
    });

    it('인용 속에서 끝나는 문장에서는 자르지 않는다', () => {
        const text =
            '코스피 지수가 이틀째 올랐다. 회사는 "감산은 없다. 증설한다"고 한 보도를 부인했다.';

        expect(leadingSentences(text, 32)).toBe('코스피 지수가 이틀째 올랐다.');
    });

    it.each([
        [
            '「」',
            '会社は「減産はない。増設する」との報道を否定した。',
            '会社は「減産はない。増設する」との報道を否定し…',
        ],
        [
            '「」 (중국어)',
            '公司否认了「不会减产。将扩产」的报道。',
            '公司否认了「不会减产。将扩产」的报…',
        ],
        [
            '『』',
            '会社は『減産はない。増設する』との報道を否定した。',
            '会社は『減産はない。増設する』との報道を否定し…',
        ],
        [
            '« »',
            'It denied « No cuts planned. More plants » in a note.',
            'It denied « No cuts planned. More plants » in a…',
        ],
        [
            '‘ ’ (안에 아포스트로피)',
            'It denied ‘We don’t plan cuts. More plants’ in a note.',
            'It denied ‘We don’t plan cuts. More plants’ in a…',
        ],
    ])('%s 인용 속의 문장 끝도 세지 않는다', (_, text, expected) => {
        expect(leadingSentences(text, text.length - 1)).toBe(expected);
    });

    it('닫힌 낫표 뒤의 문장 끝은 센다', () => {
        expect(
            leadingSentences(
                '会社は「減産はない」と述べた。株価は上がった。',
                20
            )
        ).toBe('会社は「減産はない」と述べた。');
    });

    it.each([
        [
            '달 이름 약어',
            'The merger is expected to close on Sept. 30 pending approval.',
            'The merger is expected to close on Sept. 30…',
            48,
        ],
        [
            '대문자가 뒤따르는 약어',
            'Shares rose after Gov. Example signed the bill today.',
            'Shares rose after Gov. Example signed…',
            38,
        ],
        [
            '소문자가 뒤따르는 마침표',
            'The maker of the Example.com. brand rose in trading.',
            'The maker of the Example.com. brand rose…',
            42,
        ],
        [
            '숫자가 뒤따르는 마침표',
            'The board meets on 2026. 12. 23. Then it votes again.',
            'The board meets on 2026. 12. 23.',
            36,
        ],
    ])('%s은 문장의 끝이 아니다', (_, text, expected, maxChars) => {
        expect(leadingSentences(text, maxChars)).toBe(expected);
    });

    it.each([
        ['한글', '지수가 올랐다. 3분기 실적은 좋았다.', '지수가 올랐다.', 15],
        ['가나', '株価は上がった. 3月期は増益だった.', '株価は上がった.', 15],
        ['한자', '股价上涨. 3月成交量下降.', '股价上涨.', 9],
        [
            '한글 뒤의 닫는 괄호',
            '지수가 올랐다(종가). 3분기 실적은 좋았다.',
            '지수가 올랐다(종가).',
            20,
        ],
        [
            '한글 뒤의 소문자 앞',
            '지수가 올랐다. iPhone 판매가 늘었다.',
            '지수가 올랐다.',
            15,
        ],
    ])(
        '%s 뒤의 마침표는 숫자나 소문자가 이어져도 문장의 끝이다',
        (_, text, expected, maxChars) => {
            expect(leadingSentences(text, maxChars)).toBe(expected);
        }
    );

    it('마지막 문장 끝이 상한의 절반이면 거기서, 절반이 안 되면 문장 안에서 자른다', () => {
        const text = `지수가 올랐다. ${'가'.repeat(40)}`;

        expect(leadingSentences(text, 16)).toBe('지수가 올랐다.');
        expect(leadingSentences(text, 17)).toBe('지수가 올랐다.…');
        expect(leadingSentences(text, 60)).toBe(text);
    });

    it('날짜와 발신지 줄만 남기지 않는다', () => {
        const text = `[서울=뉴시스]\n${'가'.repeat(500)}`;

        expect(leadingSentences(text, 400)).toBe(
            `[서울=뉴시스]\n${'가'.repeat(390)}…`
        );
    });

    it('앞뒤 공백을 떼고 잰다', () => {
        expect(leadingSentences('\n지수가 올랐다. ', 8)).toBe('지수가 올랐다.');
        expect(leadingSentences(`\n${'가'.repeat(20)}`, 10)).toBe(
            `${'가'.repeat(9)}…`
        );
    });

    describe('첫 문장이 상한보다 길 때', () => {
        it('낱말 경계에서 자르고 …로 끝낸다', () => {
            expect(leadingSentences('Shares of the maker rose', 16)).toBe(
                'Shares of the…'
            );
        });

        it('자르는 자리가 낱말 끝이면 그 낱말을 남긴다', () => {
            expect(leadingSentences('Shares of the maker rose', 14)).toBe(
                'Shares of the…'
            );
        });

        it('공백이 40자 안에 있을 때만 거기로 물러난다', () => {
            const text = (tail: number) =>
                `${'가'.repeat(50)} ${'나'.repeat(tail)}`;

            // 자르는 자리는 90(상한 91)과 91(상한 92), 공백은 50에 있다.
            expect(leadingSentences(text(60), 91)).toBe(`${'가'.repeat(50)}…`);
            expect(leadingSentences(text(60), 92)).toBe(
                `${'가'.repeat(50)} ${'나'.repeat(40)}…`
            );
        });

        it('날짜줄 뒤에 공백 없이 이어지는 글을 상한까지 싣는다', () => {
            const text = `【東京 12月30日】${'あ'.repeat(500)}`;
            const cut = leadingSentences(text, 400);

            expect(cut).toBe(`${text.slice(0, 399)}…`);
            expect(cut).toHaveLength(400);
        });

        it.each([
            ['한국어', '가'],
            ['일본어', 'あ'],
            ['중국어', '涨'],
        ])('띄어쓰기가 없는 %s는 글자 경계에서 자른다', (_, letter) => {
            const cut = leadingSentences(letter.repeat(20), 10);

            expect(cut).toBe(`${letter.repeat(9)}…`);
            expect(cut).toHaveLength(10);
        });

        it('두 칸짜리 글자를 반으로 자르지 않는다', () => {
            // 이모지와 BMP 밖 한자(𠮷)는 UTF-16에서 두 칸이다. 한 칸 넉넉하면 온전히 남는다.
            expect(leadingSentences('가😀나다라', 3)).toBe('가…');
            expect(leadingSentences('가😀나다라', 4)).toBe('가😀…');
            expect(leadingSentences('株𠮷野家上昇', 3)).toBe('株…');
        });
    });
});
