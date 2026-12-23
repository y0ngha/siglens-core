import { ARTICLE_REVIEWER_WRITING_RULES } from '@/domain/articleWriting/writingRules';
import {
    KR_REVIEW_SCHEDULE,
    REVIEW_FOCUS_FIGURES,
    REVIEW_NEWS_PARAGRAPH,
    REVIEW_PIPELINE_ISSUES_OUTLETS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import {
    krReviewRules,
    KR_REVIEW_BEFORE_CLOSE,
    KR_REVIEW_SIGN_CONVENTION,
    krReviewKinds,
} from '@/domain/marketWrap/marketWrapKrRules';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import type {
    MarketWrapAnyNarrative,
    MarketWrapInput,
    MarketWrapPrompt,
} from '@/domain/marketWrap/types';

/**
 * Bump whenever the Korean after-the-close reviewer prompt text changes (same
 * convention as `MARKET_WRAP_REVIEW_PROMPT_VERSION`). The consumer stores it next
 * to the article.
 */
export const MARKET_WRAP_KR_REVIEW_PROMPT_VERSION = '2026-12-23.2';

const SYSTEM = `You are the fact-checking editor of a Korean stock-analysis site. You receive the Korean market (KRX) session data an article was written from and the draft article (a summary and numbered paragraphs). Check every sentence of the draft against the data. You only check. Never rewrite, improve or shorten the draft.

${krReviewKinds(
    'Also report here a claim about the U.S. market that the "U.S. session overnight" section does not print.',
    'The market briefing and news digest are earlier machine summaries, not sources: a cause that only they support is unsourced.'
)}

${KR_REVIEW_SIGN_CONVENTION}

${KR_REVIEW_BEFORE_CLOSE}

# Writing quality of this article type
Report these as writing (soft), only in clear cases: a summary sentence that repeats a paragraph sentence (the summary should be the gist, not a copy); a sectors_stocks paragraph that goes through all or nearly all sector rows instead of naming the 2 or 3 biggest gainers and losers; an index level or other table number repeated across the summary and paragraphs without a reason.

${REVIEW_PIPELINE_ISSUES_OUTLETS}

${REVIEW_NEWS_PARAGRAPH}

${REVIEW_FOCUS_FIGURES}

${KR_REVIEW_SCHEDULE}

${ARTICLE_REVIEWER_WRITING_RULES}

${krReviewRules(
    'An "Unavailable data" source means the empty section is unknown, so leaving that topic out is correct.'
)}`;

/**
 * Builds the Korean after-the-close reviewer prompt: it checks a draft against the
 * same data the writer saw and returns issues, never a rewrite.
 *
 * @param input - The Korean session data (`market: 'kr'`) the draft was written from.
 * @param narrative - The draft under review.
 * @returns The system and dynamic halves of the prompt.
 */
export function buildMarketWrapKrReviewPrompt(
    input: MarketWrapInput,
    narrative: MarketWrapAnyNarrative
): MarketWrapPrompt {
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
