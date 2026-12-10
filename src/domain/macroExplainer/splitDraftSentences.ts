import { splitSentences } from '@/domain/articleWriting/writingRules';
import type {
    MacroExplainerDraft,
    MacroExplainerSentence,
} from '@/domain/macroExplainer/types';

/**
 * @internal
 * Numbers every sentence of a draft for the verifier: the title (one unit), the
 * summary's sentences, then for each section its heading (one unit, because a
 * heading states a claim too and must be supported like a sentence) and its
 * body's sentences. The numbering is what the verifier's reply refers back to.
 *
 * @param draft - The normalized draft.
 * @returns The sentences in reading order, indexed from 0.
 */
export function splitDraftSentences(
    draft: MacroExplainerDraft
): MacroExplainerSentence[] {
    const units: Omit<MacroExplainerSentence, 'index'>[] = [
        {
            where: 'title',
            sectionIndex: null,
            text: draft.titleKo,
        },
        ...splitSentences(draft.summaryKo).map(text => ({
            where: 'summary' as const,
            sectionIndex: null,
            text,
        })),
        ...draft.sections.flatMap((section, sectionIndex) => [
            {
                where: 'heading' as const,
                sectionIndex,
                text: section.heading,
            },
            ...splitSentences(section.body).map(text => ({
                where: 'section' as const,
                sectionIndex,
                text,
            })),
        ]),
    ];
    return units.map((unit, index) => ({ index, ...unit }));
}
