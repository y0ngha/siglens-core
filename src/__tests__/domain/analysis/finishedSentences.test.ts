import { describe, expect, it } from 'vitest';
import {
    finishedSentences,
    isCutKoreanArticle,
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
