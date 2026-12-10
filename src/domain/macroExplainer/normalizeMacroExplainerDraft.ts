import {
    asArray,
    asObject,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import { normalizeArticleText } from '@/domain/articleWriting/writingRules';
import type {
    MacroExplainerDraft,
    MacroExplainerSection,
} from '@/domain/macroExplainer/types';

function uniqueIds(raw: unknown): string[] {
    const ids = asArray(raw)
        .map(id => asString(id).trim())
        .filter(id => id !== '');
    return [...new Set(ids)];
}

function normalizeSection(raw: unknown): MacroExplainerSection | null {
    const o = asObject(raw);
    if (o === null) return null;
    const heading = asString(o.heading).replace(/\s+/g, ' ').trim();
    const body = normalizeArticleText(asString(o.body));
    if (heading === '' || body === '') return null;
    return { heading, body, sourceIds: uniqueIds(o.sourceIds) };
}

/**
 * @internal
 * Normalizes a raw model reply into a {@link MacroExplainerDraft}.
 *
 * Trims the title and the headings (one line), cleans the summary and the bodies
 * (`normalizeArticleText`: a single newline is kept), drops a section with an
 * empty heading or body, and de-duplicates source ids. Source ids are NOT
 * filtered against the input here: an id the input does not have means the model
 * invented a source, which `checkMacroExplainerDraft` reports.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @returns The draft, or `null` when the reply is not parseable or has an empty
 * title, an empty summary or no usable section. Never throws.
 */
export function normalizeMacroExplainerDraft(
    raw: unknown
): MacroExplainerDraft | null {
    try {
        const o = asObject(parseLlmPayload(raw));
        if (o === null) return null;
        const titleKo = asString(o.titleKo).replace(/\s+/g, ' ').trim();
        const summaryKo = normalizeArticleText(asString(o.summaryKo));
        const sections = asArray(o.sections)
            .map(normalizeSection)
            .filter((s): s is MacroExplainerSection => s !== null);
        if (titleKo === '' || summaryKo === '' || sections.length === 0)
            return null;
        return {
            titleKo,
            summaryKo,
            sections,
            sourcesUsed: uniqueIds(o.sourcesUsed),
        };
    } catch {
        return null;
    }
}
