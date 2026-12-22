/**
 * 후방 탐색(`(?<=…)`·`(?<!…)`) 없이 "앞에 이런 글자가 오면 안 된다"를 적는 매칭.
 *
 * Safari는 iOS 16.4부터 후방 탐색을 읽는다. 소비자(siglens)의 지원 하한은 iOS 15인데, 브라우저
 * 번들(`index.client.ts`)에 닿는 파일에 후방 탐색이 하나라도 있으면 그 아래 버전에서는 모듈이
 * 통째로 로드되지 않는다 — 리터럴은 파일을 읽을 때, 모듈 상수로 둔 `new RegExp(…)`는 모듈이 돌 때
 * 던진다. 그런 브라우저를 흉내 내 보니 이 패키지를 쓰는 종목·시장 화면이 통째로 멈췄다(2026-12).
 * `yarn verify:dist`가 빌드 결과를 검사해 재발을 막는다. 서버에서만 도는 코드는 후방 탐색을 써도 된다.
 */

/** `text`의 `at`에서 매칭을 시작해도 되는가. 패턴 맨 앞에 두던 후방 탐색을 대신한다. */
export type MayStart = (text: string, at: number) => boolean;

/** `at`에 있는 글자의 길이. 이모지처럼 두 단위로 적는 글자의 가운데에서 시작하지 않게 한다. */
const charLength = (text: string, at: number): number =>
    (text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1;

/**
 * `mayStart`가 허락한 자리에서 시작한 `pattern`의 모든 매칭. 그 조건을 패턴 맨 앞에 후방 탐색으로
 * 적고 `text.matchAll(…)`을 부른 결과와 같다(빈 매칭은 치지 않는다).
 *
 * 막힌 자리에서는 패턴을 대 보지도 않는다. 찾은 뒤에 거르면 결과가 달라지고(막힌 매칭이 허락된
 * 자리를 덮는다), `1111…%`처럼 맞지 않는 긴 숫자열에서 자리마다 끝까지 다시 읽어 제곱으로 느려진다.
 *
 * @param pattern - `y` 플래그가 있는 패턴. 넘긴 객체의 `lastIndex`는 읽지도 바꾸지도 않는다.
 * @throws TypeError - `y` 플래그가 없으면 던진다. 없으면 `exec`가 막힌 자리까지 찾아간다.
 */
export function matchAllFrom(
    text: string,
    pattern: RegExp,
    mayStart: MayStart
): RegExpExecArray[] {
    if (!pattern.sticky) {
        throw new TypeError('matchAllFrom needs a pattern with the y flag');
    }
    const scan = new RegExp(pattern);
    const matches: RegExpExecArray[] = [];
    let at = 0;
    // 다음 자리가 앞 매칭의 길이에 달려 있어 `while`로 쓴다.
    while (at < text.length) {
        scan.lastIndex = at;
        const match = mayStart(text, at) ? scan.exec(text) : null;
        const length = match?.[0].length ?? 0;
        if (match !== null && length > 0) matches.push(match);
        at += Math.max(length, charLength(text, at));
    }
    return matches;
}

/**
 * 매칭 자리를 `replacement`가 돌려준 글로 바꾼 `text`. `matches`는 {@link matchAllFrom}의 결과처럼
 * 앞에서부터 겹치지 않게 놓여 있어야 한다.
 */
export function replaceMatches(
    text: string,
    matches: readonly RegExpExecArray[],
    replacement: (match: RegExpExecArray) => string
): string {
    const endOf = (match: RegExpExecArray | undefined): number =>
        match === undefined ? 0 : match.index + match[0].length;
    return [
        ...matches.map(
            (match, i) =>
                `${text.slice(endOf(matches[i - 1]), match.index)}${replacement(match)}`
        ),
        text.slice(endOf(matches.at(-1))),
    ].join('');
}
