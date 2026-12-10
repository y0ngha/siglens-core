import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { DEEPSEEK_V4_1_PRO_MODEL } from '@/application/chat/constants';
import type { MarketWrapPrompt } from '@/domain/marketWrap/types';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';

/**
 * @internal
 * One model call of the market wrap-up and the issue brief. Same shape for the
 * writer and the reviewer: the premium DeepSeek model with reasoning on, the
 * server key (the model is a member-class model, so an absent `tier` selects it),
 * and **no provider fallback** — a DeepSeek outage must surface as an error for
 * the caller to retry, not silently move the text to another vendor.
 */
function callModel(
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined
): Promise<string> {
    const full = `${prompt.system}\n\n${prompt.dynamic}`;
    return callAnalysisAi({
        prompt: prompt.dynamic,
        model: DEEPSEEK_V4_1_PRO_MODEL,
        reasoning: true,
        fallbackOnProviderFailure: false,
        system: prompt.system,
        responseSchema,
        seed: analysisSeed(full),
        signal,
        correlationId,
    });
}

/**
 * @internal
 * Runs `callModel` and hands the raw reply to `normalize`, treating a reply that
 * cannot be turned into JSON (`SyntaxError`, which `callAnalysisAi` has already
 * retried once) as the normalizer's empty case. Every other error — provider
 * outage, abort, missing key — propagates.
 *
 * @param logTag - Prefix of the warning logged for an unparseable reply.
 */
export async function callAndNormalize<T>(
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined,
    normalize: (raw: unknown) => T,
    logTag: string
): Promise<T> {
    try {
        return normalize(
            await callModel(prompt, responseSchema, correlationId, signal)
        );
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.warn(logTag, 'Reply was not parseable JSON', {
            correlationId,
            message: error.message,
        });
        return normalize(null);
    }
}
