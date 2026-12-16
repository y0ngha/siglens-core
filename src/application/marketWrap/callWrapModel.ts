import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import {
    DEEPSEEK_V4_1_FLASH_MODEL,
    DEEPSEEK_V4_1_PRO_MODEL,
} from '@/application/chat/constants';
import type { MarketWrapPrompt } from '@/domain/marketWrap/types';
import type { ActiveModelId } from '@/domain/types';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';

/**
 * @internal
 * The model and reasoning switch of one family of article calls. The writer and
 * the reviewer of a family use the same choice.
 */
export interface WrapModelChoice {
    readonly model: ActiveModelId;
    readonly reasoning: boolean;
}

/**
 * @internal
 * The market articles (the wrap-up, the pre-open note and the issue brief, with
 * their reviews): DeepSeek Flash with reasoning off. With reasoning on, one
 * pre-open review spent 379 s and 32K output tokens, and the second review of a
 * rewrite ran into the caller's 12-minute deadline (2026-12-15 and 2026-12-16).
 */
export const MARKET_ARTICLE_MODEL: WrapModelChoice = {
    model: DEEPSEEK_V4_1_FLASH_MODEL,
    reasoning: false,
};

/**
 * @internal
 * The macro explainer and its verifier: the premium DeepSeek model with
 * reasoning on.
 */
export const MACRO_EXPLAINER_MODEL: WrapModelChoice = {
    model: DEEPSEEK_V4_1_PRO_MODEL,
    reasoning: true,
};

/**
 * @internal
 * One model call of the market articles and the macro explainer. Same shape for
 * the writer and the reviewer: the given model and reasoning switch, the server
 * key (an absent `tier` selects it for both models), and **no provider
 * fallback** — a DeepSeek outage must surface as an error for the caller to
 * retry, not silently move the text to another vendor.
 */
function callModel(
    choice: WrapModelChoice,
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined
): Promise<string> {
    const full = `${prompt.system}\n\n${prompt.dynamic}`;
    return callAnalysisAi({
        prompt: prompt.dynamic,
        model: choice.model,
        reasoning: choice.reasoning,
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
 * @param choice - The model and reasoning switch of the call.
 * @param logTag - Prefix of the warning logged for an unparseable reply.
 */
export async function callAndNormalize<T>(
    choice: WrapModelChoice,
    prompt: MarketWrapPrompt,
    responseSchema: unknown,
    correlationId: string,
    signal: AbortSignal | undefined,
    normalize: (raw: unknown) => T,
    logTag: string
): Promise<T> {
    try {
        return normalize(
            await callModel(
                choice,
                prompt,
                responseSchema,
                correlationId,
                signal
            )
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
