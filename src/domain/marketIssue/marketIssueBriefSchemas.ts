import {
    MARKET_WRAP_ISSUE_KINDS,
    MARKET_WRAP_WITHDRAWN_KIND,
} from '@/domain/marketWrap/constants';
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
 * Structured-output schema for {@link MarketIssueBriefReview}. The property order is the one of
 * `MARKET_WRAP_REVIEW_RESPONSE_SCHEMA`, for the same reason: the reviewer runs without reasoning, so it
 * writes the reason before the kind and the issues before the verdict.
 */
export const MARKET_ISSUE_BRIEF_REVIEW_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        issues: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    where: {
                        type: 'string',
                        enum: ['title', 'summary', 'koreaImplication'],
                    },
                    excerpt: { type: 'string' },
                    reason: { type: 'string' },
                    kind: {
                        type: 'string',
                        enum: [
                            ...MARKET_WRAP_ISSUE_KINDS,
                            MARKET_WRAP_WITHDRAWN_KIND,
                        ],
                    },
                },
                required: ['where', 'excerpt', 'reason', 'kind'],
                additionalProperties: false,
            },
        },
        verdict: { type: 'string', enum: ['pass', 'fail'] },
    },
    required: ['issues', 'verdict'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;
