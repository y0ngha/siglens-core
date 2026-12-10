import type { ResponseJsonSchema } from '@/domain/types';

/**
 * @internal
 * Structured-output schema for {@link MacroExplainerDraft}.
 */
export const MACRO_EXPLAINER_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        titleKo: { type: 'string' },
        summaryKo: { type: 'string' },
        sections: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    heading: { type: 'string' },
                    body: { type: 'string' },
                    sourceIds: { type: 'array', items: { type: 'string' } },
                },
                required: ['heading', 'body', 'sourceIds'],
                additionalProperties: false,
            },
        },
        sourcesUsed: { type: 'array', items: { type: 'string' } },
    },
    required: ['titleKo', 'summaryKo', 'sections', 'sourcesUsed'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for the verifier's per-sentence verdicts.
 */
export const MACRO_EXPLAINER_VERIFY_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        sentences: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    index: { type: 'integer' },
                    verdict: {
                        type: 'string',
                        enum: ['supported', 'unsupported'],
                    },
                    sourceIds: { type: 'array', items: { type: 'string' } },
                    reason: { type: 'string' },
                },
                required: ['index', 'verdict', 'sourceIds', 'reason'],
                additionalProperties: false,
            },
        },
    },
    required: ['sentences'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;
