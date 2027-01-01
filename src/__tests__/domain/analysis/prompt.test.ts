import {
    DEFAULT_ANALYSIS_LOCALE,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { TIMEFRAMES } from '@/domain/constants/market';
import { parsePromptSupportPrices } from '@/domain/analysis/promptNumbers';
import { selectPriorAnalyses } from '@/domain/analysis/priorAnalysis';
import { formatPriorAnalysisSection } from '@/domain/analysis/priorAnalysisSection';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
    ATR_EXTREME_PERCENT_WEEKLY,
    buildAnalysisPrompt as buildAnalysisPromptRaw,
    formatAbcTableLine,
    formatFibTableLine,
    formatPivotTableLine,
    formatTablePrice,
    INDICATOR_VALUES_SECTION_HEADER,
    PRO_INDICATOR_SECTION_HEADER,
    PLAN_VOCABULARY_BOUNDARY,
    PRO_RELIABILITY_NOTE,
    SUMMARY_NUMBERS_RULE,
    PROMPT_CONFIG_BY_TIMEFRAME,
    REGIME_CONTEXT_SECTION_HEADER,
    retracementDepthSuffix,
    distanceFromExtreme,
    COMPUTED_SECTIONS_RULES,
    INDICATOR_CARDS_BUILT_BY_CODE_NOTE,
    formatUnfinishedWeekRule,
    BOOK_FIGURE_MARKER,
} from '@/domain/analysis/prompt';
import { INDICATOR_STATE_SECTION_HEADER } from '@/domain/analysis/indicatorState';
import {
    CHART_PATTERN_CANDIDATES_SECTION_HEADER,
    formatBaseRateLine,
} from '@/domain/analysis/chartPatternCandidatesSection';
import {
    CHART_OVERLAY_CANDIDATES_SECTION_HEADER,
    CHART_OVERLAY_CANDIDATES_SECTION_INTRO,
} from '@/domain/analysis/chartOverlayCandidatesSection';
import { COMPUTED_SECTIONS_HEADING } from '@/domain/analysis/computedSectionsHeading';
import {
    HURST_DECISIVE_MARGIN,
    readRegressionLevel,
    VR_DECISIVE_MARGIN,
} from '@/domain/analysis/skillGatingPredicates';
import { priceQuoting } from '@/domain/analysis/promptFormat';
import { MEASURED_SIGNAL_BASE_RATES } from '@/domain/signals/measuredSignalBaseRates';
import { calculateIndicators } from '@/domain/indicators/index';
import { calculateATR } from '@/domain/indicators/atr';
import { CANDLE_PATTERN_DETECTION_BARS } from '@/domain/analysis/candle-detection';
import {
    CANDLE_PRIOR_TREND_BARS,
    CANDLE_PRIOR_TREND_MIN_ATR,
} from '@/domain/analysis/candle-context';
import { makeTrendLead } from '@/__tests__/fixtures/candle';
import { chartFixture } from '@/__tests__/domain/patterns/fixtures/chartFixture';
import hangingManChart from '@/__tests__/fixtures/charts/candle-hanging-man-after-advance.json';
import doubleTopFixture from '@/__tests__/domain/patterns/fixtures/double-top.json';
import {
    ATR_DEFAULT_PERIOD,
    CCI_DEFAULT_PERIOD,
    CMF_DEFAULT_PERIOD,
    DONCHIAN_DEFAULT_PERIOD,
    EMA_DEFAULT_PERIODS,
    EMPTY_INDICATOR_RESULT,
    EMPTY_SMC_RESULT,
    HIGH_CONFIDENCE_WEIGHT,
    HURST_RANDOM_WALK,
    ICHIMOKU_BASE_PERIOD,
    ICHIMOKU_CONVERSION_PERIOD,
    ICHIMOKU_SPAN_B_PERIOD,
    KELTNER_ATR_PERIOD,
    KELTNER_EMA_PERIOD,
    KELTNER_MULTIPLIER,
    MA_DEFAULT_PERIODS,
    MFI_DEFAULT_PERIOD,
    REGRESSION_PERIOD,
    RSI_DEFAULT_PERIOD,
    STOCH_RSI_D_PERIOD,
    STOCH_RSI_K_PERIOD,
    STOCH_RSI_RSI_PERIOD,
    PCTB_OVERBOUGHT,
    PCTB_OVERSOLD,
    STOCH_RSI_STOCH_PERIOD,
    STOCHASTIC_D_PERIOD,
    STOCHASTIC_K_PERIOD,
    STOCHASTIC_SMOOTHING,
    SUPERTREND_ATR_PERIOD,
    SUPERTREND_MULTIPLIER,
    VR_RANDOM_WALK,
    WILLIAMS_R_DEFAULT_PERIOD,
} from '@/domain/indicators/constants';
import {
    HAMMER_BODY_OFFSET,
    HAMMER_HIGH_OFFSET,
    HAMMER_LOW_OFFSET,
    TEST_BAR_BASE_PRICE,
    TEST_BAR_BASE_TIME,
    TEST_BAR_INTERVAL,
} from '@/__tests__/fixtures/candle';
import type {
    AssetClass,
    Bar,
    FearGreedSnapshot,
    IndicatorResult,
    MarketEvent,
    MarketSessionSpec,
    PositionBucket,
    PriorAnalysis,
    Skill,
    SkillUsageRole,
    SMCResult,
    SqueezeMomentumResult,
    Timeframe,
} from '@/domain/types';
import {
    spellSmallInteger,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';
import {
    SL_FALLBACK_ATR_MULTIPLIER,
    SL_MAX_ATR_MULTIPLIER,
} from '@/domain/analysis/ai-levels';
import { PLAN_MIN_ATR_SPACING } from '@/domain/analysis/planCheck';
import {
    CANDLE_POOLED_BASE_RATE,
    PATTERN_BASE_RATES,
    PATTERN_POOLED_BASE_RATE,
    type MeasuredBaseRate,
    PRICE_LEVEL_BASE_RATE,
} from '@/domain/analysis/measuredBaseRates';
import { formatLevelHoldFraming } from '@/domain/analysis/priceLevelBaseRate';
import { US_EQUITY_SESSION } from '@/domain/session';

const USD_QUOTING: PriceQuoting = { dp: 2, krxTick: null };

// `buildAnalysisPrompt` now returns `{ stable, dynamic }` (assembly
// split) — this file's ~240 call sites predate the split and assert against
// the single legacy combined string (`stable + '\n\n' + dynamic`, exactly the
// string dispatch still sends as the `prompt` fallback field). Shadowing the
// imported name with a flattening wrapper keeps every existing assertion
// meaningful without rewriting each call site; the split itself is covered by
// dedicated stable/dynamic invariant tests in `promptStability.test.ts`.
const buildAnalysisPrompt = (
    options: Parameters<typeof buildAnalysisPromptRaw>[0]
): string => {
    const { stable, dynamic } = buildAnalysisPromptRaw(options);
    return `${stable}\n\n${dynamic}`;
};

const TEST_SYMBOL = 'AAPL';
const TEST_COMPANY_NAME = 'Apple Inc.';
const TEST_BAR_BASE_HIGH = 110;
const TEST_BAR_BASE_LOW = 90;
const TEST_BAR_BASE_VOLUME = 1000;
const TEST_CLOSE_PRICE = 150.0;
const TEST_PREV_CLOSE = 100.0;
const TEST_NEXT_CLOSE = 110.0;
const TEST_RSI_VALUE = 65.5;
const TEST_MACD_VALUE = 1.23;
const TEST_SIGNAL_VALUE = 0.98;
const TEST_HISTOGRAM_VALUE = 0.25;
const TEST_BOLLINGER_UPPER = 155.0;
const TEST_BOLLINGER_MIDDLE = 150.0;
const TEST_BOLLINGER_LOWER = 145.0;
const TEST_DI_PLUS = 25.0;
const TEST_DI_MINUS = 18.0;
const TEST_ADX_VALUE = 30.0;
const TEST_STOCHASTIC_K = 75.5;
const TEST_STOCHASTIC_D = 68.3;
const TEST_STOCH_RSI_K = 0.65;
const TEST_STOCH_RSI_D = 0.52;
const TEST_CCI_VALUE = 125.5;
const TEST_VP_POC = 150.0;
const TEST_VP_VAH = 160.0;
const TEST_VP_VAL = 140.0;
const TEST_ICHIMOKU_TENKAN = 152.5;
const TEST_ICHIMOKU_KIJUN = 148.0;
const TEST_ICHIMOKU_SENKOU_A = 155.0;
const TEST_ICHIMOKU_SENKOU_B = 145.0;
const TEST_ICHIMOKU_CHIKOU = 151.0;
const TEST_HIGH_CONFIDENCE = HIGH_CONFIDENCE_WEIGHT;
const TEST_ABOVE_HIGH_CONFIDENCE = 0.9;
const TEST_MEDIUM_CONFIDENCE = 0.7;
const TEST_ABOVE_MIN_CONFIDENCE = 0.6;
const TEST_BELOW_MIN_CONFIDENCE = 0.4;
// expected value: ((110 - 100) / 100) * 100 = 10.00%
const TEST_CHANGE_RATE_FORMATTED = `${(((TEST_NEXT_CLOSE - TEST_PREV_CLOSE) / TEST_PREV_CLOSE) * 100).toFixed(2)}%`;

const TEST_MA_5_VALUE = 152.3;
const TEST_MA_20_VALUE = 150.25;
const TEST_MA_60_VALUE = 148.1;
const TEST_MA_120_VALUE = 145.5;
const TEST_MA_200_VALUE = 142.8;
const TEST_ATR_VALUE = 2.45;
const TEST_OBV_VALUE = 1234567;
const TEST_PSAR_VALUE = 150.0;
const TEST_WILLIAMS_R_VALUE = -25.5;
const TEST_SUPERTREND_VALUE = 148.5;
const TEST_MFI_VALUE = 65.5;
const TEST_KELTNER_UPPER = 155.0;
const TEST_KELTNER_MIDDLE = 150.0;
const TEST_KELTNER_LOWER = 145.0;
const TEST_CMF_VALUE = 0.15;
const TEST_DONCHIAN_UPPER = 155.0;
const TEST_DONCHIAN_MIDDLE = 150.0;
const TEST_DONCHIAN_LOWER = 145.0;

const TEST_EMA_9_VALUE = 151.3;
const TEST_EMA_20_VALUE = 150.8;
const TEST_EMA_21_VALUE = 150.75;
const TEST_EMA_60_VALUE = 148.9;

const makeBar = (i: number, close?: number): Bar => ({
    time: TEST_BAR_BASE_TIME + i * TEST_BAR_INTERVAL,
    open: TEST_BAR_BASE_PRICE + i,
    high: TEST_BAR_BASE_HIGH + i,
    low: TEST_BAR_BASE_LOW + i,
    close: close ?? TEST_BAR_BASE_PRICE + i,
    volume: TEST_BAR_BASE_VOLUME,
});

const makeIndicators = (
    overrides?: Partial<IndicatorResult>
): IndicatorResult => ({
    ...EMPTY_INDICATOR_RESULT,
    ...overrides,
    smc: overrides?.smc ?? EMPTY_SMC_RESULT,
});

const countOccurrences = (haystack: string, needle: string): number =>
    haystack.split(needle).length - 1;

const makeEngulfingBars = (): [Bar, Bar] => [
    {
        time: TEST_BAR_BASE_TIME,
        open: 110,
        high: 115,
        low: 105,
        close: 106,
        volume: TEST_BAR_BASE_VOLUME,
    },
    {
        time: TEST_BAR_BASE_TIME + TEST_BAR_INTERVAL,
        open: 104,
        high: 120,
        low: 103,
        close: 118,
        volume: TEST_BAR_BASE_VOLUME,
    },
];

// Default fixture is always_on: selection is fail-closed, so every skill that
// should reach the prompt must carry an explicit gating block. Tests that
// exercise the fail-closed throw override `gating: undefined` explicitly.
const makeSkill = (overrides?: Partial<Skill>): Skill => ({
    name: 'Test Skill',
    description: 'Test description',
    indicators: [],
    confidenceWeight: TEST_HIGH_CONFIDENCE,
    content: '## Analysis Criteria\n- Test content',
    gating: { tier: 'always_on' },
    ...overrides,
});

describe('prompt', () => {
    describe('반환 타입', () => {
        it('문자열을 반환한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(typeof result).toBe('string');
        });
    });

    /**
     * 2026-09-17 운영 크롤: actionRecommendation에서 나온 산문이 "나눠서 사는 편이
     * 낫습니다"처럼 독자에게 행동을 지시했다. 레벨·조건은 유지하되 문형만 조건형으로
     * 되돌리는 규칙이 이 섹션에 있어야 한다(시스템 프롬프트의 CORE PRINCIPLES와 짝).
     */
    describe('액션 추천 서술 규칙', () => {
        it('명령형 조언을 금지하고 조건형 서술을 요구한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Descriptive, not prescriptive');
            expect(result).toContain('사는 편이 나아요');
            expect(result).toContain(
                'The entryRecommendation enum carries the verdict'
            );
        });
    });

    describe('종목명 섹션', () => {
        it('symbol이 프롬프트에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(TEST_SYMBOL);
        });
    });

    describe('현재 시장 상황 섹션 - bars가 비어있을 때', () => {
        it('현재가, 변화율, 거래량 모두 N/A를 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(
                'Snapshot Price (price captured at analysis time; not a live quote): N/A'
            );
            expect(result).toContain('Price Change %: N/A');
            expect(result).toContain('Volume: N/A');
        });
    });

    describe('현재 시장 상황 섹션 - bars가 있을 때', () => {
        it('현재가(마지막 봉의 종가)를 포함한다', () => {
            const bars = [makeBar(0, TEST_CLOSE_PRICE)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(TEST_CLOSE_PRICE.toFixed(2));
        });

        it('봉이 2개 이상일 때 변화율을 포함한다', () => {
            const bars = [
                makeBar(0, TEST_PREV_CLOSE),
                makeBar(1, TEST_NEXT_CLOSE),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(TEST_CHANGE_RATE_FORMATTED);
        });

        it('봉이 1개일 때 변화율은 N/A다', () => {
            const bars = [makeBar(0, TEST_CLOSE_PRICE)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Price Change %: N/A');
        });

        it('거래량을 포함한다', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Volume:');
        });

        it('labels the current market block as "Analysis Snapshot" with "Snapshot Price"', () => {
            const bars = [
                makeBar(0, TEST_PREV_CLOSE),
                makeBar(1, TEST_NEXT_CLOSE),
            ];
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).toContain('## Analysis Snapshot');
            expect(prompt).toContain(
                '- Snapshot Price (price captured at analysis time; not a live quote):'
            );
            expect(prompt).not.toContain('## Current Market Status');
            expect(prompt).not.toContain('- Current Price:');
        });

        it('마지막 봉의 거래량이 NaN이면 N/A로 표시된다 (NaN이 아니다)', () => {
            const bars = [{ ...makeBar(0), volume: Number.NaN }];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Volume: N/A');
            expect(result).not.toContain('Volume: NaN');
        });
    });

    describe('장기 컨텍스트 섹션 - high/low에 NaN이 섞여 있을 때', () => {
        it('유한한 값들만으로 계산한 최고/최저를 표시한다 (N/A나 NaN이 아니다)', () => {
            const bars = [
                makeBar(0),
                { ...makeBar(1), high: Number.NaN },
                { ...makeBar(2), low: Number.NaN },
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            // bar1.high is NaN → excluded; finite highs are bar0/bar2.
            const expectedHigh = Math.max(bars[0].high, bars[2].high).toFixed(
                2
            );
            // bar2.low is NaN → excluded; finite lows are bar0/bar1.
            const expectedLow = Math.min(bars[0].low, bars[1].low).toFixed(2);
            expect(result).toContain(`Window High: ${expectedHigh}`);
            expect(result).toContain(`Window Low: ${expectedLow}`);
            expect(result).not.toContain('Window High: N/A');
            expect(result).not.toContain('Window Low: N/A');
        });
    });

    describe('인디케이터 수치 섹션', () => {
        it('RSI 값이 없을 때 N/A를 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ rsi: [] }),
                skills: [],
            });
            expect(result).toContain(`RSI(${RSI_DEFAULT_PERIOD}): N/A`);
        });

        it('초기 null 구간 이후 마지막 RSI 값을 포함한다', () => {
            const indicators = makeIndicators({
                rsi: [null, null, TEST_RSI_VALUE],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_RSI_VALUE.toFixed(2));
        });

        it('전부 null인 RSI 배열일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({ rsi: [null, null, null] });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(`RSI(${RSI_DEFAULT_PERIOD}): N/A`);
        });

        it('MACD 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ macd: [] }),
                skills: [],
            });
            expect(result).toContain('MACD: N/A');
        });

        it('마지막 MACD 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                macd: [{ macd: null, signal: null, histogram: null }],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain('MACD: N/A');
        });

        it('MACD 값을 포함한다', () => {
            const indicators = makeIndicators({
                macd: [
                    {
                        macd: TEST_MACD_VALUE,
                        signal: TEST_SIGNAL_VALUE,
                        histogram: TEST_HISTOGRAM_VALUE,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_MACD_VALUE.toFixed(2));
            expect(result).toContain(TEST_SIGNAL_VALUE.toFixed(2));
            expect(result).toContain(TEST_HISTOGRAM_VALUE.toFixed(2));
        });

        it('볼린저 밴드 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ bollinger: [] }),
                skills: [],
            });
            expect(result).toContain('Bollinger Bands: Upper N/A');
        });

        it('마지막 볼린저 밴드 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                bollinger: [{ upper: null, middle: null, lower: null }],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain('Bollinger Bands: Upper N/A');
        });

        it('볼린저 밴드 값을 포함한다', () => {
            const indicators = makeIndicators({
                bollinger: [
                    {
                        upper: TEST_BOLLINGER_UPPER,
                        middle: TEST_BOLLINGER_MIDDLE,
                        lower: TEST_BOLLINGER_LOWER,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_BOLLINGER_UPPER.toFixed(2));
            expect(result).toContain(TEST_BOLLINGER_MIDDLE.toFixed(2));
            expect(result).toContain(TEST_BOLLINGER_LOWER.toFixed(2));
        });

        it('DMI 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ dmi: [] }),
                skills: [],
            });
            expect(result).toContain('DMI: +DI N/A');
        });

        it('마지막 DMI 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                dmi: [{ diPlus: null, diMinus: null, adx: null }],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain('DMI: +DI N/A');
        });

        it('DMI 값을 포함한다', () => {
            const indicators = makeIndicators({
                dmi: [
                    {
                        diPlus: TEST_DI_PLUS,
                        diMinus: TEST_DI_MINUS,
                        adx: TEST_ADX_VALUE,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_DI_PLUS.toFixed(2));
            expect(result).toContain(TEST_DI_MINUS.toFixed(2));
            expect(result).toContain(TEST_ADX_VALUE.toFixed(2));
        });

        it('Stochastic 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ stochastic: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Stochastic(${STOCHASTIC_K_PERIOD},${STOCHASTIC_D_PERIOD},${STOCHASTIC_SMOOTHING}): %K N/A`
            );
        });

        it('마지막 Stochastic 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                stochastic: [{ percentK: null, percentD: null }],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(
                `Stochastic(${STOCHASTIC_K_PERIOD},${STOCHASTIC_D_PERIOD},${STOCHASTIC_SMOOTHING}): %K N/A`
            );
        });

        it('Stochastic 값을 포함한다', () => {
            const indicators = makeIndicators({
                stochastic: [
                    {
                        percentK: TEST_STOCHASTIC_K,
                        percentD: TEST_STOCHASTIC_D,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_STOCHASTIC_K.toFixed(2));
            expect(result).toContain(TEST_STOCHASTIC_D.toFixed(2));
        });

        it('StochRSI 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ stochRsi: [] }),
                skills: [],
            });
            expect(result).toContain(
                `StochRSI(${STOCH_RSI_RSI_PERIOD},${STOCH_RSI_STOCH_PERIOD},${STOCH_RSI_K_PERIOD},${STOCH_RSI_D_PERIOD}): K N/A`
            );
        });

        it('마지막 StochRSI 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                stochRsi: [{ k: null, d: null }],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(
                `StochRSI(${STOCH_RSI_RSI_PERIOD},${STOCH_RSI_STOCH_PERIOD},${STOCH_RSI_K_PERIOD},${STOCH_RSI_D_PERIOD}): K N/A`
            );
        });

        it('StochRSI 값을 포함한다', () => {
            const indicators = makeIndicators({
                stochRsi: [
                    {
                        k: TEST_STOCH_RSI_K,
                        d: TEST_STOCH_RSI_D,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_STOCH_RSI_K.toFixed(2));
            expect(result).toContain(TEST_STOCH_RSI_D.toFixed(2));
        });
    });

    describe('지표 섹션 - CCI', () => {
        it('CCI 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ cci: [] }),
                skills: [],
            });
            expect(result).toContain(`CCI(${CCI_DEFAULT_PERIOD}): N/A`);
        });

        it('CCI 배열이 모두 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                cci: [null, null, null],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(`CCI(${CCI_DEFAULT_PERIOD}): N/A`);
        });

        it('CCI 값을 포함한다', () => {
            const indicators = makeIndicators({
                cci: [null, TEST_CCI_VALUE],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_CCI_VALUE.toFixed(2));
        });
    });

    describe('지표 섹션 - Volume Profile', () => {
        it('volumeProfile이 null일 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ volumeProfile: null }),
                skills: [],
            });
            expect(result).toContain(
                'Volume Profile (all 0 bars): POC N/A / VAH N/A / VAL N/A'
            );
        });

        it('프로파일이 어느 구간 기준인지 봉 수로 밝히고, 호라이즌 블록은 자기 구간을 쓴다고 알린다', () => {
            const bars = Array.from({ length: 40 }, (_, i) => makeBar(i));
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    volumeProfile: {
                        poc: 100,
                        vah: 110,
                        val: 90,
                        profile: [],
                    },
                }),
                skills: [],
            });
            expect(result).toContain(
                'Volume Profile (all 40 bars): POC 100.00 / VAH 110.00 / VAL 90.00'
            );
            expect(result).toContain(
                "computed over that block's own bar window"
            );
        });

        it('POC를 유일한 최강 지지/저항으로 단정하지 않고, 프로파일마다 구간을 함께 인용하라고 한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('POC is the strongest');
            expect(result).not.toContain('high-probability reaction zone');
            expect(result).toContain('cite a profile together with its window');
        });

        it('volumeProfile 값이 있을 때 POC/VAH/VAL 값을 포함한다', () => {
            const indicators = makeIndicators({
                volumeProfile: {
                    poc: TEST_VP_POC,
                    vah: TEST_VP_VAH,
                    val: TEST_VP_VAL,
                    profile: [],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_VP_POC.toFixed(2));
            expect(result).toContain(TEST_VP_VAH.toFixed(2));
            expect(result).toContain(TEST_VP_VAL.toFixed(2));
        });
    });

    describe('지표 섹션 - MA', () => {
        it('ma가 빈 객체일 때 모든 기간이 N/A로 표시된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ ma: {} }),
                skills: [],
            });
            MA_DEFAULT_PERIODS.forEach(p => {
                expect(result).toContain(`MA(${p}): N/A`);
            });
        });

        it('MA 배열이 전부 null일 때 N/A로 표시된다', () => {
            const indicators = makeIndicators({
                ma: {
                    5: [null, null],
                    20: [null, null],
                    60: [null, null],
                    120: [null, null],
                    200: [null, null],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            MA_DEFAULT_PERIODS.forEach(p => {
                expect(result).toContain(`MA(${p}): N/A`);
            });
        });

        it('각 기간별 MA 값이 프롬프트에 포함된다', () => {
            const indicators = makeIndicators({
                ma: {
                    5: [null, TEST_MA_5_VALUE],
                    20: [null, TEST_MA_20_VALUE],
                    60: [null, TEST_MA_60_VALUE],
                    120: [null, TEST_MA_120_VALUE],
                    200: [null, TEST_MA_200_VALUE],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(`MA(5): ${TEST_MA_5_VALUE.toFixed(2)}`);
            expect(result).toContain(`MA(20): ${TEST_MA_20_VALUE.toFixed(2)}`);
            expect(result).toContain(`MA(60): ${TEST_MA_60_VALUE.toFixed(2)}`);
            expect(result).toContain(
                `MA(120): ${TEST_MA_120_VALUE.toFixed(2)}`
            );
            expect(result).toContain(
                `MA(200): ${TEST_MA_200_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - EMA', () => {
        it('ema가 빈 객체일 때 모든 기간이 N/A로 표시된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ ema: {} }),
                skills: [],
            });
            EMA_DEFAULT_PERIODS.forEach(p => {
                expect(result).toContain(`EMA(${p}): N/A`);
            });
        });

        it('EMA 배열이 전부 null일 때 N/A로 표시된다', () => {
            const indicators = makeIndicators({
                ema: {
                    9: [null, null],
                    20: [null, null],
                    21: [null, null],
                    60: [null, null],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            EMA_DEFAULT_PERIODS.forEach(p => {
                expect(result).toContain(`EMA(${p}): N/A`);
            });
        });

        it('각 기간별 EMA 값이 프롬프트에 포함된다', () => {
            const indicators = makeIndicators({
                ema: {
                    9: [null, TEST_EMA_9_VALUE],
                    20: [null, TEST_EMA_20_VALUE],
                    21: [null, TEST_EMA_21_VALUE],
                    60: [null, TEST_EMA_60_VALUE],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(`EMA(9): ${TEST_EMA_9_VALUE.toFixed(2)}`);
            expect(result).toContain(
                `EMA(20): ${TEST_EMA_20_VALUE.toFixed(2)}`
            );
            expect(result).toContain(
                `EMA(21): ${TEST_EMA_21_VALUE.toFixed(2)}`
            );
            expect(result).toContain(
                `EMA(60): ${TEST_EMA_60_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - Ichimoku', () => {
        it('ichimoku 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ ichimoku: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Ichimoku(${ICHIMOKU_CONVERSION_PERIOD},${ICHIMOKU_BASE_PERIOD},${ICHIMOKU_SPAN_B_PERIOD}): Tenkan N/A`
            );
        });

        it('마지막 ichimoku 요소의 모든 필드가 null일 때 N/A를 표시한다', () => {
            const indicators = makeIndicators({
                ichimoku: [
                    {
                        tenkan: null,
                        kijun: null,
                        senkouA: null,
                        senkouB: null,
                        chikou: null,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(
                `Ichimoku(${ICHIMOKU_CONVERSION_PERIOD},${ICHIMOKU_BASE_PERIOD},${ICHIMOKU_SPAN_B_PERIOD}): Tenkan N/A`
            );
        });

        it('ichimoku 값을 포함한다', () => {
            const indicators = makeIndicators({
                ichimoku: [
                    {
                        tenkan: TEST_ICHIMOKU_TENKAN,
                        kijun: TEST_ICHIMOKU_KIJUN,
                        senkouA: TEST_ICHIMOKU_SENKOU_A,
                        senkouB: TEST_ICHIMOKU_SENKOU_B,
                        chikou: TEST_ICHIMOKU_CHIKOU,
                    },
                ],
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            expect(result).toContain(TEST_ICHIMOKU_TENKAN.toFixed(2));
            expect(result).toContain(TEST_ICHIMOKU_KIJUN.toFixed(2));
            expect(result).toContain(TEST_ICHIMOKU_SENKOU_A.toFixed(2));
            expect(result).toContain(TEST_ICHIMOKU_SENKOU_B.toFixed(2));
        });

        describe('Chikou (후행스팬) 판독', () => {
            const closeAt = (i: number): number => 100 + i;
            const bars = Array.from({ length: 40 }, (_, i) =>
                makeBar(i, closeAt(i))
            );

            it('마지막 봉의 chikou 시리즈는 항상 null이어도 N/A가 아니라 현재 종가와 26봉 전 종가의 비교를 찍는다', () => {
                // calculateIchimoku's last entry is null by construction.
                const result = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars,
                    indicators: makeIndicators({
                        ichimoku: [
                            {
                                tenkan: 1,
                                kijun: 1,
                                senkouA: 1,
                                senkouB: 1,
                                chikou: null,
                            },
                        ],
                    }),
                    skills: [],
                });
                // last close 139, 26 bars earlier (index 13) close 113
                expect(result).toContain(
                    'Chikou 139.00 (close vs 113.00 26 bars ago: above)'
                );
            });

            it('26봉 전보다 낮으면 below, 같으면 equal', () => {
                const falling = bars.map((b, i) => ({
                    ...b,
                    close: 200 - i,
                }));
                const flat = bars.map(b => ({ ...b, close: 150 }));
                const render = (b: Bar[]): string =>
                    buildAnalysisPrompt({
                        symbol: TEST_SYMBOL,
                        companyName: TEST_COMPANY_NAME,
                        bars: b,
                        indicators: makeIndicators(),
                        skills: [],
                    });
                expect(render(falling)).toContain('26 bars ago: below)');
                expect(render(flat)).toContain('26 bars ago: equal)');
            });

            it('봉이 26개 이하면 N/A로 둔다', () => {
                const result = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: bars.slice(0, 26),
                    indicators: makeIndicators(),
                    skills: [],
                });
                expect(result).toContain('Chikou N/A');
            });
        });
    });

    describe('지표 섹션 - 움직임 없는 구간의 RSI/MFI', () => {
        it('마지막 값이 null이면 이전 값을 현재처럼 찍지 않고 N/A로 읽는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [makeBar(0, 150)],
                indicators: makeIndicators({
                    rsi: [55, null],
                    mfi: [60, null],
                }),
                skills: [],
            });
            expect(result).toContain(`RSI(${RSI_DEFAULT_PERIOD}): N/A`);
            expect(result).toContain(`MFI(${MFI_DEFAULT_PERIOD}): N/A`);
            expect(result).toContain('RSI zone: N/A');
            expect(result).not.toContain(`MFI(${MFI_DEFAULT_PERIOD}): 60`);
        });
    });

    describe('지표 섹션 - VWAP', () => {
        const vwapIndicators = makeIndicators({ vwap: [145.5] });
        const bars = [makeBar(0, 150)];

        it('일봉에서는 봉의 대표가격과 같아지는 VWAP 줄을 찍지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: vwapIndicators,
                skills: [],
                timeframe: '1Day',
            });
            expect(result).not.toContain('- VWAP:');
        });

        it('분봉·시간봉에서는 VWAP 줄을 그대로 찍는다', () => {
            for (const timeframe of ['15Min', '1Hour', '4Hour'] as const) {
                const result = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars,
                    indicators: vwapIndicators,
                    skills: [],
                    timeframe,
                });
                expect(result).toContain('- VWAP: 145.50');
            }
        });
    });

    describe('지표 섹션 - ATR', () => {
        it('atr 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ atr: [] }),
                skills: [],
            });
            expect(result).toContain(`ATR(${ATR_DEFAULT_PERIOD}): N/A`);
        });

        it('atr 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ atr: [null, TEST_ATR_VALUE] }),
                skills: [],
            });
            expect(result).toContain(
                `ATR(${ATR_DEFAULT_PERIOD}): ${TEST_ATR_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - OBV', () => {
        it('obv 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ obv: [] }),
                skills: [],
            });
            expect(result).toContain('OBV: N/A');
        });

        it('obv 값을 comma 포매팅하여 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ obv: [TEST_OBV_VALUE] }),
                skills: [],
            });
            expect(result).toContain('OBV: 1,234,567');
        });
    });

    describe('지표 섹션 - Parabolic SAR', () => {
        it('parabolicSar 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ parabolicSar: [] }),
                skills: [],
            });
            expect(result).toContain('Parabolic SAR: N/A (N/A)');
        });

        it('parabolicSar 값과 trend를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({
                    parabolicSar: [{ sar: TEST_PSAR_VALUE, trend: 'up' }],
                }),
                skills: [],
            });
            expect(result).toContain(
                `Parabolic SAR: ${TEST_PSAR_VALUE.toFixed(2)} (up)`
            );
        });
    });

    describe('지표 섹션 - Williams %R', () => {
        it('williamsR 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ williamsR: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Williams %R(${WILLIAMS_R_DEFAULT_PERIOD}): N/A`
            );
        });

        it('williamsR 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({
                    williamsR: [null, TEST_WILLIAMS_R_VALUE],
                }),
                skills: [],
            });
            expect(result).toContain(
                `Williams %R(${WILLIAMS_R_DEFAULT_PERIOD}): ${TEST_WILLIAMS_R_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - Supertrend', () => {
        it('supertrend 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ supertrend: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Supertrend(${SUPERTREND_ATR_PERIOD},${SUPERTREND_MULTIPLIER}): N/A (N/A)`
            );
        });

        it('supertrend 값과 trend를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({
                    supertrend: [
                        { supertrend: TEST_SUPERTREND_VALUE, trend: 'up' },
                    ],
                }),
                skills: [],
            });
            expect(result).toContain(
                `Supertrend(${SUPERTREND_ATR_PERIOD},${SUPERTREND_MULTIPLIER}): ${TEST_SUPERTREND_VALUE.toFixed(2)} (up)`
            );
        });
    });

    describe('지표 섹션 - MFI', () => {
        it('mfi 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ mfi: [] }),
                skills: [],
            });
            expect(result).toContain(`MFI(${MFI_DEFAULT_PERIOD}): N/A`);
        });

        it('mfi 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ mfi: [null, TEST_MFI_VALUE] }),
                skills: [],
            });
            expect(result).toContain(
                `MFI(${MFI_DEFAULT_PERIOD}): ${TEST_MFI_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - Keltner Channel', () => {
        it('keltnerChannel 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ keltnerChannel: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Keltner Channel(${KELTNER_EMA_PERIOD},${KELTNER_ATR_PERIOD},${KELTNER_MULTIPLIER}): Upper N/A`
            );
        });

        it('keltnerChannel 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({
                    keltnerChannel: [
                        {
                            upper: TEST_KELTNER_UPPER,
                            middle: TEST_KELTNER_MIDDLE,
                            lower: TEST_KELTNER_LOWER,
                        },
                    ],
                }),
                skills: [],
            });
            expect(result).toContain(TEST_KELTNER_UPPER.toFixed(2));
            expect(result).toContain(TEST_KELTNER_MIDDLE.toFixed(2));
            expect(result).toContain(TEST_KELTNER_LOWER.toFixed(2));
        });
    });

    describe('지표 섹션 - CMF', () => {
        it('cmf 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ cmf: [] }),
                skills: [],
            });
            expect(result).toContain(`CMF(${CMF_DEFAULT_PERIOD}): N/A`);
        });

        it('cmf 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ cmf: [null, TEST_CMF_VALUE] }),
                skills: [],
            });
            expect(result).toContain(
                `CMF(${CMF_DEFAULT_PERIOD}): ${TEST_CMF_VALUE.toFixed(2)}`
            );
        });
    });

    describe('지표 섹션 - Donchian Channel', () => {
        it('donchianChannel 배열이 비어있을 때 N/A를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({ donchianChannel: [] }),
                skills: [],
            });
            expect(result).toContain(
                `Donchian Channel(${DONCHIAN_DEFAULT_PERIOD}): Upper N/A`
            );
        });

        it('donchianChannel 값을 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators({
                    donchianChannel: [
                        {
                            upper: TEST_DONCHIAN_UPPER,
                            middle: TEST_DONCHIAN_MIDDLE,
                            lower: TEST_DONCHIAN_LOWER,
                        },
                    ],
                }),
                skills: [],
            });
            expect(result).toContain(TEST_DONCHIAN_UPPER.toFixed(2));
            expect(result).toContain(TEST_DONCHIAN_MIDDLE.toFixed(2));
            expect(result).toContain(TEST_DONCHIAN_LOWER.toFixed(2));
        });
    });

    describe('Skills 섹션 - skills가 비어있을 때', () => {
        it('패턴 분석 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('## Pattern Analysis\n');
        });

        it('활성화된 Skills 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('## Active Skills\n');
        });
    });

    describe('Skills 섹션 - gating (fail-closed replaces fail-open)', () => {
        // selectSkills is fail-closed: an untagged chart skill throws instead
        // of being silently included (or dropped). Confidence remains a display
        // weight only — an always_on skill is included at any confidence.
        it('throws on an untagged chart skill (fail-closed)', () => {
            const skill = makeSkill({
                name: 'Untagged Legacy',
                gating: undefined,
            });
            expect(() =>
                buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: [],
                    indicators: makeIndicators(),
                    skills: [skill],
                })
            ).toThrow(/gating/);
        });

        it('always_on low-confidence skill is included (confidence is not a gate)', () => {
            const skill = makeSkill({
                name: 'Tagged Low',
                confidenceWeight: TEST_BELOW_MIN_CONFIDENCE,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Tagged Low');
        });

        it('always_on high-confidence skill is included', () => {
            const skill = makeSkill({
                name: 'Included Skill',
                confidenceWeight: TEST_ABOVE_MIN_CONFIDENCE,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Included Skill');
        });

        it('gated skill whose trigger is absent is excluded', () => {
            const skill = makeSkill({
                name: 'Excluded Skill',
                type: 'indicator_guide',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['rsi_oversold'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('Excluded Skill');
        });

        it('only-gated-inactive skills → no skill sections rendered', () => {
            const skills = [
                makeSkill({
                    name: 'Inactive A',
                    type: 'pattern',
                    gating: {
                        tier: 'gated',
                        signalKind: 'event',
                        triggers: ['rsi_oversold'],
                    },
                }),
                makeSkill({
                    name: 'Inactive B',
                    type: undefined,
                    gating: {
                        tier: 'gated',
                        signalKind: 'event',
                        triggers: ['macd_bullish_cross'],
                    },
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).not.toContain('## Active Skills\n');
            expect(result).not.toContain('## Pattern Analysis\n');
        });
    });

    describe('Skills 섹션 - type이 pattern인 skill일 때', () => {
        it('패턴 분석 섹션에 포함된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Double Top',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Pattern Analysis');
            expect(result).toContain('Double Top');
        });

        it('활성화된 Skills 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Double Top',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Active Skills\n');
        });
    });

    describe('Skills 섹션 - type이 pattern이 아닌 skill일 때', () => {
        it('활성화된 Skills 섹션에 포함된다', () => {
            const skill = makeSkill({
                name: 'RSI Divergence',
                type: undefined,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('## Active Skills\n');
            expect(result).toContain('RSI Divergence');
        });

        it('패턴 분석 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                name: 'RSI Divergence',
                type: undefined,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Pattern Analysis\n');
        });

        it('summary 전용 규칙이 포함된다', () => {
            const skill = makeSkill({
                name: 'RSI Divergence',
                type: undefined,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('### Regular Skills Usage');
            expect(result).toContain('summary only');
            expect(result).toContain('### Active Skills Writing Rules');
            expect(result).toContain(
                'Do not create separate structured entries or new fields for them.'
            );
        });
    });

    describe('Skills 섹션 - 신뢰도 레이블', () => {
        it('confidenceWeight가 0.8 이상이면 높은 신뢰도로 표시된다', () => {
            const skill = makeSkill({
                confidenceWeight: TEST_ABOVE_HIGH_CONFIDENCE,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('[High Confidence]');
        });

        it('confidenceWeight가 정확히 0.8이면 높은 신뢰도로 표시된다', () => {
            const skill = makeSkill({
                confidenceWeight: TEST_HIGH_CONFIDENCE,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('[High Confidence]');
        });

        it('confidenceWeight가 0.5 이상 0.8 미만이면 중간 신뢰도로 표시된다', () => {
            const skill = makeSkill({
                confidenceWeight: TEST_MEDIUM_CONFIDENCE,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('[Medium Confidence]');
        });

        it('labels a low-confidence indicator guide with [Low Confidence] and its roles', () => {
            const skills = [
                {
                    name: 'MACD-V Signal Guide',
                    description: '',
                    type: 'indicator_guide' as const,
                    indicators: [],
                    confidenceWeight: 0.2,
                    content: 'macd-v body',
                    usageRoles: ['confirmation'] as SkillUsageRole[],
                    gating: { tier: 'always_on' as const },
                },
            ];
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(prompt).toContain(
                '### MACD-V Signal Guide [Low Confidence] [Roles: Confirmation]'
            );
            expect(prompt).toContain('macd-v body');
        });
    });

    describe('Skills 섹션 - 측정된 기준율 레이블 (WP-18 C4)', () => {
        const render = (skill: Skill, timeframe: '1Day' | '1Hour' = '1Day') =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
                timeframe,
            });

        it('labels a pattern skill with its own measured row instead of a confidence label', () => {
            const row = PATTERN_BASE_RATES.double_bottom;
            const prompt = render(
                makeSkill({
                    type: 'pattern',
                    name: 'Double Bottom Guide',
                    pattern: 'double_bottom',
                    confidenceWeight: TEST_ABOVE_HIGH_CONFIDENCE,
                })
            );
            expect(prompt).toContain(
                `### Double Bottom Guide [Measured: no edge over placebo, n=${row?.n}]`
            );
            expect(prompt).not.toContain('[High Confidence]');
        });

        it('says a pooled row is pooled and never calls its large n a small sample', () => {
            const prompt = render(
                makeSkill({
                    type: 'pattern',
                    name: 'Wedge Guide',
                    pattern: 'ascending_wedge',
                })
            );
            expect(prompt).toContain(
                `### Wedge Guide [Measured over every chart pattern: no edge over placebo, n=${PATTERN_POOLED_BASE_RATE.n.toLocaleString('en-US')}]`
            );
        });

        it('labels a candlestick skill with the pooled candle row', () => {
            const prompt = render(
                makeSkill({
                    type: 'candlestick',
                    name: 'Engulfing Pattern Guide',
                    confidenceWeight: TEST_ABOVE_HIGH_CONFIDENCE,
                })
            );
            expect(prompt).toContain(
                `### Engulfing Pattern Guide [Measured over every candle: no edge over placebo, n=${CANDLE_POOLED_BASE_RATE.n.toLocaleString('en-US')}]`
            );
            expect(prompt).not.toContain('[High Confidence]');
        });

        it('says "not measured" on intraday bars, for both kinds', () => {
            for (const type of ['pattern', 'candlestick'] as const) {
                const prompt = render(
                    makeSkill({ type, name: 'Some Guide' }),
                    '1Hour'
                );
                expect(prompt).toContain(
                    '### Some Guide [Not measured on intraday bars]'
                );
                expect(prompt).not.toContain('Some Guide [High Confidence]');
            }
        });

        it('keeps the confidence label on every other skill type', () => {
            const prompt = render(
                makeSkill({
                    type: 'strategy',
                    name: 'Some Strategy',
                    confidenceWeight: TEST_ABOVE_HIGH_CONFIDENCE,
                })
            );
            expect(prompt).toContain('### Some Strategy [High Confidence]');
            expect(prompt).not.toContain('[Measured:');
        });

        const literatureRule = (subject: string) =>
            `The rates on a guide line marked [Book figure, not measured by SIGLENS] come from a book or website on other data: in no field state them as a probability, success rate or reliability of this ${subject}, and never call them measured.`;
        const PATTERN_RULE = `- Do not call a pattern reliable, high-confidence or likely to reach its target; when you mention reliability, cite the Measured label in its guide's header or the Measured line of its candidate instead. ${literatureRule('pattern')}`;
        const CANDLE_RULE = `- Do not call a candle reliable, high-confidence or likely to play out; when you mention reliability, cite the Measured label in its guide's header instead. ${literatureRule('candle')}`;
        const INTRADAY_SUFFIX =
            '; reliability was not measured on intraday bars, so do not state any in any field, including the rates on a guide line marked [Book figure, not measured by SIGLENS].';

        it('puts each variant of the reliability rule in its own writing block, naming only what that block prints', () => {
            const pattern = render(makeSkill({ type: 'pattern' }));
            const candle = render(makeSkill({ type: 'candlestick' }));
            expect(pattern).toContain(PATTERN_RULE);
            expect(pattern).not.toContain(CANDLE_RULE);
            expect(candle).toContain(CANDLE_RULE);
            expect(candle).not.toContain(PATTERN_RULE);
            expect(candle).not.toContain('Measured line of its candidate');
        });

        it('adds the rule only with such a guide injected', () => {
            for (const type of ['strategy', 'indicator_guide'] as const) {
                const prompt = render(makeSkill({ type }));
                expect(prompt).not.toContain('Do not call a pattern reliable');
                expect(prompt).not.toContain('Do not call a candle reliable');
            }
        });

        it('says reliability was not measured on intraday bars instead of pointing at numbers', () => {
            for (const [type, subject] of [
                ['pattern', 'pattern'],
                ['candlestick', 'candle'],
            ] as const) {
                const prompt = render(makeSkill({ type }), '1Hour');
                expect(prompt).toContain(
                    `- Do not call a ${subject} reliable, high-confidence or likely to ${subject === 'pattern' ? 'reach its target' : 'play out'}${INTRADAY_SUFFIX}`
                );
                expect(prompt).not.toContain('cite the Measured');
            }
        });

        it('marks every guide line that cites a book rate and renames its "Measured (" label, leaving other lines alone', () => {
            const prompt = render(
                makeSkill({
                    type: 'candlestick',
                    content: [
                        'Marubozu Guide',
                        '- Measured (Bulkowski, thepatternsite.com): White Marubozu continuation 56%.',
                        'confidence_weight: 0.5 — Bulkowski (thepatternsite.com/x.html): rank 40/103.',
                        '- Measured by SIGLENS: none.',
                    ].join('\n'),
                })
            );
            expect(prompt).toContain(
                `- ${BOOK_FIGURE_MARKER} Reported (Bulkowski, thepatternsite.com): White Marubozu continuation 56%.`
            );
            expect(prompt).toContain(
                `${BOOK_FIGURE_MARKER} confidence_weight: 0.5 — Bulkowski (thepatternsite.com/x.html): rank 40/103.`
            );
            expect(prompt).toContain('\n- Measured by SIGLENS: none.');
            expect(prompt).not.toContain('Measured (Bulkowski');
        });

        it('marks only lines that carry a rate, not rule or identification lines that merely cite Bulkowski', () => {
            const prompt = render(
                makeSkill({
                    type: 'pattern',
                    content: [
                        '- Breakout: a CLOSE outside either trendline; Bulkowski: it must hold for a day.',
                        '- Bulkowski (channels.html): "Price should touch each trendline twice."',
                        '삼중천장 — confidence_weight 0.6 (Bulkowski tt.html: rank 24/36)',
                        '- Ranked by Bulkowski: rank 24 of 36.',
                    ].join('\n'),
                })
            );
            expect(prompt).toContain(
                '\n- Breakout: a CLOSE outside either trendline; Bulkowski: it must hold for a day.'
            );
            expect(prompt).toContain(
                '\n- Bulkowski (channels.html): "Price should touch each trendline twice."'
            );
            expect(prompt).toContain(
                `\n${BOOK_FIGURE_MARKER} 삼중천장 — confidence_weight 0.6 (Bulkowski tt.html: rank 24/36)`
            );
            expect(prompt).toContain(
                `\n- ${BOOK_FIGURE_MARKER} Ranked by Bulkowski: rank 24 of 36.`
            );
        });

        it("marks the consumer's literature prefix line once, cleanly, and never twice", () => {
            const line =
                "- Bulkowski's study (literature, other data; not measured by SIGLENS): White Marubozu continuation.";
            const prompt = render(
                makeSkill({
                    type: 'candlestick',
                    content: [
                        line,
                        `- ${BOOK_FIGURE_MARKER} Reported (Bulkowski): 56%.`,
                    ].join('\n'),
                })
            );
            expect(prompt).toContain(
                `\n- ${BOOK_FIGURE_MARKER} Bulkowski's study (literature, other data; not measured by SIGLENS): White Marubozu continuation.`
            );
            expect(prompt).toContain(
                `\n- ${BOOK_FIGURE_MARKER} Reported (Bulkowski): 56%.`
            );
            expect(prompt.split(BOOK_FIGURE_MARKER).length - 1).toBe(
                (prompt.match(/\[Book figure/g) ?? []).length
            );
            expect(prompt).not.toContain(
                `${BOOK_FIGURE_MARKER} ${BOOK_FIGURE_MARKER}`
            );
        });

        it('no longer asks the model to weigh a candle by "statistical reliability"', () => {
            expect(render(makeSkill({ type: 'candlestick' }))).not.toContain(
                'statistical reliability'
            );
        });
    });

    describe('Skills 섹션 - skill 내용 포함', () => {
        it('skill의 name이 포함된다', () => {
            const skill = makeSkill({ name: 'Generic Theory Strategy' });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Generic Theory Strategy');
        });

        it('skill의 content가 포함된다', () => {
            const skill = makeSkill({
                content: '## Special Analysis Criteria\n- Unique content',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Special Analysis Criteria');
            expect(result).toContain('Unique content');
        });
    });

    describe('Skills 섹션 - 여러 skill이 있을 때', () => {
        it('패턴과 일반 skill이 각자 해당 섹션에 포함된다', () => {
            const patternSkill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const regularSkill = makeSkill({ name: 'RSI Divergence' });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [patternSkill, regularSkill],
            });
            expect(result).toContain('Pattern Analysis');
            expect(result).toContain('Head and Shoulders');
            expect(result).toContain('## Active Skills\n');
            expect(result).toContain('RSI Divergence');
        });

        it('여러 패턴 skill이 모두 패턴 분석 섹션에 포함된다', () => {
            const skills = [
                makeSkill({ type: 'pattern', name: 'Double Top' }),
                makeSkill({ type: 'pattern', name: 'Double Bottom' }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Double Top');
            expect(result).toContain('Double Bottom');
        });

        it('always_on skill kept, gated-inactive skill dropped when mixed', () => {
            const skills = [
                makeSkill({
                    name: 'Included Skill',
                    confidenceWeight: TEST_HIGH_CONFIDENCE,
                }),
                makeSkill({
                    name: 'Excluded Skill',
                    type: 'indicator_guide',
                    gating: {
                        tier: 'gated',
                        signalKind: 'event',
                        triggers: ['rsi_oversold'],
                    },
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Included Skill');
            expect(result).not.toContain('Excluded Skill');
        });
    });

    describe('최근 봉 데이터 섹션 - bars가 비어있을 때', () => {
        it('데이터 없음을 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Recent Bar Data');
            expect(result).toContain('No data available');
        });
    });

    describe('최근 봉 데이터 섹션 - bars가 있을 때', () => {
        it('OHLCV 형식 레이블이 포함된다', () => {
            const bars = [makeBar(0, TEST_CLOSE_PRICE)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('O:');
            expect(result).toContain('H:');
            expect(result).toContain('L:');
            expect(result).toContain('C:');
            expect(result).toContain('V:');
        });

        it('캔들패턴이 대괄호 형식으로 포함된다', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toMatch(/\[.+]/);
        });

        it('30개를 초과하는 봉이 있을 때 최근 30봉만 포함한다', () => {
            const bars = Array.from({ length: 31 }, (_, i) => makeBar(i));
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Last 30 bars');
        });

        it('봉이 30개 이하일 때 실제 봉 수를 표시한다', () => {
            const bars = Array.from({ length: 5 }, (_, i) => makeBar(i));
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Last 5 bars');
        });
    });

    describe('거래량 분석 섹션 - bars가 비어있을 때', () => {
        it('데이터 없음을 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Volume Analysis');
            expect(result).toContain('No data available');
        });
    });

    describe('거래량 분석 섹션 - bars가 있을 때', () => {
        it('현재 봉 매수/매도 거래량과 비율이 포함된다', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    buySellVolume: [{ buyVolume: 600, sellVolume: 400 }],
                }),
                skills: [],
            });
            expect(result).toContain('Current bar:');
            expect(result).toContain('Buy ratio:');
        });

        it('누적 매수/매도 비율이 포함된다', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    buySellVolume: [{ buyVolume: 600, sellVolume: 400 }],
                }),
                skills: [],
            });
            expect(result).toContain('cumulative');
        });

        it('매수+매도 거래량 합이 0이면 비율은 N/A다 (0%가 아니다)', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    buySellVolume: [{ buyVolume: 0, sellVolume: 0 }],
                }),
                skills: [],
            });
            expect(result).toContain('Buy ratio: N/A');
            expect(result).not.toContain('N/A%');
            expect(result).not.toContain('NaN%');
        });

        it('매수 거래량이 NaN이면 비율은 N/A다 (NaN%가 아니다)', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    buySellVolume: [{ buyVolume: Number.NaN, sellVolume: 0 }],
                }),
                skills: [],
            });
            expect(result).toContain('Buy ratio: N/A');
            expect(result).not.toContain('N/A%');
            expect(result).not.toContain('NaN%');
        });

        // A negative total (corrupt upstream volume data) is the case that
        // actually exercises `shareOf`'s own `total > 0` guard: unlike the
        // 0/NaN cases above — where `formatNullableNumber`'s own
        // `Number.isFinite` check already renders 'N/A' regardless of this
        // guard — a negative total divides to a finite, non-zero number that
        // would otherwise print as a plausible (but meaningless) ratio.
        it('총 거래량이 음수(오염된 데이터)면 비율은 N/A다 (유한한 오답이 아니다)', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({
                    buySellVolume: [{ buyVolume: 100, sellVolume: -150 }],
                }),
                skills: [],
            });
            expect(result).toContain('Buy ratio: N/A');
            expect(result).not.toContain('N/A%');
            expect(result).not.toContain('NaN%');
        });
    });

    describe('분석 가이드라인 섹션', () => {
        it('지지/저항 판단 가이드라인이 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Support/Resistance Assessment');
        });

        it('가격 목표 산출 가이드라인이 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('### Price Target Selection');
            // Targets come from levels already in the prompt; the model must
            // not be told to project a pattern height itself (that contradicted
            // the geometry rule and led the model to leave priceTargets empty).
            expect(result).toContain(
                'Fill priceTargets for the bullish and the bearish scenario whenever the data offers a level on that side'
            );
            expect(result).toContain(
                'Never project a new target price yourself'
            );
            expect(result).not.toContain('Apply the measured move rule');
            expect(result).not.toContain('based on pattern measurement');
        });

        it('가이드라인 섹션은 분석 요청 섹션보다 앞에 위치한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            const guidelineIndex = result.indexOf('Analysis Guidelines');
            const requestIndex = result.indexOf('Analysis Request');
            expect(guidelineIndex).toBeLessThan(requestIndex);
        });

        it('instructs the LLM to use "분석 시점 가격" instead of "현재 가격" in Korean output', () => {
            const bars = [
                makeBar(0, TEST_PREV_CLOSE),
                makeBar(1, TEST_NEXT_CLOSE),
            ];
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).toContain('### Price Reference Naming');
            expect(prompt).toContain('분석 시점 가격');
            expect(prompt).toContain('NEVER call it "현재 가격"');
        });
    });

    describe('분석 요청 섹션', () => {
        it('JSON 형식 응답을 요청한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('JSON');
        });

        it('trend 필드가 요청에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('trend');
        });

        it('signals 필드는 요청에 포함되지 않는다 (deprecated)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // signals 필드가 스키마 top-level에 키로 존재하지 않아야 함
            // (indicatorResults 내부의 nested signals는 허용)
            expect(result).not.toMatch(/^\s*"signals":/m);
        });

        it('indicatorResults는 요청에 없다: 코드가 만들고 응답 스키마에도 없다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('indicatorResults');
        });

        it('keyLevels 필드가 요청에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('keyLevels');
        });

        it('patternSummaries 필드가 요청에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('patternSummaries');
        });

        it('strategyResults 필드가 요청에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('strategyResults');
        });

        it('riskLevel의 구조 스켈레톤은 제거되었다 (스키마가 enum을 강제)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // riskLevel은 schema가 enum을 강제하므로 프롬프트의 placeholder 스켈레톤은 중복.
            expect(result).not.toContain('riskLevel');
        });

        it('patternSummaries 구조 스켈레톤(keyPrices/patternLines/timeRange)은 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // patternSummaries는 ### patternSummaries Writing Rules가 별도로 다루므로
            // JSON 스켈레톤 예시는 중복 → 제거.
            expect(result).not.toContain('"keyPrices"');
            expect(result).not.toContain('"label": "넥라인"');
            expect(result).not.toContain('"patternLines"');
            expect(result).not.toContain('"label": "상단 추세선"');
            expect(result).not.toContain('"label": "하단 추세선"');
            expect(result).not.toContain('timeRange');
        });

        it('keyLevels 구조 스켈레톤(reason/poc 예시)은 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // keyLevels는 ### keyLevels Writing Rules가 별도로 다루므로 JSON 스켈레톤 제거.
            expect(result).not.toContain(
                '{ "support": [{ "price": 150.00, "reason": "..." }]'
            );
            expect(result).not.toContain('"poc": { "price": 155.00');
        });

        it('priceTargets 구조 스켈레톤(bullish/bearish 예시 객체)은 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // priceTargets 구조는 스키마가 강제 → JSON 스켈레톤 예시 제거.
            expect(result).not.toContain(
                '{ "bullish": { "targets": [{ "price": 165.00'
            );
            expect(result).not.toContain(
                '"bearish": { "targets": [{ "price": 145.00'
            );
        });

        it('indicatorResults 구조 스켈레톤(예시 배열)은 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // indicatorResults는 ### indicatorResults Writing Rules가 별도로 다룸.
            expect(result).not.toContain(
                '[{ "indicatorName": "RSI Signal Guide", "signals":'
            );
        });
    });

    describe('Field Content Guidance 섹션', () => {
        const buildEmpty = (): string =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

        it('## Field Content Guidance 섹션이 포함된다', () => {
            expect(buildEmpty()).toContain('## Field Content Guidance');
        });

        it('summary의 의미적 가이던스가 그대로 유지된다', () => {
            const result = buildEmpty();
            expect(result).toContain('- summary:');
            expect(result).toContain(
                'A comprehensive, accessible Korean markdown summary'
            );
            expect(result).toContain(
                'What is happening with this stock, and which price levels and conditions decide what comes next?'
            );
        });

        it('strategyResults의 **label**: value 포맷 가이던스가 유지된다', () => {
            const result = buildEmpty();
            expect(result).toContain('- strategyResults:');
            expect(result).toContain('each **label**: value on its own line');
        });

        it('actionRecommendation의 하위 필드 가이던스가 유지된다', () => {
            const result = buildEmpty();
            expect(result).toContain('- actionRecommendation:');
            expect(result).toContain('positionAnalysis:');
            expect(result).toContain('riskReward:');
        });

        it('전체 JSON 스켈레톤 객체는 더 이상 렌더링되지 않는다', () => {
            const result = buildEmpty();
            // 이전의 "Schema (field types and example shapes ...)" 전체 스켈레톤 제거.
            expect(result).not.toContain('"trend": "neutral"');
            expect(result).not.toContain('"direction": "ascending", "start":');
        });
    });

    describe('출력 규칙 — 최소 JSON 지시문', () => {
        // Worker forces the structured tool only for non-thinking models
        // (haiku); thinking Claude (sonnet/opus) stays on `tool_choice: auto`
        // and relies on prose + JSON repair to produce valid JSON. This one-line
        // directive is therefore load-bearing for that path and must survive
        // the schema-restatement dedup even though the field-by-field
        // enumeration prose around it was cut.
        it('ANALYSIS_INTENT_BLOCK에 단일 JSON 객체 응답 지시문이 남아있다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Respond with a single JSON object');
        });

        it('## Analysis Request의 최종 요청문에도 단일 JSON 객체 응답 지시문이 남아있다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(
                'perform technical analysis and respond with a single JSON object'
            );
        });
    });

    describe('candlePatterns 스키마', () => {
        it('candlePatterns 스키마 키가 프롬프트에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('candlePatterns');
        });

        it('가이드라인에 patternSummaries는 Skills 전용이라는 안내 문구가 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(
                'Only include chart patterns defined in skills/*.md'
            );
        });
    });

    describe('trendlines 스키마', () => {
        it('trendlines JSON 스켈레톤 예시는 제거되었다 (스키마가 구조를 강제)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // trendlines 구조는 스키마가 강제하고 ## Trendline Candidates 섹션이 안내하므로
            // JSON 스켈레톤 예시는 중복 → 제거.
            expect(result).not.toContain('"direction": "ascending"');
        });

        it('가이드라인에 trendlineIds 지침이 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('### trendlineIds');
            expect(result).not.toContain('Trendline Detection');
            expect(result).not.toContain('patternLines');
        });
    });

    describe('overlay candidates', () => {
        it('every non-pattern overlay id is printed in dynamic; every pattern id lands as a "Candidate id" line', () => {
            const bars = doubleTopFixture.bars as Bar[];
            const indicators = calculateIndicators(bars);
            const { dynamic, overlayCandidates } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills: [],
            });

            expect(overlayCandidates.length).toBeGreaterThan(0);
            for (const candidate of overlayCandidates) {
                if (candidate.kind === 'pattern') {
                    expect(dynamic).toContain(
                        `- Candidate id: ${candidate.id}`
                    );
                } else {
                    expect(dynamic).toContain(`id: ${candidate.id}`);
                }
            }
        });
    });

    describe('분석 요청 섹션 - Skills 패턴 목록 지시', () => {
        it('패턴 skill이 있을 때 patternSummaries 작성 규칙 안내가 포함된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('patternSummaries Writing Rules');
        });

        it('패턴 skill이 있을 때 해당 패턴명이 분석 대상 목록에 포함된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Skills pattern list to analyze');
            expect(result).toContain('- Head and Shoulders');
        });

        it('여러 패턴 skill이 있을 때 모든 패턴명이 목록에 포함된다', () => {
            const skills = [
                makeSkill({ type: 'pattern', name: 'Double Top' }),
                makeSkill({ type: 'pattern', name: 'Double Bottom' }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('- Double Top');
            expect(result).toContain('- Double Bottom');
        });

        it('패턴 skill이 없을 때 patternSummaries 작성 규칙 안내가 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('patternSummaries Writing Rules');
        });

        it('패턴 skill이 있을 때 캔들 패턴을 patternSummaries에 포함하지 말라는 지시가 포함된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain(
                'Do not include candle patterns (single/multi candle) in patternSummaries'
            );
            // Seen in a real analysis once unlisted chart patterns were
            // allowed: a tweezers top was reported as a chart pattern.
            expect(result).toContain(
                'tweezers top/bottom, engulfing, doji, hammer, shooting star, harami, morning/evening star are candle patterns, never chart patterns'
            );
            // Every entry is a listed pattern, so the match is strict for all of them.
            expect(result).toContain(
                'It MUST exactly match its pattern skill name from the list below.'
            );
            expect(result).not.toContain('for an additional pattern you add');
        });

        it('패턴 skill이 있을 때 감지되지 않은 패턴도 detected: false로 포함하라는 지시가 있다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('detected: false');
        });

        it('일반 skill만 있을 때 patternSummaries 작성 규칙 안내가 포함되지 않는다', () => {
            const skill = makeSkill({
                name: 'RSI Divergence',
                type: undefined,
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('patternSummaries Writing Rules');
        });

        it('gated-inactive 패턴 skill은 목록에 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Excluded Pattern',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['rsi_oversold'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('- Excluded Pattern');
        });
    });

    describe('skills 기본값', () => {
        it('skills 파라미터를 생략하면 빈 배열과 동일하게 동작한다', () => {
            const withEmpty = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            const withDefault = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
            });
            expect(withDefault).toBe(withEmpty);
        });
    });

    describe('한국어 응답 지시', () => {
        it('분석 요청 섹션에 한국어 응답 지시가 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('Korean');
        });

        it('한국어 응답 지시는 Field Content Guidance 본문보다 앞에 위치한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            const koreanInstructionIndex = result.indexOf('Respond in Korean.');
            // '- summary:'는 실제 Field Content Guidance 본문에만 존재(Intent 블록의
            // 섹션 참조 텍스트가 아님)하므로 본문 위치의 안정적 마커로 사용한다.
            const guidanceBodyIndex = result.indexOf('- summary:');
            expect(koreanInstructionIndex).toBeGreaterThanOrEqual(0);
            expect(guidanceBodyIndex).toBeGreaterThan(koreanInstructionIndex);
        });

        it('순수 한글(no-한자) 출력 규칙이 기술적 분석 프롬프트에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // STRICT pure-Hangul rule forbidding 한자/Chinese-character leakage
            // (observed issue: e.g. "附近" instead of "부근").
            expect(result).toContain('pure Hangul');
            expect(result).toContain('한자(漢字)');
            // Concrete correction examples travel with the rule so the model has
            // a worked pattern (附近 → 부근).
            expect(result).toContain('附近');
            expect(result).toContain('부근');
            // The no-한자 rule sits with the Korean output-language directive,
            // ahead of the field-guidance body.
            const ruleIndex = result.indexOf('pure Hangul');
            const guidanceBodyIndex = result.indexOf('- summary:');
            expect(ruleIndex).toBeGreaterThanOrEqual(0);
            expect(guidanceBodyIndex).toBeGreaterThan(ruleIndex);
        });
    });

    describe('캔들 패턴 레이블', () => {
        /** 패턴 봉 앞에 하락 리드를 붙인다: 하락 뒤 반전형(장악형, 망치)의 전제. */
        const afterDecline = (bars: Bar[], gap = 0): Bar[] => [
            ...makeTrendLead('decline', bars[0].open + gap),
            ...bars,
        ];
        const afterAdvance = (bars: Bar[], gap = 0): Bar[] => [
            ...makeTrendLead('advance', bars[0].open + gap),
            ...bars,
        ];
        const buildWith = (
            bars: Bar[],
            timeframe: Timeframe = '1Day',
            assetClass: AssetClass = 'equity'
        ): string =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe,
                assetClass,
            });
        /** `## Detected Candle Patterns` 섹션 본문(다음 `## ` 제목 전까지). */
        const patternSection = (prompt: string): string =>
            (prompt.split(CANDLE_PATTERNS_HEADER)[1] ?? '').split('\n## ')[0];
        // 리드가 패턴 봉 시가보다 10 낮게 끝나게 해, 패턴 봉이 리드 마지막 봉을 덮는 장악형이 되지 않게 한다
        const LEAD_GAP = -10;
        const hammerBar = (): Bar => ({
            time: TEST_BAR_BASE_TIME,
            open: 90,
            high: 90 + HAMMER_HIGH_OFFSET,
            low: 90 + HAMMER_LOW_OFFSET,
            close: 90 + HAMMER_BODY_OFFSET,
            volume: TEST_BAR_BASE_VOLUME,
        });
        // 이 파일의 다른 테스트가 쓰는 헤더 상수는 없어 한 곳에 둔다.
        const CANDLE_PATTERNS_HEADER = '## Detected Candle Patterns (computed)';

        it('단봉 캔들 패턴 레이블이 대괄호 형식으로 bar row에 포함된다', () => {
            const bars = [makeBar(0)];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toMatch(/\[.+]/);
        });

        it('다봉 패턴 감지 시 패턴명이 포함된다', () => {
            // prevBar(음봉) → currBar(양봉, 장악형 조건 충족) → 하락 뒤 bullish_engulfing 감지
            const result = buildWith(afterDecline(makeEngulfingBars()));
            expect(result).toMatch(/Multi-candle pattern: .+/);
        });

        it('슬라이딩 윈도우로 감지된 다봉 패턴은 봉 위치와 함께 포함된다', () => {
            const result = buildWith(afterDecline(makeEngulfingBars()));
            expect(result).toMatch(
                /\[\d+ bars ago · bar \d{4}-\d{2}-\d{2} \d{2}:\d{2}] Multi-candle pattern: .+/
            );
        });

        it('패턴 줄의 봉 날짜는 N bars ago 위치의 실제 봉과 같고, Recent Bar Data 행에 그대로 있다', () => {
            const bars = afterDecline(makeEngulfingBars());
            const result = buildWith(bars);
            const lines = result.split('\n');
            const entries = lines
                .map(l =>
                    l.match(
                        /^- \[(\d+) bars ago · bar (\d{4}-\d{2}-\d{2} \d{2}:\d{2})]/
                    )
                )
                .filter((m): m is RegExpMatchArray => m !== null);
            expect(entries.length).toBeGreaterThan(0);
            for (const [, ago, date] of entries) {
                const bar = bars[bars.length - 1 - Number(ago)]!;
                expect(lines).toContainEqual(
                    expect.stringContaining(`[ts:${bar.time}] ${date} |`)
                );
            }
        });

        it('다봉 패턴 라인에 사전 계산된 trend가 포함된다', () => {
            // bullish_engulfing → getMultiPatternTrend → 'bullish'
            const result = buildWith(afterDecline(makeEngulfingBars()));
            expect(result).toMatch(
                /Multi-candle pattern: bullish_engulfing \[trend: bullish]/
            );
        });

        it('단봉 패턴은 봉 위치 정보와 함께 패턴 섹션에 포함된다', () => {
            const result = buildWith(afterDecline([hammerBar()], LEAD_GAP));
            expect(result).toMatch(
                /\[\d+ bars ago · bar \d{4}-\d{2}-\d{2} \d{2}:\d{2}] Single candle pattern: .+/
            );
        });

        it('단봉 패턴 라인에 사전 계산된 trend가 포함된다', () => {
            // 하락 뒤 hammer → getSinglePatternTrend → 'bullish'
            const result = buildWith(afterDecline([hammerBar()], LEAD_GAP));
            expect(result).toMatch(
                /Single candle pattern: hammer \[trend: bullish]/
            );
        });

        it('맥락으로 이름 붙은 패턴 줄은 직전 움직임을 ATR 단위로 밝힌다', () => {
            const bars = afterDecline([hammerBar()], LEAD_GAP);
            const atrBefore = calculateATR(bars)[bars.length - 2] ?? Number.NaN;
            const move =
                (bars[bars.length - 2].close -
                    bars[bars.length - 2 - CANDLE_PRIOR_TREND_BARS].close) /
                atrBefore;
            const line = patternSection(buildWith(bars))
                .split('\n')
                .find(l => l.includes('Single candle pattern: hammer'));
            expect(line).toMatch(
                new RegExp(
                    `\\[trend: bullish] \\(after a decline of ${Math.abs(move).toFixed(1)} ATR over the ${CANDLE_PRIOR_TREND_BARS} bars before it\\)$`
                )
            );
        });

        it('상승 뒤 같은 봉은 hanging_man이고 상승으로 밝힌다', () => {
            const line = patternSection(
                buildWith(afterAdvance([hammerBar()], -LEAD_GAP))
            )
                .split('\n')
                .find(l => l.includes('Single candle pattern'));
            expect(line).toMatch(
                /Single candle pattern: hanging_man \[trend: bearish] \(after an advance of \d+\.\d ATR over the 10 bars before it\)$/
            );
        });

        it('다봉 패턴 줄도 첫 봉 앞의 움직임을 밝힌다', () => {
            const result = buildWith(afterDecline(makeEngulfingBars()));
            expect(result).toMatch(
                /Multi-candle pattern: bullish_engulfing \[trend: bullish] \(after a decline of \d+\.\d ATR over the 10 bars before it\)\n/
            );
        });

        it('indicators.atr이 tweezers의 저가 허용 오차(0.1 ATR)를 정한다', () => {
            // 저가 차이 0.125: ATR 1.25에서는 경계 안, 1.2에서는 밖
            const bar = (
                open: number,
                high: number,
                low: number,
                close: number
            ): Bar => ({
                time: TEST_BAR_BASE_TIME,
                open,
                high,
                low,
                close,
                volume: TEST_BAR_BASE_VOLUME,
            });
            const bars = afterDecline([
                bar(101, 101.25, 100.125, 100.5),
                bar(100.25, 101, 100, 100.75),
            ]);
            const sectionWith = (atr: number): string =>
                patternSection(
                    buildAnalysisPrompt({
                        symbol: TEST_SYMBOL,
                        companyName: TEST_COMPANY_NAME,
                        bars,
                        indicators: makeIndicators({
                            atr: bars.map(() => atr),
                        }),
                        skills: [],
                        timeframe: '1Day',
                        assetClass: 'equity',
                    })
                );
            expect(sectionWith(1.25)).toContain('tweezers_bottom');
            expect(sectionWith(1.2)).not.toContain('tweezers_bottom');
        });

        it('모양만으로 정해지는 패턴(마루보주) 줄에는 근거 문구가 없다', () => {
            const marubozu: Bar = {
                time: TEST_BAR_BASE_TIME,
                open: 90,
                high: 110,
                low: 90,
                close: 110,
                volume: TEST_BAR_BASE_VOLUME,
            };
            // 하락 뒤 장악형으로 묶이지 않게 시가를 직전 리드 종가 위에 둔다
            const line = patternSection(
                buildWith(afterDecline([marubozu], LEAD_GAP))
            )
                .split('\n')
                .find(l => l.includes('Single candle pattern'));
            expect(line).toMatch(
                /Single candle pattern: bullish_marubozu \[trend: bullish]$/
            );
        });

        it('섹션 제목과 정의·신뢰도 문장은 상수에서 만든다', () => {
            const result = buildWith(afterDecline([hammerBar()], LEAD_GAP));
            expect(result).toContain(`${CANDLE_PATTERNS_HEADER}\n`);
            expect(result).not.toContain('Short-term Trend Signal');
            expect(result).not.toContain('short-term trend signals');
            const section = patternSection(result);
            expect(section).toContain(
                `at least ${CANDLE_PRIOR_TREND_MIN_ATR.toFixed(1)} ATR over the ${CANDLE_PRIOR_TREND_BARS} bars before the pattern's first bar`
            );
            expect(section).toContain(
                "Descriptive only: on daily bars, candle labels showed no forward edge over matched random dates in SIGLENS's own measurement."
            );
        });

        describe('신뢰도 문장은 측정한 범위에만 붙는다', () => {
            const RELIABILITY = 'Descriptive only: on daily bars';
            const bars = afterDecline([hammerBar()], LEAD_GAP);

            it('일봉 주식·ETF에는 정의와 함께 붙는다', () => {
                expect(
                    patternSection(buildWith(bars, '1Day', 'equity'))
                ).toContain(RELIABILITY);
            });

            it.each(['5Min', '15Min', '30Min', '1Hour', '4Hour'] as const)(
                '%s 봉에는 정의만 붙고 신뢰도 문장은 없다',
                timeframe => {
                    const section = patternSection(buildWith(bars, timeframe));
                    expect(section).toContain(
                        'Candle formations of the most recent bars'
                    );
                    expect(section).not.toContain('Descriptive only');
                }
            );

            it('암호화폐 일봉(측정하지 않음)에는 정의만 붙는다', () => {
                const section = patternSection(
                    buildWith(bars, '1Day', 'crypto')
                );
                expect(section).toContain(
                    'Candle formations of the most recent bars'
                );
                expect(section).not.toContain('Descriptive only');
            });
        });

        it('감지된 패턴이 없으면 섹션이 없다', () => {
            expect(buildWith(makeTrendLead('none', 100))).not.toContain(
                CANDLE_PATTERNS_HEADER
            );
        });

        it('Recent Bar Data 행의 라벨도 직전 움직임으로 이름 붙는다 (상승 뒤는 교수형, 하락 뒤는 망치형)', () => {
            const top = buildWith(afterAdvance([hammerBar()], -LEAD_GAP));
            const bottom = buildWith(afterDecline([hammerBar()], LEAD_GAP));
            const lastRow = (prompt: string): string =>
                prompt
                    .split('\n')
                    .filter(l => l.startsWith('[ts:'))
                    .at(-1) ?? '';
            expect(lastRow(top)).toContain('[교수형]');
            expect(lastRow(top)).not.toContain('[망치형]');
            expect(lastRow(bottom)).toContain('[망치형]');
            expect(lastRow(bottom)).not.toContain('[교수형]');
        });

        it('실제 차트의 상승 뒤 긴 아래꼬리 양봉은 행 라벨도 줄도 교수형이다', () => {
            const { bars } = chartFixture(hangingManChart);
            const result = buildWith(bars);
            const lastRow = result
                .split('\n')
                .filter(l => l.startsWith('[ts:'))
                .at(-1);
            expect(lastRow).toContain('[교수형]');
            expect(patternSection(result)).toMatch(
                /- \[0 bars ago · bar [^\]]+] Single candle pattern: hanging_man \[trend: bearish] \(after an advance of \d+\.\d ATR over the 10 bars before it\)/
            );
            expect(patternSection(result)).not.toContain(': hammer ');
        });

        it('다봉 패턴이 있으면 해당 다봉 패턴과 관련 봉의 단봉 패턴만 포함된다', () => {
            // hammer bar (단봉) + engulfing pair (다봉)
            // 마지막 패턴(다봉)과 그 관련 봉의 단봉만 포함되어야 함
            const [engulfingPrev, engulfingCurr] = makeEngulfingBars();
            const bars = afterDecline(
                [
                    { ...hammerBar(), open: engulfingPrev.open },
                    engulfingPrev,
                    engulfingCurr,
                ],
                LEAD_GAP
            );
            const result = buildWith(bars);
            // Multi-candle pattern should be included
            expect(result).toMatch(/Multi-candle pattern: .+/);
            // Hammer bar is NOT involved in the multi pattern, so it should be excluded
            const lines = patternSection(result)
                .split('\n')
                .filter(line => line.startsWith('- ['));
            expect(lines.join('\n')).not.toContain('hammer');
        });

        it('다봉 패턴만 존재할 때 해당 다봉 패턴만 포함된다', () => {
            // 다봉 패턴에 관련된 봉의 단봉 패턴은 detectCandlePatternEntries에서 이미 제외됨
            const result = buildWith(afterDecline(makeEngulfingBars()));
            expect(result).toMatch(/Multi-candle pattern/);
            expect(result).not.toMatch(/Single candle pattern/);
        });

        it('최근 15봉 이전에만 존재하는 다봉 패턴은 감지 결과에 포함되지 않는다', () => {
            // bars[3], bars[4]: bullish_engulfing (bearish then engulfing bullish)
            // bars[5] ~ bars[19]: 15 neutral bars with no detectable pattern
            const engulfingPrev: Bar = {
                time: TEST_BAR_BASE_TIME + 3 * TEST_BAR_INTERVAL,
                open: 105,
                high: 106,
                low: 99,
                close: 100,
                volume: TEST_BAR_BASE_VOLUME,
            };
            const engulfingCurr: Bar = {
                time: TEST_BAR_BASE_TIME + 4 * TEST_BAR_INTERVAL,
                open: 99,
                high: 108,
                low: 98,
                close: 107,
                volume: TEST_BAR_BASE_VOLUME,
            };
            const neutralBars: Bar[] = Array.from(
                { length: CANDLE_PATTERN_DETECTION_BARS },
                (_, i) => ({
                    time: TEST_BAR_BASE_TIME + (5 + i) * TEST_BAR_INTERVAL,
                    open: 103,
                    high: 104,
                    low: 102,
                    close: 103,
                    volume: TEST_BAR_BASE_VOLUME,
                })
            );
            const leadingBars: Bar[] = Array.from({ length: 3 }, (_, i) => ({
                time: TEST_BAR_BASE_TIME + i * TEST_BAR_INTERVAL,
                open: 103,
                high: 104,
                low: 102,
                close: 103,
                volume: TEST_BAR_BASE_VOLUME,
            }));
            const bars = [
                ...leadingBars,
                engulfingPrev,
                engulfingCurr,
                ...neutralBars,
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('bullish_engulfing');
        });
    });

    describe('Skills 섹션 - type이 indicator_guide인 skill일 때', () => {
        it('Indicator Signal Guides 섹션에 포함된다', () => {
            const skill = makeSkill({
                type: 'indicator_guide',
                name: 'RSI Signal Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Indicator Signal Guides');
            expect(result).toContain('RSI Signal Guide');
        });

        it('패턴 분석 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'indicator_guide',
                name: 'RSI Signal Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Pattern Analysis\n');
        });

        it('활성화된 Skills 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'indicator_guide',
                name: 'RSI Signal Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Active Skills\n');
        });

        it('indicator_guide skill이 없을 때 Indicator Signal Guides 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('## Indicator Signal Guides\n');
        });

        it('여러 indicator_guide skill이 모두 Indicator Signal Guides 섹션에 포함된다', () => {
            const skills = [
                makeSkill({
                    type: 'indicator_guide',
                    name: 'RSI Signal Guide',
                }),
                makeSkill({
                    type: 'indicator_guide',
                    name: 'MACD Signal Guide',
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Indicator Signal Guides');
            expect(result).toContain('RSI Signal Guide');
            expect(result).toContain('MACD Signal Guide');
        });

        it('indicator_guide, pattern, regular skill이 각각 해당 섹션에 포함된다', () => {
            const indicatorGuideSkill = makeSkill({
                type: 'indicator_guide',
                name: 'RSI Signal Guide',
            });
            const patternSkill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const regularSkill = makeSkill({
                type: undefined,
                name: 'Generic Theory Strategy',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [indicatorGuideSkill, patternSkill, regularSkill],
            });
            expect(result).toContain('Indicator Signal Guides');
            expect(result).toContain('RSI Signal Guide');
            expect(result).toContain('Pattern Analysis');
            expect(result).toContain('Head and Shoulders');
            expect(result).toContain('## Active Skills\n');
            expect(result).toContain('Generic Theory Strategy');
        });

        it('gated-inactive indicator_guide skill은 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'indicator_guide',
                name: 'Low Confidence Guide',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['rsi_oversold'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('Low Confidence Guide');
            expect(result).not.toContain('## Indicator Signal Guides\n');
        });
    });

    describe('분석 요청 섹션 - 코드가 만드는 지표 카드', () => {
        const OLD_RULE_MARKERS = [
            'indicatorResults Writing Rules for Indicator Guides',
            'Indicator guide list (use these exact names for indicatorName):',
            'Each signal\'s `type` MUST be exactly "skill"',
            'The description field MUST be written in Korean',
            'Signal strength calibration:',
            'Signal trend assignment:',
            'EXACTLY ONE indicator guide',
            'simply omit that guide from indicatorResults',
            'name that combination of indicators in the description field',
        ];
        const build = (skills: Skill[]) =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });

        it('card 태그가 붙은 indicator_guide가 주입되면 모델이 쓰지 않는다는 한 줄만 남는다', () => {
            const result = build([
                makeSkill({
                    type: 'indicator_guide',
                    name: 'RSI Signal Guide',
                    computedCard: 'rsi',
                }),
            ]);
            expect(result).toContain(INDICATOR_CARDS_BUILT_BY_CODE_NOTE);
            for (const marker of OLD_RULE_MARKERS) {
                expect(result).not.toContain(marker);
            }
            // The guide's digest stays: it interprets the values in summary and plan.
            expect(result).toContain('### RSI Signal Guide');
        });

        it('태그가 없는 indicator_guide와 guide가 없는 카탈로그에는 그 줄도 없다', () => {
            for (const skills of [
                [
                    makeSkill({
                        type: 'indicator_guide',
                        name: 'RSI Signal Guide',
                    }),
                ],
                [],
            ]) {
                const result = build(skills);
                expect(result).not.toContain(
                    INDICATOR_CARDS_BUILT_BY_CODE_NOTE
                );
                expect(result).not.toContain('indicatorResults');
                for (const marker of OLD_RULE_MARKERS) {
                    expect(result).not.toContain(marker);
                }
            }
        });

        it('발화하지 않은 gated 카드 guide는 프롬프트에도, 그 줄에도 없다', () => {
            const result = build([
                makeSkill({
                    type: 'indicator_guide',
                    name: 'Low Confidence Guide',
                    computedCard: 'rsi',
                    gating: {
                        tier: 'gated',
                        signalKind: 'event',
                        triggers: ['rsi_oversold'],
                    },
                }),
            ]);
            expect(result).not.toContain(INDICATOR_CARDS_BUILT_BY_CODE_NOTE);
            expect(result).not.toContain('Low Confidence Guide');
        });

        it('그 줄은 pattern Writing Rules보다 앞에 위치한다', () => {
            const result = build([
                makeSkill({
                    type: 'indicator_guide',
                    name: 'RSI Signal Guide',
                    computedCard: 'rsi',
                }),
                makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
            ]);
            expect(
                result.indexOf(INDICATOR_CARDS_BUILT_BY_CODE_NOTE)
            ).toBeLessThan(result.indexOf('patternSummaries Writing Rules'));
        });

        it('indicatorResults/trendlines의 enum placeholder 스켈레톤은 제거되었다', () => {
            const result = build([]);
            // 스키마가 trend/direction enum을 강제하므로 placeholder 예시는 중복 → 제거.
            expect(result).not.toContain('"trend": "neutral"');
            expect(result).not.toContain('"direction": "ascending"');
        });
    });
    describe('분석 가이드라인 - Name Field Matching', () => {
        let result: string;

        beforeEach(() => {
            result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
        });

        it('공통 Name Field Matching 섹션이 포함된다', () => {
            expect(result).toContain('### Name Field Matching');
        });

        it('name 필드가 비어있으면 안 된다는 규칙이 명시된다', () => {
            expect(result).toContain('MUST exactly match');
            expect(result).toContain('empty strings');
        });

        it('verbatim copy 지시가 포함된다', () => {
            expect(result).toContain('Copy verbatim');
            expect(result).toContain('never translate, abbreviate');
        });

        it('적용 대상 필드가 명시된다 (skillName, strategyName): indicatorName은 모델이 쓰지 않는다', () => {
            expect(result).toContain('skillName');
            expect(result).toContain('strategyName');
            expect(result).not.toContain('indicatorName');
        });

        it('skill이 없으면 entry를 omit하라는 지시가 포함된다', () => {
            expect(result).toContain(
                'Omit the entry if no matching skill exists'
            );
        });

        it('skillName exact-match에 예외가 없다: patternSummaries는 나열된 패턴만 담는다', () => {
            expect(result).not.toContain(
                'an unlisted chart pattern you add yourself'
            );
            expect(result).not.toContain('add yourself');
            expect(result).toContain(
                'skillName follows the same exact-match rule for every listed Skills pattern entry: patternSummaries holds only the patterns in the Skills pattern list below'
            );
        });

        it('"Skills Are Guidance, Not a Boundary" 섹션이 포함된다', () => {
            expect(result).toContain('### Skills Are Guidance, Not a Boundary');
            expect(result).toContain('not an exhaustive catalog');
            expect(result).toContain('never invent data');
        });
    });

    describe('분석 요청 섹션 - patternSummaries: skill 카탈로그는 경계가 아니다', () => {
        it('목록 밖 패턴은 patternSummaries가 아니라 summary에만 쓰라고 말한다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain(
                `- List only the patterns in the Skills pattern list below; a shape you see that ${CHART_PATTERN_CANDIDATES_SECTION_HEADER} does not list may be described in summary, not as a patternSummaries entry.`
            );
            expect(result).not.toContain(
                'You may also add any other chart pattern'
            );
            expect(result).not.toContain('broadening formation');
        });

        it('"Do not include any patterns not listed" 금칙 문구는 더 이상 나타나지 않는다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain(
                'Do not include any patterns not listed below in patternSummaries'
            );
        });

        it('Chart Pattern Candidates 섹션 인트로는 목록이 판정이 아니라고 말하되 다른 패턴 보고는 권하지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(
                'The list is not a verdict: confirm or reject each by the actual shape.'
            );
            expect(result).toContain(
                'only listed patterns carry levels and targets'
            );
            expect(result).not.toContain('not exhaustive');
            expect(result).not.toContain('you may also report a pattern');
            expect(result).not.toContain('leave candidateId empty');
        });

        it('patternSummaries 규칙은 계산 섹션 서술의 일반 규칙을 가리킨다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
                ],
            });
            expect(result).toContain(
                `- In summary and every other text field, write about patterns as ${COMPUTED_SECTIONS_HEADING} in ## Analysis Guidelines says`
            );
            // The pattern-only sentence it replaced is gone — one rule, one place.
            expect(result).not.toContain(
                `Never describe how ${CHART_PATTERN_CANDIDATES_SECTION_HEADER} was produced`
            );
        });

        it('geometry 규칙에 형태 유사 목록이 더는 나오지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
                ],
            });
            expect(result.toLowerCase()).not.toContain('resemblance');
        });

        describe('geometry는 Candidate id가 있는 패턴만 싣는다 (인트로와 Writing Rules 일치)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
                ],
            });

            it('Candidate id가 있는 패턴만 geometry를 싣는다고 말한다', () => {
                expect(result).toContain(
                    `- Only a detected: true pattern listed with a Candidate id in ${CHART_PATTERN_CANDIDATES_SECTION_HEADER} carries geometry:`
                );
            });

            it('나머지 패턴은 geometry를 null로 둔다고 말한다', () => {
                expect(result).toContain(
                    `has no Candidate id in ${CHART_PATTERN_CANDIDATES_SECTION_HEADER} — sets geometry to null; describe its structure with keyPrices instead.`
                );
                expect(result).not.toContain(
                    'ground every key price in the bars'
                );
            });

            // The old rules told the model to fill geometry for unlisted
            // patterns, contradicting the section intro (CONVENTIONS.md#TE-12).
            it.each(['fill geometry', 'For every detected: true pattern'])(
                '어떤 규칙도 "%s"라고 말하지 않는다',
                phrase => {
                    expect(result).not.toContain(phrase);
                }
            );
        });

        it('geometry 규칙은 목표가가 Candidate id가 있는 패턴에만 계산된다고 말한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
                ],
            });
            expect(result).toContain(
                `the app derives both from geometry, and only for a pattern listed with a Candidate id in ${CHART_PATTERN_CANDIDATES_SECTION_HEADER}.`
            );
        });

        // Pipeline wording the 2026-10-08 A/B saw copied into user-facing
        // text — removed from the prompt on purpose (CONVENTIONS.md#TE-12).
        it.each([
            'pre-screener',
            'shape hint',
            'not drawable',
            'drawing checks',
        ])('프롬프트 어디에도 "%s"가 없다', phrase => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({ type: 'pattern', name: 'Head and Shoulders' }),
                ],
            });
            expect(result).not.toContain(phrase);
        });
    });

    describe('분석 요청 섹션 - patternSummaries trend 규칙', () => {
        it('trend 필수 압축 shape guard가 유지된다 (non-forced thinking-Claude 경로 보호)', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            // The schema's `required` list for patternSummaries[] is only
            // API-enforced for forced-tool providers (Gemini/OpenAI/haiku).
            // The thinking-Claude path (sonnet/opus, tool_choice: auto) is not
            // schema-enforced, and extractJsonWithRepair fixes JSON syntax only —
            // not shape — so this compact guard is retained for that path. The
            // original verbose phrasing stays deleted (pure schema-restatement).
            expect(result).toContain(
                'Every entry MUST include `trend` (bullish/bearish/neutral), including detected:false entries.'
            );
            expect(result).not.toContain(
                'trend field is REQUIRED for every patternSummaries entry'
            );
            expect(result).not.toContain('NEVER omit the trend field');
        });

        it('not-detected 패턴의 고유 방향 예시가 포함된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('head-and-shoulders → bearish');
            expect(result).toContain('inverse head-and-shoulders → bullish');
        });

        it('detected: false 패턴의 고유 방향 bias 매핑(behavioral rule)은 유지된다', () => {
            const skill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            // The schema cannot express WHICH trend value to assign for a
            // not-detected pattern — that domain mapping is behavioral and
            // stays even though the surrounding "is REQUIRED" prose was cut.
            expect(result).toContain(
                "set trend to the pattern's inherent directional bias"
            );
            expect(result).toContain(
                'use "neutral" only when the pattern has no inherent bias'
            );
        });
    });

    describe('요약 작성 가이드라인', () => {
        let result: string;

        beforeEach(() => {
            result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
        });

        it('접근 가능한 언어 지시가 포함된다', () => {
            expect(result).toContain('accessible');
        });

        it('전략 결론 포함 지시가 포함된다', () => {
            expect(result).toContain('INCLUDE strategy conclusions');
        });

        it('Summary Writing Checklist 섹션이 포함된다', () => {
            expect(result).toContain('Summary Writing Checklist');
        });

        it('Plan Vocabulary Boundary 블록의 모든 줄이 체크리스트 뒤, 결정 트리 앞에 렌더된다', () => {
            for (const line of PLAN_VOCABULARY_BOUNDARY) {
                expect(result).toContain(line);
            }
            const boundary = result.indexOf('### Plan Vocabulary Boundary');
            expect(boundary).toBeGreaterThan(
                result.indexOf('### Summary Writing Checklist')
            );
            expect(boundary).toBeLessThan(
                result.indexOf('### Action Recommendation Decision Tree')
            );
        });

        it('결론 단계가 투자자 시사점이 아니라 가격대와 조건을 묻는다', () => {
            expect(result).not.toContain('what does it mean for the investor');
            expect(result).not.toContain('investor takeaway');
        });

        it('체크리스트에 추세 방향 단계가 포함된다', () => {
            expect(result).toContain('1. STATE the overall trend');
        });

        it('체크리스트에 지표 요약 단계가 포함된다', () => {
            expect(result).toContain('2. SUMMARIZE key indicator');
        });

        it('체크리스트에 캔들/차트 패턴 단계가 포함된다', () => {
            expect(result).toContain(
                '3. REPORT detected chart/candle patterns'
            );
        });

        it('체크리스트에 지지/저항 단계가 포함된다', () => {
            expect(result).toContain(
                '5. DESCRIBE the nearest support and the nearest resistance'
            );
        });

        // 가격 표가 요약 바로 옆에 있다. 요약은 가까운 두 레벨과 분석 시점 가격만 숫자로 적는다.
        it('요약에 적을 숫자를 가까운 두 레벨과 분석 시점 가격, 비율 하나로 제한한다', () => {
            const checklist = result.slice(
                result.indexOf('### Summary Writing Checklist'),
                result.indexOf('### Plan Vocabulary Boundary')
            );
            expect(checklist).toContain(SUMMARY_NUMBERS_RULE);
            expect(SUMMARY_NUMBERS_RULE).toContain(
                'only for the nearest support, the nearest resistance and the snapshot price'
            );
            expect(SUMMARY_NUMBERS_RULE).toContain('at most one percentage');
        });

        // 숫자를 인용하라는 다른 규칙(이평선 간격, 되돌림 깊이, 패턴의 측정 비율)은 요약에서는 이 규칙에 진다.
        // 단기 급락 점검의 측정값 줄만 예외이고, 그 숫자는 비율 하나에 세지 않는다.
        it('숫자 규칙이 부딪히는 다른 규칙과의 우선순위를 스스로 말한다', () => {
            expect(SUMMARY_NUMBERS_RULE).toContain(
                'wins over every other rule or skill format that asks to quote a figure'
            );
            for (const figure of [
                'an MA spread',
                'a retracement depth',
                "a pattern's measured rate",
            ])
                expect(SUMMARY_NUMBERS_RULE).toContain(figure);
            expect(SUMMARY_NUMBERS_RULE).toContain('quote its Measured line');
            expect(SUMMARY_NUMBERS_RULE).toContain(
                'do not count toward the one percentage'
            );
            // 부딪히는 상대가 프롬프트에 실제로 있다.
            expect(result).toContain('with its Measured line');
            expect(result).toContain('Quote this figure or say nothing');
        });

        // 예문은 모델이 그대로 베낀다(DOM-16). 규칙은 따옴표로 묶은 예문을 두지 않는다.
        it('숫자 규칙은 베껴 쓸 수 있는 예문을 두지 않는다', () => {
            expect(SUMMARY_NUMBERS_RULE).not.toMatch(/["“”]|[가-힣]/);
        });

        it('summary 필드 안내가 숫자 규칙을 가리킨다', () => {
            expect(result).toContain(
                'Quote prices and percentages only as the Numbers rule of ### Summary Writing Checklist allows.'
            );
        });

        it('체크리스트에 리스크 평가 단계가 포함된다', () => {
            expect(result).toContain('6. ASSESS risk');
        });

        it('체크리스트에 결론 단계가 포함된다', () => {
            expect(result).toContain('7. CONCLUDE');
        });

        it('summary 문단을 빈 줄로 구분하도록 지시한다', () => {
            expect(result).toContain('Use \\n\\n between topic paragraphs');
            expect(result).toContain('3 to 5 short paragraphs');
        });
    });

    describe('매매 추천 가이드라인', () => {
        let result: string;

        beforeEach(() => {
            result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
        });

        it('Action Recommendation Decision Tree 섹션이 포함된다', () => {
            expect(result).toContain('Action Recommendation Decision Tree');
        });

        it('결정 트리 Step 1: entryRecommendation 판단 로직이 포함된다', () => {
            expect(result).toContain('Step 1');
            expect(result).toContain('"enter"');
            expect(result).toContain('"wait"');
            expect(result).toContain('"avoid"');
        });

        it('결정 트리 Step 2: 가격 계산 규칙이 포함된다', () => {
            expect(result).toContain('Step 2');
            expect(result).toContain(
                'entryPrices, stopLoss, and takeProfitPrices are REQUIRED for "enter", "wait", and "avoid" alike, whenever a supporting keyLevels/priceTargets value exists.'
            );
        });

        it('결정 트리 Step 3: 텍스트 필드 작성 지시가 포함된다', () => {
            expect(result).toContain('Step 3');
            expect(result).toContain('positionAnalysis');
            expect(result).toContain(
                'For "avoid", state the conditional trigger explicitly'
            );
            expect(result).toContain(
                'for "avoid" frame these as applying once the contingent entry triggers'
            );
            expect(result).toContain(
                'based on the (contingent) entry/exit prices for "avoid"'
            );
        });

        it('avoid/wait 판정에서도 keyLevels 기반 contingent 플랜을 강제한다', () => {
            expect(result).toContain(
                'ALWAYS derive a CONTINGENT plan from the nearest meaningful keyLevels'
            );
            expect(result).toContain(
                'Never leave entryPrices, stopLoss, or takeProfitPrices empty when keyLevels exist'
            );
        });

        it('contingent 플랜 강제와 함께 레벨 날조를 금지하는 grounding 제약이 포함된다', () => {
            expect(result).toContain('never invent or extrapolate a level');
            expect(result).toContain('an honest gap beats an invented number');
        });

        it('actionRecommendation 텍스트 필드를 문단과 목록으로 작성하도록 지시한다', () => {
            expect(result).toContain('Step 3 formatting');
            expect(result).toContain(
                'each actionRecommendation text field must be readable markdown in Korean'
            );
            expect(result).toContain(
                'use bullet lists for multiple prices or conditions'
            );
        });

        it('actionRecommendation 필드 가이던스가 포함된다', () => {
            expect(result).toContain('- actionRecommendation:');
        });

        it('actionRecommendation 가이던스에 positionAnalysis 하위 필드가 포함된다', () => {
            expect(result).toContain('positionAnalysis:');
        });

        it('actionRecommendation 가이던스에 entry 하위 필드가 포함된다', () => {
            expect(result).toContain('entry:');
        });

        it('actionRecommendation 가이던스에 exit 하위 필드가 포함된다', () => {
            expect(result).toContain('exit:');
        });

        it('actionRecommendation 가이던스에 riskReward 하위 필드가 포함된다', () => {
            expect(result).toContain('riskReward:');
        });

        it('entryPrices/stopLoss/takeProfitPrices 구조 placeholder는 제거되었다', () => {
            // 이 구조 필드들은 스키마가 강제하고 ### Action Recommendation Decision Tree가
            // 의미를 안내하므로 JSON placeholder 예시는 중복 → 제거.
            expect(result).not.toContain('"entryPrices": [165.00, 167.00]');
            expect(result).not.toContain('"stopLoss": 160.00');
            expect(result).not.toContain(
                '"takeProfitPrices": [180.00, 195.00]'
            );
        });
    });

    describe('Skills 섹션 - type이 strategy인 skill일 때', () => {
        const strategySkill = makeSkill({
            type: 'strategy',
            name: '엘리어트 파동',
        });

        it('Strategy Analysis 섹션에 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            expect(result).toContain('Strategy Analysis');
            expect(result).toContain('엘리어트 파동');
        });

        it('Active Skills 섹션에는 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            expect(result).not.toContain('## Active Skills\n');
        });

        it('Pattern Analysis 섹션에는 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            expect(result).not.toContain('## Pattern Analysis\n');
        });

        it('strategy skill에 대한 strategyResults Writing Rules 지시사항이 생성된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            expect(result).toContain(
                'strategyResults Writing Rules for Strategy Skills'
            );
            expect(result).toContain('- 엘리어트 파동');
        });

        it('strategyResults summary를 한 줄 나열이 아닌 마크다운 줄 단위로 작성하도록 지시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            expect(result).toContain(
                'Put each **label**: value item on its own line'
            );
            expect(result).toContain(
                'Never return strategyResults[].summary as one sentence'
            );
        });

        it('strategy skill이 없으면 strategyResults Writing Rules 지시사항이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain(
                'strategyResults Writing Rules for Strategy Skills'
            );
        });

        it('gated-inactive strategy skill은 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'strategy',
                name: '낮은신뢰도전략',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['rsi_oversold'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('낮은신뢰도전략');
            expect(result).not.toContain('Strategy Analysis');
        });

        it('pattern, strategy, regular skill이 모두 있을 때 각 섹션에 올바르게 분류된다', () => {
            const patternSkill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const strategySkill = makeSkill({
                type: 'strategy',
                name: '엘리어트 파동',
            });
            const regularSkill = makeSkill({
                type: undefined,
                name: 'Generic Theory Strategy',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [patternSkill, strategySkill, regularSkill],
            });
            expect(result).toContain('Pattern Analysis');
            expect(result).toContain('Head and Shoulders');
            expect(result).toContain('Strategy Analysis');
            expect(result).toContain('엘리어트 파동');
            expect(result).toContain('## Active Skills\n');
            expect(result).toContain('Generic Theory Strategy');
        });

        it('strategyInstruction의 trend는 압축 enum shape guard + neutral fallback(behavioral)을 유지한다 (non-forced thinking-Claude 경로 보호)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            // TREND_SCHEMA's enum/`required` is only API-enforced for
            // forced-tool providers. The thinking-Claude path (sonnet/opus,
            // tool_choice: auto) is not schema-enforced, and
            // extractJsonWithRepair fixes JSON syntax only — not shape — so
            // this compact guard is retained as that path's protection. The
            // original verbose "NEVER omit this field" phrasing stays dropped.
            expect(result).toContain(
                'MUST include `trend` as one of bullish/bearish/neutral.'
            );
            expect(result).not.toContain('NEVER omit this field');
            // The behavioral default (schema cannot express WHICH enum value to
            // pick when inconclusive) stays.
            expect(result).toContain('use "neutral"');
        });

        it('strategyInstruction의 REQUIRED FIELDS 헤더(schema-restatement)는 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [strategySkill],
            });
            // strategyResults[] requires 5 fields (id, strategyName, trend,
            // summary, confidenceWeight) in TECHNICAL_RESPONSE_SCHEMA — the
            // "REQUIRED FIELDS (never omit any)" header only re-labelled 3 of
            // them without adding behavioral content, so it was dropped.
            expect(result).not.toContain('REQUIRED FIELDS');
            // The per-field notes themselves (behavioral content) remain.
            expect(result).toContain('Field notes:');
            expect(result).toContain(
                'follow the Name Field Matching rule in ## Analysis Guidelines'
            );
        });
    });

    describe('Skills 섹션 - type이 candlestick인 skill일 때', () => {
        it('Candlestick Pattern Guides 섹션에 포함된다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Candlestick Pattern Guides');
            expect(result).toContain('Engulfing Pattern Guide');
        });

        it('패턴 분석 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Pattern Analysis\n');
        });

        it('candlePatterns 작성 규칙에 제공된 trend를 사용하라는 지시가 포함된다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain(
                'The trend field MUST use the value provided in the [trend: ...] label of ## Detected Candle Patterns. Do not re-judge or override it.'
            );
        });

        it('candlestick skill이 없어도 공통 가이드라인에 제공된 trend 사용 지시가 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain(
                'For each detected candle pattern, the candlePatterns[].trend field MUST copy the value from the [trend: ...] label in ## Detected Candle Patterns verbatim. Do not re-judge the trend yourself.'
            );
        });

        it('활성화된 Skills 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Active Skills\n');
        });

        it('candlestick skill이 없을 때 Candlestick Pattern Guides 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('## Candlestick Pattern Guides\n');
        });

        it('여러 candlestick skill이 모두 Candlestick Pattern Guides 섹션에 포함된다', () => {
            const skills = [
                makeSkill({
                    type: 'candlestick',
                    name: 'Engulfing Pattern Guide',
                }),
                makeSkill({
                    type: 'candlestick',
                    name: 'Doji Pattern Guide',
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Candlestick Pattern Guides');
            expect(result).toContain('Engulfing Pattern Guide');
            expect(result).toContain('Doji Pattern Guide');
        });

        it('candlestick, pattern, indicator_guide, strategy, regular skill이 각각 해당 섹션에 포함된다', () => {
            const candlestickSkill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const patternSkill = makeSkill({
                type: 'pattern',
                name: 'Head and Shoulders',
            });
            const indicatorGuideSkill = makeSkill({
                type: 'indicator_guide',
                name: 'RSI Signal Guide',
            });
            const strategySkill = makeSkill({
                type: 'strategy',
                name: '엘리어트 파동',
            });
            const regularSkill = makeSkill({
                type: undefined,
                name: 'Generic Theory Strategy',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    candlestickSkill,
                    patternSkill,
                    indicatorGuideSkill,
                    strategySkill,
                    regularSkill,
                ],
            });
            expect(result).toContain('Candlestick Pattern Guides');
            expect(result).toContain('Engulfing Pattern Guide');
            expect(result).toContain('Pattern Analysis');
            expect(result).toContain('Head and Shoulders');
            expect(result).toContain('Indicator Signal Guides');
            expect(result).toContain('RSI Signal Guide');
            expect(result).toContain('Strategy Analysis');
            expect(result).toContain('엘리어트 파동');
            expect(result).toContain('## Active Skills\n');
            expect(result).toContain('Generic Theory Strategy');
        });

        it('gated-inactive candlestick skill은 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Low Confidence Guide',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['bullish_engulfing'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('Low Confidence Guide');
            expect(result).not.toContain('## Candlestick Pattern Guides\n');
        });
    });

    describe('분석 요청 섹션 - Candlestick Writing Rules', () => {
        it('candlestick skill이 있을 때 candlePatterns Writing Rules 섹션이 포함된다', () => {
            const skill = makeSkill({
                type: 'candlestick',
                name: 'Engulfing Pattern Guide',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain(
                'candlePatterns Writing Rules for Candlestick Skills'
            );
        });

        it('candlestick skill이 없을 때 candlePatterns Writing Rules 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain(
                'candlePatterns Writing Rules for Candlestick Skills'
            );
        });

        it('candlestick skill 이름 목록이 분석 요청에 포함된다', () => {
            const skills = [
                makeSkill({
                    type: 'candlestick',
                    name: 'Engulfing Pattern Guide',
                }),
                makeSkill({
                    type: 'candlestick',
                    name: 'Doji Pattern Guide',
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain(
                'Candlestick pattern guide list to apply:'
            );
            expect(result).toContain('- Engulfing Pattern Guide');
            expect(result).toContain('- Doji Pattern Guide');
        });
    });

    describe('Skills 섹션 - type이 support_resistance인 skill일 때', () => {
        it('Support/Resistance Tool Guides 섹션에 포함된다', () => {
            const skill = makeSkill({
                type: 'support_resistance',
                name: '피봇 포인트',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain('Support/Resistance Tool Guides');
            expect(result).toContain('피봇 포인트');
        });

        it('활성화된 Skills 섹션에는 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'support_resistance',
                name: '피봇 포인트',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('## Active Skills\n');
        });

        it('support_resistance skill이 없을 때 Support/Resistance Tool Guides 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain('## Support/Resistance Tool Guides\n');
        });

        it('여러 support_resistance skill이 모두 Support/Resistance Tool Guides 섹션에 포함된다', () => {
            const skills = [
                makeSkill({
                    type: 'support_resistance',
                    name: '피봇 포인트',
                }),
                makeSkill({
                    type: 'support_resistance',
                    name: '피보나치 되돌림',
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Support/Resistance Tool Guides');
            expect(result).toContain('피봇 포인트');
            expect(result).toContain('피보나치 되돌림');
        });

        it('gated-inactive support_resistance skill은 포함되지 않는다', () => {
            const skill = makeSkill({
                type: 'support_resistance',
                name: 'Low Confidence SR',
                gating: {
                    tier: 'gated',
                    signalKind: 'event',
                    triggers: ['rsi_oversold'],
                },
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).not.toContain('Low Confidence SR');
            expect(result).not.toContain('## Support/Resistance Tool Guides\n');
        });
    });

    describe('분석 요청 섹션 - Support/Resistance Writing Rules', () => {
        it('support_resistance skill이 있을 때 keyLevels Writing Rules 섹션이 포함된다', () => {
            const skill = makeSkill({
                type: 'support_resistance',
                name: '피봇 포인트',
            });
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [skill],
            });
            expect(result).toContain(
                'keyLevels Writing Rules for Support/Resistance Tools'
            );
        });

        it('지지·저항·패턴 지시가 투자자 시사점·익절·손절선 예시로 summary를 끌지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [
                    makeSkill({
                        type: 'support_resistance',
                        name: '피봇 포인트',
                    }),
                    makeSkill({ type: 'pattern', name: '헤드앤숄더' }),
                ],
            });
            expect(result).toContain(
                'keyLevels Writing Rules for Support/Resistance Tools'
            );
            // PLAN_VOCABULARY_BOUNDARY와 맞서는 잔여 문구 — summary·keyPrices로 샌다.
            expect(result).not.toMatch(/for the investor/i);
            expect(result).not.toContain('take-profit assessment');
            expect(result).not.toContain('"손절선"');
        });

        it('support_resistance skill이 없을 때 keyLevels Writing Rules 섹션이 포함되지 않는다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).not.toContain(
                'keyLevels Writing Rules for Support/Resistance Tools'
            );
        });

        it('support_resistance skill 이름 목록이 분석 요청에 포함된다', () => {
            const skills = [
                makeSkill({
                    type: 'support_resistance',
                    name: '피봇 포인트',
                }),
                makeSkill({
                    type: 'support_resistance',
                    name: '피보나치 확장',
                }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills,
            });
            expect(result).toContain('Support/Resistance tool list to apply:');
            expect(result).toContain('- 피봇 포인트');
            expect(result).toContain('- 피보나치 확장');
        });
    });

    describe('Critical Response Rules', () => {
        it('분석 요청에 Critical Response Rules 섹션이 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(result).toContain('### Critical Response Rules');
        });

        it('스키마가 강제하는 타입/구조 재진술 규칙은 제거되었다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // responseSchema(필수/타입/items)가 강제하므로 프롬프트에서 제거됨.
            expect(result).not.toContain('return an empty array []');
            expect(result).not.toContain(
                'Never include null or undefined inside arrays'
            );
            expect(result).not.toContain(
                'must be plain numbers (e.g., 150.25), not strings'
            );
        });

        it('의미적 안티-할루시네이션 규칙은 유지된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            // 타임스탬프 verbatim 복사(어떤 값을 쓸지) — 스키마가 강제하지 못함.
            expect(result).toContain(
                'copied verbatim from the [ts:<number>] markers in the bar data'
            );
            // 옵셔널 객체 필드를 채울지/생략할지 — 모델 판단 가이드.
            expect(result).toContain(
                'For optional object fields (poc in keyLevels, actionRecommendation), provide an object that follows the field rules or omit the field entirely. Never set the object itself to null.'
            );
        });
    });

    describe('중복 지시문 통합 (SSOT)', () => {
        let result: string;

        beforeAll(() => {
            result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
        });

        describe('읽기 좋은 텍스트 포맷 규칙', () => {
            it('Readable Text Formatting Rules SSOT 블록이 정확히 한 번만 등장한다', () => {
                expect(
                    countOccurrences(
                        result,
                        '### Readable Text Formatting Rules'
                    )
                ).toBe(1);
            });

            it('Analysis Request 섹션의 중복 readable-text 재진술이 제거되었다', () => {
                expect(result).not.toContain(
                    'Use markdown-friendly readable text'
                );
            });

            it('paragraph 분리(\\n\\n) 지시는 SSOT 블록에만 남아 있다', () => {
                expect(result).toContain(
                    'Use \\n\\n to separate paragraphs when the context changes'
                );
                expect(result).not.toContain(
                    'Use \\n\\n to separate context paragraphs in summary and other long-form text fields'
                );
            });
        });

        describe('enum 허용값', () => {
            it('Allowed Enum Values 섹션은 제거되었다 (responseSchema enum이 강제)', () => {
                // 스키마의 enum이 모든 허용값을 강제하므로 프롬프트의 값 목록은 중복.
                expect(result).not.toContain('### Allowed Enum Values');
            });

            it('enum 값 목록 및 enum 재진술 규칙은 프롬프트에 더 이상 등장하지 않는다', () => {
                expect(result).not.toContain(
                    'riskLevel: "low", "medium", "high"'
                );
                expect(result).not.toContain(
                    'indicatorResults[].signals[].strength: "strong", "moderate", "weak"'
                );
                expect(result).not.toContain(
                    'trendlines[].direction: "ascending", "descending"'
                );
                expect(result).not.toContain(
                    'Enum fields must contain exactly one allowed literal, never pipe-separated text (see Allowed Enum Values below).'
                );
            });
        });
    });

    describe('Analysis Intent 블록', () => {
        it('프롬프트에 Analysis Intent 블록이 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

            expect(result).toContain('## Analysis Intent');
        });

        it('Analysis Intent 블록이 데이터 분석 지시를 포함한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

            expect(result).toContain('Analyze the symbol below');
        });

        // p22: the Analysis Intent block moved from the user prompt's head to
        // the head of `stable` (system message), so in the combined string it
        // now precedes the Timeframe framing that opens `dynamic`.
        it('Analysis Intent 블록이 Timeframe 섹션보다 앞에 위치한다 (stable head)', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

            const timeframeIndex = result.indexOf('Timeframe:');
            const intentIndex = result.indexOf('## Analysis Intent');

            expect(timeframeIndex).toBeGreaterThanOrEqual(0);
            expect(intentIndex).toBeGreaterThanOrEqual(0);
            expect(intentIndex).toBeLessThan(timeframeIndex);
        });

        it('Analysis Intent 블록이 Indicator Values 섹션보다 앞에 위치한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

            const intentIndex = result.indexOf('## Analysis Intent');
            const indicatorIndex = result.indexOf('## Indicator Values');

            expect(intentIndex).toBeGreaterThanOrEqual(0);
            expect(indicatorIndex).toBeGreaterThan(intentIndex);
        });

        it('제공된 숫자를 사용하되 Market Reference를 권고 맥락으로 다루라는 안내가 포함된다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });

            expect(result).toContain(
                'treat the Market Reference as advisory context'
            );
        });
    });

    describe('결정성 보장 (Determinism)', () => {
        it('동일 입력으로 두 번 호출하면 동일한 문자열을 반환한다', () => {
            const bars = [makeBar(0), makeBar(1)];
            const indicators = makeIndicators();
            const skills = [makeSkill({ name: 'Skill A' })];

            const result1 = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills,
            });
            const result2 = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills,
            });

            expect(result1).toBe(result2);
        });

        it('skills 배열 순서가 달라도 동일한 문자열을 반환한다', () => {
            const bars = [makeBar(0)];
            const indicators = makeIndicators();
            const skillA = makeSkill({
                name: 'Zeta Skill',
                content: '## Zeta\n- content',
            });
            const skillB = makeSkill({
                name: 'Alpha Skill',
                content: '## Alpha\n- content',
            });

            const result1 = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills: [skillA, skillB],
            });
            const result2 = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills: [skillB, skillA],
            });

            expect(result1).toBe(result2);
        });

        it('skills가 name 기준 오름차순으로 정렬되어 포함된다', () => {
            const bars = [makeBar(0)];
            const indicators = makeIndicators();
            const skillA = makeSkill({
                name: 'Zebra Skill',
                content: '## Zebra\n- content',
            });
            const skillB = makeSkill({
                name: 'Apple Skill',
                content: '## Apple\n- content',
            });

            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills: [skillA, skillB],
            });

            const zebraIndex = result.indexOf('Zebra Skill');
            const appleIndex = result.indexOf('Apple Skill');

            expect(appleIndex).toBeLessThan(zebraIndex);
        });
    });

    describe('SMC 섹션', () => {
        const bars = Array.from({ length: 100 }, (_, i) => makeBar(i));

        it('should show insufficient data message when SMC is empty', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).toContain('Insufficient data for SMC analysis');
        });

        it('should format structure breaks with BOS/CHoCH labels', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                structureBreaks: [
                    {
                        index: 95,
                        price: 155.0,
                        type: 'bullish',
                        breakType: 'bos',
                    },
                    {
                        index: 97,
                        price: 160.0,
                        type: 'bearish',
                        breakType: 'choch',
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('[BOS] bullish at 155.00');
            expect(result).toContain('[CHOCH] bearish at 160.00');
            expect(result).toContain('Market Structure');
        });

        it('should show only unmitigated order blocks', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                orderBlocks: [
                    {
                        startIndex: 80,
                        high: 152.0,
                        low: 149.0,
                        type: 'bullish',
                        isMitigated: false,
                    },
                    {
                        startIndex: 85,
                        high: 162.0,
                        low: 158.0,
                        type: 'bearish',
                        isMitigated: true,
                    },
                    {
                        startIndex: 90,
                        high: 145.0,
                        low: 142.0,
                        type: 'bullish',
                        isMitigated: false,
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('bullish OB: 149.00 ~ 152.00');
            expect(result).toContain('bullish OB: 142.00 ~ 145.00');
            expect(result).not.toContain('bearish OB: 158.00 ~ 162.00');
        });

        it('adds a ±% / ATR distance to each unmitigated order block, and tags only the single nearest-above and nearest-below one', () => {
            // bars fixture -> last close = 199; atr override = 2.45.
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                orderBlocks: [
                    {
                        startIndex: 10,
                        high: 205.0,
                        low: 202.0,
                        type: 'bearish',
                        isMitigated: false,
                    }, // near edge 202 -> +3 above (nearest above)
                    {
                        startIndex: 20,
                        high: 220.0,
                        low: 215.0,
                        type: 'bearish',
                        isMitigated: false,
                    }, // near edge 215 -> +16 above (farther, untagged)
                    {
                        startIndex: 30,
                        high: 195.0,
                        low: 190.0,
                        type: 'bullish',
                        isMitigated: false,
                    }, // near edge 195 -> -4 below (only one, nearest below)
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc, atr: [TEST_ATR_VALUE] }),
            });
            expect(result).toContain(
                'bearish OB: 202.00 ~ 205.00 (89 bars ago) (+1.51% / +1.2 ATR from price) [nearest above]'
            );
            expect(result).toContain(
                'bearish OB: 215.00 ~ 220.00 (79 bars ago) (+8.04% / +6.5 ATR from price)'
            );
            expect(result).not.toMatch(/215\.00 ~ 220\.00.*\[nearest/);
            expect(result).toContain(
                'bullish OB: 190.00 ~ 195.00 (69 bars ago) (-2.01% / -1.6 ATR from price) [nearest below]'
            );
        });

        it('should show "No active order blocks" when all are mitigated', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                orderBlocks: [
                    {
                        startIndex: 80,
                        high: 152.0,
                        low: 149.0,
                        type: 'bullish',
                        isMitigated: true,
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('No active order blocks');
        });

        it('should show only unmitigated fair value gaps', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                fairValueGaps: [
                    {
                        index: 88,
                        high: 153.5,
                        low: 151.0,
                        type: 'bullish',
                        isMitigated: false,
                    },
                    {
                        index: 92,
                        high: 160.0,
                        low: 158.5,
                        type: 'bearish',
                        isMitigated: true,
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('bullish FVG: 151.00 ~ 153.50');
            expect(result).not.toContain('bearish FVG: 158.50 ~ 160.00');
        });

        it('adds a ±% / ATR distance to each unmitigated FVG, and tags the nearest-above/nearest-below one', () => {
            // bars fixture -> last close = 199; atr override = 2.45.
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                fairValueGaps: [
                    {
                        index: 15,
                        high: 204.0,
                        low: 201.0,
                        type: 'bullish',
                        isMitigated: false,
                    }, // near edge 201 -> +2 above (only one, nearest above)
                    {
                        index: 25,
                        high: 196.0,
                        low: 193.0,
                        type: 'bearish',
                        isMitigated: false,
                    }, // near edge 196 -> -3 below (only one, nearest below)
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc, atr: [TEST_ATR_VALUE] }),
            });
            expect(result).toContain(
                'bullish FVG: 201.00 ~ 204.00 (84 bars ago) (+1.01% / +0.8 ATR from price) [nearest above]'
            );
            expect(result).toContain(
                'bearish FVG: 193.00 ~ 196.00 (74 bars ago) (-1.51% / -1.2 ATR from price) [nearest below]'
            );
        });

        it('should show equal highs/lows as liquidity pools', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                equalHighs: [
                    {
                        price: 165.0,
                        firstIndex: 70,
                        secondIndex: 85,
                    },
                ],
                equalLows: [
                    {
                        price: 140.0,
                        firstIndex: 60,
                        secondIndex: 78,
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain(
                '- Equal Highs at 165.00 (buy-side liquidity) (-17.09% from price) (14 bars ago, span 15 bars)'
            );
            expect(result).toContain(
                '- Equal Lows at 140.00 (sell-side liquidity) (-29.65% from price) (21 bars ago, span 18 bars)'
            );
            expect(result).toContain('Liquidity Pools');
        });

        it('should show premium/discount/equilibrium zones with price position', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                premiumZone: { high: 170.0, low: 160.0, type: 'premium' },
                equilibriumZone: {
                    high: 160.0,
                    low: 150.0,
                    type: 'equilibrium',
                },
                discountZone: { high: 150.0, low: 140.0, type: 'discount' },
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('Premium Zone: 160.00 ~ 170.00');
            expect(result).toContain('Equilibrium Zone: 150.00 ~ 160.00');
            expect(result).toContain('Discount Zone: 140.00 ~ 150.00');
            expect(result).toMatch(
                /Snapshot Price \(.+\) is in (premium|discount|equilibrium|neutral) zone/
            );
            expect(result).toContain('is in premium zone');
        });

        it('classifies the snapshot price as "discount" when at/below the discount high and no premium match', () => {
            // classifyPriceZone else-arm coverage: with premium null the first
            // branch is skipped, and price (last close ≈ 145) <= discountZone.high
            // (150) selects the 'discount' arm. The premium-zone test above only
            // exercises the 'premium' branch.
            const discountBars = Array.from({ length: 5 }, (_, i) =>
                makeBar(i, 145)
            );
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                discountZone: { high: 150.0, low: 140.0, type: 'discount' },
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: discountBars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('is in discount zone');
            expect(result).not.toContain('is in premium zone');
        });

        it('labels SMC price-zone line as "Snapshot Price" (not "Current price")', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                premiumZone: { high: 170.0, low: 160.0, type: 'premium' },
                equilibriumZone: {
                    high: 160.0,
                    low: 150.0,
                    type: 'equilibrium',
                },
                discountZone: { high: 150.0, low: 140.0, type: 'discount' },
            };
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).toMatch(
                /Snapshot Price \([\d.]+\) is in (premium|discount|equilibrium|neutral) zone/
            );
            expect(prompt).not.toMatch(/Current price \(/);
        });

        it('should show swing points with bars ago', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                swingHighs: [{ index: 95, price: 168.0, type: 'high' }],
                swingLows: [{ index: 90, price: 142.0, type: 'low' }],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            expect(result).toContain('Swing High: 168.00 (4 bars ago)');
            expect(result).toContain('Swing Low: 142.00 (9 bars ago)');
        });

        it('should cap order blocks to SMC_MAX_ORDER_BLOCKS (5)', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                orderBlocks: Array.from({ length: 10 }, (_, i) => ({
                    startIndex: 50 + i * 3,
                    high: 150 + i,
                    low: 148 + i,
                    type: 'bullish' as const,
                    isMitigated: false,
                })),
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            const obMatches = result.match(/bullish OB:/g);
            expect(obMatches).toHaveLength(5);
        });

        it('should appear after Indicator Values section', () => {
            const smc: SMCResult = {
                ...EMPTY_SMC_RESULT,
                structureBreaks: [
                    {
                        index: 95,
                        price: 155.0,
                        type: 'bullish',
                        breakType: 'bos',
                    },
                ],
            };
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ smc }),
            });
            const indicatorIdx = result.indexOf('## Indicator Values');
            // lastIndexOf: ANALYSIS_GUIDELINES의 'Price Reference Naming' 항목이
            // '## Smart Money Concepts (SMC)' 문자열을 참조하므로, 실제 SMC 섹션
            // 시작점을 찾으려면 마지막 등장 위치를 사용한다.
            const smcIdx = result.lastIndexOf('## Smart Money Concepts (SMC)');
            expect(indicatorIdx).toBeGreaterThan(-1);
            expect(smcIdx).toBeGreaterThan(indicatorIdx);
        });
    });

    describe('스퀴즈 모멘텀 강화', () => {
        const bars = Array.from({ length: 50 }, (_, i) => makeBar(i));

        const makeSqz = (
            overrides?: Partial<SqueezeMomentumResult>
        ): SqueezeMomentumResult => ({
            momentum: null,
            sqzOn: null,
            sqzOff: null,
            noSqz: null,
            increasing: null,
            ...overrides,
        });

        it('should show squeeze duration when sqzOn is consecutive', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0, sqzOff: true }),
                makeSqz({ momentum: 1.5, sqzOn: true }),
                makeSqz({ momentum: 2.0, sqzOn: true }),
                makeSqz({ momentum: 2.5, sqzOn: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('duration: 3 bars');
        });

        it('should not show duration when last bar is not sqzOn', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0, sqzOn: true }),
                makeSqz({ momentum: 1.5, sqzOff: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).not.toMatch(/duration: \d+ bars/);
        });

        it('should detect bullish zero-cross with bars ago', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: -2.0, sqzOn: true }),
                makeSqz({ momentum: -1.0, sqzOn: true }),
                makeSqz({ momentum: 0.5, sqzOn: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('bullish zero-cross (0 bars ago)');
        });

        it('should detect bearish zero-cross with bars ago', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 2.0, sqzOff: true }),
                makeSqz({ momentum: 1.0, sqzOff: true }),
                makeSqz({ momentum: -0.5, sqzOff: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('bearish zero-cross (0 bars ago)');
        });

        it('should not show zero-cross when none in lookback', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0, sqzOff: true }),
                makeSqz({ momentum: 2.0, sqzOff: true }),
                makeSqz({ momentum: 3.0, sqzOff: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).not.toContain('zero-cross');
        });

        it('should treat sqzOn null the same as false for duration', () => {
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0 }),
                makeSqz({ momentum: 1.5, sqzOn: true }),
                makeSqz({ momentum: 2.0, sqzOn: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('duration: 2 bars');
        });

        it('should handle empty squeezeMomentum array', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: [] }),
            });
            expect(result).toContain('Squeeze Momentum');
            expect(result).toContain('N/A');
        });

        it('should show momentum trend label', () => {
            const data: SqueezeMomentumResult[] = Array.from(
                { length: 10 },
                (_, i) =>
                    makeSqz({
                        momentum: 1 + i * 0.5,
                        sqzOff: true,
                        increasing: true,
                    })
            );
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toMatch(/Squeeze Momentum.*\[rising]/);
        });

        it('labels the squeeze state "squeeze OFF" when sqzOff is set (not ON)', () => {
            // sqzStateLabel: sqzOn false + sqzOff true → the first else-arm
            // ('squeeze OFF'). Without this case only the 'squeeze ON' arm is
            // exercised by the duration tests above.
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0, sqzOff: true }),
                makeSqz({ momentum: 1.5, sqzOff: true }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('squeeze OFF');
            expect(result).not.toContain('squeeze ON');
            expect(result).not.toContain('no squeeze');
        });

        it('labels the squeeze state "no squeeze" when neither sqzOn nor sqzOff is set', () => {
            // sqzStateLabel: both flags falsy → the final fallthrough arm
            // ('no squeeze'). momentum must be non-null so the line is not the
            // N/A early-return.
            const data: SqueezeMomentumResult[] = [
                makeSqz({ momentum: 1.0 }),
                makeSqz({ momentum: 1.5 }),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ squeezeMomentum: data }),
            });
            expect(result).toContain('no squeeze');
            expect(result).not.toContain('squeeze ON');
            expect(result).not.toContain('squeeze OFF');
        });
    });

    describe('Confluence Assessment 가이드라인', () => {
        const bars = Array.from({ length: 5 }, (_, i) => makeBar(i));

        // UX audit: 모델이 "룰 엔진", "washout", "x / 100"을 사용자
        // 문장에 그대로 옮겨 적었다. 내부 라벨은 설명하되 이름으로 쓰지 못하게 한다.
        it('tells the model that engine labels are internal and must not appear in output', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).toContain(
                'are internal. In every output field describe what they measure in plain trading language; never write the words "engine" (엔진), "rule engine", "confluence", or "washout", and never quote an "x / 100" score.'
            );
        });

        /**
         * The model echoes whatever labels it is shown, so neither an instruction
         * nor a DATA line (section header, verdict line, base-rate text) may carry
         * "confluence", "washout" or "engine" — the one exception is the
         * internal-labels rule itself, which has to name them to ban them.
         * Scanned on a short history (not-measurable branches) and a long daily
         * history (every measured block), with the skill-gated instruction blocks on.
         */
        it.each([
            ['short history', 5],
            ['long daily history', 260],
        ])(
            'no line of the assembled prompt (%s) names confluence / washout / engine outside the internal-labels rule',
            (_label, barCount) => {
                const result = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: Array.from({ length: barCount }, (_, i) =>
                        makeBar(i)
                    ),
                    indicators: makeIndicators(),
                    skills: [
                        makeSkill({
                            name: 'Guide',
                            type: 'indicator_guide',
                            computedCard: 'rsi',
                        }),
                        makeSkill({ name: 'Candle', type: 'candlestick' }),
                        makeSkill({
                            name: 'SR',
                            type: 'support_resistance',
                        }),
                    ],
                });
                // The skill-gated instruction blocks must actually be part of what is scanned.
                expect(result).toContain(INDICATOR_CARDS_BUILT_BY_CODE_NOTE);
                expect(result).toContain(
                    'name the converging levels in the reason field'
                );
                expect(result).toContain(
                    'which side has more independent indicator groups agreeing'
                );
                expect(result).toContain('## Deterministic Metrics');
                const BANNED = /confluence|washout|\bengine\b|엔진/i;
                const INTERNAL_RULE = 'are internal. In every output field';
                const offenders = result
                    .split('\n')
                    .filter(line => !line.includes(INTERNAL_RULE))
                    .filter(line => BANNED.test(line));
                expect(offenders).toEqual([]);
                // The agreement block prints group counts, never a 0-100 score the model could quote.
                const scoreLines = result
                    .split('\n')
                    .filter(line => !line.includes(INTERNAL_RULE))
                    .filter(line => /Agreement score|\/ ?100\b/i.test(line));
                expect(scoreLines).toEqual([]);
            }
        );

        it('no longer instructs the model to cite the rule engine or the washout label by name', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).not.toContain('that the rule engine abstained');
            expect(result).not.toContain('say the confluence is corroborated');
            expect(result).toContain(
                'that the automatic indicator tally could not be measured'
            );
            expect(result).toContain(
                'describing it as a short-term sell-off that has run its course rather than naming the label'
            );
        });

        it('defers the tally to the computation instead of asking the model to count', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).toContain('### Indicator Agreement Assessment');
            expect(result).toContain('is computed, not judged by you');
            // The replaced instruction told the model to tally categories itself, which
            // produced a count nothing downstream could verify and which counted four
            // transforms of the same close series as four confirmations.
            expect(result).not.toContain('2+ independent signals');
            expect(result).not.toContain('Count confirming signals');
        });

        it('asks for whole group counts, the anticipated ones apart, and one Korean name for a group', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            const section = result.slice(
                result.indexOf('### Indicator Agreement Assessment'),
                result.indexOf('### Indicator State')
            );
            expect(section.split('\n')).toContain(
                '- In every output field give indicator group counts as whole numbers, as the "Agreeing indicator groups" line prints them; never write a fractional count. When that line lists groups with anticipated signals only, mention them separately, as signals that are anticipated, not completed. In Korean call a group "지표군".'
            );
        });

        it.each([
            [
                'names a SIGLENS measurement and its scope',
                '- A line that says "Measured by SIGLENS on past charts" is SIGLENS\'s own measurement over many charts, not of this one: describe it that way (in Korean "시그렌즈가 과거 차트로 측정한 결과"), with how many symbols and which years it covers when the line gives them.',
            ],
            [
                'calls the counting unit a group',
                '- The tally is descriptive (read its Reliability line): cite it as how many indicator groups agree, never as the reason for a verdict on its own.',
            ],
            [
                'leaves patterns, SMC and levels to the model',
                '- The tally covers indicator crosses and flips only. Pattern detection, SMC structure, and support/resistance are yours to judge. When they agree with the tally, say the signal is corroborated beyond the indicators; when they disagree, treat it as a conflict and follow ### Conflicting Signals.',
            ],
            [
                'compares completed groups first in a conflict',
                '- When indicators give conflicting signals (e.g. RSI overbought but MACD bullish cross), list each signal individually and then state which side has more independent indicator groups agreeing. Compare the groups with a completed signal first; when those counts are equal, or the groups with anticipated signals only point the other way, state both facts instead of naming one side as ahead.',
            ],
            [
                'points the summary at the same comparison',
                '- If signals conflict, state the mixed picture and which side has more independent indicator groups agreeing, compared as ### Conflicting Signals says.',
            ],
            [
                'leaves a strategy that does not apply out of the summary and keeps its entry',
                '4. INCLUDE strategy conclusions — for each strategy in strategyResults that applies to this chart, state its finding (e.g., MACD/MA cycle stage, divergence detection result, mean reversion signal, breakout setup, Fibonacci level, Elliott wave position). If a strategy contradicts the dominant trend, explicitly state the conflict. Leave out of the summary a strategy whose own entry says it does not apply to this chart (its timeframe, market or data): write no sentence saying that it does not apply or why. Its strategyResults entry is still required.',
            ],
        ])('prints the rule that %s', (_label, rule) => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result.split('\n')).toContain(rule);
        });

        it('keeps silent about a sell-off check that reads none or is not measurable, in the same rule that asks to cite any other reading', () => {
            const rule = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            })
                .split('\n')
                .find(line =>
                    line.startsWith(
                        '- When ## Deterministic Metrics shows a Short-term sell-off check with a Reading line other than none, state it next to the tally'
                    )
                );
            expect(rule).toMatch(
                /When a reading other than none prints no Measured line, state the reading only and quote no rate for it\. When the Reading line of the check is none, or the block says Not measurable instead of a Reading line, do not mention the check at all: no sentence saying that it found nothing or could not be measured, and do not judge such a reading yourself\. Only a strategy entry whose own format asks for the reading still gives it, and for Not measurable says that it cannot be judged on this chart\.$/
            );
        });

        it('calls the counting unit by one name: no "indicator families" in the prompt', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: Array.from({ length: 260 }, (_, i) => makeBar(i)),
                indicators: makeIndicators(),
            });
            expect(result).toContain('Counting unit: indicator groups.');
            expect(result).not.toMatch(/\bfamil(?:y|ies)\b/i);
        });

        it('has no "family" in the base-rate line of any verdict, printed today or not', () => {
            const verdicts: Record<MeasuredBaseRate['verdict'], true> = {
                beats_placebo: true,
                no_edge: true,
                insufficient_sample: true,
            };
            for (const verdict of Object.keys(
                verdicts
            ) as MeasuredBaseRate['verdict'][]) {
                const line = formatBaseRateLine(
                    { ...PATTERN_POOLED_BASE_RATE, verdict },
                    'double_top'
                );
                expect(line).toContain('- Measured by SIGLENS on past charts');
                expect(line).not.toMatch(/\bfamil(?:y|ies)\b/i);
            }
        });

        it('actually renders the deterministic block the instruction points at', () => {
            // The instruction says "see ## Deterministic Metrics". If the section were
            // wired up wrong the prompt would reference a block that does not exist and
            // the model would fall back to guessing — the exact failure being removed.
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).toContain('## Deterministic Metrics');
            expect(result).toContain('### Indicator Agreement');
        });

        it('still claims the non-indicator evidence for the model', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            // Handing the indicator tally to the engine must not read as "the engine
            // decides confluence" — patterns, SMC and S/R are still the model's call.
            expect(result).toContain(
                'Pattern detection, SMC structure, and support/resistance are yours to judge'
            );
        });

        it('treats the tally as descriptive and pairs it with the washout reading', () => {
            // Re-measured 2026-09: the daily entry rule trailed the baseline in every period,
            // and on washout days the tally reads bearish about two thirds of the time. The
            // prompt must not let a bearish tally overrule a measured washout on its own.
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(result).toContain(
                'never as the reason for a verdict on its own'
            );
            expect(result).toContain(
                'When ## Deterministic Metrics shows a Short-term sell-off check with a Reading line other than none, state it next to the tally with its Measured line'
            );
            expect(result).toContain(
                "a bearish tally is that reading's normal state rather than evidence against it"
            );
        });
    });

    describe('entryRecommendation 판단 규칙 (컨플루언스 권위 철회, 2026-09-25)', () => {
        const bars = Array.from({ length: 5 }, (_, i) => makeBar(i));
        const result = () =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });

        it('Step 1은 진입 구간 배치이고, 코드가 계획 상태에서 판정을 정한다고 정확히 말한다', () => {
            const out = result();
            expect(out).toContain(
                `- Step 1 — Place the entry zone. Code reads the plan state from your entry zone, stop and targets and the last close, and sets entryRecommendation from it: "enter" when the last close is inside the zone (its low <= close <= its high, edges included), "wait" when the zone lies wholly below the close (a pullback plan) or wholly above it (a plan that needs a rise into the zone), "avoid" when no target lies at least ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR above the zone or the close is already at or below the stop. Set entryRecommendation to that value. Put the zone at the level your analysis names for the entry (a support, a pullback level, a breakout level), not at the last close by default (printed in ## Deterministic Metrics → Entry Zone vs Last Close): let the zone contain the close only when the close itself sits at that level or the short-term sell-off path below applies, and never widen or shift a zone to reach the close. A zone whose high is below the close is a pullback plan and reads "wait".`
            );
        });

        it('경고 신호로 판정을 가르던 옛 enter/wait/avoid 정의는 남지 않는다', () => {
            const out = result();
            expect(out).not.toContain('"enter" (other charts)');
            expect(out).not.toContain(
                '"wait": setup forming but not confirmed'
            );
            expect(out).not.toContain('"avoid": price extended from support');
            expect(out).not.toContain('bullish confluence from 2+ categories');
            expect(out).not.toContain('bearish confluence dominates');
            expect(out).not.toContain('Determine entryRecommendation');
        });

        it('구조적 risk:reward 블록과 되돌림 가격대 불릿은 어느 프롬프트에도 없다', () => {
            const out = result();
            expect(out).not.toContain('Risk:Reward From Current Price');
            expect(out).not.toContain('structural risk:reward');
            expect(out).not.toContain('structural ratio');
            expect(out).not.toContain('sub-1.0');
            expect(out).not.toContain('named pullback level');
            expect(out).not.toContain('within 1% of its edges');
            expect(out).toContain(
                'The indicator-agreement entry and exit conditions are descriptive tallies'
            );
        });

        it('Step 1의 종가 문장은 고정 접두부에, 종가 숫자는 동적 블록에 있다', () => {
            const { stable, dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });
            expect(stable).toContain(
                'not at the last close by default (printed in ## Deterministic Metrics → Entry Zone vs Last Close)'
            );
            // The A/B showed this sentence put 78% of plans at the close; it stays out of both parts.
            expect(stable + dynamic).not.toContain(
                'make the zone contain the last close'
            );
            expect(dynamic).toContain('### Entry Zone vs Last Close');
            expect(stable).not.toContain('Last close ');
        });
    });

    describe('entryRecommendation washout 경로 (룰 엔진 판정, 2026-09-26)', () => {
        const bars = Array.from({ length: 5 }, (_, i) => makeBar(i));
        const result = () =>
            buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
            });

        it('washout 경로는 구간을 종가 영역에 두게 하고, Step 1 바로 뒤에 온다', () => {
            const out = result();
            const washoutAt = out.indexOf(
                '  - Short-term sell-off path: when ## Deterministic Metrics prints "Entry verdict (computed): enter — sell-off path", put the entry zone at the snapshot close area so the close is inside it'
            );
            expect(washoutAt).toBeGreaterThan(-1);
            // Step 1 states the rule first, the sell-off path is its exception that follows.
            expect(washoutAt).toBeGreaterThan(
                out.indexOf('- Step 1 — Place the entry zone.')
            );
            expect(washoutAt).toBeLessThan(
                out.indexOf('- Contingent Plan Mandate:')
            );
        });

        it('washout 경로에는 확인 신호를 요구하지 않고, 동반 현상은 판정을 바꾸지 않는 위험으로만 쓴다', () => {
            const out = result();
            expect(out).toContain(
                'do not wait for confirmation (a reversal candle, a close back above MA5/MA20, a cross back out of the oversold zone)'
            );
            expect(out).toContain(
                'name them as risks in the prose, never as reasons to move the zone away from the close'
            );
        });

        it('뉴스성 급락으로 판정이 보류되면 모델이 구간을 직접 잡고 기저율을 근거로 쓰지 않는다', () => {
            expect(result()).toContain(
                'When the short-term sell-off block prints "Entry verdict (computed): none" because a company event landed in the last sessions or after the last bar, treat the drop as news-driven: place the zone yourself from the event and the chart, and do not cite the sell-off base rate as support.'
            );
        });

        it('시장 이벤트가 있으면 결정론 섹션까지 전달되어 washout 판정을 보류시킨다', () => {
            const DAY = 86_400;
            const closes = [
                ...Array.from({ length: 249 }, (_, i) => 100 + i * 0.5),
                205,
            ];
            const daily = closes.map((close, i) => ({
                time: 1_700_006_400 + i * DAY,
                open: close,
                high: close + 1,
                low: close - 1,
                close,
                volume: 1000 + i,
            }));
            const lastMs = daily.at(-1)!.time * 1000;
            const build = (events: MarketEvent[]) =>
                buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: daily,
                    indicators: makeIndicators(),
                    skills: [],
                    timeframe: '1Day',
                    assetClass: 'equity',
                    locale: 'ko',
                    priorAnalyses: [],
                    marketEvents: events,
                });
            expect(build([])).toContain(
                'Entry verdict (computed): enter — sell-off path.'
            );
            const withEarnings = build([
                {
                    publishedAt: new Date(lastMs + 3_600_000),
                    category: 'earnings',
                    sentiment: 'bearish',
                    impact: 'high',
                },
            ]);
            expect(withEarnings).toContain(
                'Entry verdict (computed): none — a high-impact earnings-related news event'
            );
            expect(withEarnings).not.toContain(
                'Entry verdict (computed): enter — sell-off path.'
            );
        });

        it('컨플루언스 진입·청산 규칙은 어떤 판정의 전제도 거부권도 아니다', () => {
            expect(result()).toContain(
                'The indicator-agreement entry and exit conditions are descriptive tallies: neither is a prerequisite for, nor a veto of, any entryRecommendation value.'
            );
        });
    });

    describe('손절 하한·목표 여유 문구와 후보 목록 (WP-15 core-2)', () => {
        const DAY = 86_400;
        const closes = Array.from(
            { length: 260 },
            (_, i) => 100 + i * 0.3 + Math.sin(i / 5) * 6
        );
        const daily = closes.map((close, i) => ({
            time: 1_700_006_400 + i * DAY,
            open: close,
            high: close + 1.5,
            low: close - 1.5,
            close,
            volume: 1000 + i,
        }));
        const built = () =>
            buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: daily,
                indicators: makeIndicators(),
            });

        it('Step 2의 손절 문장은 하한과 코드의 이동 규칙을 정확히 말한다', () => {
            const { stable, dynamic } = built();
            const out = `${stable}\n${dynamic}`;
            expect(out).toContain(
                `stopLoss: single number at a support level at least ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR below the low of entryPrices`
            );
            expect(out).toContain(
                `Code moves a stop that is closer than ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR below the zone low, or more than ${spellSmallInteger(SL_MAX_ATR_MULTIPLIER)} ATR below the zone's middle, to the first printed support at least ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR below the zone low (or ${SL_FALLBACK_ATR_MULTIPLIER} ATR below the zone low when no printed support lies between ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR below the zone low and ${spellSmallInteger(SL_MAX_ATR_MULTIPLIER)} ATR below its middle; a zone too wide for any stop to fit in that range is left with no stop), so pick the level yourself.`
            );
            expect(out).not.toContain(
                'stopLoss: single number below the nearest support that lies beyond bar noise'
            );
        });

        it('손절 문장은 ATR 기반 가격을 직접 쓰지 말고 인쇄된 가장 낮은 지지선을 쓰게 한다', () => {
            const { stable, dynamic } = built();
            const out = `${stable}\n${dynamic}`;
            expect(out).toContain(
                'Never write that ATR-based price into stopLoss or exit: it is not a printed price; when no support lies that far below, use the lowest printed support below the zone and code replaces it. When that block says no support lies that far below, say so in exit. Must match'
            );
            expect(out).not.toContain(
                'say so in exit instead of placing the stop closer'
            );
        });

        it('takeProfitPrices는 priceTargets.bullish의 복사가 아니고, 가까운 목표는 priceTargets에만 남긴다', () => {
            const { stable, dynamic } = built();
            const out = `${stable}\n${dynamic}`;
            expect(out).toContain(
                `  - takeProfitPrices: ascending order (lowest first). It is not a copy of priceTargets.bullish: keep only the levels at least ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR above the high of entryPrices (see the same block); a nearer bullish target stays in priceTargets and is left out of takeProfitPrices.`
            );
            expect(out).not.toContain(
                'skip a closer resistance rather than using it as the first target'
            );
        });

        it('priceTargets를 그대로 쓰라는 규칙과 첫 목표 규칙은 Step 2 예외를 말한다', () => {
            const { stable, dynamic } = built();
            const out = `${stable}\n${dynamic}`;
            expect(out).toContain(
                `Use those values directly, except that takeProfitPrices leaves out every level closer than ${spellSmallInteger(PLAN_MIN_ATR_SPACING)} ATR above the high of entryPrices (Step 2), even the first priceTargets.bullish target.`
            );
            expect(out).toContain(
                "(the scenario's first target, not the plan's first take-profit; see Step 2)"
            );
        });

        it('Step 2의 첫 목표 문장은 목표를 옮기지 않고 여유가 없으면 avoid로 읽힌다고 말한다', () => {
            const { stable, dynamic } = built();
            expect(`${stable}\n${dynamic}`).toContain(
                'code never moves a target, and a plan with no target that far above its zone is read as "avoid"'
            );
        });

        it('Contingent Plan Mandate는 Step 2 간격을 따르게 하고 Market Reference 레벨을 근거로 허용한다', () => {
            const { stable, dynamic } = built();
            const out = `${stable}\n${dynamic}`;
            expect(out).toContain(
                '(with the stop and first target spaced as Step 2 requires)'
            );
            expect(out).toContain(
                'a stated keyLevels/priceTargets value or a ## Market Reference level'
            );
        });

        it('결정론 섹션에 Stop & Target Spacing 블록이 손익비 블록 없이 실린다', () => {
            const { dynamic } = built();
            expect(dynamic).toContain('### Stop & Target Spacing');
            expect(dynamic).not.toContain('### Risk:Reward From Current Price');
        });

        it('printedSupportPrices는 프롬프트 텍스트에서 다시 읽은 지지선과 같다', () => {
            const { dynamic, printedSupportPrices } = built();
            expect(printedSupportPrices.length).toBeGreaterThan(0);
            expect([...printedSupportPrices]).toEqual([
                ...parsePromptSupportPrices(dynamic),
            ]);
        });

        it('printedSupportPrices는 프롬프트가 인쇄한 지지선과 같은 목록이다', () => {
            const { dynamic, printedSupportPrices } = built();
            expect(printedSupportPrices.length).toBeGreaterThan(0);
            // Nearest first, so strictly descending; each is printed under a Support heading.
            expect(
                printedSupportPrices.every(
                    (price, i) => i === 0 || price < printedSupportPrices[i - 1]
                )
            ).toBe(true);
            // CP-5: the heading's state carries across lines, so one reduce keeps it.
            const priceOf = (line: string): string[] => {
                const found = /^-\s+([\d,]+(?:\.\d+)?)/.exec(line.trim())?.[1];
                return found === undefined ? [] : [found];
            };
            const supportBlocks = dynamic
                .split('\n')
                .reduce<{ inSupport: boolean; prices: string[] }>(
                    (acc, line) =>
                        line.trim() === 'Support (below):'
                            ? { ...acc, inSupport: true }
                            : acc.inSupport && line.trim().startsWith('- ')
                              ? {
                                    ...acc,
                                    prices: [...acc.prices, ...priceOf(line)],
                                }
                              : { ...acc, inSupport: false },
                    { inSupport: false, prices: [] }
                ).prices;
            const printed = new Set(
                supportBlocks.map(p => Number(p.replaceAll(',', '')))
            );
            expect(
                printedSupportPrices.every(price =>
                    printed.has(Math.round(price * 100) / 100)
                )
            ).toBe(true);
        });
    });

    describe('타임프레임별 프롬프트 파라미터', () => {
        // 모든 타임프레임의 recentBarsCount 상한을 초과하도록 충분히 많은 봉을 만든다.
        const maxRecentBars = Math.max(
            ...Object.values(PROMPT_CONFIG_BY_TIMEFRAME).map(
                c => c.recentBarsCount
            )
        );
        const bars = Array.from({ length: maxRecentBars + 10 }, (_, i) =>
            makeBar(i)
        );

        it('5Min 타임프레임에서는 해당 타임프레임의 recentBarsCount만큼 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '5Min',
            });
            expect(result).toContain(
                `## Recent Bar Data (Last ${PROMPT_CONFIG_BY_TIMEFRAME['5Min'].recentBarsCount} bars)`
            );
        });

        it('1Day 타임프레임에서는 해당 타임프레임의 recentBarsCount만큼 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(result).toContain(
                `## Recent Bar Data (Last ${PROMPT_CONFIG_BY_TIMEFRAME['1Day'].recentBarsCount} bars)`
            );
        });

        it('1Hour 타임프레임에서는 해당 타임프레임의 recentBarsCount만큼 표시한다', () => {
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Hour',
            });
            expect(result).toContain(
                `## Recent Bar Data (Last ${PROMPT_CONFIG_BY_TIMEFRAME['1Hour'].recentBarsCount} bars)`
            );
        });

        it('buy/sell volume 누적 구간도 타임프레임별 recentBarsCount를 따른다', () => {
            const buySellVolume = Array.from({ length: bars.length }, () => ({
                buyVolume: 1000,
                sellVolume: 500,
            }));
            const result5Min = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ buySellVolume }),
                skills: [],
                timeframe: '5Min',
            });
            const result1Day = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators({ buySellVolume }),
                skills: [],
                timeframe: '1Day',
            });
            expect(result5Min).toContain(
                `Last ${PROMPT_CONFIG_BY_TIMEFRAME['5Min'].recentBarsCount}-bar cumulative`
            );
            expect(result1Day).toContain(
                `Last ${PROMPT_CONFIG_BY_TIMEFRAME['1Day'].recentBarsCount}-bar cumulative`
            );
        });
    });

    describe('buildAnalysisPrompt — fearGreed integration', () => {
        it('omits fear-greed section when not provided', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(prompt).not.toContain('Fear & Greed Index');
        });

        it('includes fear-greed section when snapshot is provided', () => {
            const fg: FearGreedSnapshot = {
                score: 18,
                label: 'EXTREME_FEAR',
                groups: [
                    { name: 'Flow', score: 30, factors: [] },
                    { name: 'Trend', score: 6, factors: [] },
                ],
                confidence: 'normal',
                sampleSize: 412,
                warning: null,
            };
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                fearGreed: fg,
            });
            expect(prompt).toContain('Fear & Greed Index');
            expect(prompt).toContain('18');
            expect(prompt).toContain('EXTREME_FEAR');
            expect(prompt).toContain('Flow Group: 30');
            expect(prompt).toContain('Trend Group: 6');
        });

        it('appends chronic-weakness warning text when warning is CHRONIC_WEAKNESS', () => {
            const fg: FearGreedSnapshot = {
                score: 75,
                label: 'EXTREME_GREED',
                groups: [
                    { name: 'Flow', score: 80, factors: [] },
                    { name: 'Trend', score: 70, factors: [] },
                ],
                confidence: 'normal',
                sampleSize: 412,
                warning: 'CHRONIC_WEAKNESS',
            };
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                fearGreed: fg,
            });
            expect(prompt).toContain(
                'This stock is in a long-term bearish cycle. The score represents its relative position within its own distribution.'
            );
        });

        it('appends chronic-strength warning text when warning is CHRONIC_STRENGTH', () => {
            const fg: FearGreedSnapshot = {
                score: 35,
                label: 'FEAR',
                groups: [
                    { name: 'Flow', score: 40, factors: [] },
                    { name: 'Trend', score: 30, factors: [] },
                ],
                confidence: 'normal',
                sampleSize: 412,
                warning: 'CHRONIC_STRENGTH',
            };
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                fearGreed: fg,
            });
            expect(prompt).toContain(
                'This stock is in a long-term bullish cycle. The score represents its relative position within its own distribution.'
            );
        });
    });

    describe('buildAnalysisPrompt — position bucket hint', () => {
        it('omits the position hint section when positionBucket is not provided', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(prompt).not.toContain(
                '이 사용자는 이 종목을 이미 보유 중이며'
            );
        });

        it.each([
            ['deep-profit', '깊은 수익'],
            ['profit', '수익'],
            ['near-breakeven', '본전 부근'],
            ['loss', '손실'],
            ['deep-loss', '깊은 손실'],
        ] as const)(
            'includes the Korean hint for bucket %s (%s) when positionBucket is provided',
            (bucket, koreanLabel) => {
                const prompt = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: [],
                    indicators: makeIndicators(),
                    skills: [],
                    timeframe: '1Day',
                    assetClass: 'equity',
                    positionBucket: bucket,
                });
                expect(prompt).toContain(
                    '이 사용자는 이 종목을 이미 보유 중이며'
                );
                expect(prompt).toContain(koreanLabel);
            }
        );

        it('places the hint in `dynamic` only — `stable` never carries it', () => {
            const { stable, dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                positionBucket: 'profit',
            });
            expect(dynamic).toContain('이 사용자는 이 종목을 이미 보유 중이며');
            expect(stable).not.toContain(
                '이 사용자는 이 종목을 이미 보유 중이며'
            );
        });

        it('`stable` is byte-identical whether or not positionBucket is provided', () => {
            const withoutBucket = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            const withBucket = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                positionBucket: 'deep-loss',
            });
            expect(withBucket.stable).toBe(withoutBucket.stable);
        });

        it('omits the hint and injects no stray blank section when positionBucket is an out-of-union runtime value', () => {
            // Simulates a corrupt/stale value crossing a boundary TypeScript
            // can't guard (e.g. JSON) — `formatPositionHintSection` returns
            // `''` defensively, and `buildAnalysisPrompt` must not push that
            // empty string into `dynamicSections` (which would double up the
            // `\n\n` join separator).
            const invalidBucket = 'unknown-bucket' as unknown as PositionBucket;
            const withInvalidBucket = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                positionBucket: invalidBucket,
            });
            const withoutBucket = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators: makeIndicators(),
                skills: [],
            });
            expect(withInvalidBucket.dynamic).not.toContain(
                '이 사용자는 이 종목을 이미 보유 중이며'
            );
            expect(withInvalidBucket.dynamic).not.toContain('undefined');
            // Byte-identical to the no-bucket dynamic section confirms no
            // stray empty entry (and its extra `\n\n` join separator) was
            // injected for the out-of-union bucket value.
            expect(withInvalidBucket.dynamic).toBe(withoutBucket.dynamic);
        });
    });

    describe('buildAnalysisPrompt — prior analyses (prior-analysis-context)', () => {
        // Fewer than PRIOR_ANALYSIS_LIMIT * PRIOR_ANALYSIS_SLACK (21) bars, so
        // `selectPriorAnalyses` anchors at bars[0] — every entry below is well
        // inside the window without needing to think about the slack math.
        const priorBars: Bar[] = Array.from({ length: 10 }, (_, i) =>
            makeBar(i)
        );

        const priorEntry = (
            barIndex: number,
            overrides?: Partial<PriorAnalysis>
        ): PriorAnalysis => ({
            generatedAt: new Date(priorBars[barIndex].time * 1000),
            trend: 'bullish',
            riskLevel: 'medium',
            ...overrides,
        });

        it('omitting priorAnalyses is byte-identical to explicitly passing an empty array', () => {
            const omitted = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
            });
            const explicitEmpty = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [],
            });
            expect(explicitEmpty).toEqual(omitted);
        });

        it('an empty array renders nothing and leaves `dynamic` byte-identical to omitting the param', () => {
            const withoutHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
            });
            const withEmptyHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [],
            });
            expect(withEmptyHistory.dynamic).toBe(withoutHistory.dynamic);
        });

        it('renders the "## Prior Analyses" section into `dynamic` when history is provided', () => {
            const { dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [priorEntry(3)],
            });
            expect(dynamic).toContain(
                `## Prior Analyses (${TEST_SYMBOL} · Daily · reference only)`
            );
        });

        it('places the section in `dynamic` only — `stable` never carries it', () => {
            const { stable, dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [priorEntry(3)],
            });
            expect(dynamic).toContain('## Prior Analyses');
            expect(stable).not.toContain('## Prior Analyses');
        });

        it('`stable` is byte-identical whether or not priorAnalyses is provided', () => {
            const withoutHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
            });
            const withHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [priorEntry(3)],
            });
            expect(withHistory.stable).toBe(withoutHistory.stable);
        });

        it('appears after the Fear & Greed section, before the position hint, and before the "## Analysis Request" tail', () => {
            const fg: FearGreedSnapshot = {
                score: 50,
                label: 'NEUTRAL',
                groups: [
                    { name: 'Flow', score: 50, factors: [] },
                    { name: 'Trend', score: 50, factors: [] },
                ],
                confidence: 'normal',
                sampleSize: 100,
                warning: null,
            };
            const { dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                fearGreed: fg,
                assetClass: 'equity',
                positionBucket: 'profit',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: [priorEntry(3)],
            });
            const fgIndex = dynamic.indexOf('Fear & Greed');
            const priorIndex = dynamic.indexOf('## Prior Analyses');
            const positionHintIndex = dynamic.indexOf(
                '이 사용자는 이 종목을 이미 보유 중이며'
            );
            const requestIndex = dynamic.indexOf('## Analysis Request');
            expect(fgIndex).toBeGreaterThan(-1);
            expect(priorIndex).toBeGreaterThan(fgIndex);
            expect(positionHintIndex).toBeGreaterThan(priorIndex);
            expect(requestIndex).toBeGreaterThan(positionHintIndex);
        });

        it('injecting history changes nothing else in `dynamic` — proves skill selection is untouched', () => {
            // A single always_on skill, so its digest is guaranteed to land in
            // `dynamic` (via `selectedGroups`/`coreGroups` — either bucket is
            // fine, this test only cares that the rest of `dynamic` besides
            // the inserted Prior Analyses section is byte-for-byte unchanged,
            // which necessarily includes skill selection/content).
            const skill = makeSkill({ name: 'Unaffected Skill' });
            const history = [priorEntry(3)];

            const withoutHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [skill],
            });
            const withHistory = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: priorBars,
                indicators: makeIndicators(),
                skills: [skill],
                timeframe: '1Day',
                assetClass: 'equity',
                locale: DEFAULT_ANALYSIS_LOCALE,
                priorAnalyses: history,
            });

            const expectedSection = formatPriorAnalysisSection(
                selectPriorAnalyses(history, priorBars),
                priorBars,
                TEST_SYMBOL,
                '1Day'
            );
            const tailMarker = '## Analysis Request';
            const tailIndex = withoutHistory.dynamic.indexOf(tailMarker);
            expect(tailIndex).toBeGreaterThan(-1);
            const beforeTail = withoutHistory.dynamic.slice(0, tailIndex);
            const tail = withoutHistory.dynamic.slice(tailIndex);
            const expectedDynamic = `${beforeTail}${expectedSection}\n\n${tail}`;

            expect(withHistory.dynamic).toBe(expectedDynamic);
            // Reconfirms skill selection specifically (not just "everything
            // else"): an always_on skill's digest lands in `stable`
            // (Design C), so the same skill content showing up verbatim
            // there on both sides — combined with `stable` byte-identity
            // asserted above — proves history never altered which skills
            // were selected or how their content was grouped.
            expect(withHistory.stable).toContain(skill.content);
            expect(withoutHistory.stable).toContain(skill.content);
        });
    });

    describe('Market Reference section', () => {
        const MR_PRICE = 100;
        const makeMarketReferenceBars = (): Bar[] =>
            Array.from({ length: 30 }, (_, i) => makeBar(i, MR_PRICE + i));

        it('prints the measured level statement with its numbers on 1Day and without them on an intraday chart', () => {
            const render = (timeframe: '1Day' | '1Hour') =>
                buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: makeMarketReferenceBars(),
                    indicators: makeIndicators(),
                    skills: [],
                    timeframe,
                });
            const daily = render('1Day');
            expect(daily).toContain(
                `in ${(PRICE_LEVEL_BASE_RATE.eventShare * 100).toFixed(1)}% of ${PRICE_LEVEL_BASE_RATE.n.toLocaleString('en-US')} touches`
            );
            expect(daily).toContain(
                'do not call a level strong, firm or key because several references coincide there'
            );
            const hourly = render('1Hour');
            expect(hourly).toContain(formatLevelHoldFraming('1Hour'));
            expect(hourly).toContain('Not measured on intraday bars.');
            expect(hourly).not.toContain('touches —');
            expect(hourly).not.toContain(
                PRICE_LEVEL_BASE_RATE.n.toLocaleString('en-US')
            );
        });

        it('renders the advisory market-reference section with honest framing', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).toContain(
                '## Market Reference (deterministic · advisory)'
            );
            expect(prompt).toContain('NOT validated forward predictors');
            expect(prompt).not.toContain('precise level/trend prediction');
            expect(prompt).toContain(formatLevelHoldFraming('1Day'));
            expect(prompt).not.toContain(
                '## Support/Resistance Candidates (precomputed)'
            );
            expect(prompt).not.toContain(
                '## Pivot & Fibonacci Levels (precomputed)'
            );
            expect(prompt).not.toContain(
                '## Trendline Candidates (precomputed)'
            );
        });

        it('omits the Fib anchor line when the window has no swing points (null rule)', () => {
            // makeIndicators() defaults smc.swingHighs/swingLows to [] — fewer
            // than 2 swing points means computeFibonacciProjection returns
            // null, so formatHorizonBlock must render no Fib anchor line.
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).not.toContain('Fib anchor:');
        });

        it('omits the Fib and Fib ABC table lines when there is no projection (null rule)', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            // The guideline text names the lines in backticks, so match whole
            // rendered lines rather than substrings.
            const lines = prompt.split('\n');
            expect(lines.some(l => l.startsWith('Fib table: '))).toBe(false);
            expect(lines.some(l => l.startsWith('Fib ABC table: '))).toBe(
                false
            );
        });

        it('omits the Fib ABC anchor line when the window has fewer than 3 confirmed swing points (null rule)', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).not.toContain('Fib ABC anchor:');
        });

        it('no longer claims more-tested levels are higher conviction', () => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            expect(prompt).not.toContain('higher-conviction');
        });

        it('labels each horizon with a timeframe-relative calendar span', () => {
            const daily = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
            });
            const intraday = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: '5Min',
            });
            // Same "Long-term" horizon reads as months on a daily chart but only
            // a few sessions on a 5-minute chart, so the model calibrates vocabulary.
            expect(daily).toContain('Long-term — ~9-12 months');
            expect(intraday).toContain('Long-term — ~2-3 trading days');
            expect(daily).not.toContain('Long-term — ~2-3 trading days');
        });

        // Guards the hand-authored HORIZON_SPAN_BY_TIMEFRAME strings for every
        // timeframe×horizon, so a typo in a span label fails a test rather than
        // shipping silently.
        it.each([
            ['1Day', ['~1 month', '~1 quarter', '~9-12 months']],
            ['4Hour', ['~2-3 weeks', '~2 months', '~5 months']],
            ['1Hour', ['~4 trading days', '~2 weeks', '~6 weeks']],
            ['30Min', ['~2 trading days', '~1 week', '~3 weeks']],
            ['15Min', ['~1 trading day', '~3 trading days', '~1-2 weeks']],
            [
                '5Min',
                ['~2 trading hours', '~1 trading day', '~2-3 trading days'],
            ],
        ] as const)('renders all horizon spans for %s', (tf, spans) => {
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: makeMarketReferenceBars(),
                indicators: makeIndicators(),
                skills: [],
                timeframe: tf,
            });
            for (const span of spans) expect(prompt).toContain(span);
        });
    });

    describe('프로 지표 섹션 (regime lens + confluence panel)', () => {
        // Longest pro-indicator warm-up (Hurst window 100, Connors RSI
        // percent-rank 100) needs ~260 bars to guarantee non-null tails.
        const PRO_ENOUGH_BARS = 260;
        const REGIME_HEADER = REGIME_CONTEXT_SECTION_HEADER;
        const INDICATOR_HEADER = INDICATOR_VALUES_SECTION_HEADER;
        const PRO_HEADER = PRO_INDICATOR_SECTION_HEADER;

        // Deterministic, non-degenerate uptrend + bounded oscillation so every
        // rolling window has real variance (no flat sub-windows nulling out
        // Hurst / regression r²). Mirrors index.test.ts buildBars.
        const buildRealisticBars = (count: number): Bar[] =>
            Array.from({ length: count }, (_, i) => {
                const close = 100 + i * 0.5 + Math.sin(i / 5) * 4;
                return {
                    time: TEST_BAR_BASE_TIME + i * TEST_BAR_INTERVAL,
                    open: close - 1,
                    high: close + 2 + (i % 3),
                    low: close - 2 - (i % 4),
                    close,
                    volume: TEST_BAR_BASE_VOLUME + (i % 7) * 50,
                };
            });

        const buildRealisticPrompt = (): string => {
            const bars = buildRealisticBars(PRO_ENOUGH_BARS);
            const indicators = calculateIndicators(bars);
            return buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators,
                skills: [],
            });
        };

        it('두 신규 섹션 헤더가 모두 존재한다', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain(REGIME_HEADER);
            expect(prompt).toContain(PRO_HEADER);
        });

        it('## Indicator State (computed)는 Indicator Values 바로 뒤, Pro-Indicator 앞에 온다', () => {
            const prompt = buildRealisticPrompt();
            const indicatorIdx = prompt.indexOf(INDICATOR_HEADER);
            const stateIdx = prompt.indexOf('## Indicator State (computed)');
            const proIdx = prompt.indexOf(PRO_HEADER);
            expect(stateIdx).toBeGreaterThan(indicatorIdx);
            expect(stateIdx).toBeLessThan(proIdx);
            expect(prompt).toContain('- Price vs MA:');
            expect(prompt).toContain('- MA stack:');
            expect(prompt).toContain('- ATR % of price:');
            expect(prompt).toContain(
                '## Indicator State is computed; do not re-derive these comparisons.'
            );
        });

        it('regime lens는 지표 값 앞에, confluence 패널은 뒤에 배치된다', () => {
            const prompt = buildRealisticPrompt();
            const regimeIdx = prompt.indexOf(REGIME_HEADER);
            const indicatorIdx = prompt.indexOf(INDICATOR_HEADER);
            const proIdx = prompt.indexOf(PRO_HEADER);
            expect(regimeIdx).toBeGreaterThanOrEqual(0);
            expect(indicatorIdx).toBeGreaterThanOrEqual(0);
            expect(proIdx).toBeGreaterThanOrEqual(0);
            expect(regimeIdx).toBeLessThan(indicatorIdx);
            expect(indicatorIdx).toBeLessThan(proIdx);
        });

        it('## Market Reference 각 horizon에 Fib anchor 줄을 렌더한다 (fib projection이 있을 때)', () => {
            const prompt = buildRealisticPrompt();
            // Realistic bars oscillate (Math.sin), so every horizon window has
            // swing highs/lows and produces a Fibonacci projection.
            expect(prompt).toMatch(
                /Fib anchor: swing (low|high) [\d.]+ → swing (high|low) [\d.]+ \((up|down) leg\)/
            );
        });

        it("ends each Fib anchor line with the snapshot price's retracement depth of that leg", () => {
            const prompt = buildRealisticPrompt();
            const price = Number(
                prompt.match(
                    /Snapshot Price \(price captured at analysis time; not a live quote\): ([\d.]+)/
                )![1]
            );
            const anchors = prompt
                .split('\n')
                .filter(l => l.startsWith('Fib anchor:'));
            expect(anchors.length).toBeGreaterThan(0);
            for (const line of anchors) {
                const m = line.match(
                    /swing (low|high) ([\d.]+) → swing (high|low) ([\d.]+) \((up|down) leg\)(.*)$/
                )!;
                const [a, b] = [Number(m[2]), Number(m[4])];
                const [high, low] = m[5] === 'up' ? [b, a] : [a, b];
                const pulled = m[5] === 'up' ? high - price : price - low;
                const tail = m[6];
                if (pulled < 0) expect(tail).toContain('(no retracement)');
                else if (pulled > high - low)
                    expect(tail).toContain('(leg fully retraced)');
                else
                    expect(tail).toBe(
                        `; price ${((pulled / (high - low)) * 100).toFixed(1)}% retraced`
                    );
            }
        });

        it('labels the Structure-line EMA stack with the three values it compares', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toMatch(
                /Structure: .*; price\/EMA9\/EMA20 (aligned_up|aligned_down|mixed);/
            );
            expect(prompt).not.toMatch(
                /; EMA (aligned_up|aligned_down|mixed);/
            );
        });

        it('dates the Loaded Window high/low and states them as distances (exact values)', () => {
            // bar 1 holds the window high (150), bar 2 the window low (50); last close 100
            const bars = [
                makeBar(0, 100),
                { ...makeBar(1, 120), high: 150 },
                { ...makeBar(2, 60), low: 50 },
                makeBar(3, 100),
            ];
            const result = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: makeIndicators(),
                skills: [],
            });
            const rowDate = (i: number): string =>
                result
                    .split('\n')
                    .find(l => l.startsWith(`[ts:${bars[i]!.time}] `))!
                    .split(' | ')[0]!
                    .slice(`[ts:${bars[i]!.time}] `.length);
            expect(result).toContain(`- Window High: 150.00 (${rowDate(1)})`);
            expect(result).toContain(`- Window Low: 50.00 (${rowDate(2)})`);
            // 100 vs 150 → 33.33% below; 100 vs 50 → 100.00% above (the old ratio format printed 66.67% / 200.00%)
            expect(result).toContain(
                '- Current vs High: 33.33% below the window high'
            );
            expect(result).toContain(
                '- Current vs Low: 100.00% above the window low'
            );
        });

        it('takes the timing of a cycle stage from the end of its line alone', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain(
                'quote both when you mention the cycle; do not read the order off the MA values yourself. Say when the stage began, or how long it has lasted, only from the end of that line: "no stage change in ..." is said as such, never as a start date or an exact length. An `N/A` line gives no timing.'
            );
            expect(prompt).toMatch(
                /^- MA cycle \(MA5\/MA20\/MA60\): .*; stage \d, (?:entered|no stage change in) /m
            );
        });

        it('guidelines name every computed Indicator State line, and each named line is actually rendered', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain('### Consistency Across Fields');
            const names = [
                'MA spreads',
                'MA stack',
                'EMA stack',
                'MA cycle (MA5/MA20/MA60)',
                'RSI zone',
                'Gap (last bar vs previous bar)',
            ];
            const guideStart = prompt.indexOf('### Indicator State');
            const guideEnd = prompt.indexOf('### Consistency Across Fields');
            const guide = prompt.slice(guideStart, guideEnd);
            const section = prompt.slice(
                prompt.indexOf(INDICATOR_STATE_SECTION_HEADER)
            );
            for (const name of names) {
                expect(guide).toContain(`\`${name}`);
                expect(section).toContain(`- ${name}:`);
            }
        });

        it('renders a Fib ABC anchor line once a 3rd (C) swing confirms after B', () => {
            const prompt = buildRealisticPrompt();
            // Realistic bars oscillate (Math.sin) enough to confirm a 3rd
            // swing after the Fib leg's B in at least one horizon window.
            // The `Fib ABC ext …%` levels themselves compete for the
            // per-side cap slot like every other level kind (see the A2/A3
            // marketReference.test.ts comments) — their ratio -> price math
            // is covered, independent of any cap, by fibLevels.test.ts.
            expect(prompt).toMatch(
                /Fib ABC anchor: A [\d.]+ → B [\d.]+ → C [\d.]+ \((up|down)\)/
            );
        });

        // Complete Fib/pivot tables:
        // the nearest-level lists are capped, so far levels are given as tables
        // instead of letting the model compute them.
        it('renders a Fib table line whose prices follow from the anchor swing', () => {
            const prompt = buildRealisticPrompt();
            const lines = prompt.split('\n');
            const anchorIdx = lines.findIndex(l => l.startsWith('Fib anchor:'));
            expect(anchorIdx).toBeGreaterThanOrEqual(0);
            const anchor = lines[anchorIdx]!;
            const table = lines[anchorIdx + 1]!;
            expect(table.startsWith('Fib table: ')).toBe(true);
            //: a trailing `.0` is dropped —
            // `50%`/`100%`/`200%`, not `50.0%`/`100.0%`/`200.0%`.
            for (const ratio of ['23.6%', '38.2%', '50%', '61.8%', '78.6%'])
                expect(table).toContain(`${ratio} `);
            expect(table).toContain('| ext 100% ');
            expect(table).toContain('161.8% ');
            expect(table).toContain('261.8% ');
            expect(table).not.toContain('50.0%');
            expect(table).not.toContain('100.0%');

            const up = /\(up leg\)/.test(anchor);
            const nums = [
                ...anchor.matchAll(/swing (?:low|high) ([\d.]+)/g),
            ].map(m => Number(m[1]));
            const low = up ? nums[0]! : nums[1]!;
            const high = up ? nums[1]! : nums[0]!;
            const fib618 = Number(/61\.8% ([\d.]+)/.exec(table)![1]);
            const expected = up
                ? high - 0.618 * (high - low)
                : low + 0.618 * (high - low);
            expect(fib618).toBeCloseTo(expected, 1);
        });

        it('renders a Fib ABC table line projected from C with the A–B distance', () => {
            const prompt = buildRealisticPrompt();
            const lines = prompt.split('\n');
            const anchorIdx = lines.findIndex(l =>
                l.startsWith('Fib ABC anchor:')
            );
            expect(anchorIdx).toBeGreaterThanOrEqual(0);
            const anchor = lines[anchorIdx]!;
            const table = lines[anchorIdx + 1]!;
            expect(table.startsWith('Fib ABC table: ')).toBe(true);
            const [a, b, c] = [...anchor.matchAll(/[ABC] ([\d.]+)/g)].map(m =>
                Number(m[1])
            );
            const ext1618 = Number(/161\.8% ([\d.]+)/.exec(table)![1]);
            expect(ext1618).toBeCloseTo(c! + (b! - a!) * 1.618, 1);
        });

        it('renders one Pivot table line with every pivot family', () => {
            const prompt = buildRealisticPrompt();
            const line = prompt
                .split('\n')
                .find(l => l.startsWith('Pivot table: '));
            expect(line).toBeDefined();
            expect(line).toMatch(
                /Standard PP [\d.]+ R1 [\d.]+ R2 [\d.]+ R3 [\d.]+ S1/
            );
            // "Pivot Fib" (not "Fib"): must not
            // be confusable with a Fib retracement/extension row.
            expect(line).toContain('| Pivot Fib PP ');
            expect(line).not.toContain('| Fib PP ');
            expect(line).toContain('| Woodie PP ');
            expect(line).toContain('| DeMark PP ');
            expect(line).toMatch(
                /Camarilla R3 [\d.]+ R4 [\d.]+ S3 [\d.]+ S4 [\d.]+/
            );
            expect(countOccurrences(prompt, 'Pivot table: ')).toBe(1);
        });

        it('keeps app-computed pattern targets out of model keyPrices', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain(
                'Never add measured or conservative target entries to keyPrices'
            );
        });

        it('states the computed-figures and arithmetic rule for analysis prose', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain('### Computed Figures and Arithmetic');
            expect(prompt).toContain(
                'In prose you may do simple arithmetic from numbers that appear in this prompt'
            );
            expect(prompt).toContain(
                'never a price you derived arithmetically'
            );
        });

        it('Bollinger %B 라인이 측정 결과 주석을 포함한다', () => {
            const prompt = buildRealisticPrompt();
            const proSection = prompt.slice(prompt.indexOf(PRO_HEADER));
            const pctbLine = proSection
                .split('\n')
                .find(l => l.startsWith('- Bollinger %B'));
            expect(pctbLine).toBeDefined();
            expect(pctbLine).toContain(PRO_RELIABILITY_NOTE.bollingerPctB);
        });

        it.each([
            [-0.1, '-0.10 [oversold — price near or below the lower band]'],
            [
                PCTB_OVERSOLD,
                '0.05 [oversold — price near or below the lower band]',
            ],
            [0.06, '0.06'],
            [0.94, '0.94'],
            [
                PCTB_OVERBOUGHT,
                '0.95 [overbought — price near or above the upper band]',
            ],
            [1.1, '1.10 [overbought — price near or above the upper band]'],
        ])('%B %s의 표기는 가격과 밴드의 관계를 말한다', (pctB, printed) => {
            const line = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: buildRealisticBars(10),
                indicators: makeIndicators({
                    bollingerDerived: [{ pctB, bandwidth: null }],
                }),
            })
                .split('\n')
                .find(l => l.startsWith('- Bollinger %B'));
            expect(line).toBe(
                `- Bollinger %B (price position within the bands: 0 = lower band, 1 = upper band): ${printed} ${PRO_RELIABILITY_NOTE.bollingerPctB}`
            );
        });

        it('%B 라벨이 밴드 내 위치임을 밝히고 BandWidth와 구분한다', () => {
            const prompt = buildRealisticPrompt();
            const line = prompt
                .split('\n')
                .find(l => l.startsWith('- Bollinger %B'));
            expect(line).toContain(
                '%B (price position within the bands: 0 = lower band, 1 = upper band)'
            );
            if (line?.includes('BandWidth')) {
                expect(line).toContain('a separate measure from %B');
            }
        });

        it('washout Measured 줄 인용 시 SIGLENS 백테스트임을 밝히게 한다', () => {
            const prompt = buildRealisticPrompt();
            expect(prompt).toContain(
                "say it is SIGLENS's backtest across many stocks since 2000, not this stock's own history"
            );
        });

        it('advisory 지표 라인이 advisory 주석을 포함한다', () => {
            const prompt = buildRealisticPrompt();
            const macdvLine = prompt
                .split('\n')
                .find(l => l.startsWith('- MACD-V:'));
            expect(macdvLine).toBeDefined();
            expect(macdvLine).toContain(PRO_RELIABILITY_NOTE.advisory);
        });

        it('Elder Impulse 라인이 색상과 permission gate 주석을 반영한다', () => {
            const prompt = buildRealisticPrompt();
            const impulseLine = prompt
                .split('\n')
                .find(l => l.startsWith('- Elder Impulse:'));
            expect(impulseLine).toBeDefined();
            expect(impulseLine).toContain(PRO_RELIABILITY_NOTE.impulse);
            // The fixture is a sustained uptrend → latest color is decisive.
            expect(impulseLine).toMatch(/green|red|blue/);
        });

        describe('- Regime: 줄', () => {
            const NOISE_HURST =
                HURST_RANDOM_WALK + HURST_DECISIVE_MARGIN - 0.01;
            const TREND_VR = VR_RANDOM_WALK + VR_DECISIVE_MARGIN + 0.01;
            const REVERT_VR = VR_RANDOM_WALK - VR_DECISIVE_MARGIN - 0.01;
            const NOISE_VR = VR_RANDOM_WALK - VR_DECISIVE_MARGIN + 0.01;

            const regimeLineOf = (
                hurst: number | null,
                varianceRatio: number | null,
                regression: IndicatorResult['regression'] = []
            ): string => {
                const prompt = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: [],
                    indicators: makeIndicators({
                        hurst: [hurst],
                        varianceRatio: [varianceRatio],
                        regression,
                    }),
                    skills: [],
                });
                const lines = prompt
                    .slice(
                        prompt.indexOf(REGIME_HEADER),
                        prompt.indexOf(INDICATOR_HEADER)
                    )
                    .split('\n')
                    .filter(l => l.startsWith('- Regime:'));
                expect(lines).toHaveLength(1);
                return lines[0];
            };

            it('VR이 여유를 넘고 Hurst가 중심 위면 trending과 regime lens 지시를 렌더한다', () => {
                expect(regimeLineOf(0.56, TREND_VR)).toBe(
                    `- Regime: Hurst 0.56 / Variance Ratio 1.21 → trending (favour trend-following; do not fade) ${PRO_RELIABILITY_NOTE.regime}`
                );
            });

            it('VR이 여유를 넘고 Hurst가 중심 아래면 mean-reverting과 regime lens 지시를 렌더한다', () => {
                expect(regimeLineOf(0.54, REVERT_VR)).toBe(
                    `- Regime: Hurst 0.54 / Variance Ratio 0.79 → mean-reverting (favour fade/reversion; be wary of breakouts) ${PRO_RELIABILITY_NOTE.regime}`
                );
            });

            const WITHIN_NOISE =
                'no clear regime (variance ratio within noise)';
            const DISAGREE = 'no clear regime (the two estimates disagree)';
            const ONE_ONLY = 'no clear regime (only one estimate available)';
            it.each([
                ['VR 잡음, Hurst 결정적 추세', 0.81, 1.19, WITHIN_NOISE],
                ['VR 잡음, Hurst 결정적 되돌림', 0.29, 0.81, WITHIN_NOISE],
                ['VR 추세, Hurst 중심 아래', 0.54, 1.21, DISAGREE],
                ['VR 되돌림, Hurst 중심 위', 0.56, 0.79, DISAGREE],
                ['VR 추세, Hurst 정확히 중심', 0.55, 1.21, DISAGREE],
                ['VR 되돌림, Hurst 정확히 중심', 0.55, 0.79, DISAGREE],
                ['VR 없음', 0.81, null, ONE_ONLY],
                ['Hurst 없음', null, 0.79, ONE_ONLY],
            ])(
                '%s이면 이유를 적고 regime lens 지시를 뺀다',
                (_, hurst, vr, text) => {
                    const line = regimeLineOf(hurst, vr);
                    expect(line.endsWith(` → ${text}`)).toBe(true);
                    expect(line).not.toContain('regime lens');
                }
            );

            it('Hurst/VR는 null이고 slope만 있으면 insufficient data를 렌더한다', () => {
                const line = regimeLineOf(null, null, [
                    { slope: 1.5, r2: 0.8 },
                ]);
                expect(line).toContain('insufficient data');
                expect(line).not.toContain('no clear regime');
            });

            it.each([
                [0.7951, 1, 'R² 0.80', 'sit close to', 'up'],
                [0.7949, 1, 'R² 0.79', 'do not sit close to', 'up'],
                [0.95, -1, 'R² 0.95', 'sit close to', 'down'],
                [0.1, 0, 'R² 0.10', 'do not sit close to', 'flat'],
            ])(
                'R² %s (slope %s)는 유의성이 아니라 직선 적합으로 서술한다',
                (r2, slope, printed, fit, direction) => {
                    const line = regimeLineOf(NOISE_HURST, NOISE_VR, [
                        { slope, r2 },
                    ]);
                    expect(line).toContain(
                        ` — ${printed} (the last ${REGRESSION_PERIOD} closes ${fit} a straight line, slope ${direction}) → `
                    );
                    expect(line).not.toMatch(/significance|clean directional/);
                }
            );

            it('평평한 창처럼 R²가 없으면 적합 서술을 뺀다', () => {
                expect(
                    regimeLineOf(NOISE_HURST, NOISE_VR, [
                        { slope: 0, r2: null },
                    ])
                ).not.toContain('R²');
            });

            it('프롬프트의 직선 판정은 regression 스킬 게이트와 같은 출력값에서 갈린다', () => {
                const gate = (r2: number) =>
                    readRegressionLevel({
                        indicators: makeIndicators({
                            regression: [{ slope: 1, r2 }],
                        }),
                        signals: [],
                        timeframe: '1Day',
                        detectedCandles: [],
                        patternCandidates: [],
                        price: 100,
                        atrPercent: 1,
                        print: {
                            quoting: priceQuoting(
                                100,
                                'USD',
                                'equity',
                                'share'
                            ),
                            differenceDp: 2,
                        },
                    }) !== null;
                expect(gate(0.7951)).toBe(true);
                expect(gate(0.7949)).toBe(false);
            });

            it('volatility 줄은 국면과 무관하게 주석을 단다', () => {
                expect(buildRealisticPrompt()).toContain(
                    PRO_RELIABILITY_NOTE.volatility
                );
            });
        });

        describe('신뢰도 문구', () => {
            it('%B 문구는 측정 표처럼 일봉에서 측정된 우위가 없다고 말한다', () => {
                const verdicts = (
                    [
                        'bollinger_percentb_oversold',
                        'bollinger_percentb_overbought',
                    ] as const
                ).flatMap(type =>
                    MEASURED_SIGNAL_BASE_RATES[type].horizons.map(
                        h => h.verdict
                    )
                );
                expect(verdicts).toHaveLength(8);
                expect(new Set(verdicts)).toEqual(new Set(['no_edge']));
                expect(PRO_RELIABILITY_NOTE.bollingerPctB).toContain(
                    'daily-bar study of US and Korean stocks'
                );
                expect(PRO_RELIABILITY_NOTE.bollingerPctB).toContain(
                    'no edge over matched dates'
                );
                expect(PRO_RELIABILITY_NOTE.bollingerPctB).not.toMatch(
                    /modest/
                );
            });

            it('빨간 Elder Impulse는 신규 매수 금지이지 공매도 지시가 아니다', () => {
                expect(PRO_RELIABILITY_NOTE.impulse).toContain(
                    'red = no new longs'
                );
                expect(PRO_RELIABILITY_NOTE.impulse).not.toMatch(/short/i);
            });
        });

        describe('Elder-Ray 스킬 게이트의 EMA 방향', () => {
            const elderSkill: Skill = {
                name: 'Elder-Ray guide',
                description: 'd',
                type: 'indicator_guide',
                category: 'neutral',
                indicators: [],
                confidenceWeight: 0.8,
                content: 'ELDER-RAY-DIGEST',
                gating: {
                    tier: 'gated',
                    signalKind: 'state',
                    state: { feature: 'elderRay', predicate: 'level' },
                },
            };
            /** Bear power negative and rising on the last bar, whatever the bars do. */
            const injectedOn = (bars: Bar[]): boolean =>
                buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars,
                    indicators: {
                        ...calculateIndicators(bars),
                        elderRay: [
                            { bullPower: 1, bearPower: -3 },
                            { bullPower: 1, bearPower: -2 },
                        ],
                    },
                    skills: [elderSkill],
                }).includes('ELDER-RAY-DIGEST');
            const barsWithStep = (step: number, count = 60): Bar[] =>
                Array.from({ length: count }, (_, i) => {
                    const close = 200 + i * step;
                    return {
                        time: TEST_BAR_BASE_TIME + i * TEST_BAR_INTERVAL,
                        open: close,
                        high: close + 1,
                        low: close - 1,
                        close,
                        volume: TEST_BAR_BASE_VOLUME,
                    };
                });

            it('EMA13이 오르는 중이면 매수 셋업 가이드를 주입한다', () => {
                expect(injectedOn(barsWithStep(1))).toBe(true);
            });

            it.each([
                ['내리는 중', barsWithStep(-1)],
                ['평평', barsWithStep(0)],
                ['워밍업 중', barsWithStep(1, 10)],
                ['봉 없음', []],
            ])('EMA13이 %s이면 주입하지 않는다', (_, bars) => {
                expect(injectedOn(bars)).toBe(false);
            });
        });

        it('Elder Impulse가 null을 건너뛰고 직전 유색 봉과 비교해 flip note를 렌더한다', () => {
            // ['green', null, 'red'] → latest 'red' flipped from the previous
            // *coloured* bar 'green' (the interspersed null is skipped), matching
            // the gating layer's "previous coloured bar" semantics.
            const indicators = makeIndicators({
                elderImpulse: ['green', null, 'red'],
            });
            const prompt = buildAnalysisPrompt({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: [],
                indicators,
                skills: [],
            });
            const impulseLine = prompt
                .split('\n')
                .find(l => l.startsWith('- Elder Impulse:'));
            expect(impulseLine).toBeDefined();
            expect(impulseLine).toContain('(flipped from green)');
        });

        it('빈 bars에서도 throw 없이 insufficient data / N/A를 렌더한다', () => {
            let prompt = '';
            expect(() => {
                prompt = buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: [],
                    indicators: makeIndicators(),
                    skills: [],
                });
            }).not.toThrow();
            expect(prompt).toContain(REGIME_HEADER);
            expect(prompt).toContain(PRO_HEADER);
            const regimeSection = prompt.slice(
                prompt.indexOf(REGIME_HEADER),
                prompt.indexOf(INDICATOR_HEADER)
            );
            expect(regimeSection).toContain('insufficient data');
            // Pro-indicator lines fall back to N/A while preserving the notes.
            const proSection = prompt.slice(prompt.indexOf(PRO_HEADER));
            expect(proSection).toContain(
                'Bollinger %B (price position within the bands: 0 = lower band, 1 = upper band): N/A'
            );
            expect(proSection).toContain(PRO_RELIABILITY_NOTE.bollingerPctB);
        });

        it('짧은 bars(warm-up 미만)에서도 throw하지 않는다', () => {
            const shortBars = buildRealisticBars(10);
            const indicators = calculateIndicators(shortBars);
            expect(() => {
                buildAnalysisPrompt({
                    symbol: TEST_SYMBOL,
                    companyName: TEST_COMPANY_NAME,
                    bars: shortBars,
                    indicators,
                    skills: [],
                });
            }).not.toThrow();
        });
    });
});

describe('buildAnalysisPrompt — 출력 로케일', () => {
    const bars = [makeBar(0), makeBar(1), makeBar(2)];
    const build = (locale?: AnalysisLocale) =>
        buildAnalysisPrompt({
            symbol: 'AAPL',
            companyName: 'Apple Inc.',
            bars,
            indicators: makeIndicators(),
            skills: [],
            timeframe: '1Day',
            assetClass: 'equity',
            locale,
        });

    /**
     * **이 단언이 캐시를 지킨다.** 로케일 인자가 붙기 전과 ko 산출물이 한 글자라도
     * 달라지면 이미 쌓인 한국어 분석 캐시가 전부 낡은 프롬프트로 만든 것이 되고,
     * `PROMPT_TEMPLATE_VERSION`을 올려 통째로 재생성해야 한다.
     */
    it('로케일을 생략하면 ko와 바이트가 같다', () => {
        expect(build()).toBe(build('ko'));
    });

    it('ko는 "Respond in Korean."을 그대로 쓴다', () => {
        expect(build('ko')).toContain('Respond in Korean.');
    });

    it.each(['en', 'ja', 'zh'] as const)(
        '%s는 한국어로 응답하라는 지시를 남기지 않는다',
        locale => {
            expect(build(locale)).not.toContain('Respond in Korean.');
        }
    );

    /**
     * 한자 혼용 금지는 **한국어 전용** 규칙이다. 중국어 출력에 남으면 "한글로만
     * 쓰라"가 되어 산출물이 통째로 깨지고, 일본어에서는 한자가 정상 표기라
     * 오히려 틀린 글이 나온다.
     */
    /**
     * keyPrices 라벨과 Step 3 산문은 **과업 규칙**으로 언어를 못 박고 있었다 —
     * 말미 리마인더로는 뒤집힌다고 볼 수 없는 자리다.
     */
    it.each(['en', 'ja', 'zh'] as const)(
        '%s: 가이드라인의 언어 지시가 그 언어를 가리킨다',
        locale => {
            const prompt = build(locale);
            expect(prompt).not.toContain(
                'label values in keyPrices must be written in Korean'
            );
            expect(prompt).not.toContain('Write text fields in plain Korean');
            expect(prompt).not.toContain('readable markdown in Korean');
        }
    );

    it('ko: 가이드라인의 언어 지시는 예전 문구 그대로다', () => {
        const prompt = build('ko');
        expect(prompt).toContain(
            'label values in keyPrices must be written in Korean'
        );
        expect(prompt).toContain('Write text fields in plain Korean');
    });

    it('한글 전용 규칙은 ko에만 붙는다', () => {
        expect(build('ko')).toContain('pure Hangul');
        for (const locale of ['en', 'ja', 'zh'] as const) {
            expect(build(locale)).not.toContain('pure Hangul');
        }
    });
});

describe('marketEvents (buildAnalysisPrompt)', () => {
    const eventBars: Bar[] = Array.from({ length: 10 }, (_, i) => makeBar(i));

    const marketEvent = (
        barIndex: number,
        overrides: Partial<MarketEvent> = {}
    ): MarketEvent => ({
        publishedAt: new Date(eventBars[barIndex].time * 1000),
        category: 'earnings',
        sentiment: 'bullish',
        impact: 'high',
        ...overrides,
    });

    const build = (events?: readonly MarketEvent[]) =>
        buildAnalysisPromptRaw({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars: eventBars,
            indicators: makeIndicators(),
            skills: [],
            timeframe: '1Day',
            assetClass: 'equity',
            locale: DEFAULT_ANALYSIS_LOCALE,
            priorAnalyses: [],
            marketEvents: events,
        });

    it('omitting marketEvents is byte-identical to explicitly passing an empty array', () => {
        expect(build([])).toEqual(build());
    });

    it('an empty array leaves `dynamic` byte-identical to omitting the param', () => {
        expect(build([]).dynamic).toBe(build().dynamic);
        expect(build([]).dynamic).not.toContain('## Market Events');
    });

    it('a qualifying event renders the section into `dynamic`', () => {
        const result = build([marketEvent(5)]);

        expect(result.dynamic).toContain('## Market Events');
        expect(result.dynamic).toContain(
            'earnings-related news, bullish, high impact'
        );
    });

    it('the section never reaches `stable`', () => {
        // `stable` is content-addressed and cached per skill set; a per-request
        // value there would multiply the stored blobs.
        const result = build([marketEvent(5)]);

        // The guidelines name the section; its own heading opens with the symbol.
        expect(result.stable).not.toContain('## Market Events (');
        expect(result.stable).toBe(build().stable);
    });

    it('`## Market Events` 는 `## Prior Analyses` 보다 앞에 온다', () => {
        // 이벤트는 봉에 대한 사실이라 봉 데이터의 연장이고, 이력은 그 위에서
        // 내린 판단이라 한 겹 위다. 리팩터링으로 순서가 뒤집히면 그 층위가
        // 무너지므로 여기서 고정한다.
        const result = buildAnalysisPromptRaw({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars: eventBars,
            indicators: makeIndicators(),
            skills: [],
            timeframe: '1Day',
            assetClass: 'equity',
            locale: DEFAULT_ANALYSIS_LOCALE,
            priorAnalyses: [
                {
                    generatedAt: new Date(eventBars[4].time * 1000),
                    trend: 'bullish',
                    riskLevel: 'medium',
                },
            ],
            marketEvents: [marketEvent(5)],
        });

        const eventsAt = result.dynamic.indexOf('## Market Events');
        const priorAt = result.dynamic.indexOf('## Prior Analyses');

        expect(eventsAt).toBeGreaterThan(-1);
        expect(priorAt).toBeGreaterThan(-1);
        expect(eventsAt).toBeLessThan(priorAt);
    });

    it('an event below the impact threshold renders nothing', () => {
        const result = build([marketEvent(5, { impact: 'low' })]);

        expect(result.dynamic).not.toContain('## Market Events');
        expect(result.dynamic).toBe(build().dynamic);
    });
});

describe('formatPivotTableLine', () => {
    const standard = {
        pp: 100,
        r1: 105,
        r2: 110,
        r3: 115,
        s1: 95,
        s2: 90,
        s3: 85,
    };
    it('returns an empty string without pivots', () => {
        expect(formatPivotTableLine(undefined, USD_QUOTING)).toBe('');
        expect(
            formatPivotTableLine(
                {
                    standard: null,
                    camarilla: null,
                    fibonacci: null,
                    woodie: null,
                    demark: null,
                },
                USD_QUOTING
            )
        ).toBe('');
    });
    it('renders only the families that were computed', () => {
        const line = formatPivotTableLine(
            {
                standard,
                camarilla: null,
                fibonacci: null,
                woodie: null,
                demark: null,
            },
            USD_QUOTING
        );
        expect(line).toBe(
            'Pivot table: Standard PP 100.00 R1 105.00 R2 110.00 R3 115.00 S1 95.00 S2 90.00 S3 85.00'
        );
    });
    it('renders a non-positive pivot (wide-range S3) as N/A, never a negative price', () => {
        const line = formatPivotTableLine(
            {
                standard: {
                    pp: 10,
                    r1: 15,
                    r2: 20,
                    r3: 25,
                    s1: 5,
                    s2: 0,
                    s3: -5,
                },
                camarilla: null,
                fibonacci: null,
                woodie: null,
                demark: null,
            },
            USD_QUOTING
        );
        expect(line).toContain('S2 N/A S3 N/A');
        expect(line).not.toContain('-5.00');
    });

    it('renders a non-finite level as N/A, never NaN', () => {
        const line = formatPivotTableLine(
            {
                standard: null,
                camarilla: null,
                fibonacci: null,
                woodie: null,
                demark: { pp: Number.NaN, r1: 1, s1: 0.5 },
            },
            USD_QUOTING
        );
        expect(line).toBe('Pivot table: DeMark PP N/A R1 1.00 S1 0.50');
        expect(line).not.toContain('NaN');
    });
});

describe('formatTablePrice', () => {
    it('prints a positive price at the given precision', () => {
        expect(formatTablePrice(303.4917, USD_QUOTING)).toBe('303.49');
    });
    it('prints N/A for a zero, negative or non-finite level (deep down-leg extensions)', () => {
        expect(formatTablePrice(0, USD_QUOTING)).toBe('N/A');
        expect(formatTablePrice(-10.9, USD_QUOTING)).toBe('N/A');
        expect(formatTablePrice(Number.NaN, USD_QUOTING)).toBe('N/A');
    });
});

describe('Fib table lines never print a non-positive level', () => {
    it("Fib table: a deep down-leg's far extensions render N/A", () => {
        // High 100 → low 30 (down leg, range 70): ext 161.8% = 100 − 113.26 < 0.
        const line = formatFibTableLine(
            {
                high: 100,
                low: 30,
                highIndex: 5,
                lowIndex: 10,
                direction: 'down',
                retracements: [{ ratio: 0.618, price: 73.26 }],
                extensions: [
                    { ratio: 1, price: 30 },
                    { ratio: 1.618, price: -13.26 },
                    { ratio: 2, price: -40 },
                ],
            },
            USD_QUOTING
        );
        expect(line).toBe(
            'Fib table: 61.8% 73.26 | ext 100% 30.00 / 161.8% N/A / 200% N/A'
        );
    });

    it('Fib ABC table: extensions projected below zero render N/A', () => {
        const line = formatAbcTableLine(
            {
                a: 100,
                b: 50,
                c: 70,
                aIndex: 1,
                bIndex: 3,
                cIndex: 5,
                direction: 'down',
                extensions: [
                    { ratio: 1, price: 20 },
                    { ratio: 1.618, price: -10.9 },
                ],
            },
            USD_QUOTING
        );
        expect(line).toBe('Fib ABC table: 100% 20.00 / 161.8% N/A');
    });
});

describe('retracementDepthSuffix', () => {
    const up = { direction: 'up' as const, high: 386.83, low: 354.05 };
    const down = { direction: 'down' as const, high: 234.76, low: 208.93 };

    it('is the pullback from the leg end as a share of the leg (TSLA 2026-10-02: 44.9%, not 55%)', () => {
        expect(retracementDepthSuffix(up, 372.12)).toBe(
            '; price 44.9% retraced'
        );
        expect(retracementDepthSuffix(down, 221.84)).toBe(
            '; price 50.0% retraced'
        );
    });

    it('says the price is beyond the leg end instead of a negative depth', () => {
        expect(retracementDepthSuffix(up, 390)).toBe(
            '; price beyond the swing high (no retracement)'
        );
        expect(retracementDepthSuffix(down, 200)).toBe(
            '; price beyond the swing low (no retracement)'
        );
    });

    it('says the leg is fully retraced instead of a depth over 100%', () => {
        expect(retracementDepthSuffix(down, 236.66)).toBe(
            '; price beyond the swing high (leg fully retraced)'
        );
        expect(retracementDepthSuffix(up, 350)).toBe(
            '; price beyond the swing low (leg fully retraced)'
        );
    });

    it('is empty when the price or the leg is unusable', () => {
        expect(retracementDepthSuffix(up, null)).toBe('');
        expect(retracementDepthSuffix(up, Number.NaN)).toBe('');
        expect(
            retracementDepthSuffix({ direction: 'up', high: 10, low: 10 }, 10)
        ).toBe('');
    });
});

describe('distanceFromExtreme', () => {
    it('reads as a distance, not a ratio (NVDA 2026-10-02: +173.22%, not "273.22%")', () => {
        expect(distanceFromExtreme(236.66, 86.62, 'low')).toBe(
            '173.22% above the window low'
        );
        expect(distanceFromExtreme(57.16, 67.45, 'high')).toBe(
            '15.26% below the window high'
        );
    });

    it('is N/A when the extreme is not a positive number', () => {
        expect(distanceFromExtreme(10, 0, 'low')).toBe('N/A');
        expect(distanceFromExtreme(10, Number.NaN, 'high')).toBe('N/A');
    });
});

// 2026-10-08 A/B: summaries retold how the computed sections were made —
// the pattern list ("확정 경계 없는 모양 유사 수준으로만 잡혀 있어 …") and the
// Elliott candidates ("규칙 검증을 통과한 계산된 파동 후보가 없어") — and copied a
// raw status code ("형성 중 (forming)"). One rule in ## Analysis Guidelines
// covers every computed pattern and overlay section.
describe('### Writing About Computed Sections', () => {
    const result = buildAnalysisPrompt({
        symbol: TEST_SYMBOL,
        companyName: TEST_COMPANY_NAME,
        bars: [],
        indicators: makeIndicators(),
        skills: [],
    });
    const [narration, codes] = COMPUTED_SECTIONS_RULES;

    it('renders under ## Analysis Guidelines whatever skills are active, every rule verbatim', () => {
        const guidelines = result.slice(
            result.indexOf('## Analysis Guidelines'),
            result.indexOf('### Summary Writing Checklist')
        );
        expect(guidelines).toContain(
            [COMPUTED_SECTIONS_HEADING, ...COMPUTED_SECTIONS_RULES].join('\n')
        );
    });

    it('covers the pattern section and every overlay group (trendlines, divergences, Fibonacci, Elliott)', () => {
        expect(narration).toContain(CHART_PATTERN_CANDIDATES_SECTION_HEADER);
        expect(narration).toContain(CHART_OVERLAY_CANDIDATES_SECTION_HEADER);
        for (const group of [
            'trendlines',
            'divergences',
            'Fibonacci',
            'Elliott waves',
        ])
            expect(narration).toContain(group);
    });

    it('forbids narrating the sections and saying why something is or is not listed', () => {
        expect(narration).toContain(
            'never mention candidates, screening, validation, rule checks, scores or a computed list'
        );
        expect(narration).toContain(
            'never say why something is or is not listed or that a computed list lacks something'
        );
        expect(narration).toContain(
            'present it simply as your reading of the bars'
        );
    });

    // The gap rules elsewhere REQUIRE saying when a level, trigger or price
    // is missing (DOM-9: rules never contradict). The computed-sections rule
    // only forbids narrating the sections, and says how a gap is stated.
    it('coexists with the rules that require stating a missing level, trigger or price', () => {
        const withPlan = buildAnalysisPrompt({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars: [],
            indicators: makeIndicators(),
            skills: [],
        });
        for (const gapRule of [
            'if a level is not present, say so rather than fabricating one',
            'if none exists, say so instead of inventing one',
            'state that gap rather than guessing a number',
        ])
            expect(withPlan).toContain(gapRule);
        expect(narration).toContain(
            'When a field needs a level, target or entry the data does not hold, state that gap in plain terms'
        );
        expect(narration).not.toMatch(/never say[^.]*\bno\b[^.]*exists/);
    });

    it('keeps raw pattern status and direction codes out of the answer', () => {
        for (const code of ['`forming`', '`broken`', '`failed breakout`'])
            expect(codes).toContain(code);
        expect(codes).toContain(
            'state what they mean in the answer language and never print the English code itself, not even in parentheses'
        );
    });

    it('the overlay section intro says what the lines are, not that logic computed them, and points to the rule', () => {
        expect(CHART_OVERLAY_CANDIDATES_SECTION_INTRO).not.toMatch(/logic/i);
        expect(
            CHART_OVERLAY_CANDIDATES_SECTION_INTRO.startsWith(
                'Lines, legs and wave counts measured from the bars.'
            )
        ).toBe(true);
        expect(CHART_OVERLAY_CANDIDATES_SECTION_INTRO).toContain(
            `${COMPUTED_SECTIONS_HEADING} in ## Analysis Guidelines`
        );
    });
});

describe('buildAnalysisPrompt — horizon blocks', () => {
    const bars250 = Array.from({ length: 250 }, (_, i) => makeBar(i));
    const swingPoint = (index: number, price: number, type: 'high' | 'low') =>
        ({ index, price, type }) as unknown as SMCResult['swingHighs'][number];
    const countOf = (text: string, needle: string): number =>
        countOccurrences(text, needle);

    const horizonBlock = (text: string, label: string): string => {
        const start = text.indexOf(`### ${label}`);
        const next = text.indexOf('\n### ', start + 1);
        const pivot = text.indexOf('\nPivot table:', start);
        const end = [next, pivot, text.length]
            .filter(i => i > start)
            .reduce((m, i) => Math.min(m, i), text.length);
        return text.slice(start, end);
    };

    it('prints a Fib anchor and table once, and points later horizons on the same leg at it without repeating the Fib rows', () => {
        const smc: SMCResult = {
            ...EMPTY_SMC_RESULT,
            swingHighs: [swingPoint(245, 360, 'high')],
            swingLows: [swingPoint(240, 330, 'low')],
        };
        const result = buildAnalysisPrompt({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars: bars250,
            indicators: makeIndicators({ smc }),
            skills: [],
        });

        // Anchored at a line start: the guidance text also mentions the phrase.
        expect(countOf(result, '\nFib anchor: swing')).toBe(1);
        expect(countOf(result, '\nFib table:')).toBe(1);
        const short = horizonBlock(result, 'Short-term');
        const medium = horizonBlock(result, 'Medium-term');
        const long = horizonBlock(result, 'Long-term');
        expect(short).toContain('Fib anchor: swing');
        expect(medium).toContain(
            'Fib anchor: same leg as Short-term (see above)'
        );
        expect(long).toContain(
            'Fib anchor: same leg as Short-term (see above)'
        );
        expect(medium).not.toMatch(/\(Fib (ext )?\d/);
        expect(long).not.toMatch(/\(Fib (ext )?\d/);
    });

    it('prints one Fib anchor per horizon when the horizons resolve to different legs', () => {
        const smc: SMCResult = {
            ...EMPTY_SMC_RESULT,
            swingHighs: [
                swingPoint(60, 400, 'high'),
                swingPoint(200, 300, 'high'),
                swingPoint(240, 260, 'high'),
            ],
            swingLows: [
                swingPoint(70, 50, 'low'),
                swingPoint(210, 150, 'low'),
                swingPoint(235, 220, 'low'),
            ],
        };
        const result = buildAnalysisPrompt({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars: bars250,
            indicators: makeIndicators({ smc }),
            skills: [],
        });

        expect(countOf(result, '\nFib anchor: swing')).toBe(3);
        expect(result).not.toContain('same leg as');
        expect(result).toContain('swing low 220.00 → swing high 260.00');
        expect(result).toContain('swing high 300.00 → swing low 150.00');
        expect(result).toContain('swing high 400.00 → swing low 50.00');
    });

    it('uses the last bar for the daily pivot table once the session has closed, and the bar before while it is forming', () => {
        const day = (d: number, high: number, low: number, close: number) => ({
            time: Date.UTC(2026, 8, d) / 1000,
            open: close,
            high,
            low,
            close,
            volume: 1000,
        });
        const dailyBars = [day(8, 111, 95, 105), day(9, 100, 98.5, 99)];
        const build = (now: Date): string => {
            const { dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars: dailyBars,
                indicators: makeIndicators(),
                skills: [],
                timeframe: '1Day',
                assetClass: 'equity',
                currency: 'USD',
                krxTick: 'share',
                marketClock: { session: US_EQUITY_SESSION, now },
            });
            return dynamic;
        };

        expect(build(new Date('2026-09-09T21:00:00Z'))).toContain(
            'Standard PP 99.17'
        );
        expect(build(new Date('2026-09-09T15:00:00Z'))).toContain(
            'Standard PP 103.67'
        );
    });
});

describe('buildAnalysisPrompt — 1Week', () => {
    const WEEK_SEC = 7 * 86_400;
    // 2026-01-05 is a Monday; 40 weekly bars end on the week of 2026-10-05.
    const FIRST_MONDAY = Date.UTC(2026, 0, 5) / 1000;
    const WEEKS = 40;
    const weeklyBars = (count = WEEKS): Bar[] =>
        Array.from({ length: count }, (_, i) => {
            const close = 100 + i + 3 * Math.sin(i / 3);
            return {
                time: FIRST_MONDAY + i * WEEK_SEC,
                open: close - 1,
                high: close + 4,
                low: close - 4,
                close,
                volume: 1_000_000 + i,
            };
        });
    const dayBar = (isoDate: string): Bar => ({
        time: Date.parse(`${isoDate}T00:00:00Z`) / 1000,
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 1000,
    });
    const lastWeek = (bars: Bar[]) => bars[bars.length - 1].time;
    const render = (
        timeframe: Timeframe,
        bars: Bar[] = weeklyBars(),
        skills: Skill[] = [],
        marketClock?: { session: MarketSessionSpec; now: Date },
        dailyBars?: Bar[]
    ): string => {
        const { stable, dynamic } = buildAnalysisPromptRaw({
            symbol: TEST_SYMBOL,
            companyName: TEST_COMPANY_NAME,
            bars,
            indicators: calculateIndicators(bars),
            skills,
            timeframe,
            assetClass: 'equity',
            currency: 'USD',
            krxTick: 'share',
            marketClock,
            dailyBars,
        });
        return `${stable}\n\n${dynamic}`;
    };

    it('labels the chart Weekly and says what a weekly bar is, with no reliability claim', () => {
        const out = render('1Week');
        expect(out).toContain('Timeframe: Weekly');
        expect(out).toContain(
            'Timeframe interpretation: Weekly chart built by SIGLENS from daily bars: each bar is one ISO week (Monday start).'
        );
        expect(out).not.toContain('Indicator signals have high reliability');
        expect(out).not.toContain('Timeframe: Daily');
    });

    it('no timeframe interpretation claims reliability or relative weight (DOM-12)', () => {
        for (const timeframe of TIMEFRAMES) {
            const line = render(timeframe)
                .split('\n')
                .find(l => l.startsWith('Timeframe interpretation:'));
            expect(line, timeframe).toBeDefined();
            expect(line, timeframe).not.toMatch(
                /reliab|actionable|significant|carry (?:more|meaningful) weight/i
            );
        }
    });

    it('says what the daily bar is and that it folds intraday noise', () => {
        expect(render('1Day')).toContain(
            'Timeframe interpretation: Daily chart of daily bars: each bar is one full session, so intraday noise is already folded into the bar.'
        );
    });

    it('prints the weekly horizons: 20, 52 and 156 bars', () => {
        const out = render('1Week', weeklyBars(WEEKS));
        expect(out).toContain('### Short-term — ~5 months (20 bars)');
        expect(out).not.toContain('~1 month (20 bars)');
        const long = render('1Week', weeklyBars(160));
        expect(long).toContain('### Medium-term — ~1 year (52 bars)');
        expect(long).toContain('### Long-term — ~3 years (156 bars)');
    });

    it('prints every row date-only at midnight on a Monday, and no session VWAP', () => {
        const out = render('1Week');
        const rows = out.split('\n').filter(line => line.startsWith('[ts:'));
        expect(rows).toHaveLength(26);
        rows.forEach(row => {
            const ts = Number(/^\[ts:(\d+)\]/.exec(row)?.[1]);
            expect(new Date(ts * 1000).getUTCDay()).toBe(1);
            expect(row).toMatch(/\] \d{4}-\d{2}-\d{2} 00:00 \|/);
        });
        expect(out).not.toMatch(/^- VWAP:/m);
    });

    it('prints the weekly reliability line and none of the daily-only measurements', () => {
        const out = render('1Week', weeklyBars(160));
        expect(out).toContain(
            'Reliability: Weekly, not measured: descriptive only.'
        );
        expect(out).not.toContain('measured 2000');
        expect(out).not.toContain('### Short-term sell-off check (computed');
        expect(out).not.toContain('Measured in a two-year daily backtest');
        expect(out).not.toContain('on daily bars, candle labels showed');
    });

    it('says "not measured on weekly bars" where an intraday chart says intraday', () => {
        for (const type of ['pattern', 'candlestick'] as const) {
            const skill = makeSkill({ type, name: 'Some Guide' });
            const weekly = render('1Week', weeklyBars(), [skill]);
            expect(weekly).toContain(
                '### Some Guide [Not measured on weekly bars]'
            );
            expect(weekly).toContain(
                '; reliability was not measured on weekly bars, so do not state any in any field, including the rates on a guide line marked [Book figure, not measured by SIGLENS].'
            );
            const hourly = render('1Hour', weeklyBars(), [skill]);
            expect(hourly).toContain(
                '### Some Guide [Not measured on intraday bars]'
            );
            expect(hourly).toContain(
                '; reliability was not measured on intraday bars, so do not state any in any field'
            );
        }
        expect(render('1Week')).toContain(formatLevelHoldFraming('1Week'));
        expect(formatLevelHoldFraming('1Week')).toContain('on weekly bars');
    });

    it('uses the weekly extreme-volatility line (13%), not the daily or intraday one', () => {
        const bars = weeklyBars().map(bar => ({
            ...bar,
            open: 100,
            high: 100,
            low: 100,
            close: 100,
        }));
        const withAtr = (atr: number) => {
            const { dynamic } = buildAnalysisPromptRaw({
                symbol: TEST_SYMBOL,
                companyName: TEST_COMPANY_NAME,
                bars,
                indicators: {
                    ...calculateIndicators(bars),
                    atr: [...new Array(bars.length - 1).fill(null), atr],
                },
                skills: [],
                timeframe: '1Week',
            });
            return dynamic;
        };
        expect(ATR_EXTREME_PERCENT_WEEKLY).toBe(13);
        expect(withAtr(ATR_EXTREME_PERCENT_WEEKLY)).toContain(
            '## Extreme Volatility'
        );
        expect(withAtr(ATR_EXTREME_PERCENT_WEEKLY - 0.5)).not.toContain(
            '## Extreme Volatility'
        );
    });

    describe('the unfinished week', () => {
        const bars = weeklyBars();
        // The last bar is the week of 2026-10-05 (a Monday); the case clocks are its Wed and Sat.
        const week = new Date(lastWeek(bars) * 1000).toISOString().slice(0, 10);
        const wednesday = new Date('2026-10-07T22:00:00Z');
        const saturday = new Date('2026-10-10T15:00:00Z');
        const dailyBars = [
            dayBar('2026-10-05'),
            dayBar('2026-10-06'),
            dayBar('2026-10-07'),
        ];
        const TAG =
            '(week in progress: 3 of 5 sessions so far; its close is the latest price)';

        it('tags only the last row, counting observed daily bars against the calendar', () => {
            expect(week).toBe('2026-10-05');
            const out = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: wednesday },
                dailyBars
            );
            const rows = out
                .split('\n')
                .filter(line => line.startsWith('[ts:'));
            expect(
                rows.filter(row => row.includes('week in progress'))
            ).toEqual([expect.stringContaining(TAG)]);
            expect(rows[rows.length - 1]).toContain(TAG);
        });

        it('prints the tag without a total when the session has no holiday data', () => {
            const { closeMinuteFor: _calendar, ...weekdayOnly } =
                US_EQUITY_SESSION as Extract<
                    MarketSessionSpec,
                    { kind: 'scheduled' }
                >;
            const out = render(
                '1Week',
                bars,
                [],
                { session: weekdayOnly, now: wednesday },
                dailyBars
            );
            expect(out).toContain(
                '(week in progress: 3 sessions so far; its close is the latest price)'
            );
            expect(out).not.toMatch(/\d of \d sessions/);
        });

        it('prints no tag once the week is over, without a clock and without the daily bars', () => {
            const finished = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: saturday },
                dailyBars
            );
            const noClock = render('1Week', bars, [], undefined, dailyBars);
            const noDaily = render('1Week', bars, [], {
                session: US_EQUITY_SESSION,
                now: wednesday,
            });
            [finished, noClock].forEach(out =>
                expect(out).not.toContain('week in progress')
            );
            // No daily series: unknown is not "0 observed", so nothing is printed.
            expect(noDaily).not.toContain('week in progress');
        });

        const RULE_HEADER = '### Unfinished Week';

        it('tells the model in the Analysis Request to say the week is not finished, only when the tag prints', () => {
            const out = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: wednesday },
                dailyBars
            );
            const request = out.slice(out.indexOf('## Analysis Request'));
            expect(request).toContain(
                formatUnfinishedWeekRule({ sessionsSoFar: 3, sessionsTotal: 5 })
            );
            expect(request).toContain(
                '- The last bar of ## Recent Bar Data is the current week, still in progress (3 of 5 sessions so far)'
            );
            expect(request).toContain(
                'say that this week is not finished yet.'
            );
            const finished = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: saturday },
                dailyBars
            );
            expect(finished).not.toContain(RULE_HEADER);
        });

        it('words the rule without a total when the tag has none', () => {
            expect(
                formatUnfinishedWeekRule({
                    sessionsSoFar: 2,
                    sessionsTotal: null,
                })
            ).toContain('(2 sessions so far)');
        });

        it('never tags a daily chart', () => {
            const out = render(
                '1Day',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: wednesday },
                dailyBars
            );
            expect(out).not.toContain('week in progress');
        });

        it('takes the pivots from the last finished week: the bar before while the week is open, the last bar once it is over', () => {
            const open = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: wednesday },
                dailyBars
            );
            const over = render(
                '1Week',
                bars,
                [],
                { session: US_EQUITY_SESSION, now: saturday },
                dailyBars
            );
            const ppOf = (b: Bar) =>
                ((b.high + b.low + b.close) / 3).toFixed(2);
            expect(open).toContain(
                `Standard PP ${ppOf(bars[bars.length - 2])}`
            );
            expect(over).toContain(
                `Standard PP ${ppOf(bars[bars.length - 1])}`
            );
        });
    });
});
