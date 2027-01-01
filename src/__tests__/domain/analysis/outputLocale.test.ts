import { describe, expect, it } from 'vitest';
import { formatLocalizedAmount } from '@/domain/analysis/localizedAmount';
import {
    ANALYSIS_LOCALES,
    isValidAnalysisLocale,
    localeKeySuffixFor,
    DEFAULT_ANALYSIS_LOCALE,
    KOREAN_PROSE_STYLE,
    outputLanguageContract,
    outputLanguageName,
    outputLanguageReminder,
} from '@/domain/analysis/outputLocale';
import {
    aiSystemPrompt,
    AI_SYSTEM_PROMPT,
    financialsSystemPrompt,
    fundamentalSystemPrompt,
    newsSystemPrompt,
    overallSystemPrompt,
} from '@/domain/analysis/systemPrompt';

describe('출력 로케일', () => {
    it('기본값은 ko다 — 호출부가 생략하면 지금까지와 같은 한국어가 나온다', () => {
        expect(DEFAULT_ANALYSIS_LOCALE).toBe('ko');
    });

    /**
     * **이 테스트가 캐시를 지킨다.**
     *
     * 로케일이 붙기 전 시스템 프롬프트와 ko 산출물이 한 글자라도 달라지면,
     * 이미 쌓인 한국어 분석 캐시가 전부 낡은 프롬프트로 만든 것이 되고
     * `PROMPT_TEMPLATE_VERSION`을 올려 재생성해야 한다(비용). 기본 로케일은
     * **바이트가 같아야** 한다.
     */
    it('ko 시스템 프롬프트는 인자 없이 부른 것과 같다', () => {
        expect(aiSystemPrompt('ko')).toBe(aiSystemPrompt());
        expect(aiSystemPrompt('ko')).toBe(AI_SYSTEM_PROMPT);
    });

    it('ko 출력 계약은 언어 한 줄 + 공유 문체 블록이다 — 오버라이드 문구를 덧붙이지 않는다', () => {
        const ko = outputLanguageContract('ko');
        expect(ko).toBe(
            `- All text content inside the JSON MUST be written in Korean (한국어) in 해요체.\n${KOREAN_PROSE_STYLE}`
        );
        expect(ko).toContain('해요체');
        expect(ko).not.toContain('존댓말');
        expect(ko).not.toContain('overrides every other language hint');
    });

    it.each(['en', 'ja', 'zh'] as const)(
        '%s 출력 계약은 em dash를 막고 한국어 문체 블록은 넣지 않는다',
        locale => {
            const contract = outputLanguageContract(locale);
            expect(contract).toContain('Never write an em dash (—)');
            expect(contract).not.toContain(KOREAN_PROSE_STYLE);
        }
    );

    it('ko 인라인 표기는 `Korean` 한 단어다', () => {
        // `Respond in ${name}.` 문장이 예전과 같아야 한다.
        expect(outputLanguageName('ko')).toBe('Korean');
    });

    it('ko 리마인더는 빈 문자열 — 유저 프롬프트도 바이트가 같다', () => {
        expect(outputLanguageReminder('ko')).toBe('');
    });

    it.each(ANALYSIS_LOCALES.filter(l => l !== 'ko'))(
        '%s: 시스템 계약이 다른 언어 힌트를 덮는다고 명시한다',
        locale => {
            const contract = outputLanguageContract(locale);
            expect(contract).toContain('overrides');
            expect(contract).toContain(outputLanguageName(locale));
        }
    );

    it.each(ANALYSIS_LOCALES.filter(l => l !== 'ko'))(
        '%s: 유저 프롬프트 리마인더가 필드 설명의 "Korean"을 무력화한다',
        locale => {
            const reminder = outputLanguageReminder(locale);
            expect(reminder).toContain('OVERRIDES EVERYTHING ABOVE');
            expect(reminder).toContain(outputLanguageName(locale));
            // 필드 설명이 `Korean`이라고 못 박아 둔 것을 이름으로 집어 무력화한다.
            expect(reminder).toContain('"Korean"');
        }
    );

    it('ko 계약·리마인더는 통화 규칙을 싣지 않는다 — 바이트 불변', () => {
        expect(outputLanguageContract('ko')).not.toContain('$');
        expect(aiSystemPrompt('ko')).not.toContain('214.13');
        expect(outputLanguageReminder('ko')).toBe('');
    });

    it.each(ANALYSIS_LOCALES.filter(l => l !== 'ko'))(
        '%s: 시스템 계약과 리마인더가 $·₩ 통화 표기를 요구하고 dollars 표기를 금지한다',
        locale => {
            for (const text of [
                outputLanguageContract(locale),
                outputLanguageReminder(locale),
                aiSystemPrompt(locale),
            ]) {
                expect(text).toContain('$214.13');
                expect(text).toContain('never "214.13 dollars"');
                expect(text).toContain('₩122,000');
            }
            expect(outputLanguageContract(locale)).toContain(
                'do not copy their wording or their currency'
            );
            // Every string field, not just the prose (reasons carried bare numbers).
            for (const text of [
                outputLanguageContract(locale),
                outputLanguageReminder(locale),
            ]) {
                expect(text).toMatch(/every string field/i);
                expect(text).toContain('pivot S1 at $213.90');
                expect(text).toContain('$208.93 to $243.37');
            }
        }
    );

    describe('프롬프트가 금액을 출력 언어의 단위로 찍을 때 (localized)', () => {
        it.each(['ko', 'en'] as const)(
            '%s: 계약과 리마인더의 바이트가 그대로다',
            locale => {
                expect(outputLanguageContract(locale, 'localized')).toBe(
                    outputLanguageContract(locale)
                );
                expect(outputLanguageReminder(locale, 'localized')).toBe(
                    outputLanguageReminder(locale)
                );
            }
        );

        it.each([
            [
                'ja',
                'printed with one of the units 兆, 億, 万, or with a currency name (ドル, ウォン, 円, 人民元, ユーロ, 台湾ドル, 香港ドル, ポンド), exactly as printed',
            ],
            [
                'zh',
                'printed with one of the units 万亿, 亿, 万, or with a currency name (美元, 韩元, 日元, 元人民币, 欧元, 新台币, 港元, 英镑), exactly as printed',
            ],
        ] as const)(
            '%s: $1.2B 규칙에서 그 언어로 찍은 금액을 뺀다',
            (locale, exempt) => {
                expect(outputLanguageContract(locale, 'localized')).toBe(
                    outputLanguageContract(locale).replace(
                        'write large amounts as $1.2B',
                        () =>
                            `copy an amount that is ${exempt}, and write any other large amount as $1.2B`
                    )
                );
                expect(outputLanguageReminder(locale, 'localized')).toBe(
                    outputLanguageReminder(locale).replace(
                        'large amounts as $1.2B',
                        () =>
                            `an amount ${exempt}, any other large amount as $1.2B`
                    )
                );
                expect(outputLanguageContract(locale)).toContain(
                    'write large amounts as $1.2B'
                );
                expect(outputLanguageReminder(locale)).toContain(
                    'large amounts as $1.2B'
                );
            }
        );

        it.each(['ja', 'zh'] as const)(
            '%s: 단위가 붙지 않는 작은 금액도 예외가 가리키는 통화 이름을 달고 있다',
            locale => {
                const names =
                    /with a currency name \(([^)]+)\)/
                        .exec(outputLanguageContract(locale, 'localized'))?.[1]
                        .split(', ') ?? [];
                for (const currency of ['USD', 'KRW', 'JPY', 'TWD']) {
                    const printed = formatLocalizedAmount(
                        12_345,
                        currency,
                        locale
                    );
                    expect(names).toContain(printed.replace(/^[\d,]+/, ''));
                }
            }
        );

        it('금액을 찍거나 인용하는 네 분석의 시스템 프롬프트만 예외를 싣는다', () => {
            const exempt = 'with one of the units 兆, 億, 万';
            expect(fundamentalSystemPrompt('ja')).toContain(exempt);
            expect(financialsSystemPrompt('ja')).toContain(exempt);
            expect(overallSystemPrompt('ja')).toContain(exempt);
            expect(newsSystemPrompt('ja', 'localized')).toContain(exempt);
            expect(newsSystemPrompt('ja')).not.toContain(exempt);
            expect(aiSystemPrompt('ja')).not.toContain(exempt);
        });
    });

    /** 언어마다 기본 문체가 달라 지정하지 않으면 호출마다 문체가 흔들린다. */
    it.each(ANALYSIS_LOCALES)('%s: 공손 층위를 지정한다', locale => {
        expect(outputLanguageContract(locale).length).toBeGreaterThan(40);
    });

    /**
     * 로케일은 URL 세그먼트를 타고 들어온다 — 이 유니언 밖의 값이 실제로
     * 도달할 수 있다(core가 아직 모르는 새 UI 로케일, 손으로 고친 주소).
     * 가드가 없으면 `OUTPUT_LANGUAGE[locale]` 구조분해에서 TypeError가 나
     * 분석 요청이 통째로 죽는다.
     */
    describe('isValidAnalysisLocale', () => {
        it.each(ANALYSIS_LOCALES)('%s는 통과한다', locale => {
            expect(isValidAnalysisLocale(locale)).toBe(true);
        });

        it.each(['kr', 'en-US', 'KO', '', 'zh-Hans'])('%j는 막는다', value => {
            expect(isValidAnalysisLocale(value)).toBe(false);
        });

        it('null·undefined도 막는다', () => {
            expect(isValidAnalysisLocale(null)).toBe(false);
            expect(isValidAnalysisLocale(undefined)).toBe(false);
        });

        /** 막기만 하면 안 된다 — 모르는 값이 와도 기본 로케일로 살아나야 한다. */
        it('알 수 없는 값은 기본 로케일로 떨어진다 — 던지지 않는다', () => {
            const bogus = 'kr' as unknown as (typeof ANALYSIS_LOCALES)[number];
            expect(() => outputLanguageName(bogus)).not.toThrow();
            expect(outputLanguageName(bogus)).toBe(outputLanguageName('ko'));
            expect(outputLanguageContract(bogus)).toBe(
                outputLanguageContract('ko')
            );
            expect(outputLanguageReminder(bogus)).toBe('');
            // 키도 같이 떨어져야 한다 — 산출물만 ko로 가고 키가 갈리면
            // 그 요청이 기존 한국어 캐시를 영영 못 맞힌다.
            expect(localeKeySuffixFor(bogus)).toBe('');
        });
    });
});
