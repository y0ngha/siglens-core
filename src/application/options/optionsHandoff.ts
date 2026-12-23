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
    assembleOptionsRun,
    completeOptionsRun,
    resolveUsableChains,
} from '@/application/options/optionsRun';
import type {
    OptionsHandoffDone,
    OptionsHandoffOptions,
    PrepareOptionsHandoffResult,
} from '@/application/options/types';
import { normalizeOptionsAnalysisResponse } from '@/domain/analysis/normalizeOptions';
import { OPTIONS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { OptionsAnalysisResponse } from '@/domain/types';

/**
 * Builds the options analysis prompt without calling a model, for a consumer whose own model
 * writes the reply.
 *
 * The prompt is the one `runOptionsAnalysis` sends for the same inputs. No cache is read or
 * written, no usage is recorded and no AI key is needed. Finish the reply with
 * `completeAnalysisHandoff`; its `analyzedAt` is the instant of this call (or `options.now`).
 *
 * @param options - Snapshot, expiration and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or
 *   `no_chains_error` when the snapshot has nothing to analyse.
 */
export async function prepareOptionsHandoff(
    options: OptionsHandoffOptions
): Promise<PrepareOptionsHandoffResult> {
    const { symbol, companyName = symbol, snapshot, expirationDate } = options;
    const chains = resolveUsableChains(snapshot, expirationDate);
    if (chains.status === 'no_chains_error') return chains;

    const now = options.now ?? new Date();
    const { system, prompt } = assembleOptionsRun({
        companyName,
        expirationDate,
        snapshot,
        usableChains: chains.usableChains,
        locale: options.locale,
    });
    return {
        status: 'ready',
        system,
        prompt,
        responseSchema: OPTIONS_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.options,
        state: serializeHandoffState('options', {
            analyzedAt: now.toISOString(),
        }),
    };
}

/**
 * Whether the reply holds text of its own. The summary and commentary the normalizer inserts
 * for a missing one are read back from the normalizer and do not count.
 */
function hasOptionsText(result: OptionsAnalysisResponse): boolean {
    const inserted = normalizeOptionsAnalysisResponse(
        { perExpiration: [{ expirationDate: '2000-01-01' }] },
        new Date(0)
    );
    const fallbacks = new Set([
        inserted.summary,
        ...inserted.perExpiration.map(item => item.commentary),
    ]);
    return hasModelText(
        ...[
            result.summary,
            ...result.perExpiration.map(item => item.commentary),
        ].filter(text => !fallbacks.has(text)),
        ...result.signals.map(signal => signal.message)
    );
}

/** @internal The options branch of `completeAnalysisHandoff`. */
export function completeOptionsHandoff(
    completion: Record<string, unknown>,
    answer: string
): OptionsHandoffDone | HandoffAnswerRejected | HandoffStaleState {
    const { analyzedAt } = completion;
    if (typeof analyzedAt !== 'string') return staleHandoffState();
    return finishHandoffReply<OptionsHandoffDone>(
        answer,
        OPTIONS_RESPONSE_SCHEMA,
        value => {
            const result = completeOptionsRun(value, new Date(analyzedAt));
            return hasOptionsText(result)
                ? { status: 'done', kind: 'options', result }
                : null;
        }
    );
}
