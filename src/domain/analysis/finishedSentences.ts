import type { NewsItem } from '@/domain/types';

/**
 * Where a feed cut the text: `...`, or a `…` at the very end. Mid-text `…` is the author's own
 * punctuation. In `있다....` the first dot is the sentence's period, so the mark is the last three.
 */
const CUT_MARK_RE = /\.{3}(?!\.)|…\s*$/;
/**
 * End of a finished Korean sentence: a terminator right after Hangul or `%`, then white space or the
 * end (some outlets leave no space after `다.`). A date, a list number or `Inc.` is not one.
 */
const SENTENCE_END_RE = /(?<=[가-힣%])[.!?](?=\s|$)|(?<=다)\.(?=[가-힣])/g;

/** @internal Stands where text was removed between two kept parts, so their words are not read as one sentence. */
export const REMOVED_TEXT_MARK = '[…]';

/** The next quotation mark closes one: `”`, or a straight quote with no space before it. */
const NEXT_QUOTE_CLOSES_RE = /^[^"“”]*(?:”|(?<=\S)")/;

/**
 * Whether position `at` of `segment` is inside a quotation. The text after it is checked too: a
 * slice may start inside a quotation whose opening mark the feed removed.
 */
function isInsideQuote(segment: string, at: number): boolean {
    const before = segment.slice(0, at);
    return (
        before.split('"').length % 2 === 0 ||
        before.lastIndexOf('“') > before.lastIndexOf('”') ||
        NEXT_QUOTE_CLOSES_RE.test(segment.slice(at))
    );
}

/**
 * `segment` up to its last finished sentence; `''` when none finishes. A sentence that ends inside a
 * quotation does not count: the one around it may go on to deny the quote.
 */
function finishedPart(segment: string): string {
    const lastEnd = [...segment.matchAll(SENTENCE_END_RE)].findLast(
        end => !isInsideQuote(segment, end.index)
    );
    return lastEnd === undefined
        ? ''
        : segment.slice(0, lastEnd.index + lastEnd[0].length).trim();
}

/** @internal Whether the item is a Korean article whose body the feed cut off, so {@link finishedSentences} applies. */
export function isCutKoreanArticle(
    item: NewsItem
): item is NewsItem & { bodyEn: string } {
    return (
        item.bodyTruncated === true &&
        item.sourceLanguage === 'ko' &&
        item.bodyEn !== null
    );
}

/**
 * @internal The finished sentences of a cut-off Korean article body, with {@link REMOVED_TEXT_MARK}
 * between slices, or `null` when no sentence finishes.
 *
 * A search feed returns ~120 characters glued from one or more slices, each cut at a fixed length
 * and marked with `...`. Only a slice's unfinished end is dropped; it may still start mid-sentence.
 *
 * @param body - Korean body known to be truncated (`NewsItem.bodyTruncated`).
 */
export function finishedSentences(body: string): string | null {
    const parts = body
        .split(CUT_MARK_RE)
        .map(finishedPart)
        .filter(part => part !== '');
    return parts.length > 0 ? parts.join(`\n${REMOVED_TEXT_MARK}\n`) : null;
}
