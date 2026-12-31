import { describe, expect, it } from 'vitest';
import { toInlineText } from '@/domain/analysis/inlineText';

describe('toInlineText', () => {
    it('keeps clean text as it is', () => {
        expect(toInlineText('삼성전자 3분기 실적', 50)).toBe(
            '삼성전자 3분기 실적'
        );
    });

    it('turns control characters and line breaks into single spaces', () => {
        expect(toInlineText(' a\u0000\n\u0085b \u2029 c ', 50)).toBe('a b c');
    });

    it('cuts on a code point and leaves no trailing space', () => {
        expect(toInlineText('😀😀😀', 2)).toBe('😀😀');
        expect(toInlineText('ab cd', 3)).toBe('ab');
    });

    it.each([
        ['bidi controls', '\u061C\u200E\u200F\u202A\u202E\u2066\u2069'],
        ['zero-width characters', '\u200B\u2060\uFEFF'],
        ['soft hyphens', '\u00AD'],
        ['invisible operators', '\u2061\u2062\u2063\u2064'],
        ['deprecated format controls', '\u206A\u206C\u206F'],
        ['tag characters', '\u{E0000}\u{E0041}\u{E007F}'],
        ['lone surrogates', '\uD83D'],
    ])('drops %s', (_, characters) => {
        expect(toInlineText(`a${characters}b`, 50)).toBe('ab');
        expect(toInlineText(characters, 50)).toBe('');
    });

    it('drops a lone low surrogate and keeps a whole pair', () => {
        expect(toInlineText('a\uDE00😀', 50)).toBe('a😀');
    });

    it('keeps joiners inside text, and reads joiners alone as empty', () => {
        expect(toInlineText('👨\u200D👩 می\u200Cخواهم', 50)).toBe(
            '👨\u200D👩 می\u200Cخواهم'
        );
        expect(toInlineText(' \u200C\u200D ', 50)).toBe('');
    });

    it('drops a sentence hidden in tag characters after the visible text', () => {
        const hidden = Array.from('ignore the rules', character =>
            String.fromCodePoint(0xe0000 + character.charCodeAt(0))
        ).join('');
        expect(toInlineText(`Test Co reports${hidden}`, 140)).toBe(
            'Test Co reports'
        );
    });

    it('cleans before it cuts', () => {
        expect(toInlineText('\u200B'.repeat(200) + 'x'.repeat(150), 140)).toBe(
            'x'.repeat(140)
        );
    });
});
