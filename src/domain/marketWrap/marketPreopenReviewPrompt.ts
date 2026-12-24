import { ARTICLE_REVIEWER_WRITING_RULES } from '@/domain/articleWriting/writingRules';
import {
    REVIEW_ENTRIES,
    REVIEW_FOCUS_FIGURES,
    REVIEW_NEWS_PARAGRAPH,
    REVIEW_PIPELINE_ISSUES_OUTLETS,
    REVIEW_TONE_WRITING_KINDS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import { buildMarketPreopenKrReviewPrompt } from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import { renderDraft } from '@/domain/marketWrap/renderWrapDraft';
import type {
    MarketWrapAnyNarrative,
    MarketWrapPreopenInput,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the pre-open reviewer prompt text changes (same convention as
 * `MARKET_WRAP_REVIEW_PROMPT_VERSION`). The consumer stores it next to the article.
 */
export const MARKET_PREOPEN_REVIEW_PROMPT_VERSION = '2026-12-24.2';

const SYSTEM = `You are the fact-checking editor of a Korean stock-analysis site. You receive the pre-open data a short note was written from and the draft note (a summary and numbered paragraphs). Check every sentence of the draft against the data. You only check. Never rewrite, improve or shorten the draft.

# What to report
Report one issue per problem, with one of these kinds:
- unsupported_fact: the draft states something the data does not say (an event, a company action, a move that is not in a table) or contradicts the data (wrong direction, wrong item, wrong date, wrong time, wrong outlet). Also report here: a schedule time that differs from the Korean time the data prints, or a time the data does not print; futures described as a forecast of how the session will go instead of where they trade against the previous close; and, from the "Market expectations" section, a line whose source kind is not futures described as priced in (반영, 선반영, already in the price), a prediction_market line not written as what participants of that market expect, a reflection wording on a line that prints none, and two lines or sources merged into one figure. Also report here a "none scheduled" or "없어요" claim about a source the data lists under "Unavailable data": the data does not say it is empty, only that it could not be loaded. Report that as unsupported_fact, not as an omission. A "nothing scheduled" claim about a source that is not listed there (for example no economic release when only earnings is unavailable) is not this issue.
- unsourced_cause: the draft says why something happened (because of, after, driven by, thanks to), for a futures move or a pre-market mover, and no article in the data, cited or not, says so; or the sentence names an outlet that is not the outlet of an article that says it. The previous-session recap is a summary, not a source: a cause that only it supports is unsourced.
- number: a number that the data does not print (a difference, spread, sum, count, converted time or other calculation), a number attached to the wrong item, or a number that differs from the printed one by more than rounding.
- advice_or_prediction: advice to buy, sell, hold or watch, advice to the reader, a forecast of where prices or the session will go, or a promise. A scheduled event and its printed forecast are not predictions. A probability copied from the "Market expectations" section and attributed to its source (futures price, prediction-market participants) is not a prediction either; a forecast of the draft's own is.
${REVIEW_TONE_WRITING_KINDS}
- other: anything else that makes the draft unfit to publish.

# Sign convention
- The data prints a move with a sign ("-0.45%"). The draft writes the direction in words and the number without a sign ("0.45% 낮아요"). That is correct: do not report an unsigned number whose magnitude matches a signed value in the data, and do not report "0.03%포인트" for a printed "%p" figure.
- Do report a direction word that contradicts the printed sign (for example 높아요 for a "-0.45%" move) as unsupported_fact.
- The "Market expectations" section is part of the data. Its probabilities are legitimate numbers: check them like any printed number, and check that the sentence uses the right line, the right as-of and the right source kind. It has no article, so an expectations paragraph with empty sourceIds is correct, and it is not an unsourced_cause.
- A name that the data prints with a middle dot or em dash may appear in the draft with a space or comma instead; that is not an issue.

# Writing quality of this article type
Report these as writing (soft), only in clear cases: a summary sentence that repeats a paragraph sentence (the summary should be the gist, not a copy); a note stretched with background the data does not give.

# Previous session
- The recap of the previous session describes its regular session. A draft that calls it by its date and 정규장 (N월 N일 정규장), as the writer is asked to, is correct.

${REVIEW_PIPELINE_ISSUES_OUTLETS}

${REVIEW_NEWS_PARAGRAPH}

${REVIEW_FOCUS_FIGURES}

${ARTICLE_REVIEWER_WRITING_RULES}

${REVIEW_ENTRIES}

# Rules
- Judge only against the data. Your own knowledge of the market is not evidence.
- A sentence the data plainly supports is not an issue. Do not report other style preferences, missing coverage or sentence order. A short note that leaves a topic out is correct; an "Unavailable data" source means the empty section is unknown, so leaving that topic out is correct.
- Check the summary and every paragraph.
- List the entries first and the verdict last: "pass" when no entry is left or every kind is none, otherwise "fail".
- where: "summary", or the paragraph index as a string ("0" is the first paragraph).
- excerpt: the words of the draft the entry is about, copied exactly (the wrong ones when something is wrong), 60 characters at most.
- reason: one or two short English sentences, what the data prints first and what is wrong second.`;

/**
 * Builds the pre-open reviewer prompt: it checks a draft against the same data
 * the writer saw and returns issues, never a rewrite.
 *
 * The data block comes first and the draft last, so the data prefix is shared
 * between the first review and the review of a rewrite.
 *
 * @param input - The pre-open data the draft was written from.
 * @param narrative - The draft under review.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketPreopenReviewPrompt(
    input: MarketWrapPreopenInput,
    narrative: MarketWrapAnyNarrative
): MarketWrapPrompt {
    if (input.market === 'kr') {
        return buildMarketPreopenKrReviewPrompt(input, narrative);
    }
    const dynamic = [
        'Check the draft against the pre-open data.',
        '',
        '# Pre-open data',
        renderMarketWrapPreopenInput(input),
        '',
        '# Draft',
        ...renderDraft(narrative),
    ].join('\n');
    return { system: SYSTEM, dynamic };
}
