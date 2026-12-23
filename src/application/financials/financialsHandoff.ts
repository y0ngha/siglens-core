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
import {
    assembleFinancialsRun,
    completeFinancialsRun,
    DEFAULT_FINANCIALS_LIMIT,
    DEFAULT_FINANCIALS_PERIOD,
} from '@/application/financials/financialsRun';
import type {
    FinancialsHandoffDone,
    FinancialsHandoffOptions,
    PrepareFinancialsHandoffResult,
} from '@/application/financials/types';
import { FINANCIALS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { DEFAULT_TIER } from '@/domain/tier';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/**
 * Builds the financials analysis prompt without calling a model, for a consumer whose own model
 * writes the reply.
 *
 * The prompt is the one `runFinancialsAnalysis` sends for the same inputs. No cache is read or
 * written, no usage is recorded and no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`.
 *
 * @param options - Data provider and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or `error`
 *   (`fetch_failed`) when the data cannot be fetched.
 */
export async function prepareFinancialsHandoff(
    options: FinancialsHandoffOptions
): Promise<PrepareFinancialsHandoffResult> {
    const { skills, skillsDegraded } = await loadSkillsCached();
    const assembled = await assembleFinancialsRun({
        symbol: options.symbol,
        dataProvider: options.dataProvider,
        period: options.period ?? DEFAULT_FINANCIALS_PERIOD,
        limit: options.limit ?? DEFAULT_FINANCIALS_LIMIT,
        skills,
        tier: options.tier ?? DEFAULT_TIER,
        locale: options.locale,
    });
    if (assembled.status === 'error') return assembled;
    return {
        status: 'ready',
        system: assembled.system,
        prompt: assembled.prompt,
        responseSchema: FINANCIALS_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.financials,
        state: serializeHandoffState('financials', {}),
        skillsDegraded,
    };
}

/** @internal The financials branch of `completeAnalysisHandoff`. It stores no completion data. */
export function completeFinancialsHandoff(
    completion: Record<string, unknown>,
    answer: string
): FinancialsHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    if (Object.keys(completion).length > 0) return staleHandoffState();
    return finishHandoffReply<FinancialsHandoffDone>(
        answer,
        FINANCIALS_RESPONSE_SCHEMA,
        value => {
            const result = completeFinancialsRun(value);
            return hasModelText(
                result.overallConclusionKo,
                ...result.axisAssessments.map(item => item.rationaleKo)
            )
                ? { status: 'done', kind: 'financials', result }
                : null;
        }
    );
}
