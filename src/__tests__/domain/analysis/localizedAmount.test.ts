import { describe, expect, it } from 'vitest';
import {
    formatLocalizedAmount,
    localizedAmountRule,
} from '@/domain/analysis/localizedAmount';
import type { AnalysisLocale } from '@/domain/analysis/outputLocale';
import { formatLargeAmount } from '@/domain/analysis/promptFormat';

const LOCALIZED = ['ko', 'ja', 'zh'] as const;

describe('formatLocalizedAmount', () => {
    it.each([
        ['ko', '1,451억 달러', '300.9조 원', '4.5억 달러', '1,230만 달러'],
        ['ja', '1,451億ドル', '300.9兆ウォン', '4.5億ドル', '1,230万ドル'],
        ['zh', '1451亿美元', '300.9万亿韩元', '4.5亿美元', '1230万美元'],
    ] as const)(
        '%s: uses the units and the conventions of the language',
        (locale, hundredMillions, trillions, fraction, tenThousands) => {
            expect(formatLocalizedAmount(145_100_000_000, 'USD', locale)).toBe(
                hundredMillions
            );
            expect(
                formatLocalizedAmount(300_870_000_000_000, 'KRW', locale)
            ).toBe(trillions);
            expect(formatLocalizedAmount(450_000_000, 'USD', locale)).toBe(
                fraction
            );
            expect(formatLocalizedAmount(12_300_000, 'USD', locale)).toBe(
                tenThousands
            );
        }
    );

    it.each([
        // Around 1억.
        [99_900_000, '9,990만'],
        [99_949_999, '9,990만'],
        [99_999_999, '1억'],
        [100_000_000, '1억'],
        [999_900_000, '9.999억'],
        [999_950_000, '10억'],
        // Around 1조.
        [999_949_999_999, '9,999억'],
        [999_950_000_000, '1조'],
        [1_000_000_000_000, '1조'],
        [1_234_500_000_000, '1.2조'],
        [1_600_000_000_000_000, '1,600조'],
        // Around one million, where the compact form starts to scale.
        [12_345, '12,345'],
        [999_999, '999,999'],
        [999_999.6, '100만'],
        [1_000_000, '100만'],
        // Signs and zero.
        [-2_500_000_000, '-25억'],
        [-999_950_000_000, '-1조'],
        [0, '0'],
        [-0.3, '0'],
    ])('ko: %d reads %s', (n, expected) => {
        expect(formatLocalizedAmount(n, undefined, 'ko')).toBe(expected);
    });

    it.each([null, undefined, Number.NaN, Infinity, -Infinity])(
        'renders %s as N/A, without a currency',
        n => {
            for (const locale of LOCALIZED) {
                expect(formatLocalizedAmount(n, 'USD', locale)).toBe('N/A');
            }
        }
    );

    it.each([
        ['USD', '10억 달러', '10億ドル', '10亿美元'],
        ['KRW', '10억 원', '10億ウォン', '10亿韩元'],
        ['JPY', '10억 엔', '10億円', '10亿日元'],
        ['CNY', '10억 위안', '10億人民元', '10亿元人民币'],
        ['EUR', '10억 유로', '10億ユーロ', '10亿欧元'],
        ['TWD', '10억 대만달러', '10億台湾ドル', '10亿新台币'],
        ['HKD', '10억 홍콩달러', '10億香港ドル', '10亿港元'],
        ['GBP', '10억 파운드', '10億ポンド', '10亿英镑'],
        // No name: the code stays. No currency: no label.
        ['BRL', '10억 BRL', '10億 BRL', '10亿 BRL'],
        [undefined, '10억', '10億', '10亿'],
        ['', '10억', '10億', '10亿'],
    ])('names the currency %s in each language', (currency, ko, ja, zh) => {
        expect(
            LOCALIZED.map(l => formatLocalizedAmount(1e9, currency, l))
        ).toEqual([ko, ja, zh]);
    });

    it('prints the figure the compact form prints, in every language', () => {
        const size: Record<string, number> = {
            T: 1e12,
            B: 1e9,
            M: 1e6,
            조: 1e12,
            억: 1e8,
            만: 1e4,
            兆: 1e12,
            億: 1e8,
            万: 1e4,
            万亿: 1e12,
            亿: 1e8,
        };
        const valueOf = (text: string): number => {
            const [, digits, unit] = /^(-?[\d.,]+)(\D*)$/.exec(text) ?? [];
            return Math.round(
                Number(digits.replaceAll(',', '')) * (size[unit] ?? 1)
            );
        };
        for (let n = 1.2345; n < 1e16; n *= 1.37) {
            const compact = valueOf(formatLargeAmount(n));
            for (const locale of LOCALIZED) {
                expect(
                    valueOf(formatLocalizedAmount(n, undefined, locale))
                ).toBe(compact);
            }
        }
    });

    it('returns the compact form for English', () => {
        for (const n of [145_100_000_000, 12_345, -2.5e9, null]) {
            expect(formatLocalizedAmount(n, 'USD', 'en')).toBe(
                formatLargeAmount(n, 'USD')
            );
        }
    });

    it('treats an unknown locale as the default one', () => {
        expect(formatLocalizedAmount(1e9, 'USD', 'kr' as AnalysisLocale)).toBe(
            '10억 달러'
        );
    });
});

describe('localizedAmountRule', () => {
    it('is empty for English, so the prompt keeps its bytes', () => {
        expect(localizedAmountRule('en', 'Every amount')).toBe('');
    });

    it.each([
        ['ko', 'Korean', '조, 억, 만'],
        ['ja', 'Japanese (日本語)', '兆, 億, 万'],
        ['zh', 'Simplified Chinese (简体中文)', '万亿, 亿, 万'],
    ] as const)(
        '%s: names the language and its units',
        (locale, name, units) => {
            expect(localizedAmountRule(locale, 'Every amount')).toBe(
                `\n- Every amount is already printed the way ${name} writes it (large units ${units}). Copy it exactly as printed, currency included. Never convert it, and never write it with a K, M, B or T suffix. When it is printed without a currency, do not add one.`
            );
        }
    );
});
