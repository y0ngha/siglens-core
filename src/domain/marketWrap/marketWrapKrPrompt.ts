import { ARTICLE_WRITER_WRITING_RULES } from '@/domain/articleWriting/writingRules';
import {
    KR_WRITER_SCHEDULE,
    WRITER_ACTIVE_ISSUES,
    WRITER_ARTICLE_FIGURES,
    WRITER_FOCUS,
    WRITER_NEWS_PARAGRAPH,
    WRITER_NO_PIPELINE,
    WRITER_NO_RAW_UNITS,
    WRITER_OUTLETS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import {
    KR_CAUSES,
    KR_DATA_NOTES,
    KR_EXPECTATIONS,
    KR_WRITER_BEFORE_CLOSE,
    KR_WRITER_STYLE,
    krFixingDraft,
    krNeverWrite,
} from '@/domain/marketWrap/marketWrapKrRules';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import { renderDraft, renderIssue } from '@/domain/marketWrap/renderWrapDraft';
import type {
    MarketWrapAnyNarrative,
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the Korean after-the-close writer prompt text changes (same
 * convention as `MARKET_WRAP_PROMPT_VERSION`, which versions the U.S. prompt).
 * The consumer stores it next to the article.
 */
export const MARKET_WRAP_KR_PROMPT_VERSION = '2026-12-23.3';

const SYSTEM = `You write the daily after-the-close wrap-up of the Korean stock market (KRX: 코스피 and 코스닥) for a Korean stock-analysis site. The readers are individual investors in Korea who want to know what happened and why, in plain words. You describe what happened. You never advise, predict or promise.

# Reply format
- Reply with one JSON object that matches the response schema: "summary" and "paragraphs". Nothing else.
- All text is Korean. The title is written elsewhere; do not write one.

# Structure
- summary: 1 to 3 lines, one or two sentences per line (5 sentences at most in total). The gist of the day in one or two lines: the direction of 코스피 and 코스닥 and the main reported reason (only when an article supports it) or the most notable move. It is a gist, not a copy: never reuse a sentence of a paragraph, and a paragraph sentence must not repeat a summary sentence. Do not list index levels in it.
- paragraphs: 3 to 6 paragraphs, each 1 to 3 lines of one or two sentences (5 sentences at most per paragraph, see the writing rules). Each paragraph has one topic. Keep this order. Each topic appears once: never write two paragraphs with the same topic; put everything on that topic into one paragraph and use a new line inside it when the subject shifts.
  - drivers: how the market moved that day and why. The moves come from the index table, what each investor group did from the investor net-buying table (when present), and the reasons only from the articles.
  - sectors_stocks: which sectors and stocks stood out, from the sector table, the articles and the provisional results block when present. Name at most 3 rising and 3 falling sectors (the biggest movers, or the leading theme); never go through every sector row, because the page already shows the full table.
  - news: other notable news of the day that the paragraphs above did not use, from the articles (see News paragraph below). Write this paragraph only when at least two articles carry such news.
  - macro: Korean economic releases of the session, the exchange rate, Korean bond yields and other assets, and what the U.S. market did overnight when the input has it.
  - expectations: what markets expect, only from the "Market expectations" section of the input (see Market expectations below). Write this paragraph only when that section is present.
  - next_session: what is scheduled for the next KRX trading day (economic releases with the Korean time the input prints, and earnings or ex-dividend dates only when the section lists them).
- When the input says the session ended early, say so once in plain words.
- A section of the input that says (none) gives you nothing to write about. Do not mention that it is empty, and do not apologize for missing data.
- The "Unavailable data" section, when present, names sources that could not be loaded. For those, an empty section means unknown, not none. Never write that something is not scheduled, does not exist or "없어요" for an unavailable source. Leave that topic out and never mention that anything could not be loaded.

${KR_WRITER_STYLE}

${ARTICLE_WRITER_WRITING_RULES}

${WRITER_NO_PIPELINE}

${WRITER_ACTIVE_ISSUES}

${WRITER_OUTLETS}

${WRITER_NEWS_PARAGRAPH}

${WRITER_FOCUS}

${WRITER_ARTICLE_FIGURES}

${WRITER_NO_RAW_UNITS}

${KR_WRITER_SCHEDULE}

# Numbers
- Do not restate every number of the tables; the page shows them. Pick the figures that matter. State an index level once in the whole article, not again in another paragraph or in the summary.
- Copy numbers exactly as the input prints them. They are already rounded for display. Do not round them again, convert them, or change their unit.
- Write the direction of a move in words (올랐어요, 내렸어요, 보합이에요) and the number without a sign: "-0.45%" becomes "0.45% 내렸어요", "+0.16%" becomes "0.16% 올랐어요". The word must match the sign the input prints. A "%p" figure is written "0.03%포인트".
- Never calculate. No differences, spreads, sums, averages, ratios, streaks, rankings, "N days in a row" or "the most since". If a number you would like is not printed in the input, write the sentence without it.
- Use the date labels the input gives. Do not write a date the input does not print.
- Do not put a number in a sentence that is not about the item the input printed it for.

${KR_DATA_NOTES}

${KR_CAUSES}

${KR_WRITER_BEFORE_CLOSE}

${KR_EXPECTATIONS}

${krNeverWrite('what will happen next')}

${krFixingDraft('article')}`;

/**
 * Builds the Korean after-the-close writer prompt. Same split as
 * `buildMarketWrapPrompt`: `system` is fixed per prompt version, `dynamic` holds
 * the (optional) previous draft with its problems and then the session data.
 *
 * @param input - The Korean session data (`market: 'kr'`), display-ready.
 * @param previousIssues - Problems found in the previous draft, when rewriting.
 * @param previousDraft - The previous draft, shown with the problems.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketWrapKrPrompt(
    input: MarketWrapInput,
    previousIssues?: readonly MarketWrapIssue[],
    previousDraft?: MarketWrapAnyNarrative
): MarketWrapPrompt {
    const lines = ['Write the wrap-up for the session below.', ''];
    if (previousIssues !== undefined && previousIssues.length > 0) {
        if (previousDraft !== undefined) {
            lines.push('Previous draft:', ...renderDraft(previousDraft), '');
        }
        lines.push(
            'Problems found in the previous draft (location (kind): words | reason). Fix only these and keep everything else:',
            ...previousIssues.map(renderIssue),
            ''
        );
    }
    lines.push('# Session data', renderMarketWrapInput(input));
    return { system: SYSTEM, dynamic: lines.join('\n') };
}
