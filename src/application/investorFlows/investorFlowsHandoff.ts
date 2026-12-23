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
    assembleInvestorFlowsRun,
    completeInvestorFlowsRun,
} from '@/application/investorFlows/investorFlowsRun';
import type {
    InvestorFlowsHandoffDone,
    InvestorFlowsHandoffOptions,
    PrepareInvestorFlowsHandoffResult,
} from '@/application/investorFlows/types';
import { DEFAULT_ANALYSIS_LOCALE } from '@/domain/analysis/outputLocale';
import { INVESTOR_FLOWS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { InvestorFlowsScorecard } from '@/domain/types';

/**
 * Builds the investor-flows analysis prompt without calling a model, for a consumer whose own
 * model writes the reply.
 *
 * The prompt is the one `runInvestorFlowsAnalysis` sends for the same inputs. No cache is
 * read or written and no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`.
 *
 * @param options - Snapshot provider and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema, the state and the scorecard the
 *   prompt states, `no_data` when there is nothing to interpret, or `error`
 *   (`fetch_failed`) when the snapshot cannot be fetched.
 */
export async function prepareInvestorFlowsHandoff(
    options: InvestorFlowsHandoffOptions
): Promise<PrepareInvestorFlowsHandoffResult> {
    const assembled = await assembleInvestorFlowsRun({
        symbol: options.symbol,
        dataProvider: options.dataProvider,
        locale: options.locale ?? DEFAULT_ANALYSIS_LOCALE,
        includeFinraData: options.includeFinraData ?? true,
        includeExchangeLists: options.includeExchangeLists ?? true,
        squeezeContext: options.squeezeContext,
    });
    if (assembled.status !== 'ready') return assembled;
    const { system, prompt, scorecard } = assembled;
    return {
        status: 'ready',
        system,
        prompt,
        responseSchema: INVESTOR_FLOWS_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.investorFlows,
        state: serializeHandoffState('investorFlows', { scorecard }),
        scorecard,
    };
}

function isInvestorFlowsCompletion(
    completion: Record<string, unknown>
): completion is Record<string, unknown> & {
    scorecard: InvestorFlowsScorecard;
} {
    return isHandoffObject(completion.scorecard);
}

/** @internal The investor-flows branch of `completeAnalysisHandoff`. */
export function completeInvestorFlowsHandoff(
    completion: Record<string, unknown>,
    answer: string
): InvestorFlowsHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    if (!isInvestorFlowsCompletion(completion)) return staleHandoffState();
    const { scorecard } = completion;
    return finishHandoffReply<InvestorFlowsHandoffDone>(
        answer,
        INVESTOR_FLOWS_RESPONSE_SCHEMA,
        value => {
            const result = completeInvestorFlowsRun(value);
            return hasModelText(
                result.summaryKo,
                ...result.axisInterpretations.map(item => item.interpretationKo)
            )
                ? {
                      status: 'done',
                      kind: 'investorFlows',
                      result,
                      scorecard,
                  }
                : null;
        }
    );
}
