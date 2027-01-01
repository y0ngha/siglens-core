import {
    finishHandoffReply,
    HANDOFF_PROMPT_VERSIONS,
    hasModelText,
    serializeHandoffState,
    staleHandoffState,
} from '@/application/analysis/handoff';
import type {
    HandoffAnswerRejected,
    HandoffStaleState,
} from '@/application/analysis/types';
import { buildTimeframeNotAllowedError } from '@/application/market/types';
import {
    assembleOverallRun,
    completeOverallRun,
    narrowOverallInputs,
    overallResponseSchema,
    resolveFundamentalSkip,
} from '@/application/overall/overallRun';
import type {
    OverallHandoffDone,
    OverallHandoffOptions,
    PrepareOverallHandoffResult,
} from '@/application/overall/types';
import { DEFAULT_TIER, isTimeframeAllowed, TIER_CONFIG } from '@/domain/tier';

/**
 * Builds the overall analysis prompt from finished axis results without calling a model, for a
 * consumer whose own model writes the reply. It runs none of the axes: pass their results in.
 *
 * The prompt is the one `runOverallAnalysis` sends once its axes resolve to these results. No
 * cache is read or written, no usage is recorded and no AI key is needed. Finish the reply
 * with `completeAnalysisHandoff`.
 *
 * @param options - Axis results, market data provider and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or `error` when the
 *   tier may not use the timeframe.
 */
export async function prepareOverallHandoff(
    options: OverallHandoffOptions
): Promise<PrepareOverallHandoffResult> {
    const { symbol, companyName = symbol, timeframe } = options;
    const tier = options.tier ?? DEFAULT_TIER;
    const tierConfig = options.tierConfig ?? TIER_CONFIG;
    if (!isTimeframeAllowed(tier, timeframe, tierConfig)) {
        return {
            status: 'error',
            axis: 'technical',
            error: buildTimeframeNotAllowedError(tier, timeframe, tierConfig),
        };
    }

    const { priorAnalysisCandidates, marketContextBlock } = narrowOverallInputs(
        {
            priorAnalyses: options.priorAnalyses,
            marketContext: options.marketContext,
            timeframe,
            assetClass: options.assetClass,
            session: options.session,
            now: options.now ?? new Date(),
        }
    );
    const optionsOiStale = options.optionsOiStale ?? false;
    const { system, prompt, responseSchema } = await assembleOverallRun({
        symbol,
        companyName,
        technical: options.technical,
        fundamental: options.fundamental,
        news: options.news,
        options: options.options,
        timeframe,
        marketDataProvider: options.marketDataProvider,
        fmpSymbol: options.fmpSymbol,
        priorAnalysisCandidates,
        marketContextBlock,
        optionsOiStale,
        financialsScorecard: options.financialsScorecard,
        investorFlowsScorecard: options.investorFlowsScorecard,
        assetClass: options.assetClass,
        skipFundamental: options.skipFundamental,
        locale: options.locale,
        currency: options.currency,
        krxTickTable: options.krxTickTable,
    });
    return {
        status: 'ready',
        system,
        prompt,
        responseSchema,
        promptVersion: HANDOFF_PROMPT_VERSIONS.overall,
        state: serializeHandoffState('overall', {
            optionsOiStale,
            hasInvestorFlows: options.investorFlowsScorecard !== undefined,
            fundamentalSkipped: resolveFundamentalSkip(options) !== null,
        }),
    };
}

/** @internal The overall branch of `completeAnalysisHandoff`. */
export function completeOverallHandoff(
    completion: Record<string, unknown>,
    answer: string
): OverallHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    const { optionsOiStale, hasInvestorFlows, fundamentalSkipped } = completion;
    if (
        typeof optionsOiStale !== 'boolean' ||
        typeof hasInvestorFlows !== 'boolean' ||
        typeof fundamentalSkipped !== 'boolean'
    ) {
        return staleHandoffState();
    }
    return finishHandoffReply<OverallHandoffDone>(
        answer,
        overallResponseSchema(hasInvestorFlows),
        value => {
            const result = completeOverallRun(value, {
                optionsOiStale,
                fundamentalSkipped,
            });
            return hasModelText(
                result.headlineKo,
                ...result.scenarios.flatMap(scenario => [
                    scenario.triggerConditionKo,
                    scenario.priceRangeKo,
                ])
            )
                ? { status: 'done', kind: 'overall', result }
                : null;
        }
    );
}
