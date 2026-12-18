import {
    asArray,
    asObject,
    asOptionalEnum,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { normalizeArticleText } from '@/domain/articleWriting/writingRules';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import {
    MARKET_PREOPEN_MAX_PARAGRAPHS,
    MARKET_PREOPEN_TOPICS,
    MARKET_WRAP_MAX_PARAGRAPHS,
    MARKET_WRAP_TOPICS,
} from '@/domain/marketWrap/constants';
import type {
    MarketWrapAnyNarrative,
    MarketWrapAnyParagraph,
    MarketWrapPreopenTopic,
    MarketWrapSession,
    MarketWrapTopic,
} from '@/domain/marketWrap/types';

/** A middle dot or an em dash between two words: becomes a comma. */
const JOINING_MARK_RE = /(\S)[^\S\n]*[·ㆍ—―][^\S\n]*(?=\S)/g;

/** A middle dot or an em dash left over (start or end of a line). */
const STRAY_MARK_RE = /[^\S\n]*[·ㆍ—―][^\S\n]*/g;

/** A pair of single curly quotes (a closing one alone is an apostrophe). */
const SINGLE_QUOTE_PAIR_RE = /‘([^’\n]*)’/g;

/**
 * Quotation marks the draft check rejects (`checkMarketWrapDraft`); the closing
 * single quote is left out there too, because it is also an apostrophe.
 */
const QUOTE_MARK_RE = /[“”"「」『』‘]/g;

/**
 * @internal
 * Replaces the punctuation the market articles never print, so a stray mark no
 * longer sends the whole article back: a middle dot or an em dash between two words
 * becomes a comma ("선물·옵션" is "선물, 옵션"), one at either end of a line is
 * dropped, and quotation marks are dropped with the words they held kept. The writer
 * is still told not to use them; this only stops a copied name or a habit from
 * costing an attempt. An exclamation mark is left as it is: it is tone, and the
 * check and the review still report it.
 *
 * @param text - A summary or paragraph body.
 * @returns The text without those marks.
 */
export function replaceBannedPunctuation(text: string): string {
    return text
        .replace(JOINING_MARK_RE, '$1, ')
        .replace(STRAY_MARK_RE, '')
        .replace(SINGLE_QUOTE_PAIR_RE, '$1')
        .replace(QUOTE_MARK_RE, '');
}

/** Cleans one text of the reply: banned punctuation first, then spacing. */
function normalizeText(raw: unknown): string {
    return normalizeArticleText(replaceBannedPunctuation(asString(raw)));
}

function normalizeSourceIds(raw: unknown): string[] {
    const ids = asArray(raw)
        .map(id => asString(id).trim())
        .filter(id => id !== '');
    return [...new Set(ids)];
}

interface SessionRules {
    readonly topics: readonly (MarketWrapTopic | MarketWrapPreopenTopic)[];
    readonly maxParagraphs: number;
}

const RULES_BY_SESSION: Record<MarketWrapSession, SessionRules> = {
    close: {
        topics: MARKET_WRAP_TOPICS,
        maxParagraphs: MARKET_WRAP_MAX_PARAGRAPHS,
    },
    preopen: {
        topics: MARKET_PREOPEN_TOPICS,
        maxParagraphs: MARKET_PREOPEN_MAX_PARAGRAPHS,
    },
};

function normalizeParagraph(
    raw: unknown,
    topics: SessionRules['topics']
): MarketWrapAnyParagraph | null {
    const o = asObject(raw);
    if (o === null) return null;
    const topic = asOptionalEnum(o.topic, topics);
    const body = normalizeText(o.body);
    if (topic === undefined || body === '') return null;
    return { topic, body, sourceIds: normalizeSourceIds(o.sourceIds) };
}

/**
 * @internal
 * Normalizes a raw model reply into a {@link MarketWrapNarrative}.
 *
 * Trims every string and cleans the text: punctuation the articles never print is
 * replaced ({@link replaceBannedPunctuation}), then `normalizeArticleText` keeps a
 * single newline, trims spaces around it and turns three or more newlines into a
 * blank line. It drops paragraphs with a topic the session does not allow (or an
 * empty body), keeps at most {@link MARKET_WRAP_MAX_PARAGRAPHS} paragraphs (
 * {@link MARKET_PREOPEN_MAX_PARAGRAPHS} for `'preopen'`), and de-duplicates
 * `sourceIds`. Source ids are NOT filtered against the input here: an id the input
 * does not have means the model invented an attribution, which
 * `checkMarketWrapDraft` reports instead of silently repairing.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @param session - Which article the reply is for; decides the allowed topics and
 * the paragraph cap. Defaults to `'close'`.
 * @returns The narrative, or `null` when the reply is not parseable, has an empty
 * summary or has no usable paragraph. Never throws.
 */
export function normalizeMarketWrap(
    raw: unknown,
    session: MarketWrapSession = 'close'
): MarketWrapAnyNarrative | null {
    const { topics, maxParagraphs } = RULES_BY_SESSION[session];
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return null;
        const summary = normalizeText(o.summary);
        const paragraphs = asArray(o.paragraphs)
            .map(paragraph => normalizeParagraph(paragraph, topics))
            .filter((p): p is MarketWrapAnyParagraph => p !== null)
            .slice(0, maxParagraphs);
        if (summary === '' || paragraphs.length === 0) return null;
        return { summary, paragraphs };
    } catch {
        return null;
    }
}
