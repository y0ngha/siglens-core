import { expect } from 'vitest';
import { HANDOFF_PROMPT_VERSIONS } from '@/application/analysis/handoff';
import type { AnalysisHandoffKind } from '@/application/analysis/types';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import type { ResponseJsonSchema } from '@/domain/types';

/** The stored state, parsed. */
export interface StoredState {
    stateVersion: number;
    kind: string;
    promptVersion: string;
    completion: Record<string, unknown>;
}

export const parseStored = (state: string): StoredState =>
    JSON.parse(state) as StoredState;

/** The emptiest value of a schema property that still has the property's type. */
function emptyOf(property: unknown): unknown {
    const { type } = property as { type: string | readonly string[] };
    if (type.includes('null')) return null;
    if (type === 'array') return [];
    return type === 'object' ? {} : '';
}

/** A reply with every schema key present and nothing in it. */
export const emptyReply = (
    schema: ResponseJsonSchema
): Record<string, unknown> =>
    Object.fromEntries(
        Object.entries(schema.properties).map(([key, property]) => [
            key,
            emptyOf(property),
        ])
    );

/**
 * An empty reply, a missing required field and a mistyped field are refused with a reason,
 * and the same state still takes the good reply afterwards.
 */
export function expectRejectedReplies(
    state: string,
    schema: ResponseJsonSchema,
    reply: Record<string, unknown>,
    requiredStringKey: string
): void {
    const invalid = (answer: string) => completeAnalysisHandoff(state, answer);
    expect(invalid('')).toMatchObject({ status: 'invalid_answer' });
    expect(invalid('[]')).toMatchObject({ status: 'invalid_answer' });
    expect(invalid(JSON.stringify(emptyReply(schema)))).toEqual({
        status: 'invalid_answer',
        reason: expect.stringContaining('holds no analysis'),
    });
    expect(
        invalid(JSON.stringify({ ...reply, [requiredStringKey]: undefined }))
    ).toEqual({
        status: 'invalid_answer',
        reason: expect.stringContaining(requiredStringKey),
    });
    expect(
        invalid(JSON.stringify({ ...reply, [requiredStringKey]: 3 }))
    ).toEqual({
        status: 'invalid_answer',
        reason: expect.stringContaining(requiredStringKey),
    });
    expect(invalid(JSON.stringify(reply))).toMatchObject({ status: 'done' });
}

/**
 * A state this version cannot read, one another version wrote and one holding another kind's
 * completion data are all `stale_state`.
 */
export function expectStaleStates(
    state: string,
    reply: string,
    foreign: {
        kind: AnalysisHandoffKind;
        completion: Record<string, unknown>;
    }
): void {
    const stored = parseStored(state);
    const stale = [
        'not json',
        'null',
        '{}',
        JSON.stringify({ ...stored, stateVersion: 1 }),
        JSON.stringify({ ...stored, promptVersion: 'older' }),
        JSON.stringify({ ...stored, kind: 'unknown' }),
        JSON.stringify({ ...stored, completion: undefined }),
        JSON.stringify({ ...stored, completion: foreign.completion }),
        JSON.stringify({
            ...stored,
            kind: foreign.kind,
            promptVersion: HANDOFF_PROMPT_VERSIONS[foreign.kind],
        }),
    ];
    expect(stale.map(value => completeAnalysisHandoff(value, reply))).toEqual(
        stale.map(() => ({ status: 'stale_state' }))
    );
}
