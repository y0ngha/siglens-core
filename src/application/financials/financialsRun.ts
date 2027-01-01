import type { SubmitFinancialsAnalysisFetchError } from '@/application/financials/types';
import { buildFinancialsAnalysisPrompt } from '@/domain/analysis/financialsPrompt';
import { computeFinancialsScorecard } from '@/domain/analysis/financialsScorecard';
import { normalizeFinancialsAnalysisResponse } from '@/domain/analysis/normalizeFinancials';
import { normalizeFinancialsSnapshot } from '@/domain/analysis/normalizeFinancialsSnapshot';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { financialsSystemPrompt } from '@/domain/analysis/systemPrompt';
import type { FinancialStatementsProvider } from '@/domain/ports/financialStatementsProvider';
import type {
    FinancialsAnalysisResponse,
    FinancialsSnapshot,
    Skill,
    StatementPeriod,
    Tier,
} from '@/domain/types';

/** @internal Default statement period when the caller omits `period`. */
export const DEFAULT_FINANCIALS_PERIOD: StatementPeriod = 'annual';
/** @internal Default number of fiscal periods to fetch per statement. */
export const DEFAULT_FINANCIALS_LIMIT = 5;

/** @internal Inputs of {@link assembleFinancialsRun}. */
export interface AssembleFinancialsRunInput {
    readonly symbol: string;
    readonly dataProvider: FinancialStatementsProvider;
    readonly period: StatementPeriod;
    readonly limit: number;
    readonly skills: readonly Skill[];
    readonly tier: Tier;
    readonly locale: AnalysisLocale | undefined;
}

/** @internal A financials run up to the model call. */
export interface AssembledFinancialsRun {
    readonly status: 'ready';
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
}

type ProviderFetchResult =
    | { status: 'ok'; snapshot: FinancialsSnapshot }
    | SubmitFinancialsAnalysisFetchError;

/**
 * Fetch all six financial-statement sub-calls in parallel and normalise them
 * into a {@link FinancialsSnapshot}.
 */
async function fetchProviderData(
    dataProvider: FinancialStatementsProvider,
    symbol: string,
    period: StatementPeriod,
    limit: number
): Promise<ProviderFetchResult> {
    try {
        const [
            income,
            balance,
            cashFlow,
            incomeGrowth,
            financialGrowth,
            cashFlowGrowth,
        ] = await Promise.all([
            dataProvider.getIncomeStatements(symbol, period, limit),
            dataProvider.getBalanceSheets(symbol, period, limit),
            dataProvider.getCashFlowStatements(symbol, period, limit),
            dataProvider.getIncomeStatementGrowths(symbol, period, limit),
            dataProvider.getFinancialGrowths(symbol, period, limit),
            dataProvider.getCashFlowGrowths(symbol, period, limit),
        ]);

        const snapshot = normalizeFinancialsSnapshot({
            income,
            balance,
            cashFlow,
            incomeGrowth,
            financialGrowth,
            cashFlowGrowth,
        });

        return { status: 'ok', snapshot };
    } catch (error) {
        console.error('[RunFinancials] Provider fetch failed:', error);
        return { status: 'error', code: 'fetch_failed', error: String(error) };
    }
}

/**
 * @internal Fetches the statements and builds the prompt of a financials analysis. Makes no
 * model call and touches no cache.
 */
export async function assembleFinancialsRun(
    input: AssembleFinancialsRunInput
): Promise<AssembledFinancialsRun | SubmitFinancialsAnalysisFetchError> {
    const { symbol } = input;
    const providerData = await fetchProviderData(
        input.dataProvider,
        symbol,
        input.period,
        input.limit
    );
    if (providerData.status === 'error') return providerData;
    const { snapshot } = providerData;

    // scorecard is a local variable — no Redis meta write needed (invariant 1).
    const scorecard = computeFinancialsScorecard(snapshot);
    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const { stable, dynamic } = buildFinancialsAnalysisPrompt(
        symbol,
        snapshot,
        scorecard,
        input.skills,
        locale,
        gatedSkillCapForTier(input.tier)
    );
    // Design C: the always-on skill digest (`stable`) folds into SYSTEM so
    // providers with a stable-system cache hit amortise the cost.
    const system = stable
        ? `${financialsSystemPrompt(locale)}\n\n${stable}`
        : financialsSystemPrompt(locale);
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale, 'localized')}`;

    return { status: 'ready', system, prompt };
}

/** @internal The finished analysis from the model's parsed reply. */
export function completeFinancialsRun(
    rawResult: unknown
): FinancialsAnalysisResponse {
    return normalizeFinancialsAnalysisResponse(rawResult);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyFinancialsAnalysis(
    result: FinancialsAnalysisResponse
): boolean {
    return (
        result.overallConclusionKo === '' && result.axisAssessments.length === 0
    );
}
