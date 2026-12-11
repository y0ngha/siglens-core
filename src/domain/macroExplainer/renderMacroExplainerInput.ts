import { MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH } from '@/domain/macroExplainer/constants';
import type {
    MacroExplainerInput,
    MacroExplainerSource,
} from '@/domain/macroExplainer/types';

/** A sentence end (not the dot of `2.50`: it must be followed by whitespace) or a line break. */
const BOUNDARY_RE = /(?:[.!?。]["')\]]?(?=\s)|\n)/g;

/**
 * Cuts a document at the last sentence or line boundary within the limit, so a
 * number or a sentence is never cut in half. A text with no boundary in range is
 * cut at the last whitespace, and as a last resort at the limit itself.
 *
 * @internal
 */
export function cutSourceText(text: string): string {
    const limit = MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH;
    if (text.length <= limit) return text;
    const head = text.slice(0, limit);
    let end = -1;
    for (const match of head.matchAll(BOUNDARY_RE)) {
        end = match.index + match[0].length;
    }
    if (end <= 0) end = head.search(/\s\S*$/);
    return end > 0 ? head.slice(0, end) : head;
}

/**
 * Ids of the documents whose text is cut when rendered. A sentence that rests
 * only on the cut part is judged unsupported, so the caller may want to split
 * or shorten such a document.
 *
 * @internal
 */
export function truncatedSourceIds(input: MacroExplainerInput): string[] {
    return input.sources
        .filter(
            source =>
                source.text.length > MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH
        )
        .map(source => source.id);
}

/**
 * The documents exactly as the writer and the verifier see them: every text
 * longer than the length limit is cut by {@link cutSourceText}, the rest is
 * unchanged. A caller that audits the article (the `audit` hook, another model's
 * read) should pass these, not the full texts, so the audit judges the sentences
 * against what the writer actually read. `truncatedSourceIds` of the run lists
 * the cut ids.
 *
 * @param sources - The `sources` of a `MacroExplainerInput`.
 * @returns New source objects in the same order, with `text` cut where needed.
 */
export function truncateExplainerSources(
    sources: readonly MacroExplainerSource[]
): MacroExplainerSource[] {
    return sources.map(source => ({
        ...source,
        text: cutSourceText(source.text),
    }));
}

function renderSource(source: MacroExplainerSource): string {
    const date = source.publishedAt ? `, ${source.publishedAt}` : '';
    return `[${source.id}] ${source.publisher}${date}: ${source.title}\n${source.text}`;
}

/**
 * Renders the official documents and the caller-computed values for the writer
 * and the verifier. Both prompts print the same text, so the verifier sees
 * exactly what the writer saw (the document text is cut at
 * `MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH` characters, at a sentence or line boundary, in both).
 *
 * @internal
 * @param input - The explainer input.
 * @returns Plain text with `(none)` for an empty computed section.
 */
export function renderMacroExplainerEvidence(
    input: MacroExplainerInput
): string {
    const computed = input.computed ?? [];
    return [
        '## Official documents',
        ...truncateExplainerSources(input.sources).map(renderSource),
        '',
        '## Computed values (made by code, id: computed)',
        ...(computed.length === 0
            ? ['(none)']
            : computed.map(item => `- ${item.label}: ${item.value}`)),
    ].join('\n');
}

/**
 * The text a number in the article is grounded against: the cut documents (with
 * their titles and dates) and the computed values, as the writer was shown them.
 * The related issue is not included, because it is not an official source.
 *
 * @internal
 * @param input - The explainer input.
 * @returns One string to pass to the number check as ground truth.
 */
export function macroExplainerGroundTruth(input: MacroExplainerInput): string {
    return JSON.stringify({
        topic: input.topic.titleKo,
        sources: truncateExplainerSources(input.sources).map(source => ({
            title: source.title,
            publishedAt: source.publishedAt ?? null,
            text: source.text,
        })),
        computed: input.computed ?? [],
    });
}
