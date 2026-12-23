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
    assembleFundamentalRun,
    completeFundamentalRun,
} from '@/application/fundamental/fundamentalRun';
import type {
    FundamentalHandoffDone,
    FundamentalHandoffOptions,
    PrepareFundamentalHandoffResult,
} from '@/application/fundamental/types';
import { FUNDAMENTAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { DEFAULT_TIER } from '@/domain/tier';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/**
 * Builds the fundamental analysis prompt without calling a model, for a consumer whose own model
 * writes the reply.
 *
 * The prompt is the one `runFundamentalAnalysis` sends for the same inputs. No cache is read or
 * written, no usage is recorded and no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`.
 *
 * @param options - Data provider and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or `error`
 *   (`fetch_failed`) when the data cannot be fetched.
 */
export async function prepareFundamentalHandoff(
    options: FundamentalHandoffOptions
): Promise<PrepareFundamentalHandoffResult> {
    const { skills, skillsDegraded } = await loadSkillsCached();
    const assembled = await assembleFundamentalRun({
        symbol: options.symbol,
        dataProvider: options.dataProvider,
        occurredAt: options.now ?? new Date(),
        currentPrice: options.currentPrice,
        skills,
        tier: options.tier ?? DEFAULT_TIER,
        locale: options.locale,
        currency: options.currency,
    });
    if (assembled.status === 'error') return assembled;
    return {
        status: 'ready',
        system: assembled.system,
        prompt: assembled.prompt,
        responseSchema: FUNDAMENTAL_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.fundamental,
        state: serializeHandoffState('fundamental', {}),
        skillsDegraded,
    };
}

/** @internal The fundamental branch of `completeAnalysisHandoff`. It stores no completion data. */
export function completeFundamentalHandoff(
    completion: Record<string, unknown>,
    answer: string
): FundamentalHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    if (Object.keys(completion).length > 0) return staleHandoffState();
    return finishHandoffReply<FundamentalHandoffDone>(
        answer,
        FUNDAMENTAL_RESPONSE_SCHEMA,
        value => {
            const result = completeFundamentalRun(value);
            return hasModelText(
                result.overallConclusionKo,
                ...result.categoryAssessments.map(item => item.rationaleKo)
            )
                ? { status: 'done', kind: 'fundamental', result }
                : null;
        }
    );
}
