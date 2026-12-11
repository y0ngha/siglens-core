import { describe, expect, it } from 'vitest';
import {
    combineDirections,
    directionsOppose,
    directionWords,
    eventGrams,
    hasGenericWord,
    jaccard,
} from '@/domain/marketIssue/titleGrams';

describe('eventGrams', () => {
    it('cuts generic words that start a token, with their particles and suffixes', () => {
        expect([...eventGrams('코스피는 급락세', 'kr')].sort()).toEqual([
            // "는" and "세" are one character each: no gram
        ]);
        expect(eventGrams('코스피급락마감 사이드카', 'kr')).toEqual(
            eventGrams('사이드카', 'kr')
        );
    });

    it('keeps a generic word that sits inside another word', () => {
        expect(eventGrams('종합상사 실적', 'kr').has('종합')).toBe(true);
        expect(eventGrams('개장식 참석', 'kr').has('개장')).toBe(true);
        expect(eventGrams('포토레지스트 수출', 'kr').has('포토')).toBe(true);
    });

    it('matches a generic word split by a space', () => {
        expect(eventGrams('뉴욕 증시 사이드카', 'kr')).toEqual(
            eventGrams('사이드카', 'kr')
        );
    });

    it('drops numbers with their units before gramming', () => {
        expect(eventGrams('코스닥 720선 반납', 'kr')).toEqual(
            eventGrams('코스닥 반납', 'kr')
        );
        expect(eventGrams('삼성전자 5% 4%대 1,450원 0.25%p', 'kr')).toEqual(
            eventGrams('삼성전자', 'kr')
        );
        expect(eventGrams('4900선 5%', 'kr').size).toBe(0);
    });

    it('removes bracket tags and picks the words by market', () => {
        expect(eventGrams('[속보] 사이드카', 'us')).toEqual(
            eventGrams('사이드카', 'us')
        );
        expect(eventGrams('코스피 사이드카', 'us').has('코스')).toBe(true);
        expect(eventGrams('코스피 사이드카', 'kr').has('코스')).toBe(false);
    });

    it('is stable across repeated calls (cached patterns)', () => {
        const first = eventGrams('코스피 급락 사이드카', 'kr');
        expect(eventGrams('코스피 급락 사이드카', 'kr')).toEqual(first);
    });
});

describe('hasGenericWord', () => {
    it('finds a token-start generic word and ignores a buried one', () => {
        expect(hasGenericWord('뉴욕증시 급락', 'kr')).toBe(true);
        expect(hasGenericWord('급락세 지속', 'kr')).toBe(true);
        expect(hasGenericWord('사이드카 발동', 'kr')).toBe(false);
        expect(hasGenericWord('대폭락 우려', 'kr')).toBe(false);
    });
});

describe('jaccard', () => {
    it('is the shared share of the union and 0 for an empty side', () => {
        expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(
            1 / 3
        );
        expect(jaccard(new Set(), new Set(['a']))).toBe(0);
    });
});

describe('directionWords', () => {
    it('takes the side of a pair that a title carries', () => {
        expect([...directionWords('코스닥 매도 사이드카')]).toEqual(['매도']);
        expect([...directionWords('코스피 급락 마감')]).toEqual(['급락']);
    });

    it('takes no side of a pair that a title carries both of', () => {
        expect(directionWords('매도→매수→매도 사이드카').size).toBe(0);
    });

    it('opposes only opposite sides, and a cluster with both sides opposes none', () => {
        expect(
            directionsOppose(
                directionWords('매도 사이드카'),
                directionWords('매수 사이드카')
            )
        ).toBe(true);
        expect(
            directionsOppose(
                directionWords('매도 사이드카'),
                directionWords('매도 해제')
            )
        ).toBe(false);
        const mixed = combineDirections([
            directionWords('매도 사이드카'),
            directionWords('매수 사이드카'),
        ]);
        expect(mixed.size).toBe(0);
    });
});
