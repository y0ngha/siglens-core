import {
    asArray,
    asNumber,
    asObject,
    asString,
} from '@/domain/analysis/normalizePrimitives';
import { parseLlmPayload } from '@/domain/analysis/promptFormat';
import {
    MACRO_EXPLAINER_COMPUTED_SOURCE_ID,
    MACRO_EXPLAINER_MAX_REASON_LENGTH,
} from '@/domain/macroExplainer/constants';
import type {
    MacroExplainerDraft,
    MacroExplainerSentence,
    MacroExplainerSentenceVerdict,
    MacroExplainerVerification,
} from '@/domain/macroExplainer/types';

const UNREADABLE_REASON = 'The verifier reply could not be read.';
const NOT_JUDGED_REASON = 'The verifier gave no verdict for this sentence.';
const NO_SOURCE_REASON =
    'The verifier named no known source that states this sentence.';

interface RawVerdict {
    readonly supported: boolean;
    readonly sourceIds: readonly string[];
    readonly reason: string;
}

function unsupported(
    sentence: MacroExplainerSentence,
    reason: string
): MacroExplainerSentenceVerdict {
    return { ...sentence, verdict: 'unsupported', supportedBy: [], reason };
}

function parseEntries(raw: unknown): Map<number, RawVerdict[]> | null {
    const o = asObject(parseLlmPayload(raw));
    if (o === null || !Array.isArray(o.sentences)) return null;
    const byIndex = new Map<number, RawVerdict[]>();
    for (const entry of asArray(o.sentences)) {
        const e = asObject(entry);
        const index = e === null ? undefined : asNumber(e.index);
        if (e === null || index === undefined) continue;
        const list = byIndex.get(index) ?? [];
        list.push({
            supported: e.verdict === 'supported',
            sourceIds: asArray(e.sourceIds)
                .map(id => asString(id).trim())
                .filter(id => id !== ''),
            reason: asString(e.reason)
                .trim()
                .slice(0, MACRO_EXPLAINER_MAX_REASON_LENGTH),
        });
        byIndex.set(index, list);
    }
    return byIndex;
}

function judge(
    sentence: MacroExplainerSentence,
    entries: readonly RawVerdict[] | undefined,
    knownIds: ReadonlySet<string>
): MacroExplainerSentenceVerdict {
    if (entries === undefined || entries.length === 0)
        return unsupported(sentence, NOT_JUDGED_REASON);
    const against = entries.find(entry => !entry.supported);
    if (against !== undefined)
        return unsupported(
            sentence,
            against.reason === ''
                ? 'Not supported by the documents.'
                : against.reason
        );
    const supportedBy = [
        ...new Set(
            entries.flatMap(entry =>
                entry.sourceIds.filter(id => knownIds.has(id))
            )
        ),
    ];
    return supportedBy.length === 0
        ? unsupported(sentence, NO_SOURCE_REASON)
        : {
              ...sentence,
              verdict: 'supported',
              supportedBy,
              reason: '',
          };
}

/**
 * @internal
 * Normalizes a raw verifier reply into per-sentence verdicts, failing closed: a
 * sentence is `supported` only when the reply says so, names at least one id
 * that exists in the input (a document id, or `computed` when the input has
 * computed values), and no other entry for the same index says `unsupported`. A
 * sentence the reply skips is `unsupported`. A reply that cannot be read makes
 * every sentence `unsupported` and `readable` false. Unknown ids are dropped.
 *
 * @param raw - Raw reply string, or an already parsed value.
 * @param sentences - The numbered sentences the verifier was shown.
 * @param sourceIds - Ids of the input documents.
 * @param hasComputed - Whether the input had computed values (`computed` is a valid id).
 * @returns The verification. Never throws.
 */
export function normalizeMacroExplainerVerification(
    raw: unknown,
    sentences: readonly MacroExplainerSentence[],
    sourceIds: readonly string[],
    hasComputed: boolean
): MacroExplainerVerification {
    const unreadable: MacroExplainerVerification = {
        readable: false,
        verdicts: sentences.map(sentence =>
            unsupported(sentence, UNREADABLE_REASON)
        ),
    };
    try {
        const byIndex = parseEntries(raw);
        if (byIndex === null) return unreadable;
        const knownIds = new Set([
            ...sourceIds,
            ...(hasComputed ? [MACRO_EXPLAINER_COMPUTED_SOURCE_ID] : []),
        ]);
        return {
            readable: true,
            verdicts: sentences.map(sentence =>
                judge(sentence, byIndex.get(sentence.index), knownIds)
            ),
        };
    } catch {
        return unreadable;
    }
}

const NOT_CITED_REASON =
    'The verifier named no source that the section of this sentence cites.';

/**
 * @internal
 * Makes a `supported` verdict hold only when one of its `supportedBy` ids is
 * also an id the sentence's section cites (or `computed`). A verifier that
 * names a document the section never cited cannot vouch for it, because the
 * article would list a source for a claim that source was not cited for. A
 * title or summary sentence may rest on any source the article cites. Verdicts
 * that are already `unsupported` pass through.
 *
 * @param verification - The normalized verification.
 * @param draft - The draft the sentences came from (with `sourcesUsed` filled).
 * @returns The verification with offending verdicts turned `unsupported`.
 */
export function requireCitedSources(
    verification: MacroExplainerVerification,
    draft: MacroExplainerDraft
): MacroExplainerVerification {
    const articleIds = new Set([
        MACRO_EXPLAINER_COMPUTED_SOURCE_ID,
        ...draft.sourcesUsed,
        ...draft.sections.flatMap(section => section.sourceIds),
    ]);
    return {
        ...verification,
        verdicts: verification.verdicts.map(verdict => {
            if (verdict.verdict !== 'supported') return verdict;
            const section =
                verdict.sectionIndex === null
                    ? undefined
                    : draft.sections[verdict.sectionIndex];
            const allowed =
                section === undefined
                    ? articleIds
                    : new Set([
                          MACRO_EXPLAINER_COMPUTED_SOURCE_ID,
                          ...section.sourceIds,
                      ]);
            return verdict.supportedBy.some(id => allowed.has(id))
                ? verdict
                : unsupported(verdict, NOT_CITED_REASON);
        }),
    };
}
