import type {
    SubmitFundamentalAnalysisFetchError,
    SubmitFundamentalAnalysisOptions,
} from '@/application/fundamental/types';
import { buildFundamentalAnalysisPrompt } from '@/domain/analysis/fundamentalPrompt';
import { normalizeFundamentalAnalysisResponse } from '@/domain/analysis/normalizeFundamental';
import { normalizeFundamentalSnapshot } from '@/domain/analysis/normalizeFundamentalSnapshot';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { fundamentalSystemPrompt } from '@/domain/analysis/systemPrompt';
import { ISO_DATE_PREFIX_LENGTH } from '@/domain/constants/format';
import type { FundamentalDataProvider } from '@/domain/ports/fundamentalDataProvider';
import type {
    CurrencyCode,
    FundamentalAnalysisResponse,
    FundamentalSnapshot,
    Skill,
    Tier,
} from '@/domain/types';

/** @internal Inputs of {@link assembleFundamentalRun}. */
export interface AssembleFundamentalRunInput {
    readonly symbol: string;
    readonly dataProvider: FundamentalDataProvider;
    readonly occurredAt: Date;
    readonly currentPrice: SubmitFundamentalAnalysisOptions['currentPrice'];
    readonly skills: readonly Skill[];
    readonly tier: Tier;
    readonly locale: AnalysisLocale | undefined;
    readonly currency: CurrencyCode | undefined;
}

/** @internal A fundamental run up to the model call. */
export interface AssembledFundamentalRun {
    readonly status: 'ready';
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
}

type ProviderFetchResult =
    | { status: 'ok'; snapshot: FundamentalSnapshot }
    | SubmitFundamentalAnalysisFetchError;

/**
 * Fetch all 13 FMP sub-calls in parallel and normalise them into a
 * {@link FundamentalSnapshot}.
 */
async function fetchProviderData(
    dataProvider: FundamentalDataProvider,
    symbol: string,
    occurredAt: Date
): Promise<ProviderFetchResult> {
    try {
        const [
            profile,
            keyMetricsTtm,
            ratiosTtm,
            cashFlow,
            incomeGrowth,
            financialScores,
            peers,
            analystEstimate,
            gradesConsensus,
            priceTargetConsensus,
            priceTargetSummary,
            earningsReport,
            sectorSnapshot,
        ] = await Promise.all([
            dataProvider.getProfile(symbol),
            dataProvider.getKeyMetricsTtm(symbol),
            dataProvider.getRatiosTtm(symbol),
            dataProvider.getCashFlowStatement(symbol),
            dataProvider.getIncomeStatementGrowth(symbol),
            dataProvider.getFinancialScores(symbol),
            dataProvider.getStockPeers(symbol),
            dataProvider.getAnalystEstimates(symbol),
            dataProvider.getGradesConsensus(symbol),
            dataProvider.getPriceTargetConsensus(symbol),
            dataProvider.getPriceTargetSummary(symbol),
            dataProvider.getEarningsReport(symbol),
            dataProvider.getSectorPerformanceSnapshot(
                occurredAt.toISOString().slice(0, ISO_DATE_PREFIX_LENGTH)
            ),
        ]);

        if (profile === null) {
            return {
                status: 'error',
                code: 'fetch_failed',
                error: `Profile not found for symbol: ${symbol}`,
            };
        }

        const sectorName = profile.sector;
        const sectorHistorical = sectorName
            ? await dataProvider.getHistoricalSectorPerformance(sectorName)
            : [];

        const sectorToday =
            sectorSnapshot.find(s => s.sector === sectorName)
                ?.changesPercentage ?? null;

        const snapshot = normalizeFundamentalSnapshot({
            profile,
            keyMetricsTtm,
            ratiosTtm,
            cashFlow,
            incomeGrowth,
            financialScores,
            peers,
            analystEstimate,
            gradesConsensus,
            priceTargetConsensus,
            priceTargetSummary,
            nextEarningsAt: earningsReport?.earningsDate ?? null,
            sectorTodayChangePct: sectorToday,
            sectorHistorical: sectorHistorical.map(h => ({
                date: h.date,
                changePct: h.changesPercentage,
            })),
        });

        return { status: 'ok', snapshot };
    } catch (error) {
        console.error('[RunFundamental] Provider fetch failed:', error);
        return { status: 'error', code: 'fetch_failed', error: String(error) };
    }
}

/**
 * Resolves the optional `currentPrice` enrichment. A lazy getter that rejects
 * (quote provider outage) degrades to "no price" — the price only feeds the
 * target-upside line, so it must never fail an analysis whose provider data
 * was already fetched.
 */
async function resolveCurrentPriceOption(
    currentPrice: SubmitFundamentalAnalysisOptions['currentPrice']
): Promise<number | null | undefined> {
    if (typeof currentPrice !== 'function') return currentPrice;
    try {
        return await currentPrice();
    } catch (error) {
        console.error(
            '[RunFundamental] currentPrice getter failed; continuing without it:',
            error
        );
        return undefined;
    }
}

/**
 * @internal Fetches the provider data and builds the prompt of a fundamental analysis. Makes
 * no model call and touches no cache.
 */
export async function assembleFundamentalRun(
    input: AssembleFundamentalRunInput
): Promise<AssembledFundamentalRun | SubmitFundamentalAnalysisFetchError> {
    const { symbol, occurredAt } = input;
    const providerData = await fetchProviderData(
        input.dataProvider,
        symbol,
        occurredAt
    );
    if (providerData.status === 'error') return providerData;
    // `currentPrice` may be a lazy getter — resolved here,
    // only after the caller's cache-hit early return, so a
    // cache HIT never pays for the caller's quote fetch. Invalid (non-finite
    // / <= 0 — a quote failure renders `0` in this codebase, never a real
    // price) is treated as absent so `## Derived Metrics`'s price-relative
    // lines fall back to `N/A` rather than computing against a bad number.
    const resolvedCurrentPrice = await resolveCurrentPriceOption(
        input.currentPrice
    );
    const currentPrice =
        typeof resolvedCurrentPrice === 'number' &&
        Number.isFinite(resolvedCurrentPrice) &&
        resolvedCurrentPrice > 0
            ? resolvedCurrentPrice
            : undefined;
    const snapshot =
        currentPrice === undefined
            ? providerData.snapshot
            : { ...providerData.snapshot, currentPrice };

    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const { stable, dynamic } = buildFundamentalAnalysisPrompt(
        symbol,
        snapshot,
        input.skills,
        locale,
        input.currency,
        occurredAt,
        gatedSkillCapForTier(input.tier)
    );
    // Design C: the always-on skill digest (`stable`) folds into SYSTEM so
    // providers with a stable-system cache hit amortise the cost.
    const system = stable
        ? `${fundamentalSystemPrompt(locale)}\n\n${stable}`
        : fundamentalSystemPrompt(locale);
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale, 'localized')}`;

    return { status: 'ready', system, prompt };
}

/** @internal The finished analysis from the model's parsed reply. */
export function completeFundamentalRun(
    rawResult: unknown
): FundamentalAnalysisResponse {
    return normalizeFundamentalAnalysisResponse(rawResult);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyFundamentalAnalysis(
    result: FundamentalAnalysisResponse
): boolean {
    return (
        result.overallConclusionKo === '' &&
        result.categoryAssessments.length === 0
    );
}
