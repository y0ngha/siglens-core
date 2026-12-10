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
    const body = normalizeArticleText(asString(o.body));
    if (topic === undefined || body === '') return null;
    return { topic, body, sourceIds: normalizeSourceIds(o.sourceIds) };
}

/**
 * @internal
 * Normalizes a raw model reply into a {@link MarketWrapNarrative}.
 *
 * Trims every string and cleans the text (`normalizeArticleText`: a single newline
 * is kept, spaces around it are trimmed, three or more newlines become a blank
 * line), drops paragraphs with a topic the session does not allow (or an empty
 * body), keeps at most {@link MARKET_WRAP_MAX_PARAGRAPHS} paragraphs (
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
        const summary = normalizeArticleText(asString(o.summary));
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
