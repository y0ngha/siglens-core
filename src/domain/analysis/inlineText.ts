/**
 * Characters a reader cannot see: soft hyphens, bidi and other format controls, zero-width
 * characters, tag characters (they can spell a whole hidden sentence) and lone surrogates.
 * U+200C and U+200D stay, because Persian and Indic spelling and emoji sequences need them.
 */
const INVISIBLE =
    /[\p{Cs}\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\u{E0000}-\u{E007F}]/gu;

/** Everything that could open a new prompt line: control characters and Unicode line breaks. */
const LINE_BREAKING = /[\p{Cc}\u2028\u2029]+/gu;

/** Something other than spaces and joiners. */
const VISIBLE = /[^\s\u200C\u200D]/u;

/**
 * @internal
 *
 * Free text from the consumer as one safe line of a prompt: characters a reader cannot see are
 * dropped, control characters and line breaks become spaces, runs of spaces fold into one, and
 * the result is cut to `maxCodePoints` at a code-point boundary, so a surrogate pair is never
 * split.
 *
 * @param text - Text in any language.
 * @param maxCodePoints - Most code points kept.
 * @returns The line, `''` when nothing visible is left.
 */
export function toInlineText(text: string, maxCodePoints: number): string {
    const line = text
        .replace(INVISIBLE, '')
        .replace(LINE_BREAKING, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!VISIBLE.test(line)) return '';
    return Array.from(line).slice(0, maxCodePoints).join('').trimEnd();
}
