import type { SubmitNewsAnalysisNoNewsError } from '@/application/news/types';
import {
    applyNewsCitations,
    type CitationContext,
} from '@/domain/analysis/newsCitations';
import { buildNewsAnalysisPrompt } from '@/domain/analysis/newsPrompt';
import {
    deriveNewsOverallSentiment,
    normalizeNewsAnalysisResponse,
} from '@/domain/analysis/normalizeNews';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { newsSystemPrompt } from '@/domain/analysis/systemPrompt';
import type {
    AssetClass,
    CurrencyCode,
    EarningsCalendarItem,
    EconomicCalendarEvent,
    NewsAnalysisResponse,
    NewsInstrumentKind,
    NewsPromptItem,
    NewsSentiment,
    Skill,
    Tier,
} from '@/domain/types';

/** @internal Inputs of {@link assembleNewsRun}. */
export interface AssembleNewsRunInput {
    readonly symbol: string;
    readonly companyName: string;
    readonly news: ReadonlyArray<NewsPromptItem>;
    readonly upcomingCalendar: readonly EarningsCalendarItem[];
    readonly macroCalendar: readonly EconomicCalendarEvent[];
    readonly skills: readonly Skill[];
    readonly tier: Tier;
    readonly assetClass: AssetClass | undefined;
    readonly locale: AnalysisLocale | undefined;
    readonly currency: CurrencyCode | undefined;
    readonly instrumentKind: NewsInstrumentKind;
    readonly marketContextBlock: string;
    readonly now: Date;
}

/**
 * @internal What finishing a news reply needs: the source and date of each article in the
 * prompt's numbering, and the sentiment to use when the reply has no valid one.
 */
export interface NewsCompletion {
    readonly citations: CitationContext;
    readonly fallbackSentiment: NewsSentiment;
}

/** @internal A news run up to the model call. */
export interface AssembledNewsRun {
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
    readonly completion: NewsCompletion;
}

/** @internal The result of a run with no article to analyse. */
export function buildNoNewsError(): SubmitNewsAnalysisNoNewsError {
    return { status: 'error', code: 'no_news', error: 'No news to analyze' };
}

/** @internal Company or fund framing of a run. Crypto ignores the framing. */
export function resolveNewsInstrumentKind(
    assetClass: AssetClass | undefined,
    instrumentKind: NewsInstrumentKind | undefined
): NewsInstrumentKind {
    return assetClass === 'crypto' ? 'company' : (instrumentKind ?? 'company');
}

/**
 * @internal Builds the prompt of a news analysis and what finishes its reply. Makes no model
 * call and touches no cache.
 */
export function assembleNewsRun(input: AssembleNewsRunInput): AssembledNewsRun {
    const { news, currency } = input;
    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const { stable, dynamic } = buildNewsAnalysisPrompt(
        input.symbol,
        input.companyName,
        news,
        input.upcomingCalendar,
        input.skills,
        input.assetClass ?? 'equity',
        locale,
        currency,
        input.now,
        input.macroCalendar,
        input.instrumentKind,
        gatedSkillCapForTier(input.tier),
        input.marketContextBlock
    );
    // Design C: fold the always-on skill digest (`stable`) into SYSTEM so
    // providers with a stable-system cache hit amortise the cost.
    const system = stable
        ? `${newsSystemPrompt(locale, 'localized')}\n\n${stable}`
        : newsSystemPrompt(locale, 'localized');
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale, 'localized')}`;

    return {
        system,
        prompt,
        completion: {
            // The prompt numbers `news` in this order, so `[#n]` resolves to news[n-1].
            citations: {
                articles: news.map(({ source, publishedAt }) => ({
                    source,
                    publishedAt,
                })),
                locale,
                currency: currency ?? 'USD',
            },
            fallbackSentiment:
                deriveNewsOverallSentiment(
                    news.flatMap(({ card }) =>
                        card === undefined ? [] : [{ card }]
                    )
                ) ?? 'neutral',
        },
    };
}

/**
 * @internal Normalizes the model's reply and resolves its `[#n]` markers against the article
 * order of the prompt that produced it, as JSON text.
 */
export function resolveNewsReply(
    reply: string,
    { citations, fallbackSentiment }: NewsCompletion
): string {
    return JSON.stringify(
        applyNewsCitations(
            normalizeNewsAnalysisResponse(reply, fallbackSentiment),
            citations
        )
    );
}

/**
 * @internal The finished analysis from a resolved reply: {@link resolveNewsReply}'s text, or
 * the object a handoff resolved without a JSON round trip. Normalizing it again is
 * idempotent.
 */
export function completeNewsRun(resolved: unknown): NewsAnalysisResponse {
    return normalizeNewsAnalysisResponse(resolved);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyNewsAnalysis(result: NewsAnalysisResponse): boolean {
    return result.currentDriverKo === '' && result.keyEventsKo.length === 0;
}
