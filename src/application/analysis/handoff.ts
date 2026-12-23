import type {
    AnalysisHandoffKind,
    HandoffAnswerRejected,
    HandoffStaleState,
} from '@/application/analysis/types';
import { defaultableResponseKeys } from '@/domain/analysis/responseSchemas';
import type { ResponseJsonSchema } from '@/domain/types';
import { normalizeJsonResponse } from '@/infrastructure/ai/normalizeJsonResponse';
import {
    CONGRESS_PROMPT_TEMPLATE_VERSION,
    FINANCIALS_PROMPT_TEMPLATE_VERSION,
    FUNDAMENTAL_PROMPT_TEMPLATE_VERSION,
    INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION,
    NEWS_PROMPT_TEMPLATE_VERSION,
    OPTIONS_PROMPT_TEMPLATE_VERSION,
    OVERALL_PROMPT_TEMPLATE_VERSION,
    PROMPT_TEMPLATE_VERSION,
} from '@/infrastructure/cache/config';

/**
 * Shape version of the stored state. Raise it when any kind's completion data, or the
 * post-processing that reads it, changes, so a state written before a deploy is refused
 * instead of being finished by code that expects another shape.
 */
const HANDOFF_STATE_VERSION = 2;

/**
 * Longest answer accepted. A full analysis is well under 30,000 characters; the bound only
 * keeps a runaway or hostile reply from being parsed, stored and returned.
 */
const MAX_ANSWER_CHARS = 100_000;

const TOO_LONG_REASON = `The answer is longer than ${MAX_ANSWER_CHARS} characters.`;
const TOO_DEEP_REASON = 'The answer is nested too deeply.';
const NOT_AN_OBJECT_REASON = 'The answer must be one JSON object.';
const EMPTY_ANSWER_REASON =
    'The answer holds no analysis. Fill in the fields of the response schema.';

/** @internal Prompt-template generation of each kind: the one its cache key carries. */
export const HANDOFF_PROMPT_VERSIONS: Readonly<
    Record<AnalysisHandoffKind, string>
> = {
    technical: PROMPT_TEMPLATE_VERSION,
    news: NEWS_PROMPT_TEMPLATE_VERSION,
    options: OPTIONS_PROMPT_TEMPLATE_VERSION,
    fundamental: FUNDAMENTAL_PROMPT_TEMPLATE_VERSION,
    financials: FINANCIALS_PROMPT_TEMPLATE_VERSION,
    congress: CONGRESS_PROMPT_TEMPLATE_VERSION,
    investorFlows: INVESTOR_FLOWS_PROMPT_TEMPLATE_VERSION,
    overall: OVERALL_PROMPT_TEMPLATE_VERSION,
};

/** @internal The parts of a stored state a kind's finishing step reads. */
export interface ParsedHandoffState {
    readonly kind: AnalysisHandoffKind;
    readonly completion: Record<string, unknown>;
}

type ParsedAnswer =
    | { readonly ok: true; readonly value: Record<string, unknown> }
    | { readonly ok: false; readonly reason: string };

/** @internal Whether `value` is a non-array object. */
export function isHandoffObject(
    value: unknown
): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHandoffKind(value: unknown): value is AnalysisHandoffKind {
    return (
        typeof value === 'string' &&
        Object.hasOwn(HANDOFF_PROMPT_VERSIONS, value)
    );
}

/** @internal The state string of one handoff: the kind, both versions and its completion data. */
export function serializeHandoffState(
    kind: AnalysisHandoffKind,
    completion: object
): string {
    return JSON.stringify({
        stateVersion: HANDOFF_STATE_VERSION,
        kind,
        promptVersion: HANDOFF_PROMPT_VERSIONS[kind],
        completion,
    });
}

/**
 * @internal The kind and completion data a state string holds, or `null` when this version
 * cannot finish it. Each kind still checks that the completion has its own shape.
 */
export function parseHandoffState(state: string): ParsedHandoffState | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(state);
    } catch {
        return null;
    }
    if (
        !isHandoffObject(parsed) ||
        parsed.stateVersion !== HANDOFF_STATE_VERSION ||
        !isHandoffKind(parsed.kind) ||
        parsed.promptVersion !== HANDOFF_PROMPT_VERSIONS[parsed.kind] ||
        !isHandoffObject(parsed.completion)
    ) {
        return null;
    }
    return { kind: parsed.kind, completion: parsed.completion };
}

/** @internal The answer for a state that cannot be finished. */
export function staleHandoffState(): HandoffStaleState {
    return { status: 'stale_state' };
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
function mistypedFields(
    answer: Record<string, unknown>,
    schema: ResponseJsonSchema
): string[] {
    return Object.entries(schema.properties ?? {})
        .filter(
            ([key, property]) =>
                Object.hasOwn(answer, key) &&
                !hasSchemaType(
                    answer[key],
                    isHandoffObject(property) ? property.type : undefined
                )
        )
        .map(([key]) => key);
}

function parseAnswer(answer: string, schema: ResponseJsonSchema): ParsedAnswer {
    if (answer.length > MAX_ANSWER_CHARS) {
        return { ok: false, reason: TOO_LONG_REASON };
    }
    let value: unknown;
    try {
        value = JSON.parse(
            normalizeJsonResponse(
                answer,
                schema,
                defaultableResponseKeys(schema)
            )
        );
    } catch (error) {
        // A value nested thousands of levels deep parses but overflows the stack when it is
        // written back, depending on the runtime.
        if (error instanceof RangeError) {
            return { ok: false, reason: TOO_DEEP_REASON };
        }
        if (!(error instanceof SyntaxError)) throw error;
        return { ok: false, reason: error.message };
    }
    if (!isHandoffObject(value)) {
        return { ok: false, reason: NOT_AN_OBJECT_REASON };
    }
    const mistyped = mistypedFields(value, schema);
    return mistyped.length === 0
        ? { ok: true, value }
        : {
              ok: false,
              reason: `These fields do not have the type the response schema gives them: ${mistyped.join(', ')}`,
          };
}

/**
 * @internal Whether any of the texts holds something. A kind's finishing step passes the
 * fields the model writes, so a reply of empty entries is not stored as an analysis.
 */
export function hasModelText(...texts: readonly string[]): boolean {
    return texts.some(text => text.trim() !== '');
}

/**
 * @internal Checks the reply against the kind's response schema and hands it to `finish`.
 *
 * @param answer - The model's reply: the JSON object as text, code fence allowed.
 * @param schema - The kind's canonical response schema object.
 * @param finish - The kind's finishing step; `null` when the reply holds no analysis. It
 *   gets the parsed object: handing a normalizer text again would let its code-fence
 *   stripping cut into backticks inside a string field.
 */
export function finishHandoffReply<TDone>(
    answer: string,
    schema: ResponseJsonSchema,
    finish: (value: Record<string, unknown>) => TDone | null
): TDone | HandoffAnswerRejected {
    const parsed = parseAnswer(answer, schema);
    if (!parsed.ok) {
        return { status: 'invalid_answer', reason: parsed.reason };
    }
    return (
        finish(parsed.value) ?? {
            status: 'invalid_answer',
            reason: EMPTY_ANSWER_REASON,
        }
    );
}
