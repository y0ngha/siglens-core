import { describe, expect, it } from 'vitest';
import { filterAnalysisResult } from '@/domain/analysis/filterAnalysisResult';
import { PATTERN_BASE_RATES } from '@/domain/analysis/measuredBaseRates';
import { TIER_CONFIG } from '@/domain/tier';
import type {
    AnalysisResponse,
    FilteredAnalysisResponse,
    HigherTimeframeReading,
    MarketBackdropReading,
    TierConfig,
} from '@/domain/types';

const restrictedConfig: TierConfig = {
    ...TIER_CONFIG,
    featureFlags: { enableTierRestrictions: true },
};

const customRestrictedConfig: TierConfig = {
    ...restrictedConfig,
    infoDepth: {
        ...restrictedConfig.infoDepth,
        member: [
            'direction',
            'summary',
            'skill_detection',
            'partial_detail',
            'full_detail',
            'entry',
            'stoploss',
            'target',
        ],
    },
};

// `full_detail` is granted (and partial_detail/entry/stoploss/target/
// confidence) but `skill_detection` is deliberately omitted, so this
// config isolates the deny branch of the skill_detection gate itself.
const denySkillDetectionConfig: TierConfig = {
    ...restrictedConfig,
    infoDepth: {
        ...restrictedConfig.infoDepth,
        member: [
            'direction',
            'summary',
            'partial_detail',
            'full_detail',
            'entry',
            'stoploss',
            'target',
            'confidence',
        ],
    },
};

const makeAnalysisResponse = (
    overrides: Partial<AnalysisResponse> = {}
): AnalysisResponse => ({
    summary: '요약',
    trend: 'bullish',
    indicatorResults: [
        {
            indicatorName: 'RSI',
            signals: [
                {
                    type: 'skill',
                    description: 'RSI 신호',
                    trend: 'bullish',
                    strength: 'strong',
                },
            ],
        },
    ],
    riskLevel: 'medium',
    keyLevels: {
        support: [{ price: 100, reason: '지지' }],
        resistance: [{ price: 120, reason: '저항' }],
        poc: { price: 110, reason: 'POC' },
    },
    priceTargets: {
        bullish: {
            targets: [{ price: 130, basis: '상승 목표' }],
            condition: '돌파',
        },
        bearish: {
            targets: [{ price: 90, basis: '하락 목표' }],
            condition: '이탈',
        },
    },
    patternSummaries: [
        {
            id: 'pattern_0',
            patternName: 'double_bottom',
            skillName: 'Double Bottom',
            detected: true,
            trend: 'bullish',
            summary: '패턴 요약',
            confidenceWeight: 0.8,
        },
    ],
    strategyResults: [
        {
            id: 'strategy_0',
            strategyName: 'Momentum',
            trend: 'bullish',
            summary: '전략 요약',
            confidenceWeight: 0.7,
        },
    ],
    candlePatterns: [
        {
            id: 'hammer_0',
            patternName: 'hammer',
            detected: true,
            trend: 'bullish',
            summary: '캔들 요약',
        },
    ],
    trendlines: [
        {
            direction: 'ascending',
            start: { time: 1, price: 100 },
            end: { time: 2, price: 110 },
        },
    ],
    actionRecommendation: {
        positionAnalysis: '현재 위치',
        entry: '진입 전략',
        exit: '청산 전략',
        riskReward: '손익비',
        entryRecommendation: 'enter',
        entryPrices: [101, 103],
        stopLoss: 95,
        takeProfitPrices: [130, 140],
        reconciledLevels: {
            stopLoss: 94,
            takeProfitPrices: [132, 142],
            exit: '보정 청산',
            riskReward: '보정 손익비',
            reason: '보정 사유',
        },
    },
    analyzedAt: '2026-04-28T00:00:00.000Z',
    ...overrides,
});

function expectFilteredResult(
    result: ReturnType<typeof filterAnalysisResult>
): FilteredAnalysisResponse {
    expect(result.result).not.toBeNull();
    return result.result as FilteredAnalysisResponse;
}

describe('filterAnalysisResult', () => {
    it('returns the original analysis when info-depth restrictions are disabled', () => {
        const analysis = makeAnalysisResponse();
        const filtered = filterAnalysisResult(analysis, 'free', {
            ...TIER_CONFIG,
            featureFlags: {
                ...TIER_CONFIG.featureFlags,
                enableInfoDepthRestrictions: false,
            },
        });

        expect(filtered.result).toBe(analysis);
        expect(filtered.lockedInfoDepth).toEqual([]);
    });

    it('applies the independently enabled default info-depth restriction', () => {
        const filtered = filterAnalysisResult(makeAnalysisResponse(), 'free');
        const result = expectFilteredResult(filtered);

        expect(result.summary).toBe('요약');
        expect(result.indicatorResults).toBeNull();
        expect(filtered.lockedInfoDepth).toContain('partial_detail');
    });

    it('keeps direction, summary, and capped skill detections for free tier when restrictions are enabled', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse(),
            'free',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.summary).toBe('요약');
        expect(result.trend).toBe('bullish');
        expect(result.indicatorResults).toBeNull();
        expect(result.riskLevel).toBeNull();
        expect(result.keyLevels).toBeNull();
        expect(result.priceTargets).toBeNull();
        // Free now sees the detection output of its skills (every always-on one plus a capped number of
        // fired gated ones per group). confidenceWeight is a separate paid ('confidence') fragment,
        // so it is masked to 0 while the pattern/strategy itself is visible.
        expect(result.patternSummaries).toEqual([
            {
                id: 'pattern_0',
                patternName: 'double_bottom',
                skillName: 'Double Bottom',
                detected: true,
                trend: 'bullish',
                summary: '패턴 요약',
                confidenceWeight: 0,
            },
        ]);
        expect(result.strategyResults).toEqual([
            {
                id: 'strategy_0',
                strategyName: 'Momentum',
                trend: 'bullish',
                summary: '전략 요약',
                confidenceWeight: 0,
            },
        ]);
        // candlePatterns (partial_detail) and trendlines (full_detail) stay
        // member-only.
        expect(result.candlePatterns).toBeNull();
        expect(result.trendlines).toBeNull();
        expect(result.actionRecommendation).toEqual({
            positionAnalysis: null,
            entry: null,
            exit: null,
            riskReward: null,
        });
        expect(filtered.lockedInfoDepth).toEqual([
            'partial_detail',
            'full_detail',
            'entry',
            'stoploss',
            'target',
            'confidence',
        ]);
    });

    it('keeps the complete analysis for member tier', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse(),
            'member',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.indicatorResults).toHaveLength(1);
        expect(result.riskLevel).toBe('medium');
        expect(result.keyLevels).toEqual({
            support: [{ price: 100, reason: '지지' }],
            resistance: [{ price: 120, reason: '저항' }],
            poc: { price: 110, reason: 'POC' },
        });
        expect(result.candlePatterns).toHaveLength(1);
        expect(result.patternSummaries).toHaveLength(1);
        expect(result.strategyResults).toHaveLength(1);
        expect(result.trendlines).toHaveLength(1);
        expect(result.priceTargets).toEqual(
            makeAnalysisResponse().priceTargets
        );
        expect(result.actionRecommendation).toEqual(
            makeAnalysisResponse().actionRecommendation ?? null
        );
        expect(filtered.lockedInfoDepth).toEqual([]);
    });

    it('keeps all analysis fields for pro tier', () => {
        const analysis = makeAnalysisResponse();
        const filtered = filterAnalysisResult(
            analysis,
            'pro',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.summary).toBe(analysis.summary);
        expect(result.trend).toBe(analysis.trend);
        expect(result.priceTargets).toBe(analysis.priceTargets);
        expect(result.patternSummaries).toEqual(analysis.patternSummaries);
        expect(result.strategyResults).toEqual(analysis.strategyResults);
        expect(result.trendlines).toBe(analysis.trendlines);
        expect(result.actionRecommendation).toEqual(
            analysis.actionRecommendation
        );
        expect(filtered.lockedInfoDepth).toEqual([]);
    });

    it('removes confidence weights when full details are allowed without confidence', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse(),
            'member',
            customRestrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.patternSummaries).toEqual([
            {
                id: 'pattern_0',
                patternName: 'double_bottom',
                skillName: 'Double Bottom',
                detected: true,
                trend: 'bullish',
                summary: '패턴 요약',
                confidenceWeight: 0,
            },
        ]);
        expect(result.strategyResults).toEqual([
            {
                id: 'strategy_0',
                strategyName: 'Momentum',
                trend: 'bullish',
                summary: '전략 요약',
                confidenceWeight: 0,
            },
        ]);
        expect(result.actionRecommendation).toEqual({
            positionAnalysis: '현재 위치',
            entry: '진입 전략',
            exit: '청산 전략',
            riskReward: '손익비',
            entryRecommendation: 'enter',
            entryPrices: [101, 103],
            stopLoss: 95,
            takeProfitPrices: [130, 140],
            reconciledLevels: {
                stopLoss: 94,
                takeProfitPrices: [132, 142],
                exit: '보정 청산',
                riskReward: '보정 손익비',
                reason: '보정 사유',
            },
        });
        expect(filtered.lockedInfoDepth).toEqual(['confidence']);
    });

    it('keeps a pattern card baseRate at the card depth: it survives the confidence mask and goes with the card', () => {
        const baseRate = PATTERN_BASE_RATES.double_bottom;
        const analysis = makeAnalysisResponse({
            patternSummaries: [
                {
                    ...makeAnalysisResponse().patternSummaries[0],
                    baseRate,
                },
            ],
        });
        // skill_detection granted, confidence not: the weight is masked, the caveat of the
        // target the card shows is not.
        const masked = expectFilteredResult(
            filterAnalysisResult(analysis, 'member', customRestrictedConfig)
        );
        expect(masked.patternSummaries?.[0].confidenceWeight).toBe(0);
        expect(masked.patternSummaries?.[0].baseRate).toBe(baseRate);
        // skill_detection denied: the whole card, baseRate included, is gone.
        const denied = expectFilteredResult(
            filterAnalysisResult(analysis, 'member', denySkillDetectionConfig)
        );
        expect(denied.patternSummaries).toBeNull();
    });

    it('masks patternSummaries and strategyResults to null when skill_detection is not allowed', () => {
        // Guards that the gate is `skill_detection`, not `full_detail`: this
        // config grants full_detail (plus partial_detail/entry/stoploss/
        // target/confidence) but omits skill_detection, so a future revert
        // that re-gates on `allowFullDetail` would leak these fields and
        // fail this test.
        const filtered = filterAnalysisResult(
            makeAnalysisResponse(),
            'member',
            denySkillDetectionConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.patternSummaries).toBeNull();
        expect(result.strategyResults).toBeNull();
    });

    it('filters action recommendations with missing optional fields', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse({
                actionRecommendation: {
                    positionAnalysis: '현재 위치',
                    entry: '진입 전략',
                    exit: '청산 전략',
                    riskReward: '손익비',
                },
            }),
            'pro',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.actionRecommendation).toEqual({
            positionAnalysis: '현재 위치',
            entry: '진입 전략',
            exit: '청산 전략',
            riskReward: '손익비',
        });
    });

    it('omits absent optional reconciled levels', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse({
                actionRecommendation: {
                    positionAnalysis: '현재 위치',
                    entry: '진입 전략',
                    exit: '청산 전략',
                    riskReward: '손익비',
                    stopLoss: 95,
                    takeProfitPrices: [130, 140],
                    reconciledLevels: {
                        exit: '보정 청산',
                        riskReward: '보정 손익비',
                        reason: '보정 사유',
                    },
                },
            }),
            'pro',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.actionRecommendation?.reconciledLevels).toEqual({
            exit: '보정 청산',
            riskReward: '보정 손익비',
            reason: '보정 사유',
        });
        expect(
            result.actionRecommendation?.reconciledLevels
        ).not.toHaveProperty('stopLoss');
        expect(
            result.actionRecommendation?.reconciledLevels
        ).not.toHaveProperty('takeProfitPrices');
    });

    it('carries the rejected-stop marker through the tier filter', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse({
                actionRecommendation: {
                    positionAnalysis: '현재 위치',
                    entry: '진입 전략',
                    exit: '청산 전략',
                    riskReward: '손익비',
                    stopLoss: 112,
                    reconciledLevels: {
                        exit: '보정 청산',
                        riskReward: '',
                        reason: '보정 사유',
                        stopLossRejected: true,
                    },
                },
            }),
            'pro',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.actionRecommendation?.reconciledLevels).toEqual({
            exit: '보정 청산',
            riskReward: '',
            reason: '보정 사유',
            stopLossRejected: true,
        });
    });

    it('uses null action recommendation when the source analysis has no recommendation', () => {
        const filtered = filterAnalysisResult(
            makeAnalysisResponse({ actionRecommendation: undefined }),
            'pro',
            restrictedConfig
        );
        const result = expectFilteredResult(filtered);

        expect(result.actionRecommendation).toBeNull();
    });

    it('locks direction and summary when a custom config omits them', () => {
        const filtered = filterAnalysisResult(makeAnalysisResponse(), 'free', {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                free: [],
            },
        });
        const result = expectFilteredResult(filtered);

        expect(result.summary).toBeNull();
        expect(result.trend).toBeNull();
        expect(filtered.lockedInfoDepth).toEqual([
            'direction',
            'summary',
            'skill_detection',
            'partial_detail',
            'full_detail',
            'entry',
            'stoploss',
            'target',
            'confidence',
        ]);
    });

    it('calculates locked depths from custom pro config', () => {
        const filtered = filterAnalysisResult(makeAnalysisResponse(), 'free', {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                free: [],
                pro: ['direction', 'summary'],
            },
        });

        expect(filtered.lockedInfoDepth).toEqual(['direction', 'summary']);
    });
});

describe('planCheck tier gating', () => {
    const planCheck = {
        currentPrice: 120,
        entryZoneTop: 103,
        exceedsEntryZone: true,
        belowStopLoss: false,
        riskRewardAtEntry: 2.5,
        riskRewardAtCurrent: 0.4,
    };

    function withPlanCheck(): AnalysisResponse {
        const base = makeAnalysisResponse();
        const rec = base.actionRecommendation;
        if (!rec) throw new Error('fixture must carry an actionRecommendation');
        return { ...base, actionRecommendation: { ...rec, planCheck } };
    }

    it('hands the computed ratios to a tier that already sees stop-loss and targets', () => {
        const { result } = filterAnalysisResult(
            withPlanCheck(),
            'pro',
            restrictedConfig
        );

        expect(result.actionRecommendation?.planCheck).toEqual(planCheck);
    });

    it('withholds it from a tier without both stop-loss and target depth', () => {
        // planCheck is arithmetic over stopLoss and takeProfitPrices. Leaking it would
        // hand back the exact risk:reward the paywall is withholding, in numeric form.
        const { result } = filterAnalysisResult(
            withPlanCheck(),
            'free',
            restrictedConfig
        );

        expect(result.actionRecommendation?.planCheck).toBeUndefined();
        expect(result.actionRecommendation?.stopLoss).toBeUndefined();
        expect(result.actionRecommendation?.riskReward).toBeNull();
    });

    it('omits the key entirely when the source analysis carries no planCheck', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse(),
            'pro',
            restrictedConfig
        );

        expect(result.actionRecommendation).not.toHaveProperty('planCheck');
    });

    describe('chartOverlays', () => {
        const patternOverlay = {
            id: 'pattern:double_bottom:1',
            kind: 'pattern' as const,
            skill: 'double_bottom',
            sourceRef: 'pattern_0',
            variant: 'primary' as const,
            segments: [],
            levels: [],
            labels: [],
        };
        const trendlineOverlay = {
            id: 'tl:support:1:3',
            kind: 'trendline' as const,
            skill: 'trendline',
            sourceRef: 'trendlines',
            variant: 'primary' as const,
            segments: [],
            levels: [],
            labels: [],
        };

        it('defaults to [] when the source analysis has no chartOverlays', () => {
            const filtered = filterAnalysisResult(
                makeAnalysisResponse(),
                'pro',
                restrictedConfig
            );
            expect(expectFilteredResult(filtered).chartOverlays).toEqual([]);
        });

        it('member tier (full_detail + skill_detection) keeps both kinds', () => {
            const filtered = filterAnalysisResult(
                makeAnalysisResponse({
                    chartOverlays: [patternOverlay, trendlineOverlay],
                }),
                'member',
                restrictedConfig
            );
            expect(expectFilteredResult(filtered).chartOverlays).toEqual([
                patternOverlay,
                trendlineOverlay,
            ]);
        });

        it('drops trendline overlays without full_detail, keeps pattern overlays with skill_detection', () => {
            const filtered = filterAnalysisResult(
                makeAnalysisResponse({
                    chartOverlays: [patternOverlay, trendlineOverlay],
                }),
                'free',
                restrictedConfig
            );
            expect(expectFilteredResult(filtered).chartOverlays).toEqual([
                patternOverlay,
            ]);
        });

        it('drops pattern overlays without skill_detection even when full_detail is granted', () => {
            const filtered = filterAnalysisResult(
                makeAnalysisResponse({
                    chartOverlays: [patternOverlay, trendlineOverlay],
                }),
                'member',
                denySkillDetectionConfig
            );
            expect(expectFilteredResult(filtered).chartOverlays).toEqual([
                trendlineOverlay,
            ]);
        });
    });
});

describe('planState tier gating', () => {
    const planState = {
        position: 'in_zone',
        atr: 2,
        stopDistanceAtr: 1.5,
        stopBasis: 'atr',
        distanceAtr: 0,
    } as const;
    const levels = {
        stopLoss: 95,
        exit: '',
        riskReward: '',
        reason: '',
        stopBasis: 'atr',
    } as const;

    function withState(): AnalysisResponse {
        const base = makeAnalysisResponse();
        const rec = base.actionRecommendation;
        if (!rec) throw new Error('fixture must carry an actionRecommendation');
        return {
            ...base,
            actionRecommendation: {
                ...rec,
                planState,
                reconciledLevels: levels,
            },
        };
    }

    it('rides the entry depth with entryRecommendation', () => {
        const { result } = filterAnalysisResult(
            withState(),
            'pro',
            restrictedConfig
        );
        expect(result.actionRecommendation?.planState).toEqual(planState);
        expect(result.actionRecommendation?.entryRecommendation).toBeDefined();
    });

    it('is withheld from a tier without the entry depth', () => {
        const { result } = filterAnalysisResult(
            withState(),
            'free',
            restrictedConfig
        );
        expect(result.actionRecommendation?.planState).toBeUndefined();
        expect(
            result.actionRecommendation?.entryRecommendation
        ).toBeUndefined();
    });

    it('is gated by entry alone: stoploss and target depth without entry do not show it', () => {
        const config: TierConfig = {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                member: ['direction', 'stoploss', 'target'],
            },
        };
        const { result } = filterAnalysisResult(withState(), 'member', config);
        expect(result.actionRecommendation?.planState).toBeUndefined();
        expect(result.actionRecommendation?.stopLoss).toBeDefined();
    });

    it('hides the stop-describing members without the stoploss depth, keeping the zone and price ones (entry only)', () => {
        const config: TierConfig = {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                member: ['direction', 'entry'],
            },
        };
        const { result } = filterAnalysisResult(withState(), 'member', config);
        expect(result.actionRecommendation?.planState).toEqual({
            ...planState,
            stopDistanceAtr: null,
            stopBasis: null,
        });
    });

    it('hides them from no_setup states too, and shows them in full with the stoploss depth', () => {
        const noSetup = {
            position: 'no_setup',
            reason: 'stopped',
            atr: 2,
            stopDistanceAtr: 1.5,
            stopBasis: 'level',
        } as const;
        const base = withState();
        const source: AnalysisResponse = {
            ...base,
            actionRecommendation: base.actionRecommendation && {
                ...base.actionRecommendation,
                planState: noSetup,
            },
        };
        const entryOnly: TierConfig = {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                member: ['direction', 'entry'],
            },
        };
        expect(
            filterAnalysisResult(source, 'member', entryOnly).result
                .actionRecommendation?.planState
        ).toEqual({ ...noSetup, stopDistanceAtr: null, stopBasis: null });
        expect(
            filterAnalysisResult(source, 'pro', restrictedConfig).result
                .actionRecommendation?.planState
        ).toEqual(noSetup);
    });

    it('omits the key when the source carries no plan state', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse(),
            'pro',
            restrictedConfig
        );
        expect(result.actionRecommendation).not.toHaveProperty('planState');
    });

    it('keeps the stop basis of the reconciled levels for a tier that sees them', () => {
        const { result } = filterAnalysisResult(
            withState(),
            'pro',
            restrictedConfig
        );
        expect(result.actionRecommendation?.reconciledLevels?.stopBasis).toBe(
            'atr'
        );
    });
});

describe('dataAsOf passthrough', () => {
    const dataAsOf = { barTime: 1_705_312_200, close: 103 };

    it.each(['free', 'member', 'pro'] as const)(
        '%s tier keeps the last-bar stamp (public price, not a gated field)',
        tier => {
            const { result } = filterAnalysisResult(
                makeAnalysisResponse({ dataAsOf }),
                tier,
                restrictedConfig
            );

            expect(result.dataAsOf).toEqual(dataAsOf);
        }
    );

    it('omits the key entirely when the source analysis carries none (pre-field cache entry)', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse(),
            'pro',
            restrictedConfig
        );

        expect('dataAsOf' in result).toBe(false);
    });
});

describe('trendBasis tier gating', () => {
    const trendBasis = { slopeAtr: -1.84, lookbackBars: 20, emaPeriod: 20 };

    it('hands the basis to a tier that sees the direction', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse({ trendBasis }),
            'free',
            restrictedConfig
        );

        expect(
            expectFilteredResult({ result, lockedInfoDepth: [] }).trend
        ).toBe('bullish');
        expect(result.trendBasis).toEqual(trendBasis);
    });

    it('withholds it (null, like trend) from a tier without the direction depth', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse({ trendBasis }),
            'free',
            {
                ...restrictedConfig,
                infoDepth: {
                    ...restrictedConfig.infoDepth,
                    free: ['summary'],
                },
            }
        );

        expect(result.trend).toBeNull();
        expect(result.trendBasis).toBeNull();
    });

    it('omits the key entirely when the source analysis carries none (not measurable, or a pre-field cache entry)', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse(),
            'free',
            restrictedConfig
        );

        expect('trendBasis' in result).toBe(false);
    });
});

describe('higherTimeframe and marketBackdrop tier gating', () => {
    const higherTimeframe: HigherTimeframeReading = {
        kind: 'weekly',
        trend: 'bullish',
        slopeAtr: 1.62,
        rsi14: 61.2,
        closeVsMa50Pct: 12.4,
        lastBarInProgress: true,
        bars: 260,
        alignment: 'aligned',
    };
    const marketBackdrop: MarketBackdropReading = {
        label: 'S&P 500 (SPY)',
        trend: 'bullish',
        closeVsMa200Pct: 6.2,
        endDate: '2026-11-20',
        relative: [
            { sessions: 20, symbolPct: 4.1, benchmarkPct: 1.3 },
            { sessions: 60, symbolPct: 9.8, benchmarkPct: 5 },
        ],
    };
    const withoutDirection: TierConfig = {
        ...restrictedConfig,
        infoDepth: { ...restrictedConfig.infoDepth, free: ['summary'] },
    };

    it('hands both readings to a tier that sees the direction (they are code facts, not plan detail)', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse({ higherTimeframe, marketBackdrop }),
            'free',
            restrictedConfig
        );

        expect(result.higherTimeframe).toEqual(higherTimeframe);
        expect(result.marketBackdrop).toEqual(marketBackdrop);
    });

    it('withholds both (null, like trend) from a tier without the direction depth', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse({ higherTimeframe, marketBackdrop }),
            'free',
            withoutDirection
        );

        expect(result.trend).toBeNull();
        expect(result.higherTimeframe).toBeNull();
        expect(result.marketBackdrop).toBeNull();
    });

    it('omits each key when the source analysis carries none (an old entry, the empty fallback, no benchmark)', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse({ higherTimeframe }),
            'free',
            restrictedConfig
        );

        expect('higherTimeframe' in result).toBe(true);
        expect('marketBackdrop' in result).toBe(false);
        const none = filterAnalysisResult(
            makeAnalysisResponse(),
            'free',
            restrictedConfig
        ).result;
        expect('higherTimeframe' in none).toBe(false);
    });
});

describe('computed cards tier gating', () => {
    const cards = makeAnalysisResponse({
        indicatorResults: [
            {
                indicatorName: 'RSI Signal Guide',
                signals: [
                    {
                        type: 'skill',
                        description: 'RSI Signal Guide: rsi_oversold.',
                        trend: 'bullish',
                        strength: 'strong',
                        reading: {
                            kind: 'rsi',
                            basis: 'event',
                            state: 'rsi_oversold',
                            values: { rsi: 24.5 },
                            signals: [
                                {
                                    type: 'rsi_oversold',
                                    phase: 'confirmed',
                                    barsAgo: 0,
                                },
                            ],
                        },
                    },
                ],
            },
        ],
        strategyResults: [
            {
                id: 'MA Cycle_0',
                strategyName: 'MA Cycle',
                trend: 'bearish',
                summary: 'MA cycle: stage 4',
                confidenceWeight: 0.55,
                candidateIds: [],
                cycle: {
                    kind: 'ma_cycle',
                    stage: 4,
                    previousStage: 3,
                    barsInStage: 5,
                    progression: 'forward',
                    stageChanges: 2,
                    values: { ma5: 1, ma20: 2, ma60: 3 },
                    order: ['long', 'medium', 'short'],
                    slopes: { ma5: 'falling', ma20: 'falling', ma60: 'flat' },
                },
            },
        ],
    });

    it('hands a tier with the partial detail the readings, and one with the skill detection the cycle', () => {
        const { result } = filterAnalysisResult(
            cards,
            'member',
            restrictedConfig
        );
        expect(result.indicatorResults?.[0].signals[0].reading?.kind).toBe(
            'rsi'
        );
        expect(result.strategyResults?.[0].cycle?.stage).toBe(4);
    });

    it('withholds the indicator cards from a tier without the partial detail, whatever the cycle depth', () => {
        const { result } = filterAnalysisResult(cards, 'member', {
            ...restrictedConfig,
            infoDepth: {
                ...restrictedConfig.infoDepth,
                member: ['direction', 'summary', 'skill_detection'],
            },
        });
        expect(result.indicatorResults).toBeNull();
        expect(result.strategyResults?.[0].cycle?.kind).toBe('ma_cycle');
    });

    it('withholds the cycle card with the strategy results when the skill detection is not allowed', () => {
        const { result } = filterAnalysisResult(
            cards,
            'member',
            denySkillDetectionConfig
        );
        expect(result.strategyResults).toBeNull();
        expect(result.indicatorResults?.[0].indicatorName).toBe(
            'RSI Signal Guide'
        );
    });
});

describe('filterAnalysisResult prose masking', () => {
    const freeConfig: TierConfig = {
        ...restrictedConfig,
        infoDepth: {
            ...restrictedConfig.infoDepth,
            free: ['direction', 'summary', 'skill_detection'],
        },
    };
    const analysis = makeAnalysisResponse({
        summary:
            '종가 105.00달러예요. 지지 100달러, 저항 120달러, POC 110달러예요. 손절 96.50달러, 목표 131.20달러예요.',
        dataAsOf: { barTime: 1, close: 105 },
        patternSummaries: [
            {
                id: 'p_0',
                patternName: 'double_bottom',
                skillName: 'Double Bottom',
                detected: true,
                trend: 'bullish',
                summary: '넥라인 108.40달러, 저항 120달러예요.',
                keyPrices: [{ label: '넥라인', price: 108.4 }],
                confidenceWeight: 0.7,
            },
        ],
        actionRecommendation: {
            positionAnalysis: '',
            entry: '',
            exit: '',
            riskReward: '',
            stopLoss: 96.5,
            takeProfitPrices: [131.2],
        },
    });

    it('hides the prices of the locked fields in the prose a free reader gets', () => {
        const { result } = filterAnalysisResult(analysis, 'free', freeConfig);
        expect(result.summary).toBe(
            '종가 105.00달러예요. 지지 •••달러, 저항 •••달러, POC •••달러예요. 손절 •••달러, 목표 •••달러예요.'
        );
        expect(result.patternSummaries?.[0].summary).toBe(
            '넥라인 108.40달러, 저항 •••달러예요.'
        );
    });

    it('hides only the prices of the depths the tier lacks', () => {
        const { result } = filterAnalysisResult(analysis, 'free', {
            ...freeConfig,
            infoDepth: {
                ...freeConfig.infoDepth,
                free: ['summary', 'partial_detail', 'target'],
            },
        });
        expect(result.summary).toBe(
            '종가 105.00달러예요. 지지 100달러, 저항 120달러, POC 110달러예요. 손절 •••달러, 목표 131.20달러예요.'
        );
    });

    it('leaves the prose alone for a tier that sees every price', () => {
        const { result } = filterAnalysisResult(analysis, 'pro', freeConfig);
        expect(result.summary).toBe(analysis.summary);
    });
});

describe('instrumentNotice', () => {
    it.each(['leveraged_etf', null] as const)(
        'reaches the free tier as it is (%s)',
        instrumentNotice => {
            const { result } = filterAnalysisResult(
                makeAnalysisResponse({ instrumentNotice }),
                'free',
                restrictedConfig
            );
            expect(result.instrumentNotice).toBe(instrumentNotice);
        }
    );

    it('has no key when the source has none', () => {
        const { result } = filterAnalysisResult(
            makeAnalysisResponse(),
            'free',
            restrictedConfig
        );
        expect('instrumentNotice' in result).toBe(false);
    });
});
