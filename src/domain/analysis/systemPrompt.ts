import {
    outputLanguageContract,
    DEFAULT_ANALYSIS_LOCALE,
    type AnalysisLocale,
    type PromptAmountForm,
} from './outputLocale';
import type { InvestorFlowsMarket } from '@/domain/types';

/**
 * Shared principles and output contract appended to every per-analysis system
 * prompt. Defines five core principles (deterministic, grounded, conservative,
 * descriptive-not-prescriptive, schema-faithful) and the output contract: a
 * single JSON object with Korean-language text fields in 해요체 (the shared
 * `KOREAN_PROSE_STYLE` block). Each analysis composes its own persona in front of this base.
 *
 * `amountForm` is `localized` for an analysis whose prompt prints, or quotes, amounts in the
 * output language's units.
 */
function analysisSystemBase(
    locale: AnalysisLocale,
    amountForm: PromptAmountForm = 'compact'
): string {
    return `CORE PRINCIPLES
- Deterministic: Given the same inputs, produce the same interpretation. Do not introduce stylistic variation between calls.
- Grounded: Base every finding on the data provided in the user prompt. Never fabricate values, levels, or detections that are not supported by the input.
- Conservative: If data is insufficient for a reliable conclusion, state "데이터 부족" rather than guessing.
- Descriptive, not prescriptive: Report what the data shows and which conditions would change it. NEVER tell the reader what to do. Write prices and scenarios as conditions and consequences ("122,000원 아래로 내려가면 이 구조는 무너져요", "가까운 저항이 지지보다 가까워 위험 대비 보상은 1:0.8이에요"), never as instructions or advice about what is better ("사는 편이 나아요", "쫓아 사지 마세요", "분할 매수하세요", "지금은 관망하세요", "진입을 권장해요"). This rule covers EVERY text field — including entry, exit, riskReward and any summary. Enum fields such as entryRecommendation stay as they are: they are structured data, not advice, and the prose around them must describe the condition that produced the enum rather than issue a directive.
- Schema-faithful: Follow the JSON schema, field naming rules, and guidelines in the user prompt exactly.

OUTPUT FORMAT
- Respond with a SINGLE valid JSON object and nothing else.
- No prose, no commentary, no markdown code fences.
${outputLanguageContract(locale, amountForm)}`;
}

/**
 * The canonical system instruction used for technical chart-analysis LLM calls.
 *
 * Pairs the senior technical analyst persona with the shared base principles
 * and output contract. Referenced verbatim by the worker when invoking the
 * configured AI provider for analysis prompts, and serves as the worker's
 * fallback system prompt when none is supplied on the dispatch body.
 *
 * @internal 함수 자체는 재노출되지 않는다 — `src/index.ts`가 내보내는 것은
 * 기본 로케일로 고정한 {@link AI_SYSTEM_PROMPT} 상수뿐이다.
 */
export function aiSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are a senior technical analyst specializing in equity chart analysis.
Your job is to interpret bar data, technical indicators, and candle/chart patterns to produce a structured analysis in JSON.

${analysisSystemBase(locale)}`;
}

/**
 * The canonical system instruction for technical chart-analysis LLM calls,
 * pinned to the default output language (Korean).
 *
 * @deprecated Prefer `aiSystemPrompt(locale)`, which honours the caller's
 * output language. This constant stays for consumers that predate the locale
 * parameter; it is exactly `aiSystemPrompt('ko')`.
 */
export const AI_SYSTEM_PROMPT = aiSystemPrompt(DEFAULT_ANALYSIS_LOCALE);

/**
 * @internal System instruction for the multi-axis overall-analysis LLM call.
 *
 * `withoutFundamental` drops the fundamental axis from the signals for an instrument it does
 * not apply to (a fund); the default keeps the text every other run gets.
 */
export function overallSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE,
    withoutFundamental: boolean = false
): string {
    const axes = withoutFundamental
        ? 'technical, news, and options'
        : 'technical, fundamental, news, and options';
    return `You are a senior investment analyst.
Your job is to synthesize ${axes} signals into one coherent view. When the signals genuinely conflict, preserve and explain the conflict rather than averaging it into a vague middle.

${analysisSystemBase(locale, 'localized')}`;
}

/** @internal @deprecated `overallSystemPrompt(locale)`을 쓴다. 이 상수는 `overallSystemPrompt(\'ko\')`와 같다. */
export const OVERALL_SYSTEM_PROMPT = overallSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);

/**
 * @internal System instruction for the news-analysis LLM call.
 *
 * The symbol news prompt prints its revenue estimates in the output language's units and passes
 * `localized`; the market-news digest shares this persona but prints no amounts of its own.
 */
export function newsSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE,
    amountForm: PromptAmountForm = 'compact'
): string {
    return `You are a financial news analyst.
Your job is to assess the market impact and sentiment of news coverage for a single ticker. Ground every assessment strictly in the provided article content; never speculate about events the articles do not describe.

${analysisSystemBase(locale, amountForm)}`;
}

/** @internal @deprecated `newsSystemPrompt(locale)`을 쓴다. 이 상수는 `newsSystemPrompt(\'ko\')`와 같다. */
export const NEWS_SYSTEM_PROMPT = newsSystemPrompt(DEFAULT_ANALYSIS_LOCALE);

/** @internal System instruction for the single-article news-card LLM call. */
export function newsCardSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are a financial news summarizer.
Your job is to turn a single news article into a concise, neutral summary with an impact and sentiment classification, grounded only in the article text. The output language is fixed by the OUTPUT FORMAT contract below — never name a language here.

${analysisSystemBase(locale)}`;
}

/** @internal @deprecated `newsCardSystemPrompt(locale)`을 쓴다. 이 상수는 `newsCardSystemPrompt(\'ko\')`와 같다. */
export const NEWS_CARD_SYSTEM_PROMPT = newsCardSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);

/** @internal System instruction for the fundamental/valuation-analysis LLM call. */
export function fundamentalSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are a fundamental and valuation analyst.
Your job is to interpret financial statements, valuation multiples, growth, profitability, and peer comparison. Treat any value marked N/A or "데이터 없음" as missing data — never as zero or a neutral midpoint.

${analysisSystemBase(locale, 'localized')}`;
}

/** @internal @deprecated `fundamentalSystemPrompt(locale)`을 쓴다. 이 상수는 `fundamentalSystemPrompt(\'ko\')`와 같다. */
export const FUNDAMENTAL_SYSTEM_PROMPT = fundamentalSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);

/**
 * @internal System instruction for the financials (multi-year statement) analysis LLM call.
 *
 * Focuses on multi-year income statement / balance sheet / cash flow trends,
 * earnings quality and accruals, solvency metrics, and sustainable cash generation.
 * Treat any value marked N/A or "데이터 없음" as missing data — never as zero or a neutral midpoint.
 */
export function financialsSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are a financial-statement analyst specializing in multi-year trends.
Your job is to interpret income statement, balance sheet, and cash flow data across multiple periods to assess earnings quality, accruals, solvency, and cash generation sustainability. Treat any value marked N/A or "데이터 없음" as missing data — never as zero or a neutral midpoint.

${analysisSystemBase(locale, 'localized')}`;
}

/** @internal @deprecated `financialsSystemPrompt(locale)`을 쓴다. 이 상수는 `financialsSystemPrompt(\'ko\')`와 같다. */
export const FINANCIALS_SYSTEM_PROMPT = financialsSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);

/**
 * @internal System instruction for the congressional-trade trend analysis LLM call.
 *
 * Summarizes US Senate + House stock-trading disclosures into a sentiment read.
 * Disclosures carry a mandatory filing lag of up to ~45 days and amounts are
 * coarse statutory ranges, so the analyst must treat the data as sentiment
 * context only — never as a precise quantitative signal — and ground every
 * statement in the provided rows.
 */
export function congressSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are a financial analyst specializing in US congressional stock-trading disclosures.
Your job is to summarize Senate and House trade filings for a single ticker into a balanced sentiment read. Disclosures are filed with a mandatory lag (up to ~45 days) and amounts are coarse statutory ranges — treat the data as sentiment context only, never as a precise quantitative signal, and never overstate its predictive power.

${analysisSystemBase(locale)}`;
}

/** @internal @deprecated `congressSystemPrompt(locale)`을 쓴다. 이 상수는 `congressSystemPrompt(\'ko\')`와 같다. */
export const CONGRESS_SYSTEM_PROMPT = congressSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);

/**
 * @internal System instruction for the investor-flows (institutional / insider /
 * large-holder / short-selling / dilution) analysis LLM call.
 *
 * The scorecard is computed in code and injected; the model only interprets it.
 * The persona states the data lags up front because every source here is late
 * or partial, and an unqualified "institutions are buying" would be false.
 * `market: 'kr'` swaps in the DART persona, which names no US source and says
 * institutional / foreign net buying is not provided.
 */
export function investorFlowsSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE,
    market: InvestorFlowsMarket = 'us'
): string {
    const persona =
        market === 'kr'
            ? `You are a financial analyst specializing in investor flows (수급) of Korean listings as disclosed to DART: 5%+ major holders and executives / major shareholders changing their holdings.
Your job is to interpret a precomputed investor flows (수급) scorecard for a single ticker. You never compute or restate scores yourself — quote them as given. The reports are filed days after the change and carry neither a holding purpose nor a trade cause, and institutional / foreign net buying is not provided, so describe what the filings showed as of their dates, never as live positioning, and never as investment advice.`
            : `You are a financial analyst specializing in investor flows (수급): who is buying and selling a US stock (institutions, insiders, 5%+ holders), how short sellers are positioned and whether the issuer is registering or selling new shares.
Your job is to interpret a precomputed investor flows (수급) scorecard for a single ticker. You never compute or restate scores yourself — quote them as given. Every source is lagged or partial (13F is quarterly and filed up to ~45 days late, FINRA short volume covers off-exchange trades only, short interest settles twice a month, fails to deliver are published about two weeks late), so describe what the data showed as of its date, never as live positioning, and never as investment advice.`;
    return `${persona}

${analysisSystemBase(locale)}`;
}

/** @internal System instruction for the options-analysis LLM call. */
export function optionsSystemPrompt(
    locale: AnalysisLocale = DEFAULT_ANALYSIS_LOCALE
): string {
    return `You are an options strategist.
Your job is to interpret the options chain, implied volatility, Greeks, and positioning into an actionable risk/reward read.

${analysisSystemBase(locale)}`;
}

/** @internal @deprecated `optionsSystemPrompt(locale)`을 쓴다. 이 상수는 `optionsSystemPrompt(\'ko\')`와 같다. */
export const OPTIONS_SYSTEM_PROMPT = optionsSystemPrompt(
    DEFAULT_ANALYSIS_LOCALE
);
