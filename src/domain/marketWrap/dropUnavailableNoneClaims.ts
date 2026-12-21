import { splitSentences } from '@/domain/articleWriting/writingRules';
import type {
    MarketWrapAnyNarrative,
    MarketWrapAnyParagraph,
} from '@/domain/marketWrap/types';

/**
 * The words that name a schedule source in a sentence, by the source name the
 * consumer puts in `missing`. Only sources whose empty section a writer turns into
 * "nothing is scheduled" are listed; a missing table such as `treasury` is left out
 * of the article by the writer and needs no sentence removed.
 */
const SOURCE_TERMS: Readonly<Partial<Record<string, RegExp>>> = {
    earnings: /실적/,
    ex_dividend: /배당/,
};

/** A word of a schedule: the sentence talks about what is planned or released. */
const SCHEDULE_WORD_RE = /일정|예정|발표|공시|배당락/;

/**
 * A sentence that ends in a present "there is none" form. Only the sentence end
 * counts, so a sentence that also states another fact ("배당락 일정이 없는 대신
 * 코스피는 올랐어요") stays. The past form (`없었어요`) is a fact of the session and
 * stays too, and so does `없이` ("큰 변동 없이").
 */
const NONE_CLAIM_RE = /없(?:어요|습니다)[.?]?$/;

function isNoneClaim(sentence: string, terms: readonly RegExp[]): boolean {
    return (
        NONE_CLAIM_RE.test(sentence) &&
        SCHEDULE_WORD_RE.test(sentence) &&
        terms.some(term => term.test(sentence))
    );
}

/**
 * One line without its none-claim sentences: the line itself when none is found,
 * `null` when every sentence of it is one.
 */
function dropFromLine(line: string, terms: readonly RegExp[]): string | null {
    const sentences = splitSentences(line);
    const kept = sentences.filter(sentence => !isNoneClaim(sentence, terms));
    if (kept.length === sentences.length) return line;
    return kept.length === 0 ? null : kept.join(' ');
}

/**
 * Drops the none-claim sentences of one text. A line is rewritten only when a
 * sentence leaves it, and a line left empty goes with its newline, so the other
 * line breaks (and a blank line between blocks) stay as they were.
 */
function dropFromText(text: string, terms: readonly RegExp[]): string {
    const lines = text.split('\n');
    const kept = lines.flatMap(line => {
        if (line.trim() === '') return [line];
        const rest = dropFromLine(line, terms);
        return rest === null ? [] : [rest];
    });
    const unchanged =
        kept.length === lines.length &&
        kept.every((line, index) => line === lines[index]);
    if (unchanged) return text;
    return kept
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * @internal
 * Removes from a draft every sentence that says a schedule source the input lists
 * under `missing` has nothing scheduled ("실적 발표 일정이 없어요", "배당락 일정이
 * 없어요"). The data says such a source could not be loaded, not that it is empty,
 * so the sentence is unsupported. The writer and the reviewer are both told this,
 * yet the Flash writer kept writing it (Korean pre-open and close articles of
 * 2026-12-21, five of the seventeen blocking issues in their four attempts), and
 * each one cost an attempt. Leaving the topic out is what the prompts ask for, so
 * code does it instead.
 *
 * A sentence is removed only when it ends in a present none form (`없어요`,
 * `없습니다`), has a schedule word (`일정`, `예정`, `발표`, `공시`,
 * `배당락`) and the word of a missing source (`실적` for `earnings`, `배당` for
 * `ex_dividend`). A paragraph left empty is dropped. When the summary would be
 * left empty, or no paragraph would remain, the draft is returned unchanged so the
 * check and the review still see the sentence.
 *
 * @param narrative - The normalized draft.
 * @param missing - `input.missing`: the source names the consumer could not load.
 * @returns The draft without those sentences, or the same object when nothing was
 * removed.
 */
export function dropUnavailableNoneClaims(
    narrative: MarketWrapAnyNarrative,
    missing: readonly string[] | undefined
): MarketWrapAnyNarrative {
    const terms = (missing ?? []).flatMap(source => {
        const term = SOURCE_TERMS[source];
        return term === undefined ? [] : [term];
    });
    if (terms.length === 0) return narrative;

    const summary = dropFromText(narrative.summary, terms);
    const paragraphs = narrative.paragraphs.flatMap(
        (paragraph): MarketWrapAnyParagraph[] => {
            const body = dropFromText(paragraph.body, terms);
            return body === '' ? [] : [{ ...paragraph, body }];
        }
    );
    if (summary === '' || paragraphs.length === 0) return narrative;

    const changed =
        summary !== narrative.summary ||
        paragraphs.length !== narrative.paragraphs.length ||
        paragraphs.some(
            (paragraph, index) =>
                paragraph.body !== narrative.paragraphs[index]?.body
        );
    return changed ? { summary, paragraphs } : narrative;
}
