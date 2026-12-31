import { describe, it, expect } from 'vitest';
import * as responseSchemaExports from '@/domain/analysis/responseSchemas';
import {
    NEWS_CARD_RESPONSE_SCHEMA,
    NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA,
    NEWS_RESPONSE_SCHEMA,
    FUNDAMENTAL_RESPONSE_SCHEMA,
    OVERALL_RESPONSE_SCHEMA,
    OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
    INVESTOR_FLOWS_RESPONSE_SCHEMA,
    OPTIONS_RESPONSE_SCHEMA,
    TECHNICAL_RESPONSE_SCHEMA,
} from '@/domain/analysis/responseSchemas';
import type {
    InvestorFlowsAnalysisResponse,
    InvestorFlowsAxisId,
    InvestorFlowsAxisInterpretation,
    ActionRecommendation,
    AnalysisResponse,
    AnalysisSignal,
    CandlePatternSummary,
    ChartDisplayType,
    EntryRecommendation,
    FundamentalAnalysisResponse,
    FundamentalCategory,
    FundamentalCategoryAssessment,
    FundamentalSentiment,
    IndicatorGuideResult,
    KeyLevel,
    KeyLevels,
    KeyPrice,
    NewsAnalysisResponse,
    NewsCardAnalysis,
    NewsCategory,
    NewsImpact,
    NewsSentiment,
    OptionsAnalysisResponse,
    OptionsPerExpirationCommentary,
    OptionsSignal,
    OptionsSignalKind,
    OptionsTone,
    OverallAnalysisResponse,
    OverallScenario,
    OverallScenarioName,
    PatternResult,
    PriceScenario,
    PriceTarget,
    PriceTargets,
    RiskLevel,
    ResponseJsonSchema,
    StrategyResult,
    Trend,
    Trendline,
    TrendlinePoint,
} from '@/domain/types';

/**
 * Drift guard helpers.
 *
 * The fixtures below are typed as the actual response interfaces, so TS forces
 * each fixture to carry exactly the interface's required keys. If an interface
 * gains or loses a field, the fixture stops compiling — and the key-set
 * assertions below then break until the schema is updated to match.
 */
const sortedKeys = (obj: object): string[] => Object.keys(obj).toSorted();

const sortedRequired = (schema: ResponseJsonSchema): string[] =>
    schema.required.toSorted();

const propertyKeys = (schema: ResponseJsonSchema): string[] =>
    Object.keys(schema.properties).toSorted();

type NestedSchema = {
    type: 'array';
    items: ResponseJsonSchema;
};

const nestedItems = (
    schema: ResponseJsonSchema,
    key: string
): ResponseJsonSchema => {
    const prop = schema.properties[key] as NestedSchema;
    return prop.items;
};

/**
 * Returns a property's sub-schema as a navigable {@link ResponseJsonSchema}.
 * Used to recurse into nested object-typed properties (e.g. `keyLevels`,
 * `priceTargets`, `actionRecommendation`) whose `type` may be a plain
 * `'object'` or the nullable `['object', 'null']` union.
 */
const objectProp = (
    schema: ResponseJsonSchema,
    key: string
): ResponseJsonSchema => schema.properties[key] as ResponseJsonSchema;

/** Reads the (possibly-union) `type` of a property as a sorted string array. */
const propType = (schema: ResponseJsonSchema, key: string): string[] => {
    const prop = schema.properties[key] as { type: string | readonly string[] };
    return (
        Array.isArray(prop.type) ? [...prop.type] : [prop.type as string]
    ).toSorted();
};

const enumValues = (schema: ResponseJsonSchema, key: string): string[] => {
    const prop = schema.properties[key] as { enum: readonly string[] };
    return prop.enum.toSorted();
};

const nestedEnumValues = (
    itemSchema: ResponseJsonSchema,
    key: string
): string[] => {
    const prop = itemSchema.properties[key] as { enum: readonly string[] };
    return prop.enum.toSorted();
};

/**
 * Reads a nullable enum (`type: ['string', 'null']`) and splits its members into
 * the non-null values (sorted) plus whether `null` is present. A nullable enum
 * must include `null` so the value can actually be null — otherwise the enum
 * contradicts its nullable type. The non-null values are compared against the
 * union's exhaustiveness set.
 */
const nullableEnumValues = (
    itemSchema: ResponseJsonSchema,
    key: string
): { values: string[]; includesNull: boolean } => {
    const prop = itemSchema.properties[key] as {
        enum: readonly (string | null)[];
    };
    return {
        values: prop.enum.filter((v): v is string => v !== null).toSorted(),
        includesNull: prop.enum.includes(null),
    };
};

// Expected enum value sets, encoded inline from the union definitions.

// bullish/neutral/bearish is shared by all three sentiment unions today. Keying a
// Record by each union forces a compile error here if any union gains/loses a
// member, so one shared expected-set stays correct (and the schema must follow).
const SENTIMENT_VALUES = Object.keys({
    bullish: true,
    neutral: true,
    bearish: true,
} satisfies Record<NewsSentiment, true> &
    Record<FundamentalSentiment, true> &
    Record<OverallScenarioName, true>).toSorted();

const NEWS_CATEGORY = Object.keys({
    earnings: true,
    m_and_a: true,
    guidance: true,
    regulation: true,
    macro: true,
    product: true,
    other: true,
} satisfies Record<NewsCategory, true>).toSorted();
const NEWS_IMPACT = Object.keys({
    high: true,
    medium: true,
    low: true,
    negligible: true,
} satisfies Record<NewsImpact, true>).toSorted();
const FUNDAMENTAL_CATEGORY = Object.keys({
    valuation: true,
    profitability: true,
    growth: true,
    health: true,
    futureDirection: true,
} satisfies Record<FundamentalCategory, true>).toSorted();
const OPTIONS_TONE = Object.keys({
    bullish: true,
    bearish: true,
    neutral: true,
    cautious: true,
} satisfies Record<OptionsTone, true>).toSorted();
const OPTIONS_SIGNAL_KIND = Object.keys({
    bullish: true,
    bearish: true,
    neutral: true,
    volatility: true,
} satisfies Record<OptionsSignalKind, true>).toSorted();

// --- Technical-response expected enum value sets ---
const TREND_VALUES = Object.keys({
    bullish: true,
    bearish: true,
    neutral: true,
} satisfies Record<Trend, true>).toSorted();
const RISK_LEVEL_VALUES = Object.keys({
    low: true,
    medium: true,
    high: true,
} satisfies Record<RiskLevel, true>).toSorted();
const CHART_DISPLAY_TYPE_VALUES = Object.keys({
    line: true,
    marker: true,
    region: true,
} satisfies Record<ChartDisplayType, true>).toSorted();
const ENTRY_RECOMMENDATION_VALUES = Object.keys({
    enter: true,
    wait: true,
    avoid: true,
} satisfies Record<EntryRecommendation, true>).toSorted();

/**
 * Every schema the module exports, discovered by name — a schema added later is covered
 * without anyone remembering to list it (an earlier hand-written list of eight missed two
 * of the ten).
 */
const EXPORTED_SCHEMAS = Object.entries(responseSchemaExports)
    .filter(([name]) => name.endsWith('_RESPONSE_SCHEMA'))
    .map(([name, schema]) => ({ name, schema: schema as ResponseJsonSchema }));

/** Child schemas of a node: property values, array items and combinator branches. */
const childSchemas = (
    node: Record<string, unknown>
): Record<string, unknown>[] =>
    [
        ...Object.values((node.properties ?? {}) as Record<string, unknown>),
        node.items,
        ...((node.anyOf ?? []) as unknown[]),
        ...((node.oneOf ?? []) as unknown[]),
        ...((node.allOf ?? []) as unknown[]),
    ].filter(
        (child): child is Record<string, unknown> =>
            typeof child === 'object' && child !== null
    );

/**
 * Strict-mode violations anywhere under `node`, as `path: problem` strings. Every object
 * schema (the root, nested objects, array items) must list each property in `required`
 * and forbid additional properties.
 */
const strictModeProblems = (
    node: Record<string, unknown>,
    path: string
): string[] => {
    const properties = node.properties as Record<string, unknown> | undefined;
    const own =
        properties === undefined
            ? []
            : [
                  ...(node.additionalProperties === false
                      ? []
                      : [`${path}: additionalProperties is not false`]),
                  ...(JSON.stringify(
                      [...((node.required ?? []) as string[])].toSorted()
                  ) === JSON.stringify(Object.keys(properties).toSorted())
                      ? []
                      : [`${path}: required does not list every property`]),
              ];
    return [
        ...own,
        ...childSchemas(node).flatMap((child, i) =>
            strictModeProblems(child, `${path}/${i}`)
        ),
    ];
};

describe('responseSchemas — strict-mode invariants', () => {
    it('discovers the schemas by export name, including the two a hand list once missed', () => {
        const names = EXPORTED_SCHEMAS.map(({ name }) => name);
        expect(names).toContain('FINANCIALS_RESPONSE_SCHEMA');
        expect(names).toContain('CONGRESS_RESPONSE_SCHEMA');
        expect(names.length).toBeGreaterThanOrEqual(10);
    });

    it.each(EXPORTED_SCHEMAS)(
        '$name: every object level lists every property in required and forbids additionalProperties',
        ({ schema }) => {
            expect(schema.type).toBe('object');
            expect(
                strictModeProblems(
                    schema as unknown as Record<string, unknown>,
                    '#'
                )
            ).toEqual([]);
        }
    );

    it('sees a violation nested inside an array item (the walker is not vacuous)', () => {
        const leaky = {
            type: 'object',
            additionalProperties: false,
            required: ['rows'],
            properties: {
                rows: {
                    type: 'array',
                    items: {
                        type: 'object',
                        additionalProperties: false,
                        required: ['a'],
                        properties: {
                            a: { type: 'string' },
                            b: { type: 'string' },
                        },
                    },
                },
            },
        };
        expect(strictModeProblems(leaky, '#')).toEqual([
            '#/0/0: required does not list every property',
        ]);
    });
});

describe('NEWS_CARD_RESPONSE_SCHEMA drift guard', () => {
    const sample: Required<NewsCardAnalysis> = {
        titleKo: '제목',
        bodyKo: null,
        summaryKo: '요약',
        sentiment: 'bullish',
        category: 'earnings',
        priceImpact: 'high',
        scope: 'market',
        topic: 'fiscal',
        eventKey: null,
    };

    it('schema key-set matches the response interface', () => {
        expect(sortedRequired(NEWS_CARD_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
        expect(propertyKeys(NEWS_CARD_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
    });

    it('enum fields match their union value sets', () => {
        expect(enumValues(NEWS_CARD_RESPONSE_SCHEMA, 'sentiment')).toEqual(
            SENTIMENT_VALUES
        );
        expect(enumValues(NEWS_CARD_RESPONSE_SCHEMA, 'category')).toEqual(
            NEWS_CATEGORY
        );
        expect(enumValues(NEWS_CARD_RESPONSE_SCHEMA, 'priceImpact')).toEqual(
            NEWS_IMPACT
        );
        expect(enumValues(NEWS_CARD_RESPONSE_SCHEMA, 'scope')).toEqual([
            'market',
            'sector',
            'single',
        ]);
        expect(enumValues(NEWS_CARD_RESPONSE_SCHEMA, 'topic')).toEqual([
            'crypto',
            'financial_system',
            'fiscal',
            'macro_surprise',
            'market_structure',
            'megacap',
            'monetary_policy',
            'other',
            'trade_sanctions',
            'war_conflict',
        ]);
    });

    it('models the nullable eventKey field as a string|null union', () => {
        const prop = NEWS_CARD_RESPONSE_SCHEMA.properties.eventKey as {
            type: readonly string[];
        };
        expect(prop.type.toSorted()).toEqual(['null', 'string']);
    });

    it('models the nullable bodyKo field as a string|null union', () => {
        const prop = NEWS_CARD_RESPONSE_SCHEMA.properties.bodyKo as {
            type: readonly string[];
        };
        expect(prop.type.toSorted()).toEqual(['null', 'string']);
    });
});

describe('NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA', () => {
    it('is the full card schema without titleKo and bodyKo', () => {
        const {
            titleKo: _title,
            bodyKo: _body,
            ...properties
        } = NEWS_CARD_RESPONSE_SCHEMA.properties;

        expect(NEWS_CARD_SAME_LANGUAGE_RESPONSE_SCHEMA).toEqual({
            ...NEWS_CARD_RESPONSE_SCHEMA,
            properties,
            required: NEWS_CARD_RESPONSE_SCHEMA.required.filter(
                key => key !== 'titleKo' && key !== 'bodyKo'
            ),
        });
    });
});

describe('NEWS_RESPONSE_SCHEMA drift guard', () => {
    const sample: Required<NewsAnalysisResponse> = {
        currentDriverKo: '드라이버',
        keyEventsKo: ['이벤트'],
        upcomingEventsKo: ['예정'],
        overallSentiment: 'neutral',
    };

    it('schema key-set matches the response interface', () => {
        expect(sortedRequired(NEWS_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
        expect(propertyKeys(NEWS_RESPONSE_SCHEMA)).toEqual(sortedKeys(sample));
    });

    it('enum fields match their union value sets', () => {
        expect(enumValues(NEWS_RESPONSE_SCHEMA, 'overallSentiment')).toEqual(
            SENTIMENT_VALUES
        );
    });
});

describe('FUNDAMENTAL_RESPONSE_SCHEMA drift guard', () => {
    const nestedSample: FundamentalCategoryAssessment = {
        category: 'valuation',
        sentiment: 'bullish',
        rationaleKo: '근거',
    };
    const sample: Required<FundamentalAnalysisResponse> = {
        overallConclusionKo: '결론',
        categoryAssessments: [nestedSample],
        riskFactorsKo: ['리스크'],
        overallSentiment: 'bearish',
    };

    it('schema key-set matches the response interface', () => {
        expect(sortedRequired(FUNDAMENTAL_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
        expect(propertyKeys(FUNDAMENTAL_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
    });

    it('nested categoryAssessments schema matches the nested interface', () => {
        const item = nestedItems(
            FUNDAMENTAL_RESPONSE_SCHEMA,
            'categoryAssessments'
        );
        expect(sortedRequired(item)).toEqual(sortedKeys(nestedSample));
        expect(propertyKeys(item)).toEqual(sortedKeys(nestedSample));
        expect(item.additionalProperties).toBe(false);
        expect(nestedEnumValues(item, 'category')).toEqual(
            FUNDAMENTAL_CATEGORY
        );
        expect(nestedEnumValues(item, 'sentiment')).toEqual(SENTIMENT_VALUES);
    });

    it('top-level enum fields match their union value sets', () => {
        expect(
            enumValues(FUNDAMENTAL_RESPONSE_SCHEMA, 'overallSentiment')
        ).toEqual(SENTIMENT_VALUES);
    });
});

describe('OVERALL_RESPONSE_SCHEMA drift guard', () => {
    const nestedSample: OverallScenario = {
        name: 'bullish',
        triggerConditionKo: '조건',
        priceRangeKo: '범위',
    };
    // Required<> forces every OPTIONAL field into the fixture, so a new response
    // field fails the key-set comparison until the schema models it or it is
    // listed below as server-set.
    const sample: Required<OverallAnalysisResponse> = {
        headlineKo: '헤드라인',
        technicalBulletsKo: ['기술'],
        fundamentalBulletsKo: ['펀더'],
        newsBulletsKo: ['뉴스'],
        optionsBulletsKo: ['옵션'],
        financialsBulletsKo: [],
        investorFlowsBulletsKo: ['수급'],
        integratedConclusionKo: '종합',
        scenarios: [nestedSample],
        riskFactorsKo: ['리스크'],
        optionsOiStale: false,
        analyzedAt: '2026-05-30T00:00:00Z',
    };
    // `analyzedAt` (set by `runOverallAnalysis`) and `optionsOiStale` (set by
    // `normalizeOverallAnalysisResponse` from its context) are server-set, never
    // emitted by the LLM — same pattern as `AnalysisResponse.analyzedAt` below.
    // The expected LLM-output key-set is the response's keys minus them.
    const SERVER_SET_KEYS: readonly string[] = ['analyzedAt', 'optionsOiStale'];
    const llmSampleKeys = sortedKeys(sample).filter(
        key => !SERVER_SET_KEYS.includes(key)
    );
    // `investorFlowsBulletsKo` is requested only on investor-flows-integrated runs, so the
    // base schema omits it and the with-investor-flows schema carries it.
    const baseSampleKeys = llmSampleKeys.filter(
        key => key !== 'investorFlowsBulletsKo'
    );

    it('schema key-set matches the response interface (minus the server-set fields and the investor-flows-only field)', () => {
        expect(sortedRequired(OVERALL_RESPONSE_SCHEMA)).toEqual(baseSampleKeys);
        expect(propertyKeys(OVERALL_RESPONSE_SCHEMA)).toEqual(baseSampleKeys);
    });

    it('the with-investor-flows schema carries every response key', () => {
        expect(
            sortedRequired(OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA)
        ).toEqual(llmSampleKeys);
        expect(
            propertyKeys(OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA)
        ).toEqual(llmSampleKeys);
    });

    it('leaves the server-set optionsOiStale out of both overall schemas', () => {
        for (const schema of [
            OVERALL_RESPONSE_SCHEMA,
            OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
        ]) {
            expect(Object.keys(schema.properties)).not.toContain(
                'optionsOiStale'
            );
            expect(schema.required).not.toContain('optionsOiStale');
        }
    });

    it('nested scenarios schema matches the nested interface', () => {
        const item = nestedItems(OVERALL_RESPONSE_SCHEMA, 'scenarios');
        expect(sortedRequired(item)).toEqual(sortedKeys(nestedSample));
        expect(propertyKeys(item)).toEqual(sortedKeys(nestedSample));
        expect(item.additionalProperties).toBe(false);
        expect(nestedEnumValues(item, 'name')).toEqual(SENTIMENT_VALUES);
    });
});

describe('OPTIONS_RESPONSE_SCHEMA drift guard', () => {
    const perExpSample: OptionsPerExpirationCommentary = {
        expirationDate: '2026-06-19',
        commentary: '코멘트',
        tone: 'bullish',
    };
    const signalSample: OptionsSignal = {
        kind: 'volatility',
        message: '신호',
    };
    const sample: Required<OptionsAnalysisResponse> = {
        summary: '요약',
        perExpiration: [perExpSample],
        signals: [signalSample],
        analyzedAt: '2026-05-30T00:00:00Z',
    };

    // `analyzedAt` is server-set during normalization and intentionally absent
    // from the schema (the LLM is never asked to produce it), so the expected
    // LLM-output key-set is the response's keys minus `analyzedAt`. Adding any
    // NEW non-server field to OptionsAnalysisResponse still fails this test
    // until the schema adds it.
    const expectedLlmKeys = Object.keys(sample)
        .filter(key => key !== 'analyzedAt')
        .toSorted();

    it('schema key-set matches the response interface (minus server-set analyzedAt)', () => {
        expect(sortedRequired(OPTIONS_RESPONSE_SCHEMA)).toEqual(
            expectedLlmKeys
        );
        expect(propertyKeys(OPTIONS_RESPONSE_SCHEMA)).toEqual(expectedLlmKeys);
    });

    it('nested perExpiration schema matches the nested interface', () => {
        const item = nestedItems(OPTIONS_RESPONSE_SCHEMA, 'perExpiration');
        expect(sortedRequired(item)).toEqual(sortedKeys(perExpSample));
        expect(propertyKeys(item)).toEqual(sortedKeys(perExpSample));
        expect(item.additionalProperties).toBe(false);
        expect(nestedEnumValues(item, 'tone')).toEqual(OPTIONS_TONE);
    });

    it('nested signals schema matches the nested interface', () => {
        const item = nestedItems(OPTIONS_RESPONSE_SCHEMA, 'signals');
        expect(sortedRequired(item)).toEqual(sortedKeys(signalSample));
        expect(propertyKeys(item)).toEqual(sortedKeys(signalSample));
        expect(item.additionalProperties).toBe(false);
        expect(nestedEnumValues(item, 'kind')).toEqual(OPTIONS_SIGNAL_KIND);
    });
});

describe('TECHNICAL_RESPONSE_SCHEMA drift guard', () => {
    // Each nested fixture is typed as its full interface and supplies every
    // OPTIONAL field too, so the schema must model those keys (nullable under
    // strict mode) or the key-set comparisons below fail.
    // `reading` and `StrategyResult.cycle` are written by core (the cards it computes),
    // never by the model, and `indicatorResults` is not in the schema at all.
    const signalSample: Omit<Required<AnalysisSignal>, 'reading'> = {
        type: 'skill',
        description: '설명',
        strength: 'strong',
        trend: 'bullish',
    };
    const indicatorSample: IndicatorGuideResult = {
        indicatorName: 'RSI',
        signals: [signalSample],
    };
    const keyLevelSample: KeyLevel = { price: 100, reason: '근거' };
    const keyLevelsSample: Required<KeyLevels> = {
        support: [keyLevelSample],
        resistance: [keyLevelSample],
        poc: keyLevelSample,
    };
    const priceTargetSample: PriceTarget = { price: 110, basis: '측정' };
    const priceScenarioSample: PriceScenario = {
        targets: [priceTargetSample],
        condition: '돌파',
    };
    const priceTargetsSample: PriceTargets = {
        bullish: priceScenarioSample,
        bearish: priceScenarioSample,
    };
    const keyPriceSample: KeyPrice = { label: '넥라인', price: 150 };
    const patternSample: Required<PatternResult> = {
        id: 'p1',
        patternName: 'head_and_shoulders',
        skillName: 'hns',
        detected: true,
        trend: 'bearish',
        summary: '요약',
        keyPrices: [keyPriceSample],
        candidateId: 'pattern:head_and_shoulders:1',
        confidenceWeight: 0.8,
        renderConfig: {
            show: true,
            type: 'line',
            color: '#fff',
            label: '라벨',
        },
        geometry: {
            breakoutLevel: 140,
            extremeLevel: 160,
            direction: 'down',
            invalidationLevel: 155,
        },
        baseRate: null,
    };
    const strategySample: Omit<Required<StrategyResult>, 'cycle'> = {
        id: 's1',
        strategyName: 'trend-follow',
        trend: 'bullish',
        summary: '요약',
        confidenceWeight: 0.5,
        candidateIds: ['ew:up:1714521600:6'],
    };
    const candleSample: CandlePatternSummary = {
        id: 'c1',
        patternName: 'hammer',
        detected: true,
        trend: 'bullish',
        summary: '요약',
    };
    const trendlinePointSample: TrendlinePoint = { time: 1, price: 10 };
    const trendlineSample: Trendline = {
        direction: 'ascending',
        start: trendlinePointSample,
        end: { time: 2, price: 20 },
    };
    // `planCheck`, `planState` and `reconciledLevels` are computed by the domain after the model
    // answers and are deliberately absent from the response schema — asking the model to
    // emit a field the domain owns spends tokens and invites it to author the very number
    // the field exists to take away from it (a model-filled `reconciledLevels` was shown
    // to readers as core's correction).
    type LlmAuthoredActionRecommendation = Omit<
        Required<ActionRecommendation>,
        'planCheck' | 'planState' | 'reconciledLevels'
    >;
    const actionSample: LlmAuthoredActionRecommendation = {
        positionAnalysis: '포지션',
        entry: '진입',
        exit: '청산',
        riskReward: '1:2',
        entryRecommendation: 'enter',
        entryPrices: [100],
        stopLoss: 95,
        takeProfitPrices: [120],
    };
    const sample: Required<AnalysisResponse> = {
        summary: '요약',
        trend: 'bullish',
        trendBasis: { slopeAtr: 1.2, lookbackBars: 20, emaPeriod: 20 },
        higherTimeframe: {
            kind: 'weekly',
            trend: 'bullish',
            slopeAtr: 1.6,
            rsi14: 61.2,
            closeVsMa50Pct: 12.4,
            lastBarInProgress: true,
            bars: 260,
            alignment: 'aligned',
        },
        marketBackdrop: {
            label: 'S&P 500 (SPY)',
            trend: 'bullish',
            closeVsMa200Pct: 6.2,
            endDate: '2026-11-20',
            relative: [
                { sessions: 20, symbolPct: 4.1, benchmarkPct: 1.3 },
                { sessions: 60, symbolPct: 9.8, benchmarkPct: 5 },
            ],
        },
        instrumentNotice: null,
        indicatorResults: [indicatorSample],
        riskLevel: 'medium',
        keyLevels: keyLevelsSample,
        priceTargets: priceTargetsSample,
        patternSummaries: [patternSample],
        strategyResults: [strategySample],
        candlePatterns: [candleSample],
        trendlines: [trendlineSample],
        chartOverlays: [],
        actionRecommendation: actionSample,
        analyzedAt: '2026-05-30T00:00:00Z',
        dataAsOf: { barTime: 1, close: 100 },
    };

    // `analyzedAt` is server-set during polling (pollAnalysis overwrites it with
    // now.toISOString()) and intentionally absent from the schema, so the
    // expected LLM-output key-set is the response's keys minus `analyzedAt`.
    // `dataAsOf` (last bar's start time + close) is stamped by `runAnalysis` from
    // the bars it fetched — likewise never model-authored.
    // `chartOverlays` is likewise absent from the schema —
    // it is resolved by core from the model's referenced ids
    // (`resolveChartOverlays`, Task A9/A10), never authored directly by the model.
    // `trendlines` (id-bearing `Trendline[]`) is replaced by `trendlineIds`
    // — the model picks ids from the overlay candidate
    // list instead of authoring coordinates; `resolveChartOverlays` derives
    // `trendlines` from the resolved ids after the model call.
    const expectedLlmKeys = Object.keys(sample)
        .filter(
            key =>
                key !== 'analyzedAt' &&
                key !== 'dataAsOf' &&
                // Computed by core from the bars (`computeAnalysisTrend`), never asked of the model.
                key !== 'trendBasis' &&
                // Attached by core after the model answers (`computeHigherTimeframe`,
                // `computeMarketBackdrop`), never asked of the model.
                key !== 'higherTimeframe' &&
                key !== 'marketBackdrop' &&
                // Set by core from the caller's `instrument`.
                key !== 'instrumentNotice' &&
                // Built by core from the prompt's own lines (`buildIndicatorCards`), not asked of the model.
                key !== 'indicatorResults' &&
                key !== 'chartOverlays' &&
                key !== 'trendlines'
        )
        .concat('trendlineIds')
        .toSorted();

    it('top-level key-set matches the response interface (minus server-set analyzedAt)', () => {
        expect(sortedRequired(TECHNICAL_RESPONSE_SCHEMA)).toEqual(
            expectedLlmKeys
        );
        expect(propertyKeys(TECHNICAL_RESPONSE_SCHEMA)).toEqual(
            expectedLlmKeys
        );
    });

    it('top-level enum fields match their union value sets', () => {
        expect(enumValues(TECHNICAL_RESPONSE_SCHEMA, 'trend')).toEqual(
            TREND_VALUES
        );
        expect(enumValues(TECHNICAL_RESPONSE_SCHEMA, 'riskLevel')).toEqual(
            RISK_LEVEL_VALUES
        );
    });

    it('does not ask the model for indicatorResults: core builds the cards', () => {
        expect(propertyKeys(TECHNICAL_RESPONSE_SCHEMA)).not.toContain(
            'indicatorResults'
        );
        expect(sortedRequired(TECHNICAL_RESPONSE_SCHEMA)).not.toContain(
            'indicatorResults'
        );
    });

    it('nested keyLevels schema matches the interface (poc nullable)', () => {
        const keyLevels = objectProp(TECHNICAL_RESPONSE_SCHEMA, 'keyLevels');
        expect(sortedRequired(keyLevels)).toEqual(sortedKeys(keyLevelsSample));
        expect(propertyKeys(keyLevels)).toEqual(sortedKeys(keyLevelsSample));
        expect(keyLevels.additionalProperties).toBe(false);
        // optional poc → nullable object
        expect(propType(keyLevels, 'poc')).toEqual(['null', 'object']);

        const support = nestedItems(keyLevels, 'support');
        expect(sortedRequired(support)).toEqual(sortedKeys(keyLevelSample));
        expect(propertyKeys(support)).toEqual(sortedKeys(keyLevelSample));
        expect(support.additionalProperties).toBe(false);
    });

    it('nested priceTargets + scenario schemas match the interfaces (sides nullable)', () => {
        const priceTargets = objectProp(
            TECHNICAL_RESPONSE_SCHEMA,
            'priceTargets'
        );
        expect(sortedRequired(priceTargets)).toEqual(
            sortedKeys(priceTargetsSample)
        );
        expect(propertyKeys(priceTargets)).toEqual(
            sortedKeys(priceTargetsSample)
        );
        expect(priceTargets.additionalProperties).toBe(false);

        const bullish = objectProp(priceTargets, 'bullish');
        // nullable scenario
        expect(propType(priceTargets, 'bullish')).toEqual(['null', 'object']);
        expect(sortedRequired(bullish)).toEqual(
            sortedKeys(priceScenarioSample)
        );
        expect(propertyKeys(bullish)).toEqual(sortedKeys(priceScenarioSample));
        expect(bullish.additionalProperties).toBe(false);

        const target = nestedItems(bullish, 'targets');
        expect(sortedRequired(target)).toEqual(sortedKeys(priceTargetSample));
        expect(propertyKeys(target)).toEqual(sortedKeys(priceTargetSample));
        expect(target.additionalProperties).toBe(false);
    });

    it('nested patternSummaries schema matches the interface (optionals nullable)', () => {
        const pattern = nestedItems(
            TECHNICAL_RESPONSE_SCHEMA,
            'patternSummaries'
        );
        // `baseRate` is attached by code from the measured table (CP-13): the model's schema
        // never asks for it.
        const patternSampleKeys = sortedKeys(patternSample).filter(
            key => key !== 'baseRate'
        );
        expect(sortedRequired(pattern)).toEqual(patternSampleKeys);
        expect(propertyKeys(pattern)).toEqual(patternSampleKeys);
        expect(pattern.additionalProperties).toBe(false);
        expect(nestedEnumValues(pattern, 'trend')).toEqual(TREND_VALUES);
        // optional fields → nullable
        expect(propType(pattern, 'keyPrices')).toEqual(['array', 'null']);
        expect(propType(pattern, 'renderConfig')).toEqual(['null', 'object']);

        const keyPrice = nestedItems(pattern, 'keyPrices');
        expect(sortedRequired(keyPrice)).toEqual(sortedKeys(keyPriceSample));
        expect(propertyKeys(keyPrice)).toEqual(sortedKeys(keyPriceSample));
        expect(keyPrice.additionalProperties).toBe(false);

        const renderConfig = objectProp(pattern, 'renderConfig');
        expect(sortedRequired(renderConfig)).toEqual(
            sortedKeys(patternSample.renderConfig)
        );
        expect(propertyKeys(renderConfig)).toEqual(
            sortedKeys(patternSample.renderConfig)
        );
        expect(renderConfig.additionalProperties).toBe(false);
        expect(nestedEnumValues(renderConfig, 'type')).toEqual(
            CHART_DISPLAY_TYPE_VALUES
        );
    });

    it('nested strategyResults schema matches the interface', () => {
        const strategy = nestedItems(
            TECHNICAL_RESPONSE_SCHEMA,
            'strategyResults'
        );
        expect(sortedRequired(strategy)).toEqual(sortedKeys(strategySample));
        expect(propertyKeys(strategy)).toEqual(sortedKeys(strategySample));
        expect(strategy.additionalProperties).toBe(false);
        expect(nestedEnumValues(strategy, 'trend')).toEqual(TREND_VALUES);
    });

    it('nested candlePatterns schema matches the interface', () => {
        const candle = nestedItems(TECHNICAL_RESPONSE_SCHEMA, 'candlePatterns');
        expect(sortedRequired(candle)).toEqual(sortedKeys(candleSample));
        expect(propertyKeys(candle)).toEqual(sortedKeys(candleSample));
        expect(candle.additionalProperties).toBe(false);
        expect(nestedEnumValues(candle, 'trend')).toEqual(TREND_VALUES);
    });

    it('trendlineIds is a plain string array (the model picks overlay candidate ids, never authors coordinates)', () => {
        const trendlineIds = TECHNICAL_RESPONSE_SCHEMA.properties
            .trendlineIds as { type: string; items: { type: string } };
        expect(trendlineIds.type).toBe('array');
        expect(trendlineIds.items.type).toBe('string');
    });

    it('nested actionRecommendation schema matches the interface (nullable object, optionals nullable)', () => {
        // optional top-level field → nullable object
        expect(
            propType(TECHNICAL_RESPONSE_SCHEMA, 'actionRecommendation')
        ).toEqual(['null', 'object']);
        const action = objectProp(
            TECHNICAL_RESPONSE_SCHEMA,
            'actionRecommendation'
        );
        expect(sortedRequired(action)).toEqual(sortedKeys(actionSample));
        expect(propertyKeys(action)).toEqual(sortedKeys(actionSample));
        expect(action.additionalProperties).toBe(false);
        // optional entryRecommendation → nullable string enum: enum must include
        // null so it matches the nullable type, with the non-null values equal to
        // the union.
        const entryRecEnum = nullableEnumValues(action, 'entryRecommendation');
        expect(entryRecEnum.includesNull).toBe(true);
        expect(entryRecEnum.values).toEqual(ENTRY_RECOMMENDATION_VALUES);
        // optional fields → nullable
        expect(propType(action, 'entryRecommendation')).toEqual([
            'null',
            'string',
        ]);
        expect(propType(action, 'entryPrices')).toEqual(['array', 'null']);
        expect(propType(action, 'stopLoss')).toEqual(['null', 'number']);
        expect(propType(action, 'takeProfitPrices')).toEqual(['array', 'null']);
        expect(propertyKeys(action)).not.toContain('reconciledLevels');
    });

    it('every nested object schema lists all properties in required and forbids additionalProperties', () => {
        // Recurse the whole schema tree: every object node must satisfy the
        // strict-mode invariant (required === property keys, additionalProperties
        // false). Falsifiable: drop a key from any `required` and this fails.
        const visit = (node: unknown): void => {
            if (node === null || typeof node !== 'object') return;
            const record = node as Record<string, unknown>;
            const type = record.type;
            const isObject =
                type === 'object' ||
                (Array.isArray(type) && type.includes('object'));
            if (isObject && 'properties' in record) {
                const props = record.properties as Record<string, unknown>;
                const required = record.required as readonly string[];
                expect([...required].toSorted()).toEqual(
                    Object.keys(props).toSorted()
                );
                expect(record.additionalProperties).toBe(false);
                Object.values(props).forEach(visit);
            }
            if ('items' in record) visit(record.items);
        };
        visit(TECHNICAL_RESPONSE_SCHEMA);
    });
});

describe('INVESTOR_FLOWS_RESPONSE_SCHEMA drift guard', () => {
    const interpretationSample: InvestorFlowsAxisInterpretation = {
        axis: 'institutional',
        interpretationKo: '해석',
    };
    const sample: InvestorFlowsAnalysisResponse = {
        summaryKo: '요약',
        axisInterpretations: [interpretationSample],
        keySignalsKo: ['신호'],
        risksKo: ['리스크'],
        dataNotesKo: ['노트'],
    };

    it('schema key-set matches the response interface', () => {
        expect(sortedRequired(INVESTOR_FLOWS_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
        expect(propertyKeys(INVESTOR_FLOWS_RESPONSE_SCHEMA)).toEqual(
            sortedKeys(sample)
        );
    });

    it('nested axisInterpretations schema matches the nested interface and the axis union', () => {
        const item = nestedItems(
            INVESTOR_FLOWS_RESPONSE_SCHEMA,
            'axisInterpretations'
        );
        expect(sortedRequired(item)).toEqual(sortedKeys(interpretationSample));
        expect(propertyKeys(item)).toEqual(sortedKeys(interpretationSample));
        expect(item.additionalProperties).toBe(false);
        expect(nestedEnumValues(item, 'axis')).toEqual(
            Object.keys({
                institutional: true,
                insider: true,
                largeHolders: true,
                short: true,
                dilution: true,
            } satisfies Record<InvestorFlowsAxisId, true>).toSorted()
        );
    });
});
