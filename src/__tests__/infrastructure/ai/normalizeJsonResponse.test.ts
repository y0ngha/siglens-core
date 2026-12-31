import { describe, it, expect } from 'vitest';
import {
    IncompleteJsonResponseError,
    normalizeJsonResponse,
    responseSchemaKeys,
} from '@/infrastructure/ai/normalizeJsonResponse';
import {
    CONGRESS_RESPONSE_SCHEMA,
    FINANCIALS_RESPONSE_SCHEMA,
    FUNDAMENTAL_RESPONSE_SCHEMA,
    INVESTOR_FLOWS_RESPONSE_SCHEMA,
    NEWS_CARD_RESPONSE_SCHEMA,
    NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA,
    NEWS_RESPONSE_SCHEMA,
    OPTIONS_RESPONSE_SCHEMA,
    OVERALL_RESPONSE_SCHEMA,
    OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
    TECHNICAL_RESPONSE_SCHEMA,
    defaultableResponseKeys,
} from '@/domain/analysis/responseSchemas';
import { normalizeOverallAnalysisResponse } from '@/domain/analysis/normalizeOverall';
import {
    normalizeNewsAnalysisResponse,
    normalizeNewsCardAnalysis,
} from '@/domain/analysis/normalizeNews';
import { normalizeFundamentalAnalysisResponse } from '@/domain/analysis/normalizeFundamental';
import { normalizeInvestorFlowsAnalysisResponse } from '@/domain/analysis/normalizeInvestorFlows';

describe('normalizeJsonResponse', () => {
    it('removes json code fence only when both start and end markers are present', () => {
        const result = normalizeJsonResponse('```json\n{ "ok": true }\n```');

        expect(result).toBe('{"ok":true}');
    });

    it('normalizes text extracted from Claude debug JSON with escaped quotes', () => {
        const claudeDebugJson =
            '{"type":"text","text":"```json\\n{\\n  \\"summary\\": \\"analysis\\",\\n  \\"trend\\": \\"bearish\\"\\n}\\n```"}';
        const textBlock = JSON.parse(claudeDebugJson) as { text: string };

        const result = normalizeJsonResponse(textBlock.text);

        expect(result).toBe('{"summary":"analysis","trend":"bearish"}');
    });

    it('normalizes plain JSON without code fence', () => {
        const result = normalizeJsonResponse('\n{ "ok": true }\n');

        expect(result).toBe('{"ok":true}');
    });

    it('salvages JSON with a trailing comma', () => {
        const result = normalizeJsonResponse('{ "summary": "analysis", }');

        expect(result).toBe('{"summary":"analysis"}');
    });

    it('salvages JSON with an unquoted key', () => {
        const result = normalizeJsonResponse('{ trend: "bearish" }');

        expect(result).toBe('{"trend":"bearish"}');
    });

    it('salvages a partial starting json fence', () => {
        const result = normalizeJsonResponse('```json\n{ "ok": true }');

        expect(result).toBe('{"ok":true}');
    });

    it('salvages a partial ending fence', () => {
        const result = normalizeJsonResponse('{ "ok": true }\n```');

        expect(result).toBe('{"ok":true}');
    });

    it('throws on truly unrecoverable input', () => {
        expect(() => normalizeJsonResponse('')).toThrow(SyntaxError);
    });
});

describe('normalizeJsonResponse — complete object followed by extra content', () => {
    it('keeps the first object when the provider streams the JSON twice', () => {
        // DeepSeek Responses API: 41 prewarm units failed with
        // "Unexpected non-whitespace character after JSON" the night it shipped.
        const raw =
            '{"summary":"a","trend":"bullish"}\n{"summary":"a","trend":"bullish"}';
        expect(normalizeJsonResponse(raw)).toBe(
            '{"summary":"a","trend":"bullish"}'
        );
    });

    it('does not turn concatenated objects into an array', () => {
        const raw = '{"a":1}{"b":2}';
        const parsed: unknown = JSON.parse(normalizeJsonResponse(raw));
        expect(Array.isArray(parsed)).toBe(false);
        expect(parsed).toEqual({ a: 1 });
    });

    it('ignores trailing prose that itself contains braces', () => {
        expect(normalizeJsonResponse('{"ok":true} note: {not json}')).toBe(
            '{"ok":true}'
        );
    });

    it('does not count braces inside string values', () => {
        const raw = '{"text":"a } tricky { \\" brace"}\n{"text":"second"}';
        expect(JSON.parse(normalizeJsonResponse(raw))).toEqual({
            text: 'a } tricky { " brace',
        });
    });

    it('still repairs a truncated object instead of returning a nested fragment', () => {
        // A truncated object never closes at depth 0, so the salvage step must not
        // pick an inner complete object; jsonrepair handles it as before.
        const raw =
            '{"summary":"x","keyLevels":{"support":[1,2]},"trend":"bull';
        expect(JSON.parse(normalizeJsonResponse(raw))).toEqual({
            summary: 'x',
            keyLevels: { support: [1, 2] },
            trend: 'bull',
        });
    });
});

describe('normalizeJsonResponse — prose before the object', () => {
    it('does not take a stray brace pair in leading prose as the answer', () => {
        // First-object salvage applies only to text that starts with `{`; otherwise
        // the `{}` in the note would win and the real answer would be dropped.
        const raw = 'Note: {} is empty. {"trend":"bullish"} trailing';
        // Prose-led text keeps the pre-existing path, which may throw; what it must never
        // do is return the stray `{}`.
        let out: string | null = null;
        try {
            out = normalizeJsonResponse(raw);
        } catch {
            out = null;
        }
        expect(out).not.toBe('{}');
    });
});

describe('normalizeJsonResponse — response schema completeness', () => {
    const schema = {
        type: 'object',
        properties: {
            summary: { type: 'string' },
            actionRecommendation: { type: 'object' },
            note: { type: 'string' },
        },
        required: ['summary', 'actionRecommendation'],
    };

    it('returns a reply that carries every required key', () => {
        const raw = '{"summary":"s","actionRecommendation":{"a":1}}';

        expect(normalizeJsonResponse(raw, schema)).toBe(raw);
    });

    it('throws a SyntaxError subclass when a required key is missing', () => {
        const raw = '{"summary":"s"}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            IncompleteJsonResponseError
        );
        expect(() => normalizeJsonResponse(raw, schema)).toThrow(SyntaxError);
        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /actionRecommendation/
        );
    });

    it('rejects a jsonrepair-salvaged truncation that lost a required key', () => {
        // Cut mid-stream: jsonrepair closes the object and the later keys are gone.
        const raw = '{"summary":"s","note":"n"';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            IncompleteJsonResponseError
        );
    });

    it('rejects a stray closing brace that dropped a trailing required key', () => {
        const raw = '{"summary":"s"}, "actionRecommendation":{"a":1}}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(SyntaxError);
    });

    it('rejects a kept head whose discarded tail holds an optional schema key', () => {
        const raw =
            '{"summary":"s","actionRecommendation":{"a":1}}\n"note":"n"}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /lost keys after a stray closing brace: note/
        );
    });

    it('does not mistake a schema key name inside a string value of the tail for a lost key', () => {
        const raw =
            '{"summary":"s","actionRecommendation":{"a":1}}\n{"other":"note","list":["note"]}';

        expect(normalizeJsonResponse(raw, schema)).toBe(
            '{"summary":"s","actionRecommendation":{"a":1}}'
        );
        const asValue =
            '{"summary":"s","actionRecommendation":{"a":1}}\n{"x":"\\"note\\": 1","y":"note"}';
        expect(normalizeJsonResponse(asValue, schema)).toBe(
            '{"summary":"s","actionRecommendation":{"a":1}}'
        );
    });

    it('matches a lost key with whitespace before the colon', () => {
        const raw =
            '{"summary":"s","actionRecommendation":{"a":1}}\n"note"  : "n"}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /lost keys after a stray closing brace: note/
        );
    });

    it('keeps a complete first object followed by a plain second copy', () => {
        const first = '{"summary":"s","actionRecommendation":{"a":1}}';

        expect(normalizeJsonResponse(`${first}\n${first}`, schema)).toBe(first);
    });

    it('does not check keys without a schema, or for a schema with no required list', () => {
        expect(normalizeJsonResponse('{"a":1}')).toBe('{"a":1}');
        expect(normalizeJsonResponse('{"a":1}', { type: 'object' })).toBe(
            '{"a":1}'
        );
        expect(normalizeJsonResponse('{"a":1}', 'not a schema')).toBe(
            '{"a":1}'
        );
    });

    it('skips the check for a non-object root', () => {
        expect(normalizeJsonResponse('[1,2]', schema)).toBe('[1,2]');
    });
});

describe('normalizeJsonResponse — absent nullable required keys', () => {
    // `maybe` is required only because strict mode lists every property; its type
    // admits null. `summary` is required and not nullable.
    const schema = {
        type: 'object',
        properties: {
            summary: { type: 'string' },
            maybe: { type: ['object', 'null'] },
            note: { type: 'string' },
        },
        required: ['summary', 'maybe'],
    };

    it('accepts a complete reply that leaves out a nullable required key, unchanged', () => {
        const raw = '{"summary":"s"}';

        expect(normalizeJsonResponse(raw, schema)).toBe(raw);
    });

    it('still rejects a complete reply that leaves out a non-nullable required key', () => {
        const raw = '{"maybe":null}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /missing required keys: summary$/
        );
    });

    it('still rejects a jsonrepair-salvaged truncation that lost a nullable required key', () => {
        // Cut mid-stream after `note`: the object never closed, so `maybe` may have
        // been about to follow.
        const raw = '{"summary":"s","note":"n"';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /missing required keys: maybe$/
        );
    });

    it('accepts a kept head without the nullable key when the tail does not hold it', () => {
        const head = '{"summary":"s"}';

        expect(normalizeJsonResponse(`${head}\n${head}`, schema)).toBe(head);
    });

    it('still rejects a kept head whose discarded tail holds the nullable key', () => {
        const raw = '{"summary":"s"}, "maybe":{"a":1}}';

        expect(() => normalizeJsonResponse(raw, schema)).toThrow(
            /lost keys after a stray closing brace: maybe$/
        );
    });
});

describe('normalizeJsonResponse — real response schemas', () => {
    // The overall reply as the prompt's JSON example asks for it: no
    // `optionsOiStale`, which core sets from its own context.
    const overallReply = {
        headlineKo: '헤드라인',
        technicalBulletsKo: ['기술'],
        fundamentalBulletsKo: [],
        newsBulletsKo: [],
        optionsBulletsKo: ['옵션'],
        financialsBulletsKo: [],
        integratedConclusionKo: '종합',
        scenarios: [
            {
                name: 'bullish',
                triggerConditionKo: '조건',
                priceRangeKo: '범위',
            },
        ],
        riskFactorsKo: ['리스크'],
    };

    it('accepts an overall reply without optionsOiStale and the normalizer sets it from context', () => {
        const raw = JSON.stringify(overallReply);

        const text = normalizeJsonResponse(raw, OVERALL_RESPONSE_SCHEMA);
        const result = normalizeOverallAnalysisResponse(JSON.parse(text), {
            optionsOiStale: true,
        });

        expect(result.optionsOiStale).toBe(true);
    });

    it('accepts an investor-flows overall reply without optionsOiStale', () => {
        const raw = JSON.stringify({
            ...overallReply,
            investorFlowsBulletsKo: ['수급'],
        });

        expect(
            normalizeJsonResponse(
                raw,
                OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA
            )
        ).toBe(raw);
    });

    it('still rejects an overall reply that leaves out a non-nullable key', () => {
        const { headlineKo: _omitted, ...rest } = overallReply;

        expect(() =>
            normalizeJsonResponse(JSON.stringify(rest), OVERALL_RESPONSE_SCHEMA)
        ).toThrow(IncompleteJsonResponseError);
    });

    it('accepts a previously cached overall entry that still carries optionsOiStale', () => {
        const cached = { ...overallReply, optionsOiStale: true };

        const result = normalizeOverallAnalysisResponse(cached);

        expect(result.headlineKo).toBe('헤드라인');
        // Staleness comes only from the current call's context, never the entry.
        expect(result.optionsOiStale).toBeUndefined();
    });

    // Pins the audit: the only top-level keys exempt from the completeness check on
    // a complete reply. Each one's normalizer reads absent as null.
    it.each([
        ['NEWS_CARD', NEWS_CARD_RESPONSE_SCHEMA, ['bodyKo', 'eventKey']],
        [
            'NEWS_CARD_SAME_LANGUAGE',
            NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA,
            ['eventKey'],
        ],
        ['NEWS', NEWS_RESPONSE_SCHEMA, []],
        ['FUNDAMENTAL', FUNDAMENTAL_RESPONSE_SCHEMA, []],
        ['FINANCIALS', FINANCIALS_RESPONSE_SCHEMA, []],
        ['CONGRESS', CONGRESS_RESPONSE_SCHEMA, []],
        ['INVESTOR_FLOWS', INVESTOR_FLOWS_RESPONSE_SCHEMA, []],
        ['OVERALL', OVERALL_RESPONSE_SCHEMA, []],
        [
            'OVERALL_WITH_INVESTOR_FLOWS',
            OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
            [],
        ],
        ['OPTIONS', OPTIONS_RESPONSE_SCHEMA, []],
        ['TECHNICAL', TECHNICAL_RESPONSE_SCHEMA, ['actionRecommendation']],
    ] as const)(
        '%s schema: nullable required keys',
        (_name, schema, expected) => {
            expect(responseSchemaKeys(schema).nullable).toEqual(expected);
        }
    );
});

describe('responseSchemaKeys', () => {
    it('reads the top-level required, property and nullable-required names', () => {
        expect(
            responseSchemaKeys({
                properties: {
                    a: {},
                    b: {},
                    c: { type: ['string', 'null'] },
                    d: { type: 'null' },
                },
                required: ['a', 7, 'c', 'd', 'e'],
            })
        ).toEqual({
            required: ['a', 'c', 'd', 'e'],
            properties: ['a', 'b', 'c', 'd'],
            nullable: ['c', 'd'],
        });
    });

    it('lists a nullable property only when it is also required', () => {
        expect(
            responseSchemaKeys({
                properties: { a: { type: ['string', 'null'] } },
                required: [],
            }).nullable
        ).toEqual([]);
    });

    it('returns empty lists for anything that is not a schema object', () => {
        expect(responseSchemaKeys(undefined)).toEqual({
            required: [],
            properties: [],
            nullable: [],
        });
    });
});

describe('normalizeJsonResponse — defaultable keys of the real schemas', () => {
    const run = (reply: object, schema: object) =>
        normalizeJsonResponse(
            JSON.stringify(reply),
            schema,
            defaultableResponseKeys(schema)
        );

    const newsReply = {
        currentDriverKo: '금리 동결 기대',
        keyEventsKo: ['실적 발표'],
        upcomingEventsKo: ['FOMC'],
        overallSentiment: 'bullish',
    };

    it('accepts a news reply without overallSentiment and normalizes it to neutral', () => {
        const { overallSentiment: _omitted, ...rest } = newsReply;

        const text = run(rest, NEWS_RESPONSE_SCHEMA);

        expect(normalizeNewsAnalysisResponse(JSON.parse(text))).toEqual({
            ...rest,
            overallSentiment: 'neutral',
        });
    });

    it('accepts a news reply without the event lists, defaulting them to []', () => {
        const text = run(
            { currentDriverKo: '금리', overallSentiment: 'bearish' },
            NEWS_RESPONSE_SCHEMA
        );

        const result = normalizeNewsAnalysisResponse(JSON.parse(text));

        expect(result.keyEventsKo).toEqual([]);
        expect(result.upcomingEventsKo).toEqual([]);
        expect(result.overallSentiment).toBe('bearish');
    });

    it('still rejects a news reply without currentDriverKo', () => {
        const { currentDriverKo: _omitted, ...rest } = newsReply;

        expect(() => run(rest, NEWS_RESPONSE_SCHEMA)).toThrow(
            /missing required keys: currentDriverKo$/
        );
    });

    it('still rejects a news-card reply that leaves out any essential key', () => {
        const card = {
            titleKo: 't',
            bodyKo: null,
            summaryKo: 's',
            sentiment: 'neutral',
            category: 'other',
            priceImpact: 'low',
        };
        for (const key of [
            'summaryKo',
            'sentiment',
            'category',
            'priceImpact',
        ]) {
            const { [key]: _omitted, ...rest } = card as Record<
                string,
                unknown
            >;
            expect(() => run(rest, NEWS_CARD_RESPONSE_SCHEMA)).toThrow(
                IncompleteJsonResponseError
            );
        }
    });

    it('accepts fundamental and overall replies without riskFactorsKo', () => {
        const fundamental = run(
            {
                overallConclusionKo: '결론',
                categoryAssessments: [],
                overallSentiment: 'neutral',
            },
            FUNDAMENTAL_RESPONSE_SCHEMA
        );
        expect(
            normalizeFundamentalAnalysisResponse(JSON.parse(fundamental))
                .riskFactorsKo
        ).toEqual([]);

        const overall = run(
            {
                headlineKo: 'h',
                technicalBulletsKo: [],
                fundamentalBulletsKo: [],
                newsBulletsKo: [],
                optionsBulletsKo: [],
                financialsBulletsKo: [],
                integratedConclusionKo: 'c',
                scenarios: [],
            },
            OVERALL_RESPONSE_SCHEMA
        );
        expect(
            normalizeOverallAnalysisResponse(JSON.parse(overall)).riskFactorsKo
        ).toEqual([]);
    });

    it('accepts an investor-flows reply without dataNotesKo but not without summaryKo', () => {
        const reply = {
            summaryKo: '요약',
            axisInterpretations: [],
            keySignalsKo: [],
            risksKo: [],
        };
        const text = run(reply, INVESTOR_FLOWS_RESPONSE_SCHEMA);
        expect(
            normalizeInvestorFlowsAnalysisResponse(JSON.parse(text)).dataNotesKo
        ).toEqual([]);

        const { summaryKo: _omitted, ...noSummary } = reply;
        expect(() => run(noSummary, INVESTOR_FLOWS_RESPONSE_SCHEMA)).toThrow(
            IncompleteJsonResponseError
        );
    });

    it('does not let a truncated (jsonrepair) reply skip a defaultable key', () => {
        const truncated =
            '{"currentDriverKo":"금리","keyEventsKo":["a"],"upcomingEventsKo":["b"';

        expect(() =>
            normalizeJsonResponse(
                truncated,
                NEWS_RESPONSE_SCHEMA,
                defaultableResponseKeys(NEWS_RESPONSE_SCHEMA)
            )
        ).toThrow(IncompleteJsonResponseError);
    });

    it('accepts a news-card reply without the market-issue keys, normalized to single / other / null', () => {
        const text = run(
            {
                titleKo: 't',
                bodyKo: null,
                summaryKo: 's',
                sentiment: 'neutral',
                category: 'other',
                priceImpact: 'low',
            },
            NEWS_CARD_RESPONSE_SCHEMA
        );

        const card = normalizeNewsCardAnalysis(JSON.parse(text));

        expect(card.scope).toBe('single');
        expect(card.topic).toBe('other');
        expect(card.eventKey).toBeNull();
        expect(defaultableResponseKeys(NEWS_CARD_RESPONSE_SCHEMA)).toEqual([
            'scope',
            'topic',
            'eventKey',
        ]);
    });

    it('exempts the same market-issue keys on a same-language news card', () => {
        expect(
            defaultableResponseKeys(NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA)
        ).toEqual(defaultableResponseKeys(NEWS_CARD_RESPONSE_SCHEMA));
    });

    it('keeps every required key strict for a schema with no defaultable keys', () => {
        expect(defaultableResponseKeys(undefined)).toEqual([]);
        expect(defaultableResponseKeys({})).toEqual([]);
    });

    it('only lists keys the schema actually requires', () => {
        for (const schema of [
            NEWS_RESPONSE_SCHEMA,
            FUNDAMENTAL_RESPONSE_SCHEMA,
            FINANCIALS_RESPONSE_SCHEMA,
            INVESTOR_FLOWS_RESPONSE_SCHEMA,
            OVERALL_RESPONSE_SCHEMA,
            OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
            TECHNICAL_RESPONSE_SCHEMA,
        ]) {
            for (const key of defaultableResponseKeys(schema)) {
                expect(schema.required).toContain(key);
            }
        }
    });
});
