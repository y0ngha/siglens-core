import {
    MARKET_PREOPEN_TOPICS,
    MARKET_WRAP_ISSUE_KINDS,
    MARKET_WRAP_MAX_PARAGRAPHS,
    MARKET_WRAP_TOPICS,
} from '@/domain/marketWrap/constants';
import type { ResponseJsonSchema } from '@/domain/types';

/**
 * @internal
 * Structured-output schema for {@link MarketWrapNarrative}. The reply is the
 * article text only; the title is built by the consumer.
 */
export const MARKET_WRAP_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summary: { type: 'string' },
        paragraphs: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    topic: { type: 'string', enum: [...MARKET_WRAP_TOPICS] },
                    body: { type: 'string' },
                    sourceIds: { type: 'array', items: { type: 'string' } },
                },
                required: ['topic', 'body', 'sourceIds'],
                additionalProperties: false,
            },
        },
    },
    required: ['summary', 'paragraphs'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for the pre-open {@link MarketWrapNarrative}: the same
 * shape as {@link MARKET_WRAP_RESPONSE_SCHEMA} with the pre-open topics.
 */
export const MARKET_PREOPEN_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summary: { type: 'string' },
        paragraphs: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    topic: { type: 'string', enum: [...MARKET_PREOPEN_TOPICS] },
                    body: { type: 'string' },
                    sourceIds: { type: 'array', items: { type: 'string' } },
                },
                required: ['topic', 'body', 'sourceIds'],
                additionalProperties: false,
            },
        },
    },
    required: ['summary', 'paragraphs'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * Values the review schema allows for `where`: `summary` or a paragraph index as
 * a string. A string enum instead of a string-or-integer union keeps the schema
 * inside what strict structured output accepts on every provider.
 */
const REVIEW_WHERE_VALUES: readonly string[] = [
    'summary',
    ...Array.from({ length: MARKET_WRAP_MAX_PARAGRAPHS }, (_, i) => String(i)),
];

/**
 * @internal
 * Structured-output schema for {@link MarketWrapReview}.
 */
export const MARKET_WRAP_REVIEW_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        verdict: { type: 'string', enum: ['pass', 'fail'] },
        issues: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    where: { type: 'string', enum: [...REVIEW_WHERE_VALUES] },
                    kind: {
                        type: 'string',
                        enum: [...MARKET_WRAP_ISSUE_KINDS],
                    },
                    excerpt: { type: 'string' },
                    reason: { type: 'string' },
                },
                required: ['where', 'kind', 'excerpt', 'reason'],
                additionalProperties: false,
            },
        },
    },
    required: ['verdict', 'issues'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;
