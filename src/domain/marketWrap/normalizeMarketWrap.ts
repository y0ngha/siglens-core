import {
    asArray,
    asObject,
    asOptionalEnum,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { normalizeArticleText } from '@/domain/articleWriting/writingRules';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import {
    MARKET_WRAP_MAX_PARAGRAPHS,
    MARKET_WRAP_TOPICS,
} from '@/domain/marketWrap/constants';
import type {
    MarketWrapNarrative,
    MarketWrapParagraph,
} from '@/domain/marketWrap/types';

function normalizeSourceIds(raw: unknown): string[] {
    const ids = asArray(raw)
        .map(id => asString(id).trim())
        .filter(id => id !== '');
    return [...new Set(ids)];
}

function normalizeParagraph(raw: unknown): MarketWrapParagraph | null {
    const o = asObject(raw);
    if (o === null) return null;
    const topic = asOptionalEnum(o.topic, MARKET_WRAP_TOPICS);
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
 * line), drops paragraphs with an unknown topic or an empty body,
 * keeps at most {@link MARKET_WRAP_MAX_PARAGRAPHS} paragraphs, and de-duplicates
 * `sourceIds`. Source ids are NOT filtered against the input here: an id the input
 * does not have means the model invented an attribution, which
 * `checkMarketWrapDraft` reports instead of silently repairing.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @returns The narrative, or `null` when the reply is not parseable, has an empty
 * summary or has no usable paragraph. Never throws.
 */
export function normalizeMarketWrap(raw: unknown): MarketWrapNarrative | null {
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return null;
        const summary = normalizeArticleText(asString(o.summary));
        const paragraphs = asArray(o.paragraphs)
            .map(normalizeParagraph)
            .filter((p): p is MarketWrapParagraph => p !== null)
            .slice(0, MARKET_WRAP_MAX_PARAGRAPHS);
        if (summary === '' || paragraphs.length === 0) return null;
        return { summary, paragraphs };
    } catch {
        return null;
    }
}
