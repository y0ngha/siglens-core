import { isEmptyAnalysis } from '@/application/market/peekAnalysisCache';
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
import {
    TECHNICAL_RESPONSE_SCHEMA,
    defaultableResponseKeys,
} from '@/domain/analysis/responseSchemas';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { DEFAULT_TIER, TIER_CONFIG, isTimeframeAllowed } from '@/domain/tier';
import type { PatternTargetGeometry, Timeframe } from '@/domain/types';
import { normalizeJsonResponse } from '@/infrastructure/ai/normalizeJsonResponse';
import { PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

/**
 * Shape version of the stored state. Raise it when {@link TechnicalCompletion} or the
 * post-processing that reads it changes, so a state written before a deploy is refused
 * instead of being finished by code that expects another shape.
 */
const HANDOFF_STATE_VERSION = 1;

/**
 * Longest answer accepted. A full analysis is well under 30,000 characters; the bound only
 * keeps a runaway or hostile reply from being parsed, stored and returned.
 */
const MAX_ANSWER_CHARS = 100_000;

const TOO_LONG_REASON = `The answer is longer than ${MAX_ANSWER_CHARS} characters.`;
const NOT_AN_OBJECT_REASON = 'The answer must be one JSON object.';
const EMPTY_ANSWER_REASON =
    'The answer holds no analysis. Fill in the fields of the response schema.';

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

interface StoredHandoffState {
    readonly stateVersion: number;
    readonly promptVersion: string;
    readonly completion: SerializedCompletion;
}

function serializeState({
    postProcess,
    computed,
}: TechnicalCompletion): string {
    const { patternGeometries, skills, ...rest } = postProcess;
    return JSON.stringify({
        stateVersion: HANDOFF_STATE_VERSION,
        promptVersion: PROMPT_TEMPLATE_VERSION,
        completion: {
            // The skill text is only read while building the prompt and is by far the largest
            // part of a skill.
            postProcess: {
                ...rest,
                skills: skills.map(skill => ({ ...skill, content: '' })),
            },
            patternGeometries: [...patternGeometries],
            computed,
        },
    } satisfies StoredHandoffState);
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether `value` has a JSON schema `type` (one name, or a list of accepted names). */
function hasSchemaType(value: unknown, type: unknown): boolean {
    const names: readonly unknown[] = Array.isArray(type) ? type : [type];
    const actual =
        value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    return names.includes(actual);
}

/**
 * The top-level fields of `answer` whose type is not the schema's. A provider that enforces
 * the schema never sends one, but the writer here is not ours: without this check a
 * mistyped field would be read as empty and the analysis would silently lose it.
 */
function mistypedFields(answer: Record<string, unknown>): string[] {
    return Object.entries(TECHNICAL_RESPONSE_SCHEMA.properties)
        .filter(
            ([key, { type }]) =>
                Object.hasOwn(answer, key) && !hasSchemaType(answer[key], type)
        )
        .map(([key]) => key);
}

/** The parsed answer, or why it cannot be read as one. */
type ParsedAnswer =
    | { readonly ok: true; readonly value: Record<string, unknown> }
    | { readonly ok: false; readonly reason: string };

function parseAnswer(answer: string): ParsedAnswer {
    if (answer.length > MAX_ANSWER_CHARS) {
        return { ok: false, reason: TOO_LONG_REASON };
    }
    let value: unknown;
    try {
        value = JSON.parse(
            normalizeJsonResponse(
                answer,
                TECHNICAL_RESPONSE_SCHEMA,
                defaultableResponseKeys(TECHNICAL_RESPONSE_SCHEMA)
            )
        );
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return { ok: false, reason: error.message };
    }
    if (!isObject(value)) return { ok: false, reason: NOT_AN_OBJECT_REASON };
    const mistyped = mistypedFields(value);
    return mistyped.length === 0
        ? { ok: true, value }
        : {
              ok: false,
              reason: `These fields do not have the type the response schema gives them: ${mistyped.join(', ')}`,
          };
}

/** The completion a state string holds, or `null` when this version cannot finish it. */
function parseState(state: string): TechnicalCompletion | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(state);
    } catch {
        return null;
    }
    if (
        !isObject(parsed) ||
        parsed.stateVersion !== HANDOFF_STATE_VERSION ||
        parsed.promptVersion !== PROMPT_TEMPLATE_VERSION ||
        !isObject(parsed.completion) ||
        !isObject(parsed.completion.postProcess) ||
        !isObject(parsed.completion.computed) ||
        !Array.isArray(parsed.completion.patternGeometries)
    ) {
        return null;
    }
    // Only `serializeState` writes this string and the consumer keeps it on its server; both
    // versions match and every part is there, so the shape is the one this module wrote.
    const completion = parsed.completion as unknown as SerializedCompletion;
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
        promptVersion: PROMPT_TEMPLATE_VERSION,
        state: serializeState(completion),
        dataAsOf: completion.computed.dataAsOf,
        skillsDegraded,
    };
}

/**
 * Finishes a reply written for {@link prepareAnalysisHandoff} exactly as `runAnalysis`
 * finishes its own model's reply: the same validation, reconciliation and computed fields.
 *
 * Nothing is cached: the text comes from a model the caller runs, so storing it under a key
 * other users read is not safe.
 *
 * @param state - `AnalysisHandoff.state`, unchanged.
 * @param answer - The model's reply: the JSON object as text, code fence allowed.
 * @param options - Tier used to filter the result; omitted means the free tier.
 * @returns `done` with the finished analysis, `invalid_answer` with the reason when the reply
 *   cannot be used (a corrected one may be sent with the same state), or `stale_state` when
 *   the prompt has to be prepared again.
 */
export function completeAnalysisHandoff(
    state: string,
    answer: string,
    options: CompleteAnalysisHandoffOptions = {}
): CompleteAnalysisHandoffResult {
    const completion = parseState(state);
    if (completion === null) return { status: 'stale_state' };

    const parsed = parseAnswer(answer);
    if (!parsed.ok) {
        return { status: 'invalid_answer', reason: parsed.reason };
    }
    const { result, modelOutput } = completeTechnicalRun(
        parsed.value,
        completion
    );
    // Judged on what the model wrote: `result` already carries the cards code computed.
    if (isEmptyAnalysis(modelOutput)) {
        return { status: 'invalid_answer', reason: EMPTY_ANSWER_REASON };
    }
    return {
        status: 'done',
        ...filterAnalysisResult(
            result,
            options.tierContext?.tier ?? DEFAULT_TIER,
            options.tierConfig ?? TIER_CONFIG
        ),
        unfilteredResult: result,
    };
}
