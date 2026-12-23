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
    assembleCongressRun,
    completeCongressRun,
    DEFAULT_CONGRESS_LIMIT,
} from '@/application/congress/congressRun';
import type {
    CongressHandoffDone,
    CongressHandoffOptions,
    PrepareCongressHandoffResult,
} from '@/application/congress/types';
import { CONGRESS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { DEFAULT_TIER } from '@/domain/tier';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/**
 * Builds the congress analysis prompt without calling a model, for a consumer whose own model
 * writes the reply.
 *
 * The prompt is the one `runCongressTrend` sends for the same inputs. No cache is read or
 * written, no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`.
 *
 * @param options - Data provider and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, `no_trades` when there
 *   is no disclosure, or `error` (`fetch_failed`) when the trades cannot be fetched.
 */
export async function prepareCongressHandoff(
    options: CongressHandoffOptions
): Promise<PrepareCongressHandoffResult> {
    const { skills, skillsDegraded } = await loadSkillsCached();
    const assembled = await assembleCongressRun({
        symbol: options.symbol,
        dataProvider: options.dataProvider,
        limit: options.limit ?? DEFAULT_CONGRESS_LIMIT,
        skills,
        tier: options.tier ?? DEFAULT_TIER,
        locale: options.locale,
    });
    if (assembled.status !== 'ready') return assembled;
    return {
        status: 'ready',
        system: assembled.system,
        prompt: assembled.prompt,
        responseSchema: CONGRESS_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.congress,
        state: serializeHandoffState('congress', {}),
        skillsDegraded,
    };
}

/** @internal The congress branch of `completeAnalysisHandoff`. It stores no completion data. */
export function completeCongressHandoff(
    completion: Record<string, unknown>,
    answer: string
): CongressHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    if (Object.keys(completion).length > 0) return staleHandoffState();
    return finishHandoffReply<CongressHandoffDone>(
        answer,
        CONGRESS_RESPONSE_SCHEMA,
        value => {
            const result = completeCongressRun(value);
            return hasModelText(result.summaryKo, ...result.notableMembersKo)
                ? { status: 'done', kind: 'congress', result }
                : null;
        }
    );
}
