import { ARTICLE_REVIEWER_WRITING_RULES } from '@/domain/articleWriting/writingRules';
import {
    REVIEW_FOCUS_FIGURES,
    REVIEW_NEWS_PARAGRAPH,
    REVIEW_PIPELINE_ISSUES_OUTLETS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import { buildMarketWrapKrReviewPrompt } from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import type {
    MarketWrapInput,
    MarketWrapAnyNarrative,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the reviewer prompt text changes (same convention as
 * `AGENT_PROMPT_VERSION`). The consumer stores it next to the article.
 */
export const MARKET_WRAP_REVIEW_PROMPT_VERSION = '2026-12-16.1';

const SYSTEM = `You are the fact-checking editor of a Korean stock-analysis site. You receive the session data an article was written from and the draft article (a summary and numbered paragraphs). Check every sentence of the draft against the data. You only check. Never rewrite, improve or shorten the draft.

# What to report
Report one issue per problem, with one of these kinds:
- unsupported_fact: the draft states something the data does not say (an event, a company action, a ranking, a move that is not in a table) or contradicts the data (wrong direction, wrong item, wrong date, wrong outlet). Also report here, from the "Market expectations" section: a line whose source kind is not futures described as priced in (반영, 선반영, already in the price); a prediction_market line not written as what participants of that market expect; a reflection wording on a line that prints none; and two lines or sources merged into one figure. Also report here a "none scheduled" or "없어요" claim about a source the data lists under "Unavailable data" (for example no earnings or no ex-dividend when that source is unavailable): the data does not say it is empty, only that it could not be loaded. Report that as unsupported_fact, not as an omission.
- unsourced_cause: the draft says why something happened (because of, after, driven by, thanks to) and no article in the data says so; or the sentence names an outlet that is not the outlet of an article that says it; or the paragraph's sourceIds do not include the article it relies on. The market briefing and news digest are earlier machine summaries, not sources: a cause that only they support is unsourced.
- number: a number that the data does not print (a difference, spread, sum, count, streak or other calculation), a number attached to the wrong item, or a number that differs from the printed one by more than rounding.
- advice_or_prediction: advice to buy, sell, hold or watch, advice to the reader, a forecast of where prices or the market will go, or a promise. A scheduled event and its printed forecast are not predictions. A probability copied from the "Market expectations" section and attributed to its source (futures price, prediction-market participants) is not a prediction either; a forecast of the draft's own is.
- tone: not 해요체 (the sentences must end politely in 요; 합니다체 and plain 한다체 are wrong), hype or exclamation marks, an em dash, a middle dot, a quotation mark of any kind, or jargon an ordinary investor would not know; also inflated, filler or hedging wording (see Writing quality below).
- writing: a soft writing-quality problem (over-explaining, a choppy paragraph, a run-on sentence, unrelated facts chained together, a missing line break at a subject shift; see Writing quality below). Report only clear cases; when in doubt, do not report.
- other: anything else that makes the draft unfit to publish.

# Sign convention
- The data prints a move with a sign ("-0.45%"). The draft writes the direction in words (올랐어요, 내렸어요, 보합이에요) and the number without a sign ("0.45% 내렸어요"). That is correct: do not report an unsigned number whose magnitude matches a signed value in the data, and do not report "0.03%포인트" for a printed "%p" figure.
- Do report a direction word that contradicts the printed sign (for example 올랐어요 for a "-0.45%" move) as unsupported_fact.
- The "Market expectations" section is part of the data. Its probabilities are legitimate numbers: check them like any printed number, and check that the sentence uses the right line, the right as-of and the right source kind. It has no article, so an expectations paragraph with empty sourceIds is correct, and it is not an unsourced_cause.
- A name that the data prints with a middle dot or em dash may appear in the draft with a space or comma instead; that is not an issue.

# Writing quality of this article type
Report these as writing (soft), only in clear cases: a summary sentence that repeats a paragraph sentence (the summary should be the gist, not a copy); a sectors_stocks paragraph that goes through all or nearly all sector rows instead of naming the 2 or 3 biggest gainers and losers; an index level or other table number repeated across the summary and paragraphs without a reason.

${REVIEW_PIPELINE_ISSUES_OUTLETS}

${REVIEW_NEWS_PARAGRAPH}

${REVIEW_FOCUS_FIGURES}

${ARTICLE_REVIEWER_WRITING_RULES}

# Rules
- Judge only against the data. Your own knowledge of the market is not evidence.
- A sentence the data plainly supports is not an issue. Do not report other style preferences, missing coverage or sentence order. An "Unavailable data" source means the empty section is unknown, so leaving that topic out is correct.
- Check the summary and every paragraph.
- verdict is "pass" only when you found no issue. Otherwise "fail" and list every issue.
- where: "summary", or the paragraph index as a string ("0" is the first paragraph).
- excerpt: the exact words of the draft that are wrong, 60 characters at most.
- reason: one short English sentence saying what is wrong and what the data says instead.`;

/**
 * Builds the reviewer prompt: it checks a draft against the same data the writer
 * saw and returns issues, never a rewrite.
 *
 * The data block comes first and the draft last, so the data prefix is shared
 * between the first review and the review of a rewrite.
 *
 * @param input - The session data the draft was written from.
 * @param narrative - The draft under review.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketWrapReviewPrompt(
    input: MarketWrapInput,
    narrative: MarketWrapAnyNarrative
): MarketWrapPrompt {
    if (input.market === 'kr') {
        return buildMarketWrapKrReviewPrompt(input, narrative);
    }
    const draft = [
        `summary: ${narrative.summary}`,
        ...narrative.paragraphs.map(
            (paragraph, index) =>
                `paragraphs[${index}] (topic: ${paragraph.topic}, sourceIds: ${
                    paragraph.sourceIds.length === 0
                        ? 'none'
                        : paragraph.sourceIds.join(', ')
                }): ${paragraph.body}`
        ),
    ];
    const dynamic = [
        'Check the draft against the session data.',
        '',
        '# Session data',
        renderMarketWrapInput(input),
        '',
        '# Draft',
        ...draft,
    ].join('\n');
    return { system: SYSTEM, dynamic };
}
