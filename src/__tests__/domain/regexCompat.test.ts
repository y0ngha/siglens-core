import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    matchAllFrom,
    replaceMatches,
    type MayStart,
} from '@/domain/regexCompat';

/** `(?<![A-Za-z\d])`와 같은 조건. */
const notJoined: MayStart = (text, at) =>
    !/[A-Za-z\d]/.test(text.charAt(at - 1));

const NUMBERS = /\d+(?:\s\d+)?/uy;
const NUMBERS_WITH_LOOKBEHIND = /(?<![A-Za-z\d])\d+(?:\s\d+)?/gu;

const found = (
    matches: Iterable<RegExpExecArray>
): readonly (readonly [number, string])[] =>
    Array.from(matches, match => [match.index, match[0]] as const);

describe('matchAllFrom', () => {
    it.each([
        ['글의 맨 앞에서도 시작한다', '252 위'],
        ['막힌 자리에서는 시작하지 않는다', 'MA200 위 252'],
        ['막힌 자리의 매칭이 덮었을 곳에서도 시작한다', 'MA5 300 위 252 14'],
        ['붙어 있는 숫자의 가운데에서 시작하지 않는다', 'S1234 R5'],
        ['이모지 바로 뒤에서 시작한다', '😀252 😀😀 14'],
        ['맞는 곳이 없으면 비어 있다', 'MA200 S3'],
        ['빈 글', ''],
    ])('후방 탐색을 쓴 matchAll과 결과가 같다: %s', (_label, text) => {
        expect(found(matchAllFrom(text, NUMBERS, notJoined))).toEqual(
            found(text.matchAll(NUMBERS_WITH_LOOKBEHIND))
        );
    });

    it('막힌 자리의 매칭이 덮었을 숫자를 찾아낸다', () => {
        expect(found(matchAllFrom('MA5 300', NUMBERS, notJoined))).toEqual([
            [4, '300'],
        ]);
    });

    it('캡처 그룹을 그대로 돌려준다', () => {
        const [match] = matchAllFrom('종가 252.13', /(\d+)\.(\d+)/y, notJoined);
        expect(match.slice(1)).toEqual(['252', '13']);
    });

    it('빈 매칭은 치지 않고 끝까지 간다', () => {
        expect(found(matchAllFrom('😀a12', /\d*/uy, () => true))).toEqual([
            [3, '12'],
        ]);
    });

    it('넘긴 패턴의 lastIndex를 읽지도 바꾸지도 않는다', () => {
        const pattern = /\d+/y;
        pattern.lastIndex = 2;
        expect(found(matchAllFrom('12 34', pattern, notJoined))).toEqual([
            [0, '12'],
            [3, '34'],
        ]);
        expect(pattern.lastIndex).toBe(2);
    });

    it('y 플래그가 없으면 던진다', () => {
        expect(() => matchAllFrom('1', /\d/g, notJoined)).toThrow(TypeError);
    });

    describe('패턴이 맞지 않는 긴 숫자열', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('허락된 자리에서만 패턴을 대 본다', () => {
            const exec = vi.spyOn(RegExp.prototype, 'exec');
            const matches = matchAllFrom(
                `${'1'.repeat(1000)}%`,
                /\d+(?![\d%])/y,
                (_text, at) => at === 0
            );
            expect(matches).toEqual([]);
            expect(exec).toHaveBeenCalledTimes(1);
        });
    });
});

describe('replaceMatches', () => {
    it('매칭 자리만 바꾼다', () => {
        const text = 'MA200 위 252, 260 아래';
        expect(
            replaceMatches(
                text,
                matchAllFrom(text, /\d+/y, notJoined),
                match => `<${match[0]}>`
            )
        ).toBe('MA200 위 <252>, <260> 아래');
    });

    it('이어 붙은 매칭도 차례로 바꾼다', () => {
        expect(
            replaceMatches('ab', [...'ab'.matchAll(/[a-z]/g)], () => '-')
        ).toBe('--');
    });

    it('매칭이 없으면 글을 그대로 돌려준다', () => {
        expect(replaceMatches('그대로', [], () => '-')).toBe('그대로');
    });
});
