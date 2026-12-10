import type {
    MarketIssueBrief,
    MarketIssueBriefCheck,
    MarketIssueBriefInput,
    MarketIssueBriefIssue,
    MarketIssueBriefLocation,
} from '@/domain/marketIssue/briefTypes';
import {
    formalEndingIssues,
    negativeMagnitudes,
    numberIssues,
    phraseIssues,
    quoteIssues,
    sourceIssues,
    type TextUnit,
} from '@/domain/marketWrap/checkMarketWrapDraft';

/** Longest title, in characters. */
export const MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH = 40;

/** Sentences the summary has. */
export const MARKET_ISSUE_BRIEF_SUMMARY_SENTENCES = 3;

/** A sentence end followed by the next sentence. */
const SENTENCE_BREAK_RE = /(?<=[.?])\s+/;

function structureIssues(brief: MarketIssueBrief): MarketIssueBriefIssue[] {
    const issues: MarketIssueBriefIssue[] = [];
    if (brief.title.length > MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH) {
        issues.push({
            where: 'title',
            kind: 'other',
            excerpt: brief.title.slice(0, 40),
            reason: `The title has ${brief.title.length} characters; it may have at most ${MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH}.`,
        });
    }
    const sentences = brief.summary
        .split(SENTENCE_BREAK_RE)
        .filter(sentence => sentence.trim() !== '').length;
    if (sentences !== MARKET_ISSUE_BRIEF_SUMMARY_SENTENCES) {
        issues.push({
            where: 'summary',
            kind: 'other',
            excerpt: '',
            reason: `The summary has ${sentences} sentences; it must have exactly ${MARKET_ISSUE_BRIEF_SUMMARY_SENTENCES}.`,
        });
    }
    if (brief.sourceIds.length === 0) {
        issues.push({
            where: 'summary',
            kind: 'unsourced_cause',
            excerpt: '',
            reason: 'sourceIds is empty; cite the articles the summary relies on.',
        });
    }
    return issues;
}

/**
 * Deterministic checks over an issue brief, before the reviewer sees it. Reuses
 * the market wrap's checks on the title and the summary:
 * - numbers the input does not print (against the input as JSON; the magnitude
 *   of a printed negative number also grounds, because the draft writes the
 *   direction in words);
 * - quotation characters;
 * - source ids that are not article ids of the input, and an attribution
 *   (`보도됐`, `전했`, `밝혔`, `에 따르면`) in the summary with no source id;
 * - buy/sell/hold advice, predictions and guarantees, exclamation marks, em
 *   dashes and middle dots;
 * - 합니다체 sentence endings;
 * and, for the brief as a whole, a title over
 * {@link MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH} characters, a summary that is not
 * exactly {@link MARKET_ISSUE_BRIEF_SUMMARY_SENTENCES} sentences, and an empty
 * `sourceIds`.
 *
 * It does not judge whether a cause is true or an article supports a sentence;
 * that is the reviewer's job.
 *
 * @param brief - The draft under check.
 * @param input - The data the draft was written from.
 * @returns `ok` and the issues, each with its location and offending words.
 */
export function checkMarketIssueBrief(
    brief: MarketIssueBrief,
    input: MarketIssueBriefInput
): MarketIssueBriefCheck {
    const inputJson = JSON.stringify(input);
    const groundTruth = [inputJson, negativeMagnitudes(inputJson)];
    const knownSourceIds = new Set(input.articles.map(article => article.id));
    const units: TextUnit<MarketIssueBriefLocation>[] = [
        { where: 'title', text: brief.title, sourceIds: null },
        { where: 'summary', text: brief.summary, sourceIds: brief.sourceIds },
    ];
    const issues: MarketIssueBriefIssue[] = [
        ...structureIssues(brief),
        ...units.flatMap(unit => [
            ...numberIssues(unit, groundTruth),
            ...quoteIssues(unit),
            ...sourceIssues(unit, knownSourceIds),
            ...phraseIssues(unit),
            ...formalEndingIssues(unit),
        ]),
    ];
    return { ok: issues.length === 0, issues };
}
