import {
    asArray,
    asObject,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { normalizeArticleText } from '@/domain/articleWriting/writingRules';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import type { MarketIssueBrief } from '@/domain/marketIssue/briefTypes';

/**
 * @internal
 * Normalizes a raw model reply into a {@link MarketIssueBrief}.
 *
 * Trims the title (one line) and cleans the summary (`normalizeArticleText`: a
 * single newline is kept) and de-duplicates `sourceIds`. Source ids are NOT
 * filtered against the input here: an id the input does not have means the model
 * invented an attribution, which `checkMarketIssueBrief` reports.
 *
 * `koreaImplication` is optional: a missing, null or blank value leaves the key
 * out of the brief.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @returns The brief, or `null` when the reply is not parseable or has an empty
 * title or summary. Never throws.
 */
export function normalizeMarketIssueBrief(
    raw: unknown
): MarketIssueBrief | null {
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return null;
        const title = asString(o.title).replace(/\s+/g, ' ').trim();
        const summary = normalizeArticleText(asString(o.summary));
        if (title === '' || summary === '') return null;
        const ids = asArray(o.sourceIds)
            .map(id => asString(id).trim())
            .filter(id => id !== '');
        const koreaImplication = normalizeArticleText(
            asString(o.koreaImplication)
        );
        return {
            title,
            summary,
            sourceIds: [...new Set(ids)],
            ...(koreaImplication === '' ? {} : { koreaImplication }),
        };
    } catch {
        return null;
    }
}
