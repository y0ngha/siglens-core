import { ARTICLE_REVIEWER_WRITING_RULES } from '@/domain/articleWriting/writingRules';
import {
    KR_REVIEW_SCHEDULE,
    REVIEW_ENTRIES,
    REVIEW_FOCUS_FIGURES,
    REVIEW_NEWS_PARAGRAPH,
    REVIEW_PIPELINE_ISSUES_OUTLETS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import {
    krReviewRules,
    KR_REVIEW_SIGN_CONVENTION,
    krReviewKinds,
} from '@/domain/marketWrap/marketWrapKrRules';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import { renderDraft } from '@/domain/marketWrap/renderWrapDraft';
import type {
    MarketWrapAnyNarrative,
    MarketWrapPreopenInput,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the Korean pre-open reviewer prompt text changes (same convention
 * as `MARKET_PREOPEN_REVIEW_PROMPT_VERSION`). The consumer stores it next to the
 * article.
 */
export const MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION = '2026-12-24.2';

const SYSTEM = `You are the fact-checking editor of a Korean stock-analysis site. You receive the Korean market (KRX) pre-open data a short note was written from and the draft note (a summary and numbered paragraphs). Check every sentence of the draft against the data. You only check. Never rewrite, improve or shorten the draft.

${krReviewKinds(
    'Also report here: a schedule time that differs from the Korean time the data prints, or a time the data does not print; futures described as a forecast of how the session will go instead of where they trade against the previous close; and a claim about the U.S. market that the "U.S. session overnight" section does not print.',
    'This covers a futures move or a pre-market mover with a cause no article gives. The previous-session recap is a summary, not a source: a cause that only it supports is unsourced.'
)}

${KR_REVIEW_SIGN_CONVENTION}

# Writing quality of this article type
Report these as writing (soft), only in clear cases: a summary sentence that repeats a paragraph sentence (the summary should be the gist, not a copy); a note stretched with background the data does not give.

# Previous session
- The recap of the previous session describes its regular session. A draft that calls it by its date and 정규장 (N월 N일 정규장), as the writer is asked to, is correct.

# Futures at the previous close
- A futures row whose note says it is the previous session's close is that session's closing price. A draft that leaves the row out, or says how futures ended that session, is correct. Report as unsupported_fact a draft that writes it as a price trading now.

# MSCI Korea ETF
- The MSCI Korea ETF (MSCI 한국 ETF) is a fund of Korean stocks that trades in New York, and the writer is asked to describe its move as how Korean stocks traded there overnight. That description is correct.

${REVIEW_PIPELINE_ISSUES_OUTLETS}

${REVIEW_NEWS_PARAGRAPH}

${REVIEW_FOCUS_FIGURES}

${KR_REVIEW_SCHEDULE}

${ARTICLE_REVIEWER_WRITING_RULES}

${REVIEW_ENTRIES}

${krReviewRules(
    'A short note that leaves a topic out is correct; an "Unavailable data" source means the empty section is unknown, so leaving that topic out is correct.'
)}`;

/**
 * Builds the Korean pre-open reviewer prompt: it checks a draft against the same
 * data the writer saw and returns issues, never a rewrite.
 *
 * @param input - The Korean pre-open data (`market: 'kr'`) the draft was written from.
 * @param narrative - The draft under review.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketPreopenKrReviewPrompt(
    input: MarketWrapPreopenInput,
    narrative: MarketWrapAnyNarrative
): MarketWrapPrompt {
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
