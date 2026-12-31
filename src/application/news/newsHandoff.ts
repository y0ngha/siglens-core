import {
    finishHandoffReply,
    HANDOFF_PROMPT_VERSIONS,
    hasModelText,
    isHandoffObject,
    serializeHandoffState,
    staleHandoffState,
} from '@/application/analysis/handoff';
import type {
    HandoffAnswerRejected,
    HandoffStaleState,
} from '@/application/analysis/types';
import {
    assembleNewsRun,
    buildNoNewsError,
    completeNewsRun,
    isEmptyNewsAnalysis,
    resolveNewsInstrumentKind,
    type NewsCompletion,
} from '@/application/news/newsRun';
import type {
    NewsHandoffDone,
    NewsHandoffOptions,
    PrepareNewsHandoffResult,
} from '@/application/news/types';
import { prepareAnalysisMarketContext } from '@/application/shared/prepareAnalysisMarketContext';
import {
    applyNewsCitations,
    stripCitationMarkers,
} from '@/domain/analysis/newsCitations';
import { normalizeNewsAnalysisResponse } from '@/domain/analysis/normalizeNews';
import { NEWS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { DEFAULT_TIER } from '@/domain/tier';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/**
 * Builds the news analysis prompt without calling a model, for a consumer whose own model
 * writes the reply.
 *
 * The prompt is the one `runNewsAnalysis` sends for the same inputs. An article without a
 * `card` is printed with the start of its original text and a rule on judging it. No cache is
 * read or written, no usage is recorded and no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`.
 *
 * @param options - Articles, calendars and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or `error`
 *   (`no_news`) when there is no article.
 */
export async function prepareNewsHandoff(
    options: NewsHandoffOptions
): Promise<PrepareNewsHandoffResult> {
    const {
        symbol,
        companyName = symbol,
        news,
        upcomingCalendar,
        macroCalendar = [],
    } = options;
    if (news.length === 0) return buildNoNewsError();

    const now = options.now ?? new Date();
    const { skills, skillsDegraded } = await loadSkillsCached();
    const { system, prompt, completion } = assembleNewsRun({
        symbol,
        companyName,
        news,
        upcomingCalendar,
        macroCalendar,
        skills,
        tier: options.tier ?? DEFAULT_TIER,
        assetClass: options.assetClass,
        locale: options.locale,
        currency: options.currency,
        instrumentKind: resolveNewsInstrumentKind(
            options.assetClass,
            options.instrumentKind
        ),
        marketContextBlock: prepareAnalysisMarketContext(
            options.marketContext,
            {
                kind: 'news',
                now,
                assetClass: options.assetClass,
            }
        ).block,
        now,
    });
    return {
        status: 'ready',
        system,
        prompt,
        responseSchema: NEWS_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.news,
        state: serializeHandoffState('news', completion),
        skillsDegraded,
    };
}

function isNewsCompletion(
    completion: Record<string, unknown>
): completion is Record<string, unknown> & NewsCompletion {
    return (
        isHandoffObject(completion.citations) &&
        Array.isArray(completion.citations.articles) &&
        typeof completion.fallbackSentiment === 'string'
    );
}

/** @internal The news branch of `completeAnalysisHandoff`. */
export function completeNewsHandoff(
    completion: Record<string, unknown>,
    answer: string
): NewsHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    if (!isNewsCompletion(completion)) return staleHandoffState();
    return finishHandoffReply<NewsHandoffDone>(
        answer,
        NEWS_RESPONSE_SCHEMA,
        value => {
            const written = normalizeNewsAnalysisResponse(
                value,
                completion.fallbackSentiment
            );
            // A bullet that is only an article marker would become a bare citation.
            const texts = [written.currentDriverKo, ...written.keyEventsKo];
            if (!hasModelText(...texts.map(stripCitationMarkers))) return null;
            const result = completeNewsRun(
                applyNewsCitations(written, completion.citations)
            );
            return isEmptyNewsAnalysis(result)
                ? null
                : { status: 'done', kind: 'news', result };
        }
    );
}
