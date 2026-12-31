import { INVESTOR_FLOWS_AXES } from '@/domain/investorFlows/constants';
import type { ResponseJsonSchema } from '@/domain/types';

/**
 * Canonical JSON Schemas for the structured-output analysis responses.
 *
 * Each schema follows OpenAI strict `json_schema` conventions — every key of
 * `properties` also appears in `required` and `additionalProperties` is `false`.
 * A TS `string | null` field is modelled as `type: ['string', 'null']`, and an
 * optional `field?: T` is modelled as nullable for the same reason. A field that
 * core sets after the reply (server-set) is left out of the schema altogether.
 *
 * @see ResponseJsonSchema
 */

/**
 * Shared `string` enum schema for the three sentiment-direction unions
 * (`NewsSentiment`, `FundamentalSentiment`, `OverallScenarioName`), which
 * currently share the same `'bullish' | 'neutral' | 'bearish'` values. Reused at
 * all five sentiment sites; sharing one object reference is safe because JSON
 * serialization handles shared refs.
 */
const SENTIMENT_SCHEMA = {
    type: 'string',
    enum: ['bullish', 'neutral', 'bearish'],
} as const;

/** What the model decides about a news article, whatever its language. */
const NEWS_CARD_JUDGMENT_PROPERTIES = {
    summaryKo: { type: 'string' },
    sentiment: SENTIMENT_SCHEMA,
    category: {
        type: 'string',
        enum: [
            'earnings',
            'm_and_a',
            'guidance',
            'regulation',
            'macro',
            'product',
            'other',
        ],
    },
    priceImpact: {
        type: 'string',
        enum: ['high', 'medium', 'low', 'negligible'],
    },
    scope: { type: 'string', enum: ['market', 'sector', 'single'] },
    topic: {
        type: 'string',
        enum: [
            'monetary_policy',
            'macro_surprise',
            'fiscal',
            'trade_sanctions',
            'war_conflict',
            'financial_system',
            'market_structure',
            'megacap',
            'crypto',
            'other',
        ],
    },
    eventKey: { type: ['string', 'null'] },
} as const;

/** Every key of {@link NEWS_CARD_JUDGMENT_PROPERTIES}: strict structured output lists them all. */
const NEWS_CARD_JUDGMENT_REQUIRED = [
    'summaryKo',
    'sentiment',
    'category',
    'priceImpact',
    'scope',
    'topic',
    'eventKey',
] as const;

/**
 * @internal
 * Structured-output schema for {@link NewsCardAnalysis} (analysisType `newsCard`)
 * when the article has to be translated.
 *
 * `bodyKo` is TS `string | null`, modelled as nullable. `eventKey` is
 * `string | null` too; `scope`, `topic` and `eventKey` are optional on the
 * interface but required here (strict structured output lists every property),
 * and are defaultable so a reply that omits them still normalizes.
 */
export const NEWS_CARD_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        titleKo: { type: 'string' },
        bodyKo: { type: ['string', 'null'] },
        ...NEWS_CARD_JUDGMENT_PROPERTIES,
    },
    required: ['titleKo', 'bodyKo', ...NEWS_CARD_JUDGMENT_REQUIRED],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * {@link NEWS_CARD_RESPONSE_SCHEMA} without `titleKo` and `bodyKo`, for an article that is
 * already in the output language: `runNewsCardAnalysis` fills both from the source.
 */
export const NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA = {
    type: 'object',
    properties: NEWS_CARD_JUDGMENT_PROPERTIES,
    required: NEWS_CARD_JUDGMENT_REQUIRED,
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link NewsAnalysisResponse} (analysisType `news`).
 */
export const NEWS_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        currentDriverKo: { type: 'string' },
        keyEventsKo: { type: 'array', items: { type: 'string' } },
        upcomingEventsKo: { type: 'array', items: { type: 'string' } },
        overallSentiment: SENTIMENT_SCHEMA,
    },
    required: [
        'currentDriverKo',
        'keyEventsKo',
        'upcomingEventsKo',
        'overallSentiment',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link FundamentalAnalysisResponse}
 * (analysisType `fundamental`). `categoryAssessments` is an array of nested
 * objects, each fully specified with its own `required` / `additionalProperties`.
 */
export const FUNDAMENTAL_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        overallConclusionKo: { type: 'string' },
        categoryAssessments: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    category: {
                        type: 'string',
                        enum: [
                            'valuation',
                            'profitability',
                            'growth',
                            'health',
                            'futureDirection',
                        ],
                    },
                    sentiment: SENTIMENT_SCHEMA,
                    rationaleKo: { type: 'string' },
                },
                required: ['category', 'sentiment', 'rationaleKo'],
                additionalProperties: false,
            },
        },
        riskFactorsKo: { type: 'array', items: { type: 'string' } },
        overallSentiment: SENTIMENT_SCHEMA,
    },
    required: [
        'overallConclusionKo',
        'categoryAssessments',
        'riskFactorsKo',
        'overallSentiment',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for the financials (multi-year statement) analysis response
 * (analysisType `financials`). `axisAssessments` is an array of nested objects covering
 * four statement axes: growth, quality, solvency, and cash generation.
 */
export const FINANCIALS_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        overallConclusionKo: { type: 'string' },
        axisAssessments: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    axis: {
                        type: 'string',
                        enum: ['growth', 'quality', 'solvency', 'cash'],
                    },
                    sentiment: SENTIMENT_SCHEMA,
                    rationaleKo: { type: 'string' },
                },
                required: ['axis', 'sentiment', 'rationaleKo'],
                additionalProperties: false,
            },
        },
        riskFactorsKo: { type: 'array', items: { type: 'string' } },
        overallSentiment: SENTIMENT_SCHEMA,
    },
    required: [
        'overallConclusionKo',
        'axisAssessments',
        'riskFactorsKo',
        'overallSentiment',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for the congressional-trade trend analysis response
 * (analysisType `congress`). A flat object: a Korean summary paragraph, an array
 * of notable-member/trade descriptions, a Korean risk note (disclosure-lag
 * caveats), and an overall directional sentiment.
 */
export const CONGRESS_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summaryKo: { type: 'string' },
        notableMembersKo: { type: 'array', items: { type: 'string' } },
        riskNoteKo: { type: 'string' },
        overallSentiment: SENTIMENT_SCHEMA,
    },
    required: [
        'summaryKo',
        'notableMembersKo',
        'riskNoteKo',
        'overallSentiment',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link InvestorFlowsAnalysisResponse}
 * (investor-flows analysis). `axisInterpretations` is an array of nested objects
 * whose `axis` is one of the five investor flows axes (a Korean response uses
 * only `insider` and `largeHolders`).
 */
export const INVESTOR_FLOWS_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summaryKo: { type: 'string' },
        axisInterpretations: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    axis: { type: 'string', enum: [...INVESTOR_FLOWS_AXES] },
                    interpretationKo: { type: 'string' },
                },
                required: ['axis', 'interpretationKo'],
                additionalProperties: false,
            },
        },
        keySignalsKo: { type: 'array', items: { type: 'string' } },
        risksKo: { type: 'array', items: { type: 'string' } },
        dataNotesKo: { type: 'array', items: { type: 'string' } },
    },
    required: [
        'summaryKo',
        'axisInterpretations',
        'keySignalsKo',
        'risksKo',
        'dataNotesKo',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link OverallAnalysisResponse}
 * (analysisType `overall`). `scenarios` is an array of nested objects.
 *
 * `optionsOiStale` and `analyzedAt` are intentionally omitted: both are server-set
 * (`normalizeOverallAnalysisResponse` writes `optionsOiStale` from its context,
 * `runOverallAnalysis` sets `analyzedAt`), so a model-supplied value would be
 * discarded. Do not add a server-set field back as a nullable required key: the
 * prompt never asks for it, a provider that does not enforce the schema (DeepSeek)
 * leaves it out, and the completeness check in `normalizeJsonResponse` would then
 * reject the whole reply.
 */
export const OVERALL_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        headlineKo: { type: 'string' },
        technicalBulletsKo: { type: 'array', items: { type: 'string' } },
        fundamentalBulletsKo: { type: 'array', items: { type: 'string' } },
        newsBulletsKo: { type: 'array', items: { type: 'string' } },
        optionsBulletsKo: { type: 'array', items: { type: 'string' } },
        financialsBulletsKo: { type: 'array', items: { type: 'string' } },
        integratedConclusionKo: { type: 'string' },
        scenarios: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    name: SENTIMENT_SCHEMA,
                    triggerConditionKo: { type: 'string' },
                    priceRangeKo: { type: 'string' },
                },
                required: ['name', 'triggerConditionKo', 'priceRangeKo'],
                additionalProperties: false,
            },
        },
        riskFactorsKo: { type: 'array', items: { type: 'string' } },
    },
    required: [
        'headlineKo',
        'technicalBulletsKo',
        'fundamentalBulletsKo',
        'newsBulletsKo',
        'optionsBulletsKo',
        'financialsBulletsKo',
        'integratedConclusionKo',
        'scenarios',
        'riskFactorsKo',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * {@link OVERALL_RESPONSE_SCHEMA} plus the `investorFlowsBulletsKo` field, used only
 * when the overall run injected an investor flows (수급) scorecard. Kept separate so the
 * schema every other overall run sends stays byte-identical.
 */
export const OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA = {
    ...OVERALL_RESPONSE_SCHEMA,
    properties: {
        ...OVERALL_RESPONSE_SCHEMA.properties,
        investorFlowsBulletsKo: { type: 'array', items: { type: 'string' } },
    },
    required: [...OVERALL_RESPONSE_SCHEMA.required, 'investorFlowsBulletsKo'],
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Structured-output schema for {@link OptionsAnalysisResponse}
 * (analysisType `options`). `perExpiration` and `signals` are arrays of nested
 * objects.
 *
 * `analyzedAt` is intentionally omitted: it is server-set during normalization
 * (`normalizeOptionsAnalysisResponse`), so any LLM-supplied value is discarded.
 * Asking the model to produce it would only waste output tokens.
 */
export const OPTIONS_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summary: { type: 'string' },
        perExpiration: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    expirationDate: { type: 'string' },
                    commentary: { type: 'string' },
                    tone: {
                        type: 'string',
                        enum: ['bullish', 'bearish', 'neutral', 'cautious'],
                    },
                },
                required: ['expirationDate', 'commentary', 'tone'],
                additionalProperties: false,
            },
        },
        signals: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    kind: {
                        type: 'string',
                        enum: ['bullish', 'bearish', 'neutral', 'volatility'],
                    },
                    message: { type: 'string' },
                },
                required: ['kind', 'message'],
                additionalProperties: false,
            },
        },
    },
    required: ['summary', 'perExpiration', 'signals'],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

// --- CHART / technical analysis response schema ---

/**
 * Shared `string` enum schema for the {@link Trend} union
 * (`'bullish' | 'bearish' | 'neutral'`). Reused at every directional-bias site
 * inside the technical response (top-level `trend`, signals, patterns,
 * strategies, candle patterns); sharing one object reference is safe because
 * JSON serialization handles shared refs.
 */
const TREND_SCHEMA = {
    type: 'string',
    enum: ['bullish', 'bearish', 'neutral'],
} as const;

/**
 * Shared schema for {@link KeyPrice} (`{ label, price }`), used inside each
 * pattern's `keyPrices` array.
 */
const KEY_PRICE_SCHEMA = {
    type: 'object',
    properties: {
        label: { type: 'string' },
        price: { type: 'number' },
    },
    required: ['label', 'price'],
    additionalProperties: false,
} as const;

/**
 * Shared schema for {@link KeyLevel} (`{ price, reason }`), used by the support /
 * resistance arrays and the nullable `poc` field of `keyLevels`.
 */
const KEY_LEVEL_SCHEMA = {
    type: 'object',
    properties: {
        price: { type: 'number' },
        reason: { type: 'string' },
    },
    required: ['price', 'reason'],
    additionalProperties: false,
} as const;

/**
 * Shared schema for {@link PriceScenario} (`{ targets, condition }`), used by the
 * nullable `bullish` / `bearish` sides of `priceTargets`. Each target is a
 * {@link PriceTarget} (`{ price, basis }`).
 */
const PRICE_SCENARIO_SCHEMA = {
    type: ['object', 'null'],
    properties: {
        targets: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    price: { type: 'number' },
                    basis: { type: 'string' },
                },
                required: ['price', 'basis'],
                additionalProperties: false,
            },
        },
        condition: { type: 'string' },
    },
    required: ['targets', 'condition'],
    additionalProperties: false,
} as const;

/**
 * @internal
 * Structured-output schema for {@link AnalysisResponse} — the CHART/technical
 * analysis response (analysisType `technical`).
 *
 * Authored nest-as-is (the response shape is not flattened): every nested
 * object / array-of-object is fully specified recursively with its own
 * `required` / `additionalProperties: false`.
 *
 * Optional TS fields are modelled as nullable so they satisfy strict mode (every
 * `properties` key must appear in `required`):
 *   - `actionRecommendation?` → nullable object (`type: ['object', 'null']`);
 *   - pattern `keyPrices?` / `renderConfig?`,
 *     and every optional `actionRecommendation` field → nullable.
 *
 * `analyzedAt` is intentionally omitted: it is server-set after generation
 * (`completeTechnicalRun` sets `analyzedAt` itself and spreads it over the
 * reconciled result), so any LLM-supplied value is discarded. Asking the model
 * to produce it would only waste output tokens.
 *
 * `actionRecommendation.reconciledLevels` is omitted for the same reason: core
 * writes it only when it corrects the AI's levels, and a model-filled one was
 * shown to readers as that correction.
 *
 * `indicatorResults` is omitted as well: core builds the indicator cards from the
 * prompt's own computed lines, and the strategy cards of the MA and MACD cycles
 * (`computedStrategyResults`), so the model writes neither.
 */
export const TECHNICAL_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        summary: { type: 'string' },
        // Kept for backward compatibility with cached/parsed shapes (and so the model
        // still states its own reading when the rule cannot be measured: short history, no usable
        // ATR or close);
        // core overwrites it with `computeAnalysisTrend`'s value after normalization
        // whenever that can be measured, so the model's pick is then never shown.
        trend: TREND_SCHEMA,
        // `indicatorResults` is not asked for: core builds one card per injected indicator
        // guide from the prompt's computed lines (`buildIndicatorCards`) and drops anything
        // the model writes under that name.
        // Kept for backward compatibility with cached/parsed shapes; core
        // overwrites it with `computeRiskLevel` after normalization, so the
        // model's pick is never shown. The value is a volatility grade (how far price
        // typically moves, not its direction); the prompt and consumers label it so.
        riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
        keyLevels: {
            type: 'object',
            properties: {
                support: { type: 'array', items: KEY_LEVEL_SCHEMA },
                resistance: { type: 'array', items: KEY_LEVEL_SCHEMA },
                poc: { ...KEY_LEVEL_SCHEMA, type: ['object', 'null'] },
            },
            required: ['support', 'resistance', 'poc'],
            additionalProperties: false,
        },
        priceTargets: {
            type: 'object',
            properties: {
                bullish: PRICE_SCENARIO_SCHEMA,
                bearish: PRICE_SCENARIO_SCHEMA,
            },
            required: ['bullish', 'bearish'],
            additionalProperties: false,
        },
        patternSummaries: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    patternName: { type: 'string' },
                    skillName: { type: 'string' },
                    detected: { type: 'boolean' },
                    trend: TREND_SCHEMA,
                    summary: { type: 'string' },
                    keyPrices: {
                        type: ['array', 'null'],
                        items: KEY_PRICE_SCHEMA,
                    },
                    // Id of the `## Chart Pattern Candidates (computed)` block
                    // this pattern was confirmed from;
                    // `null` for a listed pattern the section gave no Candidate
                    // id (the qualified patterns only — not the loose
                    // pre-screener). The prompt lists only those patterns;
                    // with an allow-list core drops any other entry.
                    candidateId: { type: ['string', 'null'] },
                    confidenceWeight: { type: 'number' },
                    renderConfig: {
                        type: ['object', 'null'],
                        properties: {
                            show: { type: 'boolean' },
                            type: {
                                type: 'string',
                                enum: ['line', 'marker', 'region'],
                            },
                            color: { type: 'string' },
                            label: { type: 'string' },
                        },
                        required: ['show', 'type', 'color', 'label'],
                        additionalProperties: false,
                    },
                    // Measured-move anchor for THIS pattern — the app computes 측정 목표가/보수 목표가(50%)
                    // from it; the model never computes a target itself.
                    geometry: {
                        type: ['object', 'null'],
                        properties: {
                            breakoutLevel: { type: 'number' },
                            extremeLevel: { type: 'number' },
                            direction: { type: 'string', enum: ['up', 'down'] },
                            invalidationLevel: { type: ['number', 'null'] },
                        },
                        required: [
                            'breakoutLevel',
                            'extremeLevel',
                            'direction',
                            'invalidationLevel',
                        ],
                        additionalProperties: false,
                    },
                },
                required: [
                    'id',
                    'patternName',
                    'skillName',
                    'detected',
                    'trend',
                    'summary',
                    'keyPrices',
                    'candidateId',
                    'confidenceWeight',
                    'renderConfig',
                    'geometry',
                ],
                additionalProperties: false,
            },
        },
        strategyResults: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    strategyName: { type: 'string' },
                    trend: TREND_SCHEMA,
                    summary: { type: 'string' },
                    confidenceWeight: { type: 'number' },
                    // Ids of the `## Chart Overlay Candidates (computed)`
                    // entries this verdict relies on.
                    candidateIds: { type: 'array', items: { type: 'string' } },
                },
                required: [
                    'id',
                    'strategyName',
                    'trend',
                    'summary',
                    'confidenceWeight',
                    'candidateIds',
                ],
                additionalProperties: false,
            },
        },
        candlePatterns: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    patternName: { type: 'string' },
                    detected: { type: 'boolean' },
                    trend: TREND_SCHEMA,
                    summary: { type: 'string' },
                },
                required: ['id', 'patternName', 'detected', 'trend', 'summary'],
                additionalProperties: false,
            },
        },
        // Ids picked from the `### Trendlines` group of `## Chart Overlay
        // Candidates (computed)`; `resolveChartOverlays`
        // joins these against the offered candidates after the model call.
        trendlineIds: { type: 'array', items: { type: 'string' } },
        actionRecommendation: {
            type: ['object', 'null'],
            properties: {
                positionAnalysis: { type: 'string' },
                entry: { type: 'string' },
                exit: { type: 'string' },
                riskReward: { type: 'string' },
                // Required by the schema, but core overwrites it from the computed plan state
                // (`planState`) after the reply; the model's pick is never shown.
                entryRecommendation: {
                    type: ['string', 'null'],
                    enum: ['enter', 'wait', 'avoid', null],
                },
                entryPrices: {
                    type: ['array', 'null'],
                    items: { type: 'number' },
                },
                stopLoss: { type: ['number', 'null'] },
                takeProfitPrices: {
                    type: ['array', 'null'],
                    items: { type: 'number' },
                },
            },
            required: [
                'positionAnalysis',
                'entry',
                'exit',
                'riskReward',
                'entryRecommendation',
                'entryPrices',
                'stopLoss',
                'takeProfitPrices',
            ],
            additionalProperties: false,
        },
    },
    required: [
        'summary',
        'trend',
        'riskLevel',
        'keyLevels',
        'priceTargets',
        'patternSummaries',
        'strategyResults',
        'candlePatterns',
        'trendlineIds',
        'actionRecommendation',
    ],
    additionalProperties: false,
} as const satisfies ResponseJsonSchema;

/**
 * @internal
 * Required keys of each schema whose absence from an otherwise complete reply is
 * not a reason to discard it: the normalizer for that analysis already reads an
 * absent key as a safe default (`[]` for a list, `neutral` for the news overall
 * sentiment, no overlay ids). The schema sent to the provider is unchanged, so
 * strict-structured providers still emit every key; only the completeness check in
 * `normalizeJsonResponse` stops treating these as fatal when a provider that does
 * not enforce the schema leaves one out.
 *
 * Deliberately absent: every key whose default would be a made-up answer
 * (summaries, headlines, conclusions, the news-card title, summary and labels,
 * technical levels and targets, `currentDriverKo`). Those still fail the check
 * and regenerate.
 *
 * The news card's market-issue keys (`scope`, `topic`, `eventKey`) are listed:
 * their absence reads as `single` / `other` / `null`, the same as the model
 * saying it.
 *
 * Keyed by schema object identity: a copied or spread schema finds no entry and
 * falls back to strict (every required key enforced).
 */
const DEFAULTABLE_KEYS: ReadonlyMap<object, readonly string[]> = new Map<
    object,
    readonly string[]
>([
    [NEWS_CARD_RESPONSE_SCHEMA, ['scope', 'topic', 'eventKey']],
    [NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA, ['scope', 'topic', 'eventKey']],
    [
        NEWS_RESPONSE_SCHEMA,
        ['keyEventsKo', 'upcomingEventsKo', 'overallSentiment'],
    ],
    [FUNDAMENTAL_RESPONSE_SCHEMA, ['riskFactorsKo']],
    [FINANCIALS_RESPONSE_SCHEMA, ['riskFactorsKo']],
    [INVESTOR_FLOWS_RESPONSE_SCHEMA, ['dataNotesKo']],
    [OVERALL_RESPONSE_SCHEMA, ['riskFactorsKo']],
    [OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA, ['riskFactorsKo']],
    [TECHNICAL_RESPONSE_SCHEMA, ['trendlineIds']],
]);

/**
 * @internal
 * The {@link DEFAULTABLE_KEYS} of a canonical response schema; empty for any other
 * schema object (an unknown schema keeps every required key strict).
 */
export function defaultableResponseKeys(schema: unknown): readonly string[] {
    return typeof schema === 'object' && schema !== null
        ? (DEFAULTABLE_KEYS.get(schema) ?? [])
        : [];
}
