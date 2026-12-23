import {
    finishHandoffReply,
    HANDOFF_PROMPT_VERSIONS,
    isHandoffObject,
    parseHandoffState,
    serializeHandoffState,
    staleHandoffState,
} from '@/application/analysis/handoff';
import { completeCongressHandoff } from '@/application/congress/congressHandoff';
import { completeFinancialsHandoff } from '@/application/financials/financialsHandoff';
import { completeFundamentalHandoff } from '@/application/fundamental/fundamentalHandoff';
import { completeInvestorFlowsHandoff } from '@/application/investorFlows/investorFlowsHandoff';
import { isEmptyAnalysis } from '@/application/market/peekAnalysisCache';
import { completeNewsHandoff } from '@/application/news/newsHandoff';
import { completeOptionsHandoff } from '@/application/options/optionsHandoff';
import { completeOverallHandoff } from '@/application/overall/overallHandoff';
import {
    assembleTechnicalRun,
    completeTechnicalRun,
    narrowTechnicalInputs,
    type TechnicalCompletion,
} from '@/application/market/technicalRun';
import {
    buildTimeframeNotAllowedError,
    type AnalysisHandoffOptions,
    type CompleteAnalysisHandoffOptions,
    type CompleteAnalysisHandoffResult,
    type PrepareAnalysisHandoffResult,
} from '@/application/market/types';
import { filterAnalysisResult } from '@/domain/analysis/filterAnalysisResult';
import { TECHNICAL_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { DEFAULT_TIER, TIER_CONFIG, isTimeframeAllowed } from '@/domain/tier';
import type { PatternTargetGeometry, Timeframe } from '@/domain/types';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/** {@link TechnicalCompletion} as JSON: the geometry `Map` becomes its entries. */
interface SerializedCompletion {
    readonly postProcess: Omit<
        TechnicalCompletion['postProcess'],
        'patternGeometries'
    >;
    readonly patternGeometries: readonly (readonly [
        string,
        PatternTargetGeometry | null,
    ])[];
    readonly computed: TechnicalCompletion['computed'];
}

function serializeCompletion({
    postProcess,
    computed,
}: TechnicalCompletion): SerializedCompletion {
    const { patternGeometries, skills, ...rest } = postProcess;
    return {
        // The skill text is only read while building the prompt and is by far the largest
        // part of a skill.
        postProcess: {
            ...rest,
            skills: skills.map(skill => ({ ...skill, content: '' })),
        },
        patternGeometries: [...patternGeometries],
        computed,
    };
}

/** The technical completion a stored state holds, or `null` when it has another shape. */
function readCompletion(
    stored: Record<string, unknown>
): TechnicalCompletion | null {
    if (
        !isHandoffObject(stored.postProcess) ||
        !isHandoffObject(stored.computed) ||
        !Array.isArray(stored.patternGeometries)
    ) {
        return null;
    }
    // Only `serializeCompletion` writes this data and the consumer keeps it on its server;
    // both versions and the kind match and every part is there, so the shape is the one this
    // module wrote.
    const completion = stored as unknown as SerializedCompletion;
    return {
        postProcess: {
            ...completion.postProcess,
            patternGeometries: new Map(completion.patternGeometries),
        },
        computed: completion.computed,
    };
}

/**
 * Builds the technical analysis prompt without calling a model, for a consumer whose own
 * model writes the reply (an MCP client on the user's subscription, for example).
 *
 * The prompt is the one `runAnalysis` sends for the same inputs. No cache is read or written,
 * no usage is recorded and no AI key is needed. Finish the reply with
 * {@link completeAnalysisHandoff}.
 *
 * @param symbol - Ticker shown in the prompt and passed to the provider.
 * @param companyName - Name shown in the prompt.
 * @param timeframe - Chart timeframe; the tier must allow it.
 * @param fmpSymbol - Provider symbol when it differs from `symbol`.
 * @param options - Provider, tier and the inputs that shape the prompt.
 * @returns `ready` with the messages, the response schema and the state, or `error` when the
 *   tier may not use the timeframe.
 * @throws If the bars cannot be fetched. A denied timeframe is returned as
 *   `error`, not thrown.
 */
export async function prepareAnalysisHandoff(
    symbol: string,
    companyName: string,
    timeframe: Timeframe,
    fmpSymbol: string | undefined,
    options: AnalysisHandoffOptions
): Promise<PrepareAnalysisHandoffResult> {
    const tier = options.tierContext?.tier ?? DEFAULT_TIER;
    const tierConfig = options.tierConfig ?? TIER_CONFIG;
    if (!isTimeframeAllowed(tier, timeframe, tierConfig)) {
        return {
            status: 'error',
            error: buildTimeframeNotAllowedError(tier, timeframe, tierConfig),
        };
    }
    const { skills, skillsDegraded } = await loadSkillsCached();
    const now = new Date();
    const { system, prompt, completion } = await assembleTechnicalRun({
        symbol,
        companyName,
        timeframe,
        fmpSymbol,
        marketDataProvider: options.marketDataProvider,
        options,
        inputs: narrowTechnicalInputs(timeframe, options, now),
        skills,
        gatedSkillCap: gatedSkillCapForTier(tier),
        now,
    });
    return {
        status: 'ready',
        system,
        prompt,
        responseSchema: TECHNICAL_RESPONSE_SCHEMA,
        promptVersion: HANDOFF_PROMPT_VERSIONS.technical,
        state: serializeHandoffState(
            'technical',
            serializeCompletion(completion)
        ),
        dataAsOf: completion.computed.dataAsOf,
        skillsDegraded,
    };
}

function completeTechnicalHandoff(
    stored: Record<string, unknown>,
    answer: string,
    options: CompleteAnalysisHandoffOptions
): CompleteAnalysisHandoffResult {
    const completion = readCompletion(stored);
    if (completion === null) return staleHandoffState();

    return finishHandoffReply<CompleteAnalysisHandoffResult>(
        answer,
        TECHNICAL_RESPONSE_SCHEMA,
        value => {
            const { result, modelOutput } = completeTechnicalRun(
                value,
                completion
            );
            // Judged on what the model wrote: `result` already carries the cards code computed.
            if (isEmptyAnalysis(modelOutput)) return null;
            return {
                status: 'done',
                kind: 'technical',
                ...filterAnalysisResult(
                    result,
                    options.tierContext?.tier ?? DEFAULT_TIER,
                    options.tierConfig ?? TIER_CONFIG
                ),
                unfilteredResult: result,
            };
        }
    );
}

/**
 * Finishes a reply written for any `prepare…Handoff` function exactly as the matching run
 * function finishes its own model's reply: the same validation, post-processing and computed
 * fields.
 *
 * Nothing is cached: the text comes from a model the caller runs, so storing it under a key
 * other users read is not safe.
 *
 * @param state - The handoff's `state`, unchanged.
 * @param answer - The model's reply: the JSON object as text, code fence allowed.
 * @param options - Tier used to filter a technical result; omitted means the free tier.
 *   The other kinds are not filtered.
 * @returns `done` with the finished analysis and its `kind`, `invalid_answer` with the reason
 *   when the reply cannot be used (a corrected one may be sent with the same state), or
 *   `stale_state` when the prompt has to be prepared again.
 */
export function completeAnalysisHandoff(
    state: string,
    answer: string,
    options: CompleteAnalysisHandoffOptions = {}
): CompleteAnalysisHandoffResult {
    const parsed = parseHandoffState(state);
    if (parsed === null) return staleHandoffState();

    const { kind, completion } = parsed;
    switch (kind) {
        case 'technical':
            return completeTechnicalHandoff(completion, answer, options);
        case 'news':
            return completeNewsHandoff(completion, answer);
        case 'options':
            return completeOptionsHandoff(completion, answer);
        case 'fundamental':
            return completeFundamentalHandoff(completion, answer);
        case 'financials':
            return completeFinancialsHandoff(completion, answer);
        case 'congress':
            return completeCongressHandoff(completion, answer);
        case 'investorFlows':
            return completeInvestorFlowsHandoff(completion, answer);
        case 'overall':
            return completeOverallHandoff(completion, answer);
    }
}
