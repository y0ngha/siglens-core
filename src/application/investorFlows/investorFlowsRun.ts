import type {
    RunInvestorFlowsAnalysisFetchError,
    RunInvestorFlowsAnalysisNoData,
} from '@/application/investorFlows/types';
import { buildInvestorFlowsAnalysisPrompt } from '@/domain/analysis/investorFlowsPrompt';
import { normalizeInvestorFlowsAnalysisResponse } from '@/domain/analysis/normalizeInvestorFlows';
import {
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { investorFlowsSystemPrompt } from '@/domain/analysis/systemPrompt';
import { INVESTOR_FLOWS_AXES } from '@/domain/investorFlows/constants';
import { evaluateInvestorFlows } from '@/domain/investorFlows/evaluateInvestorFlows';
import type { InvestorFlowsDataProvider } from '@/domain/ports/investorFlowsDataProvider';
import type {
    InvestorFlowsAnalysisResponse,
    InvestorFlowsScorecard,
    InvestorFlowsSnapshot,
    SqueezeRiskContext,
} from '@/domain/types';

/** @internal Inputs of {@link assembleInvestorFlowsRun}. */
export interface AssembleInvestorFlowsRunInput {
    readonly symbol: string;
    readonly dataProvider: InvestorFlowsDataProvider;
    readonly locale: AnalysisLocale;
    readonly includeFinraData: boolean;
    readonly includeExchangeLists: boolean;
    readonly squeezeContext: SqueezeRiskContext | undefined;
}

/** @internal An investor-flows run up to the model call. */
export interface AssembledInvestorFlowsRun {
    readonly status: 'ready';
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
    /** The scorecard the prompt states and the model interprets. */
    readonly scorecard: InvestorFlowsScorecard;
}

type SnapshotFetchResult =
    | { status: 'ok'; snapshot: InvestorFlowsSnapshot | null }
    | RunInvestorFlowsAnalysisFetchError;

async function fetchSnapshot(
    dataProvider: InvestorFlowsDataProvider,
    symbol: string
): Promise<SnapshotFetchResult> {
    try {
        return {
            status: 'ok',
            snapshot: await dataProvider.getInvestorFlowsSnapshot(symbol),
        };
    } catch (error) {
        console.error(
            '[RunInvestorFlowsAnalysis] Provider fetch failed:',
            error
        );
        return { status: 'error', code: 'fetch_failed', error: String(error) };
    }
}

/**
 * @internal Fetches the snapshot, scores it and builds the prompt of an investor-flows
 * analysis. Makes no model call and touches no cache.
 */
export async function assembleInvestorFlowsRun(
    input: AssembleInvestorFlowsRunInput
): Promise<
    | AssembledInvestorFlowsRun
    | RunInvestorFlowsAnalysisNoData
    | RunInvestorFlowsAnalysisFetchError
> {
    const { symbol, locale, includeFinraData, includeExchangeLists } = input;
    const fetched = await fetchSnapshot(input.dataProvider, symbol);
    if (fetched.status === 'error') return fetched;
    const { snapshot } = fetched;
    // `no_data` is not cached (INF-10 trade-off): a symbol without data refetches
    // its snapshot on every call. The snapshot provider is the consumer's own
    // cached DB read, so a repeat is cheap, and a negative cache here would
    // hide data that lands after the next 13F/FINRA ingest. Revisit if the
    // provider becomes a remote call.
    if (snapshot === null) return { status: 'no_data' };

    const scorecard = evaluateInvestorFlows(snapshot, {
        includeFinraData,
        includeExchangeLists,
        ...(input.squeezeContext === undefined
            ? {}
            : { squeezeContext: input.squeezeContext }),
    });
    // Cost guard: with every axis insufficient there is nothing to interpret.
    if (INVESTOR_FLOWS_AXES.every(axis => scorecard[axis].score === null)) {
        return { status: 'no_data' };
    }

    // Switched-off sources leave the prompt facts too, not only the scorecard.
    const promptSnapshot: InvestorFlowsSnapshot = {
        ...snapshot,
        ...(includeFinraData ? {} : { shortInterest: null, shortVolume: null }),
        ...(includeExchangeLists ? {} : { thresholdList: null }),
    };
    const { dynamic } = buildInvestorFlowsAnalysisPrompt(
        symbol,
        promptSnapshot,
        scorecard,
        locale
    );
    const system = investorFlowsSystemPrompt(locale, scorecard.market);
    // Restate the output language as the LAST instruction; empty for the default locale.
    const prompt = `${dynamic}${outputLanguageReminder(locale)}`;

    return { status: 'ready', system, prompt, scorecard };
}

/**
 * @internal The finished analysis from the model's reply. The normalizer parses fences and
 * garbage itself; parsing first would let a non-JSON reply throw past that defence. A handoff
 * passes the object it already parsed.
 */
export function completeInvestorFlowsRun(
    reply: unknown
): InvestorFlowsAnalysisResponse {
    return normalizeInvestorFlowsAnalysisResponse(reply);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyInvestorFlowsAnalysis(
    result: InvestorFlowsAnalysisResponse
): boolean {
    return result.summaryKo === '' && result.axisInterpretations.length === 0;
}
