import {
    asArray,
    asObject,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import type { MarketIssueBrief } from '@/domain/marketIssue/briefTypes';

/**
 * @internal
 * Normalizes a raw model reply into a {@link MarketIssueBrief}.
 *
 * Trims the title and summary and de-duplicates `sourceIds`. Source ids are NOT
 * filtered against the input here: an id the input does not have means the model
 * invented an attribution, which `checkMarketIssueBrief` reports.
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
        const title = asString(o.title).trim();
        const summary = asString(o.summary).trim();
        if (title === '' || summary === '') return null;
        const ids = asArray(o.sourceIds)
            .map(id => asString(id).trim())
            .filter(id => id !== '');
        return { title, summary, sourceIds: [...new Set(ids)] };
    } catch {
        return null;
    }
}
