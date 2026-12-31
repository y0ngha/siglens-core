import { describe, it, expect } from 'vitest';
import {
    computeBbWidth,
    computeEmaSlope,
    computePctB,
    detectBollingerSqueezeBearish,
    detectBollingerSqueezeBullish,
    detectMacdHistogramBearishConvergence,
    detectMacdHistogramBullishConvergence,
    detectResistanceProximityBearish,
    detectRsiBearishDivergence,
    detectRsiBullishDivergence,
    detectSupportProximityBullish,
    findPivotHighs,
    findPivotLows,
    percentileRank,
} from '@/domain/signals/anticipation';
import {
    SR_PROXIMITY_INTRADAY_ATR,
    SR_PROXIMITY_PCT,
    TREND_EMA_PERIOD,
} from '@/domain/signals/constants';
import { TIMEFRAMES, isIntraday } from '@/domain/constants/market';
import { EMPTY_INDICATOR_RESULT } from '@/domain/indicators/constants';
import { calculateIndicators } from '@/domain/indicators';
import { computeStockSignalResult } from '@/domain/dashboard';
import { calculateATR } from '@/domain/indicators/atr';
import { mulberry32 } from '@/domain/outcomes/weekClusterBootstrap';
import { detectSignals } from '@/domain/signals';
import { detectNewConfirmedSignals } from '@/domain/signals/newSignals';
import { confirmedSignalTimeline } from '@/domain/signals/timeline';
import { randomWalkBars } from '@/__tests__/helpers/randomWalk';
import {
    CONFLUENCE_MIN_BARS,
    evaluateConfluence,
    readSignalFreshness,
} from '@/domain/signals/confluence';
import type {
    Bar,
    BollingerResult,
    IndicatorResult,
    MACDResult,
    Timeframe,
} from '@/domain/types';

function barsFromOHLC(
    data: Array<{ open: number; high: number; low: number; close: number }>
): Bar[] {
    return data.map((d, i) => ({
        time: 1700000000 + i * 86400,
        volume: 1000,
        ...d,
    }));
}

function withRsiAndBars(rsi: (number | null)[]): IndicatorResult {
    return { ...EMPTY_INDICATOR_RESULT, rsi };
}

function withMacd(points: MACDResult[]): IndicatorResult {
    return { ...EMPTY_INDICATOR_RESULT, macd: points };
}

describe('findPivotLows', () => {
    describe('창 내에 명확한 저점이 있을 때', () => {
        it('좌우 2봉보다 엄격히 낮은 지점 인덱스를 반환한다', () => {
            const lows = [100, 98, 95, 92, 90, 92, 95, 97, 99];
            expect(findPivotLows(lows, 2)).toEqual([4]);
        });
    });
    describe('좌우 2봉 중 타이가 있을 때', () => {
        it('해당 인덱스를 제외한다', () => {
            const lows = [100, 98, 90, 92, 90, 92, 95];
            expect(findPivotLows(lows, 2)).toEqual([]);
        });
    });
    describe('경계 조건', () => {
        it('window보다 작은 인덱스는 반환하지 않는다', () => {
            const lows = [90, 95, 100, 95, 90];
            expect(findPivotLows(lows, 2)).toEqual([]);
        });
        it('빈 배열에 대해 빈 배열을 반환한다', () => {
            expect(findPivotLows([], 2)).toEqual([]);
        });
    });
});

describe('findPivotHighs', () => {
    describe('창 내에 명확한 고점이 있을 때', () => {
        it('인덱스를 반환한다', () => {
            const highs = [100, 102, 105, 108, 110, 108, 105, 103, 101];
            expect(findPivotHighs(highs, 2)).toEqual([4]);
        });
    });
    describe('좌우에 타이가 있을 때', () => {
        it('해당 인덱스를 제외한다', () => {
            const highs = [100, 102, 110, 108, 110, 108, 105];
            expect(findPivotHighs(highs, 2)).toEqual([]);
        });
    });
    describe('경계 조건', () => {
        it('빈 배열에 대해 빈 배열을 반환한다', () => {
            expect(findPivotHighs([], 2)).toEqual([]);
        });
    });
});

describe('computeBbWidth', () => {
    it('(upper - lower) / middle 을 반환한다', () => {
        const bb: BollingerResult = { upper: 110, middle: 100, lower: 90 };
        expect(computeBbWidth(bb)).toBeCloseTo(0.2);
    });
    it('middle이 0일 때 null을 반환한다', () => {
        const bb: BollingerResult = { upper: 1, middle: 0, lower: -1 };
        expect(computeBbWidth(bb)).toBeNull();
    });
    describe('nullable 필드 처리', () => {
        it('upper가 null이면 null을 반환한다', () => {
            const bb: BollingerResult = { upper: null, middle: 100, lower: 90 };
            expect(computeBbWidth(bb)).toBeNull();
        });
        it('middle이 null이면 null을 반환한다', () => {
            const bb: BollingerResult = { upper: 110, middle: null, lower: 90 };
            expect(computeBbWidth(bb)).toBeNull();
        });
        it('lower가 null이면 null을 반환한다', () => {
            const bb: BollingerResult = {
                upper: 110,
                middle: 100,
                lower: null,
            };
            expect(computeBbWidth(bb)).toBeNull();
        });
    });
});

describe('computePctB', () => {
    it('(close - lower) / (upper - lower) 를 반환한다', () => {
        const bb: BollingerResult = { upper: 110, middle: 100, lower: 90 };
        expect(computePctB(105, bb)).toBeCloseTo(0.75);
    });
    it('upper == lower 일 때 null을 반환한다', () => {
        const bb: BollingerResult = { upper: 100, middle: 100, lower: 100 };
        expect(computePctB(100, bb)).toBeNull();
    });
    describe('nullable 필드 처리', () => {
        it('upper가 null이면 null을 반환한다', () => {
            const bb: BollingerResult = { upper: null, middle: 100, lower: 90 };
            expect(computePctB(100, bb)).toBeNull();
        });
        it('lower가 null이면 null을 반환한다', () => {
            const bb: BollingerResult = {
                upper: 110,
                middle: 100,
                lower: null,
            };
            expect(computePctB(100, bb)).toBeNull();
        });
    });
});

describe('computeEmaSlope', () => {
    describe('정상 입력', () => {
        it('(last - prev) / prev 를 반환한다', () => {
            const ema = Array.from({ length: 21 }, (_, i) => 100 + i);
            expect(computeEmaSlope(ema, 20)).toBeCloseTo(0.2);
        });
    });
    describe('데이터 부족 시', () => {
        it('null을 반환한다', () => {
            expect(computeEmaSlope([100, 101], 20)).toBeNull();
        });
    });
    describe('prev가 0일 때', () => {
        it('null을 반환한다', () => {
            const ema = [0, ...Array(20).fill(1)];
            expect(computeEmaSlope(ema, 20)).toBeNull();
        });
    });
    describe('last가 null일 때', () => {
        it('null을 반환한다', () => {
            const ema: (number | null)[] = [...Array(20).fill(1), null];
            expect(computeEmaSlope(ema, 20)).toBeNull();
        });
    });
    describe('prev가 null일 때', () => {
        it('null을 반환한다', () => {
            const ema: (number | null)[] = [null, ...Array(20).fill(1)];
            expect(computeEmaSlope(ema, 20)).toBeNull();
        });
    });
});

describe('percentileRank', () => {
    it('값이 배열 내에서 차지하는 백분위를 [0,1] 로 반환한다', () => {
        const xs = [1, 2, 3, 4, 5];
        expect(percentileRank(1, xs)).toBeCloseTo(0.0);
        expect(percentileRank(5, xs)).toBeCloseTo(1.0);
        expect(percentileRank(3, xs)).toBeCloseTo(0.5);
    });
    it('배열이 비어 있으면 null을 반환한다', () => {
        expect(percentileRank(1, [])).toBeNull();
    });
    describe('단일 원소 배열', () => {
        it('동일 값이면 0.5를 반환한다', () => {
            expect(percentileRank(5, [5])).toBeCloseTo(0.5);
        });
        it('값이 더 크면 1을 반환한다', () => {
            expect(percentileRank(10, [5])).toBe(1);
        });
        it('값이 더 작으면 0을 반환한다', () => {
            expect(percentileRank(1, [5])).toBe(0);
        });
    });
    describe('배열에 없는 값', () => {
        it('배열 내 상대 위치에 해당하는 비율을 반환한다', () => {
            expect(percentileRank(2.5, [1, 2, 3, 4, 5])).toBeCloseTo(0.4);
        });
    });
    describe('모든 원소가 value와 같을 때', () => {
        it('중립 0.5를 반환한다 (분산 0인 degenerate 케이스)', () => {
            expect(percentileRank(3, [3, 3, 3, 3])).toBeCloseTo(0.5);
        });
    });
});

describe('detectRsiBullishDivergence', () => {
    describe('가격은 더 낮은 저점이고 RSI는 더 높은 저점일 때', () => {
        it('Signal을 반환한다', () => {
            // Flat baseline (100) ensures only indices 5 and 17 are pivot lows
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const low = i === 5 ? 90 : i === 17 ? 85 : 100;
                return { open: low + 1, high: low + 2, low, close: low + 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 25;
                if (i === 17) return 35;
                return 50;
            });
            const result = detectRsiBullishDivergence(
                barsFromOHLC(ohlc),
                withRsiAndBars(rsi)
            );
            expect(result?.type).toBe('rsi_bullish_divergence');
            expect(result?.direction).toBe('bullish');
            expect(result?.phase).toBe('expected');
        });
    });

    describe('Hidden divergence (price higher low + rsi lower low) 일 때', () => {
        it('null을 반환한다 (regular만 감지)', () => {
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const low = i === 5 ? 85 : i === 17 ? 90 : 100;
                return { open: low + 1, high: low + 2, low, close: low + 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 35;
                if (i === 17) return 25;
                return 50;
            });
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });

    describe('둘째 피벗이 최근 5봉 이전일 때', () => {
        it('null을 반환한다', () => {
            // Pivots at 5 and 10; lastIdx=19, so 19-10=9 > 5 (not fresh)
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const low = i === 5 ? 90 : i === 10 ? 85 : 100;
                return { open: low + 1, high: low + 2, low, close: low + 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 25;
                if (i === 10) return 35;
                return 50;
            });
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });

    describe('창 내 피벗이 2개 미만일 때', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 20 }, () => ({
                open: 100,
                high: 100,
                low: 100,
                close: 100,
            }));
            const rsi = Array(20).fill(50);
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });
});

describe('detectRsiBullishDivergence — 추가 엣지케이스', () => {
    describe('bars 길이가 lookback보다 작을 때', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 10 }, () => ({
                open: 100,
                high: 100,
                low: 100,
                close: 100,
            }));
            const rsi = Array(10).fill(50);
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });

    describe('피벗 위치의 RSI 값이 null일 때', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const low = i === 5 ? 90 : i === 17 ? 85 : 100;
                return { open: low + 1, high: low + 2, low, close: low + 1 };
            });
            const rsi: (number | null)[] = Array.from(
                { length: 20 },
                (_, i) => {
                    if (i === 5) return null; // first pivot has null RSI
                    if (i === 17) return 35;
                    return 50;
                }
            );
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });

    describe('가격이 더 낮지만 RSI도 더 낮을 때 (regular 조건 미충족)', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const low = i === 5 ? 90 : i === 17 ? 85 : 100;
                return { open: low + 1, high: low + 2, low, close: low + 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 30;
                if (i === 17) return 25; // rsi2 <= rsi1
                return 50;
            });
            expect(
                detectRsiBullishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });
});

describe('detectRsiBearishDivergence', () => {
    describe('가격은 더 높은 고점이고 RSI는 더 낮은 고점일 때', () => {
        it('Signal을 반환한다', () => {
            // Flat baseline avoids incidental pivots; only 5 and 17 are pivots
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const high = i === 5 ? 105 : i === 17 ? 110 : 100;
                return { open: high - 1, high, low: high - 2, close: high - 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 75;
                if (i === 17) return 65;
                return 50;
            });
            const result = detectRsiBearishDivergence(
                barsFromOHLC(ohlc),
                withRsiAndBars(rsi)
            );
            expect(result?.type).toBe('rsi_bearish_divergence');
            expect(result?.direction).toBe('bearish');
            expect(result?.phase).toBe('expected');
        });
    });

    describe('가격이 더 낮은 고점일 때 (regular 조건 미충족)', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const high = i === 5 ? 110 : i === 17 ? 105 : 100;
                return { open: high - 1, high, low: high - 2, close: high - 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 75;
                if (i === 17) return 65;
                return 50;
            });
            expect(
                detectRsiBearishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });

    describe('가격이 더 높은 고점이지만 RSI도 더 높을 때', () => {
        it('null을 반환한다', () => {
            const ohlc = Array.from({ length: 20 }, (_, i) => {
                const high = i === 5 ? 105 : i === 17 ? 110 : 100;
                return { open: high - 1, high, low: high - 2, close: high - 1 };
            });
            const rsi = Array.from({ length: 20 }, (_, i) => {
                if (i === 5) return 65;
                if (i === 17) return 75; // rsi2 >= rsi1
                return 50;
            });
            expect(
                detectRsiBearishDivergence(
                    barsFromOHLC(ohlc),
                    withRsiAndBars(rsi)
                )
            ).toBeNull();
        });
    });
});

describe('detectMacdHistogramBullishConvergence', () => {
    describe('최근 5봉이 모두 음수이고 절대값이 단조 감소할 때', () => {
        it('Signal을 반환한다', () => {
            const hist = [-5, -4, -3, -2, -1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            const result = detectMacdHistogramBullishConvergence(
                [],
                withMacd(points)
            );
            expect(result?.type).toBe('macd_histogram_bullish_convergence');
        });
    });

    describe('0이 포함되면', () => {
        it('null을 반환한다', () => {
            const hist = [-5, -4, -3, -2, 0];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBullishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });

    describe('단조가 깨지면', () => {
        it('null을 반환한다', () => {
            const hist = [-5, -4, -5, -2, -1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBullishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });

    describe('타이가 있으면', () => {
        it('null을 반환한다 (엄격 단조)', () => {
            const hist = [-5, -4, -4, -2, -1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBullishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });

    describe('macd 길이가 5봉 미만일 때', () => {
        it('null을 반환한다', () => {
            const hist = [-4, -3, -2, -1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBullishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });
});

describe('detectMacdHistogramBearishConvergence', () => {
    describe('최근 5봉이 모두 양수이고 값이 단조 감소할 때', () => {
        it('Signal을 반환한다', () => {
            const hist = [5, 4, 3, 2, 1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            const result = detectMacdHistogramBearishConvergence(
                [],
                withMacd(points)
            );
            expect(result?.type).toBe('macd_histogram_bearish_convergence');
        });
    });

    describe('0이 포함되면', () => {
        it('null을 반환한다', () => {
            const hist = [5, 4, 3, 2, 0];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBearishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });

    describe('단조가 깨지면', () => {
        it('null을 반환한다', () => {
            const hist = [5, 4, 5, 2, 1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBearishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });

    describe('macd 길이가 5봉 미만일 때', () => {
        it('null을 반환한다', () => {
            const hist = [4, 3, 2, 1];
            const points: MACDResult[] = hist.map(h => ({
                macd: 0,
                signal: 0,
                histogram: h,
            }));
            expect(
                detectMacdHistogramBearishConvergence([], withMacd(points))
            ).toBeNull();
        });
    });
});

function squeezeFixture(opts: {
    wideCount?: number;
    pctB: number;
    emaSlope: 'up' | 'down';
}): { bars: Bar[]; indicators: IndicatorResult } {
    const wideCount = opts.wideCount ?? 119;
    // First `wideCount` wide bands (width ~0.2), final bar narrow (width ~0.02)
    const bb: BollingerResult[] = [
        ...Array(wideCount)
            .fill(null)
            .map(() => ({ upper: 110, middle: 100, lower: 90 })),
        { upper: 101, middle: 100, lower: 99 },
    ];
    // close that produces the requested %B
    const width =
        (bb[bb.length - 1].upper as number) -
        (bb[bb.length - 1].lower as number);
    const close = (bb[bb.length - 1].lower as number) + opts.pctB * width;
    const bars: Bar[] = bb.map((_, i) => ({
        time: 1 + i,
        open: close,
        high: close,
        low: close,
        close,
        volume: 100,
    }));
    const slopeDir = opts.emaSlope === 'up' ? 1 : -1;
    const ema20 = bb.map((_, i) => 100 + slopeDir * i * 0.5);
    return {
        bars,
        indicators: {
            ...EMPTY_INDICATOR_RESULT,
            bollinger: bb,
            ema: { [TREND_EMA_PERIOD]: ema20 },
        },
    };
}

describe('detectBollingerSqueezeBullish', () => {
    describe('너비 하위 10% + %B ≥ 0.5 + 기울기 ≥ 0 일 때', () => {
        it('Signal을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            const result = detectBollingerSqueezeBullish(bars, indicators);
            expect(result?.type).toBe('bollinger_squeeze_bullish');
        });
    });

    describe('%B가 0.5 미만일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.3,
                emaSlope: 'up',
            });
            expect(detectBollingerSqueezeBullish(bars, indicators)).toBeNull();
        });
    });

    describe('EMA20 기울기가 음수일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'down',
            });
            expect(detectBollingerSqueezeBullish(bars, indicators)).toBeNull();
        });
    });

    describe('bb 데이터가 120봉 미만일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                wideCount: 50,
                pctB: 0.6,
                emaSlope: 'up',
            });
            expect(detectBollingerSqueezeBullish(bars, indicators)).toBeNull();
        });
    });
});

describe('detectBollingerSqueezeBearish', () => {
    describe('너비 하위 10% + %B < 0.5 + 기울기 ≤ 0 일 때', () => {
        it('Signal을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.4,
                emaSlope: 'down',
            });
            const result = detectBollingerSqueezeBearish(bars, indicators);
            expect(result?.type).toBe('bollinger_squeeze_bearish');
        });
    });

    describe('bb 데이터가 120봉 미만일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                wideCount: 50,
                pctB: 0.4,
                emaSlope: 'down',
            });
            expect(detectBollingerSqueezeBearish(bars, indicators)).toBeNull();
        });
    });

    describe('%B가 0.5 이상일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'down',
            });
            expect(detectBollingerSqueezeBearish(bars, indicators)).toBeNull();
        });
    });

    describe('EMA20 기울기가 양수일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.4,
                emaSlope: 'up',
            });
            expect(detectBollingerSqueezeBearish(bars, indicators)).toBeNull();
        });
    });
});

describe('detectBollingerSqueezeBullish — 추가 엣지케이스', () => {
    describe('bars.length !== bb.length 일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            // Drop the last bar to desync lengths
            const mismatchedBars = bars.slice(0, -1);
            expect(
                detectBollingerSqueezeBullish(mismatchedBars, indicators)
            ).toBeNull();
        });
    });

    describe('마지막 bb 밴드가 null 필드를 포함할 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            const bb = [...indicators.bollinger];
            bb[bb.length - 1] = { upper: null, middle: null, lower: null };
            expect(
                detectBollingerSqueezeBullish(bars, {
                    ...indicators,
                    bollinger: bb,
                })
            ).toBeNull();
        });
    });

    describe('중간 bb 밴드에 null 필드가 섞여 있을 때', () => {
        it('null인 width는 건너뛰고 나머지로 percentile을 계산한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            const bb = [...indicators.bollinger];
            // Insert a null-field band in the lookback window to exercise the `continue` path
            bb[0] = { upper: null, middle: null, lower: null };
            const result = detectBollingerSqueezeBullish(bars, {
                ...indicators,
                bollinger: bb,
            });
            expect(result?.type).toBe('bollinger_squeeze_bullish');
        });
    });

    describe('마지막 bb에서 upper == lower 일 때 (pctB null)', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            const bb = [...indicators.bollinger];
            // Keep width computable via middle but make pctB fail (upper == lower)
            bb[bb.length - 1] = { upper: 100, middle: 100, lower: 100 };
            expect(
                detectBollingerSqueezeBullish(bars, {
                    ...indicators,
                    bollinger: bb,
                })
            ).toBeNull();
        });
    });

    describe('indicators.ema[20] 이 undefined 일 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            expect(
                detectBollingerSqueezeBullish(bars, {
                    ...indicators,
                    ema: {},
                })
            ).toBeNull();
        });
    });

    describe('computeEmaSlope가 null을 반환할 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            // Short EMA array forces slope computation to fail
            expect(
                detectBollingerSqueezeBullish(bars, {
                    ...indicators,
                    ema: { [TREND_EMA_PERIOD]: [100, 101] },
                })
            ).toBeNull();
        });
    });

    describe('마지막 밴드 너비가 하위 10%에 들지 않을 때', () => {
        it('null을 반환한다', () => {
            const { bars, indicators } = squeezeFixture({
                pctB: 0.6,
                emaSlope: 'up',
            });
            const bb = [...indicators.bollinger];
            // Last band is wider than all others, rank = 1 > SQUEEZE_PERCENTILE (0.1)
            bb[bb.length - 1] = { upper: 150, middle: 100, lower: 50 };
            expect(
                detectBollingerSqueezeBullish(bars, {
                    ...indicators,
                    bollinger: bb,
                })
            ).toBeNull();
        });
    });
});

function barsFromCloses(closes: number[]): Bar[] {
    return closes.map((c, i) => ({
        time: 1 + i,
        open: c,
        high: c,
        low: c,
        close: c,
        volume: 100,
    }));
}

describe('detectSupportProximityBullish', () => {
    describe('close가 MA50 위 + 2% 이내 + 5봉 하락일 때', () => {
        it('Signal을 반환한다', () => {
            // Baseline of 100 bars keeps MA50 ≈ 100; last 10 bars push up then
            // pull back so bars[54]=106 > bars[59]=101 (falling) and close
            // (101) sits ~0.3% above MA50 (≈100.7).
            const closes = [
                ...Array(50).fill(100),
                102,
                103,
                104,
                105,
                106,
                105,
                104,
                103,
                102,
                101,
            ];
            const bars = barsFromCloses(closes);
            const result = detectSupportProximityBullish(
                bars,
                EMPTY_INDICATOR_RESULT
            );
            expect(result?.type).toBe('support_proximity_bullish');
            expect(result?.direction).toBe('bullish');
            expect(result?.phase).toBe('expected');
            expect(result?.detectedAt).toBe(bars.length - 1);
        });
    });

    describe('close가 MA 아래에 있을 때', () => {
        it('null을 반환한다', () => {
            const closes = [...Array(55).fill(100), 99, 98, 97, 96, 95];
            const bars = barsFromCloses(closes);
            expect(
                detectSupportProximityBullish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('close가 MA와 거리 > 2%일 때', () => {
        it('null을 반환한다', () => {
            // Close[59]=110 sits ~8% above MA50 (≈101.78) and bars[54]=115 >
            // bars[59]=110 so falling condition passes — only the distance
            // check fails.
            const closes = [
                ...Array(50).fill(100),
                102,
                103,
                104,
                105,
                115,
                114,
                113,
                112,
                111,
                110,
            ];
            const bars = barsFromCloses(closes);
            expect(
                detectSupportProximityBullish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('최근 5봉 상승 중일 때', () => {
        it('null을 반환한다 (접근이 아닌 이탈)', () => {
            const closes = [
                ...Array(55).fill(100),
                99,
                99.5,
                100,
                100.5,
                101.5,
            ];
            const bars = barsFromCloses(closes);
            expect(
                detectSupportProximityBullish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('bars 길이가 SR_APPROACH_LOOKBACK + 1 미만일 때', () => {
        it('null을 반환한다', () => {
            const bars = barsFromCloses([100, 99, 98, 97, 96]);
            expect(
                detectSupportProximityBullish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('bars 길이가 50 이상 200 미만일 때', () => {
        it('MA200은 건너뛰고 MA50만으로 판정한다', () => {
            // 60 bars — MA50 resolves, MA200 returns all-null and is skipped.
            const closes = [
                ...Array(50).fill(100),
                102,
                103,
                104,
                105,
                106,
                105,
                104,
                103,
                102,
                101,
            ];
            const bars = barsFromCloses(closes);
            const result = detectSupportProximityBullish(
                bars,
                EMPTY_INDICATOR_RESULT
            );
            expect(result?.type).toBe('support_proximity_bullish');
        });
    });

    describe('bars 길이가 모든 MA period 미만일 때', () => {
        it('null을 반환한다', () => {
            // 20 bars — not enough for MA50 nor MA200. Recent 5 bars fall.
            const closes = [...Array(15).fill(100), 104, 103, 102, 101, 100];
            const bars = barsFromCloses(closes);
            expect(
                detectSupportProximityBullish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('indicators.ma[period]가 이미 계산되어 있을 때', () => {
        it('재계산 없이 캐시된 MA를 사용해 Signal을 반환한다', () => {
            const closes = [
                ...Array(50).fill(100),
                102,
                103,
                104,
                105,
                106,
                105,
                104,
                103,
                102,
                101,
            ];
            const bars = barsFromCloses(closes);
            // Pre-populate indicators.ma[50] — exercises the `??` left branch.
            const ma50 = closes.map((_, i) => {
                if (i < 49) return null;
                const window = closes.slice(i - 49, i + 1);
                return window.reduce((a, b) => a + b, 0) / 50;
            });
            const indicators: IndicatorResult = {
                ...EMPTY_INDICATOR_RESULT,
                ma: { 50: ma50 },
            };
            const result = detectSupportProximityBullish(bars, indicators);
            expect(result?.type).toBe('support_proximity_bullish');
        });
    });
});

describe('detectResistanceProximityBearish', () => {
    describe('close가 MA 아래 + 2% 이내 + 5봉 상승일 때', () => {
        it('Signal을 반환한다', () => {
            // Last 10 bars dip then rise so bars[54]=94 < bars[59]=99 (rising)
            // and close (99) sits ~0.3% below MA50 (≈99.3).
            const closes = [
                ...Array(50).fill(100),
                98,
                97,
                96,
                95,
                94,
                95,
                96,
                97,
                98,
                99,
            ];
            const bars = barsFromCloses(closes);
            const result = detectResistanceProximityBearish(
                bars,
                EMPTY_INDICATOR_RESULT
            );
            expect(result?.type).toBe('resistance_proximity_bearish');
            expect(result?.direction).toBe('bearish');
            expect(result?.phase).toBe('expected');
            expect(result?.detectedAt).toBe(bars.length - 1);
        });
    });

    describe('close가 MA 위에 있을 때', () => {
        it('null을 반환한다', () => {
            const closes = [...Array(55).fill(100), 105, 106, 107, 108, 109];
            const bars = barsFromCloses(closes);
            expect(
                detectResistanceProximityBearish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('close가 MA와 거리 > 2%일 때', () => {
        it('null을 반환한다', () => {
            // Close[59]=90 sits ~8% below MA50 (≈98.22) with bars[54]=85 <
            // bars[59]=90 (rising) — only distance check fails.
            const closes = [
                ...Array(50).fill(100),
                98,
                97,
                96,
                95,
                85,
                86,
                87,
                88,
                89,
                90,
            ];
            const bars = barsFromCloses(closes);
            expect(
                detectResistanceProximityBearish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('최근 5봉 하락 중일 때', () => {
        it('null을 반환한다 (접근이 아닌 이탈)', () => {
            const closes = [
                ...Array(55).fill(100),
                101.5,
                100.5,
                100,
                99.5,
                99,
            ];
            const bars = barsFromCloses(closes);
            expect(
                detectResistanceProximityBearish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('bars 길이가 SR_APPROACH_LOOKBACK + 1 미만일 때', () => {
        it('null을 반환한다', () => {
            const bars = barsFromCloses([100, 101, 102, 103, 104]);
            expect(
                detectResistanceProximityBearish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('bars 길이가 모든 MA period 미만일 때', () => {
        it('null을 반환한다', () => {
            const closes = [...Array(15).fill(100), 96, 97, 98, 99, 100];
            const bars = barsFromCloses(closes);
            expect(
                detectResistanceProximityBearish(bars, EMPTY_INDICATOR_RESULT)
            ).toBeNull();
        });
    });

    describe('indicators.ma[period]가 이미 계산되어 있을 때', () => {
        it('재계산 없이 캐시된 MA를 사용해 Signal을 반환한다', () => {
            const closes = [
                ...Array(50).fill(100),
                98,
                97,
                96,
                95,
                94,
                95,
                96,
                97,
                98,
                99,
            ];
            const bars = barsFromCloses(closes);
            // Pre-populate indicators.ma[50] — exercises the `??` left branch.
            const ma50 = closes.map((_, i) => {
                if (i < 49) return null;
                const window = closes.slice(i - 49, i + 1);
                return window.reduce((a, b) => a + b, 0) / 50;
            });
            const indicators: IndicatorResult = {
                ...EMPTY_INDICATOR_RESULT,
                ma: { 50: ma50 },
            };
            const result = detectResistanceProximityBearish(bars, indicators);
            expect(result?.type).toBe('resistance_proximity_bearish');
        });
    });
});

describe('support / resistance proximity distance rule by timeframe', () => {
    const MA = 100;
    const BARS = 60;
    /** The last close sits `distance` from MA50 = 100, approached from further out. */
    const detect = (
        side: 'support' | 'resistance',
        distance: number,
        atr: number | null,
        timeframe?: Timeframe
    ): boolean => {
        const sign = side === 'support' ? 1 : -1;
        const closes = Array.from({ length: BARS }, (_, i) =>
            i === BARS - 1 ? MA + sign * distance : MA + sign * (distance + 5)
        );
        const indicators: IndicatorResult = {
            ...EMPTY_INDICATOR_RESULT,
            ma: { 50: Array<number>(BARS).fill(MA) },
            atr: Array<number | null>(BARS).fill(atr),
        };
        const detector =
            side === 'support'
                ? detectSupportProximityBullish
                : detectResistanceProximityBearish;
        return detector(barsFromCloses(closes), indicators, timeframe) !== null;
    };
    const SIDES = ['support', 'resistance'] as const;
    const PCT_EDGE = MA * SR_PROXIMITY_PCT;
    const INTRADAY = TIMEFRAMES.filter(isIntraday);

    it('keeps the measured 2% constant', () => {
        expect(SR_PROXIMITY_PCT).toBe(0.02);
    });

    describe.each(SIDES)('%s', side => {
        // The daily rule must not see ATR at all: the same distances give the same answer
        // whether the ATR is tiny, huge or missing.
        it.each(
            (['1Day', '1Week', undefined] as const).flatMap(tf =>
                [0.01, 100, null].map(atr => [tf, atr] as const)
            )
        )('%s with ATR %s: 2%% of the average, inclusive', (tf, atr) => {
            expect(detect(side, PCT_EDGE, atr, tf)).toBe(true);
            expect(detect(side, PCT_EDGE + 0.01, atr, tf)).toBe(false);
        });

        it.each(INTRADAY)('%s: half an ATR, inclusive', tf => {
            const atr = 0.5;
            const edge = SR_PROXIMITY_INTRADAY_ATR * atr;
            expect(detect(side, edge, atr, tf)).toBe(true);
            expect(detect(side, edge + 0.01, atr, tf)).toBe(false);
        });

        it('an intraday bar without an ATR yields no signal', () => {
            expect(detect(side, 0.1, null, '5Min')).toBe(false);
        });
    });

    describe('the timeframe reaches the detector', () => {
        // Falling into MA50 at a distance of about 1.2% of price while bars span about 1%:
        // inside 2%, outside half an ATR.
        const flatBars = CONFLUENCE_MIN_BARS + 10;
        const bars: Bar[] = Array.from({ length: flatBars + 10 }, (_, i) => {
            const close = i < flatBars ? 100 : 103 - (i - flatBars) * 0.15;
            return {
                time: 1700000000 + i * 300,
                open: close,
                high: close + 0.5,
                low: close - 0.5,
                close,
                volume: 1000,
            };
        });
        const typesOn = (timeframe?: Timeframe): string[] =>
            detectSignals(bars, calculateIndicators(bars), { timeframe }).map(
                s => s.type
            );

        it('detectSignals: on for 1Day and without a timeframe, off for 5Min, the rest equal', () => {
            const daily = typesOn('1Day');
            expect(daily).toContain('support_proximity_bullish');
            expect(typesOn()).toEqual(daily);
            expect(
                detectSignals(bars, calculateIndicators(bars)).map(s => s.type)
            ).toEqual(daily);
            expect(typesOn('5Min')).toEqual(
                daily.filter(t => t !== 'support_proximity_bullish')
            );
        });

        it('computeStockSignalResult: the dashboard follows the same rule', () => {
            const stock = {
                symbol: 'TEST',
                koreanName: '테스트',
                sectorSymbol: 'XLK',
            };
            const dashboardTypes = (timeframe?: Timeframe): string[] =>
                (
                    computeStockSignalResult(stock, bars, null, timeframe)
                        ?.signals ?? []
                ).map(s => s.type);
            expect(dashboardTypes('1Day')).toContain(
                'support_proximity_bullish'
            );
            expect(dashboardTypes()).toEqual(dashboardTypes('1Day'));
            for (const tf of ['15Min', '1Hour'] as const) {
                expect(dashboardTypes(tf)).toEqual(typesOn(tf));
                expect(dashboardTypes(tf)).not.toContain(
                    'support_proximity_bullish'
                );
            }
        });

        it('evaluateConfluence: a known intraday label uses the ATR rule, another label the 2% rule', () => {
            const bullishOn = (timeframe: string): string[] | undefined =>
                evaluateConfluence(bars, { timeframe })?.bullish;
            expect(bullishOn('1Day')).toContain('support_proximity_bullish');
            expect(bullishOn('5Min')).toBeDefined();
            expect(bullishOn('5Min')).not.toContain(
                'support_proximity_bullish'
            );
        });

        it.each(['1Month', '5min', '5m', ''])(
            'evaluateConfluence: the unknown label "%s" falls back to the daily rule and is stored',
            label => {
                const unknown = evaluateConfluence(bars, { timeframe: label });
                const daily = evaluateConfluence(bars, { timeframe: '1Day' });
                expect(unknown?.bullish).toContain('support_proximity_bullish');
                expect(unknown).toEqual({ ...daily, timeframe: label });
            }
        );

        it('readSignalFreshness: the previous bar is read with the same rule', () => {
            const current = detectSignals(bars, calculateIndicators(bars), {
                timeframe: '1Day',
            });
            const proximity = 'support_proximity_bullish';
            // Near on both bars under the daily rule: lit, not newly lit.
            const daily = readSignalFreshness(bars, current, '1Day');
            expect(daily.bullish).toContain(proximity);
            expect(daily.freshBullish).not.toContain(proximity);
            // Reading the previous bar with the intraday rule would call it new.
            expect(
                readSignalFreshness(bars, current, '5Min').freshBullish
            ).toContain(proximity);
        });
    });
});

describe('proximity signals on random walks', () => {
    const SEED = 20261231;
    const WALKS = 4_000;
    // The last bar of an intraday chart with 0.2% per-bar volatility and room for MA200.
    const BARS = 200;
    const SIGMA = 0.002;
    // A rate near 50% has a standard error of 0.8 points at this n, one near 9% of 0.45.
    const TOLERANCE = 0.025;

    it('fire on the documented share of last bars: 48.8% under 2%, 8.7% under half an ATR', () => {
        const random = mulberry32(SEED);
        const fired = Array.from({ length: WALKS }, () => {
            const bars = randomWalkBars(random, BARS, SIGMA);
            const indicators: IndicatorResult = {
                ...EMPTY_INDICATOR_RESULT,
                atr: calculateATR(bars),
            };
            const near = (timeframe: Timeframe): boolean =>
                detectSupportProximityBullish(bars, indicators, timeframe) !==
                    null ||
                detectResistanceProximityBearish(
                    bars,
                    indicators,
                    timeframe
                ) !== null;
            return { pct: near('1Day'), atr: near('5Min') };
        });
        const rate = (rule: 'pct' | 'atr'): number =>
            fired.filter(f => f[rule]).length / WALKS;
        expect(Math.abs(rate('pct') - 0.488)).toBeLessThan(TOLERANCE);
        expect(Math.abs(rate('atr') - 0.087)).toBeLessThan(TOLERANCE);
    });
});

describe('confirmed-only readers do not depend on the proximity rule', () => {
    // detectNewConfirmedSignals and confirmedSignalTimeline take no timeframe. That is right
    // only while the timeframe moves nothing but expected-phase signals: a confirmed detector
    // that starts reading it fails here.
    const random = mulberry32(7);
    const series = Array.from({ length: 40 }, () =>
        randomWalkBars(random, 120, 0.002)
    );
    const detect = (bars: Bar[], timeframe?: Timeframe) =>
        detectSignals(bars, calculateIndicators(bars), { timeframe });
    const confirmed = (bars: Bar[], timeframe?: Timeframe) =>
        detect(bars, timeframe).filter(s => s.phase === 'confirmed');

    it('the series reach both rules, so the comparison below is not vacuous', () => {
        const differing = series.filter(
            bars => detect(bars).length !== detect(bars, '5Min').length
        );
        expect(differing.length).toBeGreaterThan(5);
        expect(
            differing.filter(bars => confirmed(bars).length > 0).length
        ).toBeGreaterThan(5);
    });

    it.each(TIMEFRAMES)('confirmed signals are the same on %s', timeframe => {
        for (const bars of series) {
            expect(confirmed(bars, timeframe)).toEqual(confirmed(bars));
        }
    });

    it('detectNewConfirmedSignals equals the same rule read with an intraday timeframe', () => {
        const expected = series.map(bars => {
            const before = new Set(
                confirmed(bars.slice(0, -1), '5Min').map(s => s.type)
            );
            return confirmed(bars, '5Min').filter(s => !before.has(s.type));
        });
        expect(series.map(detectNewConfirmedSignals)).toEqual(expected);
        expect(expected.flat().length).toBeGreaterThan(0);
    });

    it('confirmedSignalTimeline equals the same rule read with an intraday timeframe', () => {
        const last = series.map(
            bars => confirmedSignalTimeline(bars, { days: 1 })[0].signals
        );
        const expected = series.map(bars => confirmed(bars, '5Min'));
        expect(last).toEqual(expected);
        expect(expected.flat().length).toBeGreaterThan(0);
    });
});
