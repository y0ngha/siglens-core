import { expect } from 'vitest';
import { KOREAN_PROSE_STYLE } from '@/domain/analysis/outputLocale';

/**
 * 프롬프트 안의 한국어가 가운데 점(·)이나 em dash(—)를 쓰면 모델이 그 모양을 따라 쓴다.
 * 문체 블록이 출력에서 막는 부호를 예시·데이터·템플릿이 다시 가르치지 않는지 본다.
 */
export const HANGUL_DOT_OR_DASH = /[가-힣]\s?[·—]|[·—]\s?[가-힣]/u;

/**
 * 그대로 옮겨야 하는 값이라 부호를 지키는 문자열. 문체 블록의 예외 조항과 같은 범주다.
 * - 공식 공시 이름(DART 보고서명).
 * - 쓰지 말라고 인용한 금지 표기(`콜·풋 비율`).
 */
export const KOREAN_VERBATIM_ALLOWLIST: readonly string[] = [
    '임원·주요주주 소유상황보고',
    '콜·풋 비율',
];

/** 문체 블록 자신과 허용 목록을 지운 나머지에 부호가 붙은 한국어가 없어야 한다. */
export function expectNoDottedOrDashedKorean(prompt: string): void {
    const rest = KOREAN_VERBATIM_ALLOWLIST.reduce(
        (text, allowed) => text.split(allowed).join(''),
        prompt.split(KOREAN_PROSE_STYLE).join('')
    );
    const hit = HANGUL_DOT_OR_DASH.exec(rest);
    expect(
        hit === null
            ? null
            : rest.slice(Math.max(0, hit.index - 40), hit.index + 40)
    ).toBeNull();
}
