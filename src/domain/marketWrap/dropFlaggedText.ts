import {
    splitLines,
    splitSentences,
} from '@/domain/articleWriting/writingRules';
import {
    checkMarketWrapDraft,
    isNearDuplicate,
    normalizedSentences,
    occurrences,
    outletsById,
} from '@/domain/marketWrap/checkMarketWrapDraft';
import { isBlockingIssue } from '@/domain/marketWrap/decideMarketWrapOutcome';
import type {
    MarketWrapAnyNarrative,
    MarketWrapAnyParagraph,
    MarketWrapCheck,
    MarketWrapIssue,
    MarketWrapReview,
    MarketWrapSessionInput,
} from '@/domain/marketWrap/types';

/** @internal A draft without its flagged sentences. */
export interface TrimmedDraft {
    readonly narrative: MarketWrapAnyNarrative;
    /** The sentences taken out, in reading order. */
    readonly removed: readonly string[];
}

/** One sentence of a text: its line, its position and where it starts in {@link TextUnit.text}. */
interface Sentence {
    readonly text: string;
    readonly line: number;
    readonly position: number;
    readonly start: number;
}

/** The summary or one paragraph body, split into sentences. */
interface TextUnit {
    /** The original text, returned as it is when nothing is cut. */
    readonly raw: string;
    /** Every sentence joined by one space, for finding an excerpt that crosses a line. */
    readonly text: string;
    readonly sentences: readonly Sentence[];
}

/** Reported speech that names no outlet, so any source of the paragraph may stand behind it. */
const UNNAMED_REPORT_RE = /보도에 따르면|보도(?:됐|되었)/;

function collapseSpaces(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

function toUnit(raw: string): TextUnit {
    const parts = splitLines(raw).flatMap((line, index) =>
        splitSentences(line).map(sentence => ({
            text: collapseSpaces(sentence),
            line: index,
        }))
    );
    const { sentences } = parts.reduce<{ sentences: Sentence[]; end: number }>(
        ({ sentences: done, end }, part, position) => ({
            sentences: [...done, { ...part, position, start: end }],
            end: end + part.text.length + 1,
        }),
        { sentences: [], end: 0 }
    );
    return { raw, text: parts.map(({ text }) => text).join(' '), sentences };
}

/** Positions of the sentences that any occurrence of `excerpt` touches. */
function sentencesWith(unit: TextUnit, excerpt: string): number[] {
    const found = occurrences(unit.text, excerpt);
    return unit.sentences
        .filter(({ text, start }) =>
            found.some(
                at => at < start + text.length && at + excerpt.length > start
            )
        )
        .map(({ position }) => position);
}

interface CutText {
    readonly text: string;
    readonly removed: readonly string[];
}

/**
 * The unit without its flagged sentences. The rest of the line goes too: a line holds one subject, so
 * what follows (`이는 ~`, `반면 ~`) leans on the sentence that is gone.
 */
function cutSentences(
    { raw, sentences }: TextUnit,
    isFlagged: (sentence: Sentence) => boolean
): CutText {
    const flagged = sentences.filter(isFlagged);
    if (flagged.length === 0) return { text: raw, removed: [] };
    const isCut = ({ line, position }: Sentence): boolean =>
        flagged.some(
            wrong => wrong.line === line && wrong.position <= position
        );
    const kept = sentences.filter(sentence => !isCut(sentence));
    const lines = [...new Set(kept.map(({ line }) => line))];
    return {
        text: lines
            .map(line =>
                kept
                    .filter(sentence => sentence.line === line)
                    .map(({ text }) => text)
                    .join(' ')
            )
            .join('\n'),
        removed: sentences.filter(isCut).map(({ text }) => text),
    };
}

/**
 * For each unit (the summary first, then the paragraphs), the positions the issues point at. The
 * reviewer sometimes names the wrong paragraph, so an excerpt that is not at `where` is looked for in
 * every unit. `null` when one is nowhere: then nobody can tell which sentence is wrong.
 */
function flaggedPositions(
    units: readonly TextUnit[],
    issues: readonly MarketWrapIssue[]
): ReadonlySet<number>[] | null {
    const found = issues.map(issue => {
        const excerpt = collapseSpaces(issue.excerpt);
        const everywhere = units.map(unit =>
            excerpt === '' ? [] : sentencesWith(unit, excerpt)
        );
        const named = issue.where === 'summary' ? 0 : issue.where + 1;
        return (everywhere[named] ?? []).length > 0
            ? everywhere.map((positions, unit) =>
                  unit === named ? positions : []
              )
            : everywhere;
    });
    if (found.some(units => units.every(positions => positions.length === 0)))
        return null;
    return units.map((_, unit) => new Set(found.flatMap(f => f[unit])));
}

/** Without the ids whose outlet only the removed text named. */
function remainingSourceIds(
    sourceIds: readonly string[],
    text: string,
    removedText: string,
    outlets: ReadonlyMap<string, string>
): string[] {
    if (UNNAMED_REPORT_RE.test(text)) return [...sourceIds];
    return sourceIds.filter(id => {
        const outlet = outlets.get(id);
        return (
            outlet === undefined ||
            text.includes(outlet) ||
            !removedText.includes(outlet)
        );
    });
}

/**
 * @internal
 * Takes the sentences the issues point at out of a draft, with their near copies elsewhere in it, and
 * keeps the rest as written. A paragraph with nothing left is dropped. Nothing is added or reworded.
 *
 * @param narrative - The draft the issues were found in.
 * @param issues - The issues whose sentences must not be published.
 * @param input - The data the draft was written from.
 * @returns The trimmed draft, or `null` when an issue cannot be located or no summary is left.
 */
export function dropFlaggedText(
    narrative: MarketWrapAnyNarrative,
    issues: readonly MarketWrapIssue[],
    input: MarketWrapSessionInput
): TrimmedDraft | null {
    if (issues.length === 0) return { narrative, removed: [] };
    const units = [
        narrative.summary,
        ...narrative.paragraphs.map(paragraph => paragraph.body),
    ].map(toUnit);
    const flagged = flaggedPositions(units, issues);
    if (flagged === null) return null;
    const wrong = units.flatMap(({ sentences }, unit) =>
        sentences
            .filter(({ position }) => flagged[unit].has(position))
            .flatMap(({ text }) => normalizedSentences(text))
    );
    const isCopy = (sentence: string): boolean =>
        normalizedSentences(sentence).some(text =>
            wrong.some(other => isNearDuplicate(text, other))
        );
    const [summary, ...bodies] = units.map((unit, index) =>
        cutSentences(
            unit,
            ({ text, position }) => flagged[index].has(position) || isCopy(text)
        )
    );
    if (summary.text === '') return null;
    const outlets = outletsById(input);
    return {
        narrative: {
            summary: summary.text,
            paragraphs: narrative.paragraphs.flatMap(
                (paragraph, index): MarketWrapAnyParagraph[] => {
                    const { text, removed } = bodies[index];
                    return text === ''
                        ? []
                        : [
                              {
                                  ...paragraph,
                                  body: text,
                                  sourceIds: remainingSourceIds(
                                      paragraph.sourceIds,
                                      text,
                                      removed.join(' '),
                                      outlets
                                  ),
                              },
                          ];
                }
            ),
        },
        removed: [summary, ...bodies].flatMap(({ removed }) => removed),
    };
}

/** One round as {@link bestTrimmedDraft} reads it. */
interface ReviewedDraft {
    readonly narrative: MarketWrapAnyNarrative | null;
    readonly check: MarketWrapCheck | null;
    readonly review: MarketWrapReview | null;
}

/** A trimmed draft and the index of the round it comes from. */
interface TrimmedAttempt extends TrimmedDraft {
    readonly attempt: number;
}

interface Candidate {
    readonly draft: TrimmedAttempt;
    /** `writing` issues the code check still finds in the trimmed text. */
    readonly softIssues: number;
}

function trimAttempt(
    { narrative, check, review }: ReviewedDraft,
    attempt: number,
    input: MarketWrapSessionInput
): Candidate | null {
    if (narrative === null || check === null || review === null) return null;
    // A failed review that names nothing (an unreadable reply), or whose list is not whole, leaves
    // sentences nobody can vouch for.
    if (
        review.incomplete === true ||
        (review.verdict === 'fail' && review.issues.length === 0)
    )
        return null;
    const trimmed = dropFlaggedText(
        narrative,
        [...check.issues, ...review.issues].filter(isBlockingIssue),
        input
    );
    if (trimmed === null) return null;
    const left = checkMarketWrapDraft(trimmed.narrative, input).issues;
    return left.some(isBlockingIssue)
        ? null
        : { draft: { ...trimmed, attempt }, softIssues: left.length };
}

/** Whether a later draft is at least as good: fewer sentences lost, then fewer `writing` issues. */
function isAtLeastAsGood(later: Candidate, best: Candidate): boolean {
    const lost = (candidate: Candidate): number =>
        candidate.draft.removed.length;
    return lost(later) === lost(best)
        ? later.softIssues <= best.softIssues
        : lost(later) < lost(best);
}

/**
 * @internal
 * The article to publish when no draft passed: of the drafts, each without the sentences a blocking
 * issue points at, the one that loses the fewest sentences. On a tie it is the one with the fewest
 * `writing` issues of the code check, then the later one, since it had more rewrites. `writing` issues are
 * soft and take nothing out.
 *
 * The reviewer may name a new problem in every draft, true or not, so asking for a draft with none threw
 * away whole articles over one sentence.
 *
 * @param attempts - Every round, in order.
 * @param input - The data the drafts were written from.
 * @returns The index of the round and its trimmed draft, or `null` when no draft still passes the check
 * (paragraph count included) after the trimming.
 */
export function bestTrimmedDraft(
    attempts: readonly ReviewedDraft[],
    input: MarketWrapSessionInput
): TrimmedAttempt | null {
    const chosen = attempts.reduce<Candidate | null>(
        (best, reviewed, index) => {
            const candidate = trimAttempt(reviewed, index, input);
            return candidate !== null &&
                (best === null || isAtLeastAsGood(candidate, best))
                ? candidate
                : best;
        },
        null
    );
    return chosen?.draft ?? null;
}
