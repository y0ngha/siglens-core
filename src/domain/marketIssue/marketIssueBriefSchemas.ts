import { MARKET_WRAP_ISSUE_KINDS } from '@/domain/marketWrap/constants';
import type { ResponseJsonSchema } from '@/domain/types';

/**
 * @internal
 * Structured-output schema for {@link MarketIssueBrief}.
 */
export const MARKET_ISSUE_BRIEF_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        sourceIds: { type: 'array', items: { type: 'string' } },
        koreaImplication: { type: ['string', 'null'] },
    },
    required: ['title', 'summary', 'sourceIds', 'koreaImplication'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link MarketIssueBriefReview}.
 */
export const MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        verdict: { type: 'string', enum: ['pass', 'fail'] },
        issues: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    where: {
                        type: 'string',
                        enum: ['title', 'summary', 'koreaImplication'],
                    },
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
