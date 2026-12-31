import { splitSentences } from '@/domain/articleWriting/writingRules';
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

/**
 * Sentence ends that {@link splitSentences} leaves inside one unit because no space follows them:
 * full-width terminators (Japanese, Chinese) and a Korean `다.` glued to the next sentence.
 */
const UNSPACED_SENTENCE_BREAK_RE = /(?<=[。！？])|(?<=다\.)(?=[가-힣])/;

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

/** Quotation marks with a distinct opening and closing form, for {@link leadingSentences}. */
const LEAD_QUOTE_PAIRS = [
    ['「', '」'],
    ['『', '』'],
    ['«', '»'],
    ['‘', '’'],
] as const;

/** A `’` between Latin letters is an apostrophe (`don’t`), not a closing quotation mark. */
const APOSTROPHE_RE = /(?<=[A-Za-z])’(?=[A-Za-z])/g;

/** A period that belongs to a month or another common abbreviation, at the end of the text. */
const ABBREVIATION_PERIOD_RE =
    /\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Inc|Corp|Co|Ltd|vs|No|St|Jr|Sr|Mr|Ms|Mrs|Dr|Gov|Sen|Rep|Gen|Prof|Dept|Est|est|approx|etc|al|a\.m|p\.m|e\.g|i\.e)\.$/;

/**
 * Before and after a period that does not end the sentence: a Latin letter or a digit, then white
 * space and a digit or a lowercase letter (`Sept. 30`, `2026. 12.`). After any other character the
 * period is an end: `올랐다. 3분기` is two sentences.
 */
const LATIN_OR_DIGIT_PERIOD_RE = /[A-Za-z\d]\.$/;
const CONTINUES_AFTER_PERIOD_RE = /^\s+[\da-z]/;

/** How far {@link cutMidSentence} steps back to find white space. */
const WORD_BOUNDARY_REACH_CHARS = 40;

/** {@link isInsideQuote} plus {@link LEAD_QUOTE_PAIRS}. Separate, so the news card prompt keeps its bytes. */
function isInsideAnyQuote(text: string, at: number): boolean {
    const before = text.slice(0, at).replace(APOSTROPHE_RE, "'");
    return (
        isInsideQuote(text, at) ||
        LEAD_QUOTE_PAIRS.some(
            ([open, close]) =>
                before.lastIndexOf(open) > before.lastIndexOf(close)
        )
    );
}

/** Whether a lead may end at `at`, the end of a unit that {@link splitSentences} found. */
function isLeadEnd(text: string, at: number): boolean {
    const before = text.slice(0, at);
    const isFalsePeriod =
        ABBREVIATION_PERIOD_RE.test(before) ||
        (LATIN_OR_DIGIT_PERIOD_RE.test(before) &&
            CONTINUES_AFTER_PERIOD_RE.test(text.slice(at)));
    return !isFalsePeriod && !isInsideAnyQuote(text, at);
}

/**
 * `text` cut to `maxChars`, ending in `…`: after a whole word when white space is near the cut,
 * else between two characters.
 */
function cutMidSentence(text: string, maxChars: number): string {
    const end = maxChars - 1;
    // One character more than fits: white space right at the cut means the last word is whole.
    const lastSpace = text.slice(0, end + 1).search(/\s\S*$/);
    const cutAt =
        lastSpace !== -1 && end - lastSpace <= WORD_BOUNDARY_REACH_CHARS
            ? lastSpace
            : end;
    const kept = text
        .slice(0, cutAt)
        .trimEnd()
        // Never leave half of a surrogate pair at the cut.
        .replace(/[\uD800-\uDBFF]$/, '');
    return `${kept}…`;
}

/**
 * @internal The first part of an article text, trimmed, at most `maxChars` characters long.
 *
 * A text that fits comes back whole. A longer one ends at its last sentence end or line end that
 * fits. An end inside a quotation does not count, because the sentence around the quote may go on
 * to deny it, and neither does the period of an abbreviation or one between a Latin letter or digit
 * and a following digit or lowercase letter. When no such end fits, or the last one leaves less than half of `maxChars` (a
 * dateline or heading before a long first sentence), the text is cut inside a sentence and ends in
 * `…`, so the cut stays visible.
 *
 * @param source - Article text in any output language.
 * @param maxChars - Longest result allowed, the `…` included.
 */
export function leadingSentences(source: string, maxChars: number): string {
    const text = source.trim();
    if (text.length <= maxChars) return text;
    const units = splitSentences(text).flatMap(unit =>
        unit.split(UNSPACED_SENTENCE_BREAK_RE)
    );
    let at = 0;
    let lastEnd = 0;
    for (const unit of units) {
        at = text.indexOf(unit, at) + unit.length;
        if (at > maxChars) break;
        if (isLeadEnd(text, at)) lastEnd = at;
    }
    return lastEnd >= maxChars / 2
        ? text.slice(0, lastEnd)
        : cutMidSentence(text, maxChars);
}
