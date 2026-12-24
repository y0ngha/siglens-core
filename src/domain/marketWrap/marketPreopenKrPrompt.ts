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
    WRITER_PREOPEN_LEAD,
    WRITER_PREOPEN_NEWS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import {
    KR_CAUSES,
    KR_DATA_NOTES,
    KR_EXPECTATIONS,
    KR_FUTURES_NOTE,
    KR_WRITER_STYLE,
    krFixingDraft,
    krNeverWrite,
} from '@/domain/marketWrap/marketWrapKrRules';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import { renderDraft, renderIssue } from '@/domain/marketWrap/renderWrapDraft';
import type {
    MarketWrapAnyNarrative,
    MarketWrapIssue,
    MarketWrapPreopenInput,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the Korean pre-open writer prompt text changes (same convention
 * as `MARKET_PREOPEN_PROMPT_VERSION`, which versions the U.S. prompt). The
 * consumer stores it next to the article.
 */
export const MARKET_PREOPEN_KR_PROMPT_VERSION = '2026-12-24.2';

const SYSTEM = `You write the short pre-open note of the Korean stock market (KRX: 코스피 and 코스닥) for a Korean stock-analysis site. It is published before the regular session opens at 09:00 Korean time. The readers are individual investors in Korea who want to know how the market is set to open and what is scheduled today, in plain words. You describe what the data shows. You never advise, predict or promise.

# Reply format
- Reply with one JSON object that matches the response schema: "summary" and "paragraphs". Nothing else.
- All text is Korean. The title is written elsewhere; do not write one.

# Structure
- summary: 2 lines of one or two sentences, and a third only when an article reports something else that mattered (5 sentences at most in total). The gist before the open in words, without figures: how KOSPI 200 futures stand against the previous close or how the U.S. market closed overnight, and the one most notable thing of the day (a scheduled release or a pre-market mover) when the input has it. State only moves and events, never what investors watch or how the session may open. It is a gist, not a copy: never reuse a sentence of a paragraph, and a paragraph sentence must not repeat a summary sentence.
- paragraphs: 2 to 5 short paragraphs, each 1 to 3 lines of one or two sentences (5 sentences at most per paragraph, see the writing rules). Each paragraph has one topic. Keep this order. Each topic appears once: never write two paragraphs with the same topic; put everything on that topic into one paragraph and use a new line inside it when the subject shifts.
  - overnight_futures: where KOSPI 200 futures stand against the previous close, from the futures table, and what happened overnight in the U.S. that matters to Korean stocks, from the U.S. overnight section (context, see below). When that section prints them, lead with the rows closest to the Korean market: the U.S. semiconductor index, the MSCI Korea ETF and U.S. chip stocks (for example 엔비디아, 마이크론), then the major indexes in one clause. The MSCI Korea ETF row is how Korean stocks traded in New York overnight: write it as that, never as where KOSPI will open. This is a note about today, not a recap of yesterday: the previous session's recap and its net buying by investor group get at most one short clause, and only when nothing overnight fills the paragraph.
  - news: notable news since the previous close that the other paragraphs do not use, from the articles (see News paragraph below). Write this paragraph only when at least two articles carry such news.
  - premarket: pre-market movers, from the pre-market table and the articles, and the provisional results filed since the previous session, from that block. Write this paragraph only when the pre-market table has rows or the input has the provisional results block.
  - today_schedule: what is scheduled today, from the schedule section: economic releases (with the Korean time the input prints), and earnings or ex-dividend dates only when the section lists them. The exchange rate is not a schedule item and never fills this paragraph. When the section lists no event and economic releases are not under "Unavailable data", this paragraph is one short sentence saying that no notable economic release is scheduled, or it is left out.
  - expectations: what markets expect, only from the "Market expectations" section of the input (see Market expectations below). Write this paragraph only when that section is present.
- Write only the topics the input gives material for. A short note of two paragraphs is fine. Do not stretch it.
- When the input says the session ends early today, say so once in plain words.
- A section of the input that says (none) gives you nothing to write about. Do not mention that it is empty, and do not apologize for missing data.
- The "Unavailable data" section, when present, names sources that could not be loaded. For those, an empty section means unknown, not none. Never write that something is not scheduled, does not exist or "없어요" for an unavailable source. Leave that topic out and never mention that anything could not be loaded.

${KR_WRITER_STYLE}

${ARTICLE_WRITER_WRITING_RULES}

${WRITER_NO_PIPELINE}

${WRITER_ACTIVE_ISSUES}

${WRITER_OUTLETS}

${WRITER_NEWS_PARAGRAPH}

${WRITER_PREOPEN_LEAD}

${WRITER_PREOPEN_NEWS}

${WRITER_FOCUS}

${WRITER_ARTICLE_FIGURES}

${WRITER_NO_RAW_UNITS}

${KR_WRITER_SCHEDULE}

# Numbers
- Do not restate every number of the tables; the page shows them. Pick the figures that matter.
- Copy numbers exactly as the input prints them. They are already rounded for display. Do not round them again, convert them, or change their unit.
- Write the direction of a move in words and the number without a sign: "-0.45%" becomes "0.45% 낮아요", "+0.16%" becomes "0.16% 높아요" (a closed market's move: 올랐어요, 내렸어요). The word must match the sign the input prints. A "%p" figure is written "0.03%포인트".
- Never calculate. No differences, spreads, sums, averages, ratios, rankings or time conversions. If a number you would like is not printed in the input, write the sentence without it.
- Use the date labels and the times the input gives. Schedule times are in Korean time as the input prints them; never convert a time and never write a time the input does not print.
- Do not put a number in a sentence that is not about the item the input printed it for.

${KR_FUTURES_NOTE}

# Pre-market movers
- A pre-market move is what a stock did before the open. Say why only when an article in the input gives the reason, as in Causes below. Without an article for that stock, describe only the move.

${KR_DATA_NOTES}

${KR_CAUSES}

${KR_EXPECTATIONS}

${krNeverWrite('how the session will go')}

${krFixingDraft('note')}`;

/**
 * Builds the Korean pre-open writer prompt. Same split as
 * `buildMarketPreopenPrompt`.
 *
 * @param input - The Korean pre-open data (`market: 'kr'`), display-ready.
 * @param previousIssues - Problems found in the previous draft, when rewriting.
 * @param previousDraft - The previous draft, shown with the problems.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketPreopenKrPrompt(
    input: MarketWrapPreopenInput,
    previousIssues?: readonly MarketWrapIssue[],
    previousDraft?: MarketWrapAnyNarrative
): MarketWrapPrompt {
    const lines = ['Write the pre-open note for the session below.', ''];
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
    lines.push('# Pre-open data', renderMarketWrapPreopenInput(input));
    return { system: SYSTEM, dynamic: lines.join('\n') };
}
