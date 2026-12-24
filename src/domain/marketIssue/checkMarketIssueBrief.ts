import {
    splitSentences,
    writingIssues,
} from '@/domain/articleWriting/writingRules';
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
    outletSourceIssues,
    phraseIssues,
    quoteIssues,
    sourceIssues,
    type TextUnit,
} from '@/domain/marketWrap/checkMarketWrapDraft';

/** Longest title, in characters. */
export const MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH = 40;

/** The outlet behind every article id a brief may cite. */
function outletsOf(input: MarketIssueBriefInput): ReadonlyMap<string, string> {
    return new Map(
        input.articles.map(({ id, publisher }) => [id, publisher] as const)
    );
}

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

const KOREA_FIELD_REASON =
    'The Korea implication only describes a link the input carries; no advice, forecast or boilerplate wording.';

/**
 * Wording only the Korea implication rejects. The summary may say what an
 * article reports, but the implication has no source of its own, so advice,
 * forecast and hedged "may affect" boilerplate there is a general-knowledge
 * filler the input cannot ground.
 */
const KOREA_FIELD_PHRASES: readonly RegExp[] = [
    /주목할\s?필요|유의해야|조심해야|대비해야|살펴볼\s?필요|관심을\s?가질/g,
    /기회(?:가|를|로)\s?(?:될|삼|잡)|기회(?:입니다|예요|이에요)/g,
    /(?:오를|떨어질|내릴|상승할|하락할)\s?수/g,
    /영향을\s?받을\s?수/g,
];

function koreaFieldPhraseIssues(
    unit: TextUnit<MarketIssueBriefLocation>
): MarketIssueBriefIssue[] {
    return KOREA_FIELD_PHRASES.flatMap(pattern =>
        [...unit.text.matchAll(pattern)].map(
            (match): MarketIssueBriefIssue => ({
                where: 'koreaImplication',
                kind: 'advice_or_prediction',
                excerpt: unit.text.slice(
                    Math.max(0, match.index - 8),
                    match.index + match[0].length + 8
                ),
                reason: KOREA_FIELD_REASON,
            })
        )
    );
}

/** Most sentences the Korea implication may have. */
export const MARKET_ISSUE_BRIEF_KOREA_MAX_SENTENCES = 2;

/**
 * Deterministic checks over the optional `koreaImplication` of a brief, with the
 * same text checks as the summary (ungrounded numbers, quotes, sources, banned phrases,
 * 합니다체, writing rules), a field-only rule set that rejects advice, forecast
 * and boilerplate wording (`주목할 필요`, `오를 수`, `영향을 받을 수`, `기회` ...) and at most
 * {@link MARKET_ISSUE_BRIEF_KOREA_MAX_SENTENCES} sentences. It is kept apart from
 * {@link checkMarketIssueBrief} on purpose: a failing implication drops the field
 * and never fails the brief, so the caller drops it when this returns any issue.
 *
 * @param brief - The draft; its `sourceIds` are the ones the implication cites.
 * @param input - The data the draft was written from.
 * @returns The issues of the implication; empty when it is absent or clean.
 */
export function checkKoreaImplication(
    brief: MarketIssueBrief,
    input: MarketIssueBriefInput
): MarketIssueBriefIssue[] {
    const text = brief.koreaImplication;
    if (text === undefined) return [];
    const inputJson = JSON.stringify(input);
    const outlets = outletsOf(input);
    const unit: TextUnit<MarketIssueBriefLocation> = {
        where: 'koreaImplication',
        text,
        sourceIds: brief.sourceIds,
    };
    const count = splitSentences(text).length;
    const tooLong: MarketIssueBriefIssue[] =
        count > MARKET_ISSUE_BRIEF_KOREA_MAX_SENTENCES
            ? [
                  {
                      where: 'koreaImplication',
                      kind: 'other',
                      excerpt: text.slice(0, 40),
                      reason: `The Korea implication has ${count} sentences; it may have at most ${MARKET_ISSUE_BRIEF_KOREA_MAX_SENTENCES}.`,
                  },
              ]
            : [];
    return [
        ...tooLong,
        ...numberIssues(unit, [inputJson, negativeMagnitudes(inputJson)]),
        ...quoteIssues(unit),
        ...sourceIssues(unit, new Set(outlets.keys())),
        ...outletSourceIssues(unit, outlets),
        ...phraseIssues(unit),
        ...koreaFieldPhraseIssues(unit),
        ...formalEndingIssues(unit),
        ...writingIssues(unit),
    ];
}

/**
 * Deterministic checks over an issue brief, before the reviewer sees it. Reuses
 * the market wrap's checks on the title and the summary:
 * - numbers the input does not print (against the input as JSON; the magnitude
 *   of a printed negative number also grounds, because the draft writes the
 *   direction in words);
 * - quotation characters;
 * - source ids that are not article ids of the input, an attribution
 *   (`보도됐`, `전했`, `밝혔`, `에 따르면`) in the summary with no source id, and one to an outlet of the input
 *   none of whose articles `sourceIds` cites;
 * - buy/sell/hold advice, predictions and guarantees, exclamation marks, em
 *   dashes and middle dots;
 * - 합니다체 sentence endings;
 * - writing rules (`writingIssues`): more than 2 sentences in a line or 5 in the summary, a
 *   sentence over 140 characters, a sentence with more than 2 clause connectives, inflated, filler or hedging words;
 * and, for the brief as a whole, a title over
 * {@link MARKET_ISSUE_BRIEF_MAX_TITLE_LENGTH} characters and an empty
 * `sourceIds`.
 *
 * `koreaImplication` is not checked here; see {@link checkKoreaImplication}.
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
    const outlets = outletsOf(input);
    const knownSourceIds = new Set(outlets.keys());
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
            ...outletSourceIssues(unit, outlets),
            ...phraseIssues(unit),
            ...formalEndingIssues(unit),
            ...writingIssues(unit),
        ]),
    ];
    return { ok: issues.length === 0, issues };
}
