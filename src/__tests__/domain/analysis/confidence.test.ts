import { describe, it, expect } from 'vitest';
import {
    enrichAnalysisWithConfidence,
    isFallbackAnalysis,
    normalizeCachedAnalysisResponse,
    EMPTY_ANALYSIS_FALLBACK_SUMMARY,
} from '@/domain/analysis/confidence';
import { postProcessAnalysisWithReconcile } from '@/domain/analysis/ai-levels';
import { alignPatternGeometry } from '@/domain/overlays/resolveChartOverlays';
import type {
    AnalysisResponse,
    CandlePatternSummary,
    PatternResult,
    RawAnalysisResponse,
    RawPatternSummary,
    RawStrategyResult,
    Skill,
    SkillChartDisplay,
    StrategyResult,
    Trendline,
} from '@/domain/types';
import {
    HIGH_CONFIDENCE_WEIGHT,
    UNMATCHED_SKILL_CONFIDENCE_WEIGHT,
} from '@/domain/indicators/constants';

const makeSkillChartDisplay = (
    overrides?: Partial<SkillChartDisplay>
): SkillChartDisplay => ({
    show: false,
    type: 'marker',
    color: '#ef4444',
    label: '테스트 라벨',
    ...overrides,
});

const makeSkill = (overrides?: Partial<Skill>): Skill => ({
    name: '테스트 스킬',
    description: '테스트 설명',
    indicators: [],
    confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
    content: '## 분석 기준\n- 테스트 내용',
    ...overrides,
});

const makePatternSummary = (
    overrides?: Partial<RawPatternSummary>
): RawPatternSummary => ({
    patternName: '테스트 패턴',
    skillName: '테스트 스킬',
    detected: true,
    trend: 'bullish',
    summary: '테스트 요약',
    ...overrides,
});

const makeStrategyResult = (
    overrides?: Partial<RawStrategyResult>
): RawStrategyResult => ({
    strategyName: '테스트 전략',
    trend: 'bullish',
    summary: '테스트 요약',
    ...overrides,
});

const makeAnalysisResponse = (
    overrides?: Partial<RawAnalysisResponse>
): RawAnalysisResponse => ({
    summary: '테스트 종합 분석',
    trend: 'bullish',
    indicatorResults: [],
    riskLevel: 'low',
    keyLevels: { support: [], resistance: [] },
    priceTargets: {
        bullish: { targets: [], condition: '' },
        bearish: { targets: [], condition: '' },
    },
    patternSummaries: [],
    strategyResults: [],
    candlePatterns: [],
    trendlines: [],
    ...overrides,
});

describe('confidence', () => {
    describe('enrichAnalysisWithConfidence', () => {
        describe('patternSummaries id 부여', () => {
            it('단일 패턴에 id가 부여된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({
                            patternName: '헤드앤숄더',
                            skillName: '테스트 스킬',
                        }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '테스트 스킬',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].id).toBe('헤드앤숄더_0');
            });

            it('동일한 patternName이 여러 개일 때 고유한 id를 부여한다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({
                            patternName: '헤드앤숄더',
                            skillName: '테스트 스킬',
                        }),
                        makePatternSummary({
                            patternName: '헤드앤숄더',
                            skillName: '테스트 스킬',
                        }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '테스트 스킬',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].id).toBe('헤드앤숄더_0');
                expect(result.patternSummaries[1].id).toBe('헤드앤숄더_1');
            });
        });

        describe('patternSummaries confidenceWeight 채우기', () => {
            it('patternSummaries에 skillName과 일치하는 skill의 confidenceWeight를 채운다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    HIGH_CONFIDENCE_WEIGHT
                );
            });

            it('매칭되지 않는 skillName은 confidenceWeight 0으로 처리되어 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '존재하지않는스킬' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '다른스킬',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries).toHaveLength(1);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });
        });

        describe('patternSummaries renderConfig 채우기', () => {
            it('매칭되는 skill의 display.chart가 있을 때 renderConfig에 채운다', () => {
                const chartDisplay = makeSkillChartDisplay();
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        display: { chart: chartDisplay },
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].renderConfig).toEqual(
                    chartDisplay
                );
            });

            it('skill에 display 필드가 없을 때 renderConfig는 undefined다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        display: undefined,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].renderConfig).toBeUndefined();
            });

            it('매칭되는 skill이 없을 때 해당 패턴은 UNMATCHED 가중치로 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '없는스킬' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.patternSummaries).toHaveLength(1);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });
        });

        describe('strategyResults id 부여', () => {
            it('단일 strategyResult에 id가 부여된다', () => {
                const analysis = makeAnalysisResponse({
                    strategyResults: [
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.strategyResults[0].id).toBe('RSI 다이버전스_0');
            });

            it('동일한 strategyName이 여러 개일 때 고유한 id를 부여한다', () => {
                const analysis = makeAnalysisResponse({
                    strategyResults: [
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.strategyResults[0].id).toBe('RSI 다이버전스_0');
                expect(result.strategyResults[1].id).toBe('RSI 다이버전스_1');
            });

            it('패턴 카드와 같은 이름의 전략은 다음 번호를 받아 id(=오버레이 sourceRef)가 겹치지 않는다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ patternName: '엘리어트 파동' }),
                    ],
                    strategyResults: [
                        makeStrategyResult({ strategyName: '엘리어트 파동' }),
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.patternSummaries[0].id).toBe('엘리어트 파동_0');
                expect(result.strategyResults.map(r => r.id)).toEqual([
                    '엘리어트 파동_1',
                    'RSI 다이버전스_0',
                ]);
            });

            it('캔들 패턴 id는 카드 id와 별도로 센다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ patternName: 'hammer' }),
                    ],
                    candlePatterns: [
                        {
                            patternName: 'hammer',
                            detected: true,
                            trend: 'bullish',
                            summary: '',
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.candlePatterns[0].id).toBe('hammer_0');
            });
        });

        describe('strategyResults confidenceWeight 채우기', () => {
            it('strategyResults에 strategyName과 일치하는 skill의 confidenceWeight를 채운다', () => {
                const analysis = makeAnalysisResponse({
                    strategyResults: [
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                // Arbitrary mid-range sample weight — the test only asserts the
                // skill's weight is copied onto the result, not a specific value.
                const sampleWeight = 0.7;
                const skills = [
                    makeSkill({
                        name: 'RSI 다이버전스',
                        confidenceWeight: sampleWeight,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.strategyResults[0].confidenceWeight).toBe(
                    sampleWeight
                );
            });

            it('매칭되지 않는 strategyName은 confidenceWeight를 0으로 채운다', () => {
                const analysis = makeAnalysisResponse({
                    strategyResults: [
                        makeStrategyResult({ strategyName: '없는스킬' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '다른스킬',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.strategyResults[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });
        });

        describe('skills 빈 배열일 때', () => {
            it('skills가 빈 배열이면 patternSummaries는 UNMATCHED 가중치로 모두 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                    ],
                    strategyResults: [
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.patternSummaries).toHaveLength(1);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });

            it('skills가 빈 배열이면 strategyResults의 confidenceWeight는 0이다', () => {
                const analysis = makeAnalysisResponse({
                    strategyResults: [
                        makeStrategyResult({ strategyName: 'RSI 다이버전스' }),
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.strategyResults[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });
        });

        describe('candlePatterns id 부여', () => {
            it('candlePatterns에 id가 부여된다', () => {
                const analysis = makeAnalysisResponse({
                    candlePatterns: [
                        {
                            patternName: 'morning_star',
                            detected: true,
                            trend: 'bullish',
                            summary: '샛별형 패턴 감지',
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.candlePatterns[0].id).toBe('morning_star_0');
            });

            it('동일한 patternName이 여러 개일 때 고유한 id를 부여한다', () => {
                const analysis = makeAnalysisResponse({
                    candlePatterns: [
                        {
                            patternName: 'three_inside_up',
                            detected: true,
                            trend: 'bullish',
                            summary: '첫 번째 패턴',
                        },
                        {
                            patternName: 'three_inside_up',
                            detected: true,
                            trend: 'bullish',
                            summary: '두 번째 패턴',
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.candlePatterns[0].id).toBe('three_inside_up_0');
                expect(result.candlePatterns[1].id).toBe('three_inside_up_1');
            });

            it('candlePatterns가 빈 배열일 때 빈 배열을 유지한다', () => {
                const analysis = makeAnalysisResponse({ candlePatterns: [] });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.candlePatterns).toEqual([]);
            });
        });

        describe('영어 pattern 필드 기반 fallback 매칭', () => {
            it('AI가 영어 pattern 값으로 skillName을 반환해도 올바른 skill이 매칭된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: 'head_and_shoulders' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        pattern: 'head_and_shoulders',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    HIGH_CONFIDENCE_WEIGHT
                );
            });

            it('영어 pattern 기반 fallback 매칭으로 renderConfig가 올바르게 주입된다', () => {
                const chartDisplay = makeSkillChartDisplay({ show: true });
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: 'head_and_shoulders' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        pattern: 'head_and_shoulders',
                        display: { chart: chartDisplay },
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries[0].renderConfig).toEqual(
                    chartDisplay
                );
            });

            it('영어 pattern 값 skillName은 skill 표시명으로 정규화되고, 표시명·미매칭 값은 그대로 둔다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: 'head_and_shoulders' }),
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                        makePatternSummary({ skillName: '없는스킬' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        pattern: 'head_and_shoulders',
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries.map(p => p.skillName)).toEqual([
                    '헤드앤숄더',
                    '헤드앤숄더',
                    '없는스킬',
                ]);
            });
        });

        describe('모델이 쓴 스킬 이름 정규화 (운영 관측 문자열)', () => {
            const STRATEGY_SKILLS = [
                makeSkill({
                    name: '엘리어트 파동',
                    type: 'strategy',
                    overlayKind: 'elliott',
                    confidenceWeight: 0.7,
                }),
                makeSkill({
                    name: '피보나치 전략',
                    type: 'strategy',
                    overlayKind: 'fibonacci',
                }),
                makeSkill({
                    name: '다이버전스 전략',
                    type: 'strategy',
                    overlayKind: 'divergence',
                }),
                makeSkill({ name: 'MACD 대순환 분석', type: 'strategy' }),
            ];
            const PATTERN_SKILLS = [
                makeSkill({ name: '상승쐐기', pattern: 'ascending_wedge' }),
                makeSkill({ name: '원형바닥', pattern: 'rounding_bottom' }),
                makeSkill({ name: '이중천장', pattern: 'double_top' }),
            ];
            const strategyNames = (names: string[], skills = STRATEGY_SKILLS) =>
                enrichAnalysisWithConfidence(
                    makeAnalysisResponse({
                        strategyResults: names.map(strategyName =>
                            makeStrategyResult({ strategyName })
                        ),
                    }),
                    skills
                ).strategyResults.map(r => r.strategyName);

            it.each([
                ['fibonacci-retracement', '피보나치 전략'],
                ['피보나치 되돌림', '피보나치 전략'],
                ['fib-retracement', '피보나치 전략'],
                ['Elliott Wave', '엘리어트 파동'],
                ['엘리엇 파동 분석', '엘리어트 파동'],
                ['RSI Divergence', '다이버전스 전략'],
                ['엘리어트파동', '엘리어트 파동'],
                ['macd 대순환-분석', 'MACD 대순환 분석'],
            ])('전략 이름 %s 는 %s 로 바뀐다', (written, canonical) => {
                expect(strategyNames([written])).toEqual([canonical]);
            });

            it('정규화된 전략은 그 스킬의 confidenceWeight와 정규화된 id를 받는다', () => {
                const [r] = enrichAnalysisWithConfidence(
                    makeAnalysisResponse({
                        strategyResults: [
                            makeStrategyResult({
                                strategyName: 'Elliott Wave',
                            }),
                        ],
                    }),
                    STRATEGY_SKILLS
                ).strategyResults;
                expect(r?.id).toBe('엘리어트 파동_0');
                expect(r?.confidenceWeight).toBe(0.7);
            });

            it.each([
                ['종류 단어가 없는 이름', 'MACD 크로스'],
                ['두 종류를 함께 쓴 이름', 'Elliott Fibonacci confluence'],
                ['단어 안에 묻힌 fib', 'fibrous trend'],
                ['전략으로 보고된 패턴', '상승 채널'],
                ['전략으로 보고된 패턴 id', 'cup_and_handle'],
                [
                    '다른 전략 스킬 이름을 통째로 담은 이름',
                    'MACD 대순환 분석 (다이버전스 확인)',
                ],
            ])('%s(%s)은 그대로 둔다', (_, written) => {
                expect(strategyNames([written])).toEqual([written]);
            });

            it('한 종류를 두 전략 스킬이 선언하면 그 종류 이름으로는 정하지 않는다', () => {
                const skills = [
                    ...STRATEGY_SKILLS,
                    makeSkill({
                        name: '피보나치 확장',
                        type: 'strategy',
                        overlayKind: 'fibonacci',
                    }),
                ];
                expect(
                    strategyNames(['fibonacci-retracement'], skills)
                ).toEqual(['fibonacci-retracement']);
            });

            it('전략 스킬이 아닌 이름(패턴 스킬)으로 맞춰 바꾸지 않는다', () => {
                expect(
                    strategyNames(
                        ['descending_wedge'],
                        [
                            ...STRATEGY_SKILLS,
                            makeSkill({
                                name: '하락쐐기',
                                pattern: 'descending_wedge',
                            }),
                        ]
                    )
                ).toEqual(['descending_wedge']);
            });

            it('전략으로 보고된 패턴(이중천장)은 같은 이름의 패턴 카드와 id가 겹치지 않는다', () => {
                const result = enrichAnalysisWithConfidence(
                    makeAnalysisResponse({
                        patternSummaries: [
                            makePatternSummary({
                                patternName: '이중천장',
                                skillName: '이중천장',
                            }),
                        ],
                        strategyResults: [
                            makeStrategyResult({ strategyName: '이중천장' }),
                        ],
                    }),
                    [...STRATEGY_SKILLS, ...PATTERN_SKILLS]
                );
                expect(result.strategyResults[0]?.strategyName).toBe(
                    '이중천장'
                );
                expect(result.patternSummaries[0]?.id).toBe('이중천장_0');
                expect(result.strategyResults[0]?.id).toBe('이중천장_1');
            });

            it.each([
                ['ascending wedge', 'ascending wedge', '상승쐐기'],
                ['상승 쐐기', '상승 쐐기', '상승쐐기'],
                ['rounding bottom', 'rounding bottom', '원형바닥'],
                ['Pattern Index Reference', 'Ascending-Wedge', '상승쐐기'],
            ])(
                '패턴 skillName %s (patternName %s) 는 %s 로 바뀐다',
                (skillName, patternName, canonical) => {
                    const [p] = enrichAnalysisWithConfidence(
                        makeAnalysisResponse({
                            patternSummaries: [
                                makePatternSummary({ skillName, patternName }),
                            ],
                        }),
                        PATTERN_SKILLS
                    ).patternSummaries;
                    expect(p?.skillName).toBe(canonical);
                }
            );

            it('정규화를 넘는 추측은 하지 않는다: 괄호 설명이 붙은 patternName은 매칭되지 않는다', () => {
                const [p] = enrichAnalysisWithConfidence(
                    makeAnalysisResponse({
                        patternSummaries: [
                            makePatternSummary({
                                skillName: 'Pattern Index Reference',
                                patternName: '이중 천장 (Double Top)',
                            }),
                        ],
                    }),
                    PATTERN_SKILLS
                ).patternSummaries;
                expect(p?.skillName).toBe('Pattern Index Reference');
                expect(p?.confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
            });
        });

        // 2026-10-08 A/B (SOFI): a trendline came back as a pattern card
        // titled "Pattern Index Reference" with candidateId `tl:resistance:…`.
        describe('a pattern card that is not a chart pattern', () => {
            const index = makeSkill({
                name: 'Pattern Index Reference',
                type: 'indicator_guide',
            });
            const cup = makeSkill({
                name: '컵앤핸들',
                type: 'pattern',
                pattern: 'cup_and_handle',
            });
            const skills = [index, cup];
            const cards = (...raw: RawPatternSummary[]) =>
                enrichAnalysisWithConfidence(
                    makeAnalysisResponse({ patternSummaries: raw }),
                    skills
                ).patternSummaries;

            it('is dropped when its skill is the pattern index and it cites a trendline', () => {
                const result = cards(
                    makePatternSummary({
                        patternName: '하락 저항 추세선',
                        skillName: 'Pattern Index Reference',
                        candidateId: 'tl:resistance:1783641600:1786924800',
                    }),
                    makePatternSummary({
                        patternName: '컵앤핸들',
                        skillName: '컵앤핸들',
                    })
                );
                expect(result.map(p => p.skillName)).toEqual(['컵앤핸들']);
                // Ids are built after the drop: no gap, no stray card id.
                expect(result[0].id).toBe('컵앤핸들_0');
            });

            it('is dropped when its skill is another non-pattern skill and it cites no pattern', () => {
                expect(
                    cards(
                        makePatternSummary({
                            skillName: 'Pattern Index Reference',
                        })
                    )
                ).toEqual([]);
            });

            it('is repaired when it cites a pattern overlay whose pattern has a skill', () => {
                const [card] = cards(
                    makePatternSummary({
                        patternName: '컵앤핸들',
                        skillName: 'Pattern Index Reference',
                        candidateId: 'pattern:cup_and_handle:1778716800',
                    })
                );
                expect(card.skillName).toBe('컵앤핸들');
                expect(card.candidateId).toBe(
                    'pattern:cup_and_handle:1778716800'
                );
                expect(card.confidenceWeight).toBe(cup.confidenceWeight);
            });

            it('is repaired from its patternName when that names a pattern skill, and as unlisted it loses its geometry', () => {
                const enriched = enrichAnalysisWithConfidence(
                    makeAnalysisResponse({
                        patternSummaries: [
                            makePatternSummary({
                                patternName: 'Cup and Handle',
                                skillName: 'Pattern Index Reference',
                                geometry: {
                                    breakoutLevel: 208.33,
                                    extremeLevel: 139.11,
                                    direction: 'up',
                                },
                            }),
                        ],
                    }),
                    skills
                );
                const [card] = enriched.patternSummaries;
                expect(card.skillName).toBe('컵앤핸들');
                expect(card.candidateId).toBeUndefined();
                // No pattern overlay resolves to it: alignPatternGeometry
                // strips the model's geometry (no target for an undrawn card).
                const [aligned] = alignPatternGeometry(
                    enriched,
                    [],
                    new Map()
                ).patternSummaries;
                expect(aligned.skillName).toBe('컵앤핸들');
                expect(aligned.geometry).toBeUndefined();
            });

            it('is dropped when it cites a pattern overlay with no skill', () => {
                expect(
                    cards(
                        makePatternSummary({
                            skillName: 'Pattern Index Reference',
                            candidateId: 'pattern:rectangle:1778716800',
                        })
                    )
                ).toEqual([]);
            });

            it.each([
                'tl:support:1:2',
                'fib:short:1',
                'ew:up:1:5',
                'div:rsi_bullish:1',
            ])(
                'an unknown name citing another overlay kind (%s) is dropped',
                id => {
                    expect(
                        cards(
                            makePatternSummary({
                                patternName: 'Descending Resistance Trendline',
                                skillName: 'Descending Resistance Trendline',
                                candidateId: id,
                            })
                        )
                    ).toEqual([]);
                }
            );

            it('an unknown name with no id or a pattern id is kept (a pattern outside the catalog)', () => {
                expect(
                    cards(
                        makePatternSummary({
                            patternName: 'Diamond',
                            skillName: 'Diamond',
                        }),
                        makePatternSummary({
                            patternName: 'Diamond',
                            skillName: 'Diamond',
                            candidateId: 'pattern:diamond:1',
                        })
                    )
                ).toHaveLength(2);
            });

            it('a pattern skill card citing another kind keeps its card (the resolver rejects the id)', () => {
                const [card] = cards(
                    makePatternSummary({
                        patternName: '컵앤핸들',
                        skillName: '컵앤핸들',
                        candidateId: 'tl:support:1:2',
                    })
                );
                expect(card.skillName).toBe('컵앤핸들');
            });
        });

        describe('no confidence floor — unmatched patterns are kept', () => {
            it('confidenceWeight와 상관없이 모든 패턴이 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    patternSummaries: [
                        makePatternSummary({ skillName: '없는스킬' }),
                        makePatternSummary({ skillName: '헤드앤숄더' }),
                    ],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                const result = enrichAnalysisWithConfidence(analysis, skills);
                expect(result.patternSummaries).toHaveLength(2);
                expect(result.patternSummaries[0].confidenceWeight).toBe(
                    UNMATCHED_SKILL_CONFIDENCE_WEIGHT
                );
                expect(result.patternSummaries[1].skillName).toBe('헤드앤숄더');
                expect(result.patternSummaries[1].confidenceWeight).toBe(
                    HIGH_CONFIDENCE_WEIGHT
                );
            });
        });

        describe('actionRecommendation pass-through', () => {
            it('actionRecommendation이 있으면 enriched 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    actionRecommendation: {
                        positionAnalysis: '테스트 위치 분석',
                        entry: '테스트 진입',
                        exit: '테스트 청산',
                        riskReward: '테스트 손익비',
                    },
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.actionRecommendation).toBeDefined();
                expect(result.actionRecommendation?.positionAnalysis).toBe(
                    '테스트 위치 분석'
                );
            });

            it('actionRecommendation이 없으면 enriched 결과에도 없다', () => {
                const analysis = makeAnalysisResponse();
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.actionRecommendation).toBeUndefined();
            });
        });

        describe('summary 필드 fallback', () => {
            it('summary가 없으면 안내 메시지를 반환한다', () => {
                const analysis = makeAnalysisResponse({ summary: undefined });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.summary).toBe(
                    'AI로부터 분석 결과를 받지 못했어요. 재분석을 시도해 주세요.'
                );
            });

            it('summary가 있으면 그대로 반환한다', () => {
                const analysis = makeAnalysisResponse({
                    summary: '정상 분석 결과',
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.summary).toBe('정상 분석 결과');
            });
        });

        describe('불변성', () => {
            it('원본 analysis 객체를 변경하지 않는다', () => {
                const patternSummary = makePatternSummary({
                    skillName: '헤드앤숄더',
                });
                const analysis = makeAnalysisResponse({
                    patternSummaries: [patternSummary],
                });
                const skills = [
                    makeSkill({
                        name: '헤드앤숄더',
                        confidenceWeight: HIGH_CONFIDENCE_WEIGHT,
                    }),
                ];
                enrichAnalysisWithConfidence(analysis, skills);
                expect(
                    (patternSummary as { confidenceWeight?: number })
                        .confidenceWeight
                ).toBeUndefined();
            });

            it('patternSummaries와 strategyResults 외의 필드는 변경하지 않는다', () => {
                const actionRecommendation = {
                    positionAnalysis: '원본 위치 분석',
                    entry: '원본 진입',
                    exit: '원본 청산',
                    riskReward: '원본 손익비',
                };
                const analysis = makeAnalysisResponse({
                    summary: '원본 요약',
                    trend: 'bearish',
                    riskLevel: 'high',
                    actionRecommendation,
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.summary).toBe('원본 요약');
                expect(result.trend).toBe('bearish');
                expect(result.riskLevel).toBe('high');
                expect(result.actionRecommendation).toEqual(
                    actionRecommendation
                );
            });
        });

        describe('indicatorResults 정규화', () => {
            it('유효한 indicatorResults 항목이 enriched 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    indicatorResults: [
                        {
                            indicatorName: 'RSI',
                            signals: [
                                {
                                    type: 'skill',
                                    description: '과매수',
                                    trend: 'bearish',
                                    strength: 'strong',
                                },
                            ],
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.indicatorResults).toHaveLength(1);
                expect(result.indicatorResults[0].indicatorName).toBe('RSI');
                expect(result.indicatorResults[0].signals[0].description).toBe(
                    '과매수'
                );
            });

            it('indicatorName이 없는 항목은 탈락시킨다', () => {
                const analysis = makeAnalysisResponse({
                    indicatorResults: [
                        { signals: [] },
                        { indicatorName: 'MACD', signals: [] },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.indicatorResults).toHaveLength(1);
                expect(result.indicatorResults[0].indicatorName).toBe('MACD');
            });
        });

        describe('trendlines 정규화', () => {
            it('유효한 trendline이 enriched 결과에 포함된다', () => {
                const analysis = makeAnalysisResponse({
                    trendlines: [
                        {
                            direction: 'ascending',
                            start: { time: 1, price: 100 },
                            end: { time: 2, price: 200 },
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.trendlines).toHaveLength(1);
                expect(result.trendlines[0].direction).toBe('ascending');
            });

            it('direction이 유효하지 않은 항목은 탈락시킨다', () => {
                const analysis = makeAnalysisResponse({
                    trendlines: [
                        {
                            direction: 'sideways',
                            start: { time: 1, price: 100 },
                            end: { time: 2, price: 200 },
                        },
                        {
                            direction: 'descending',
                            start: { time: 3, price: 300 },
                            end: { time: 4, price: 250 },
                        },
                    ],
                });
                const result = enrichAnalysisWithConfidence(analysis, []);
                expect(result.trendlines).toHaveLength(1);
                expect(result.trendlines[0].direction).toBe('descending');
            });
        });
    }); // enrichAnalysisWithConfidence

    describe('model-supplied trendBasis', () => {
        it('is dropped on the raw-reply path: the basis is core-computed, never the model', () => {
            const result = enrichAnalysisWithConfidence(
                {
                    trend: 'bullish',
                    trendBasis: {
                        slopeAtr: 9,
                        lookbackBars: 20,
                        emaPeriod: 20,
                    },
                },
                []
            );

            expect('trendBasis' in result).toBe(false);
        });
    });

    describe('model-supplied higherTimeframe and marketBackdrop', () => {
        it('are dropped on the raw-reply path: both readings are code-computed, never the model', () => {
            const result = enrichAnalysisWithConfidence(
                {
                    trend: 'bullish',
                    higherTimeframe: {
                        kind: 'weekly',
                        trend: 'bearish',
                        slopeAtr: -3,
                        rsi14: 20,
                        closeVsMa50Pct: -9,
                        lastBarInProgress: false,
                        bars: 100,
                        alignment: 'opposed',
                    },
                    marketBackdrop: {
                        label: 'invented',
                        trend: 'bearish',
                        closeVsMa200Pct: -9,
                        endDate: null,
                        relative: [],
                    },
                },
                []
            );

            expect('higherTimeframe' in result).toBe(false);
            expect('marketBackdrop' in result).toBe(false);
        });
    });

    describe('normalizeCachedAnalysisResponse', () => {
        it('캐시된 id, confidenceWeight, renderConfig를 보존하면서 누락 필드를 정규화한다', () => {
            const renderConfig = makeSkillChartDisplay({ color: '#22c55e' });
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        id: 'cached-pattern-id',
                        patternName: '캐시 패턴',
                        skillName: '테스트 스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '캐시 요약',
                        confidenceWeight: 0.91,
                        renderConfig,
                    },
                ],
                strategyResults: [
                    {
                        id: 'cached-strategy-id',
                        strategyName: '캐시 전략',
                        trend: 'invalid',
                        summary: '전략 요약',
                        confidenceWeight: 0.81,
                    },
                ],
                candlePatterns: [
                    {
                        id: 'cached-candle-id',
                        patternName: 'hammer',
                        detected: true,
                        trend: 'bullish',
                        summary: '캔들 요약',
                    },
                ],
                analyzedAt: '2026-05-06T00:00:00.000Z',
            });

            expect(result.summary).toBe(
                'AI로부터 분석 결과를 받지 못했어요. 재분석을 시도해 주세요.'
            );
            expect(result.patternSummaries[0]).toMatchObject({
                id: 'cached-pattern-id',
                confidenceWeight: 0.91,
                renderConfig,
            });
            expect(result.strategyResults[0]).toMatchObject({
                id: 'cached-strategy-id',
                trend: 'neutral',
                confidenceWeight: 0.81,
            });
            expect(result.candlePatterns[0].id).toBe('cached-candle-id');
            expect(result.analyzedAt).toBe('2026-05-06T00:00:00.000Z');
        });

        it('dataAsOf를 보존한다 — 캐시 hit이 마지막 봉 정보를 잃으면 안 된다', () => {
            const result = normalizeCachedAnalysisResponse({
                dataAsOf: { barTime: 1705312200, close: 103.5 },
            });

            expect(result.dataAsOf).toEqual({
                barTime: 1705312200,
                close: 103.5,
            });
        });

        it.each([
            ['없는 경우', undefined],
            ['한쪽 값이 빠진 경우', { barTime: 1705312200 }],
            ['숫자가 아닌 경우', { barTime: '1705312200', close: 103 }],
            ['유한하지 않은 경우', { barTime: 1705312200, close: Infinity }],
            ['객체가 아닌 경우', 'x'],
        ])('dataAsOf가 %s 키 자체를 만들지 않는다', (_label, dataAsOf) => {
            const result = normalizeCachedAnalysisResponse({ dataAsOf });

            expect('dataAsOf' in result).toBe(false);
        });

        it('trendBasis를 보존한다 — 캐시 hit이 trend의 근거를 잃으면 안 된다', () => {
            const trendBasis = {
                slopeAtr: -1.84,
                lookbackBars: 20,
                emaPeriod: 20,
            };
            const result = normalizeCachedAnalysisResponse({
                trend: 'bearish',
                trendBasis,
            });

            expect(result.trendBasis).toEqual(trendBasis);
        });

        it('higherTimeframe과 marketBackdrop을 보존한다 — 캐시 hit이 화면에 쓰는 읽기를 잃으면 안 된다', () => {
            const higherTimeframe = {
                kind: 'weekly',
                trend: 'bullish',
                slopeAtr: 1.62,
                rsi14: 61.2,
                closeVsMa50Pct: 12.4,
                lastBarInProgress: true,
                bars: 260,
                alignment: 'aligned',
            };
            const marketBackdrop = {
                label: 'S&P 500 (SPY)',
                trend: 'bullish',
                closeVsMa200Pct: 6.2,
                endDate: '2026-11-20',
                relative: [
                    { sessions: 20, symbolPct: 4.1, benchmarkPct: 1.3 },
                    { sessions: 60, symbolPct: 9.8, benchmarkPct: 5 },
                ],
            };
            const result = normalizeCachedAnalysisResponse({
                higherTimeframe,
                marketBackdrop,
            });

            expect(result.higherTimeframe).toEqual(higherTimeframe);
            expect(result.marketBackdrop).toEqual(marketBackdrop);
        });

        it('instrumentNotice를 null까지 보존하고 모르는 값은 버린다', () => {
            const read = (instrumentNotice: unknown) =>
                normalizeCachedAnalysisResponse({ instrumentNotice });
            expect(read('inverse_etf').instrumentNotice).toBe('inverse_etf');
            expect(read(null).instrumentNotice).toBeNull();
            expect('instrumentNotice' in read('fund')).toBe(false);
        });

        it('깨진 higherTimeframe·marketBackdrop은 키 자체를 만들지 않는다 (보정 없이 버린다)', () => {
            const result = normalizeCachedAnalysisResponse({
                higherTimeframe: { kind: 'weekly', trend: 'bullish' },
                marketBackdrop: { label: '', relative: [] },
            });

            expect('higherTimeframe' in result).toBe(false);
            expect('marketBackdrop' in result).toBe(false);
        });

        it('캐시 항목에 두 읽기가 없으면(필드 도입 전) 키도 없다', () => {
            const result = normalizeCachedAnalysisResponse({
                trend: 'bullish',
            });

            expect('higherTimeframe' in result).toBe(false);
            expect('marketBackdrop' in result).toBe(false);
        });

        it.each([
            ['없는 경우', undefined],
            ['객체가 아닌 경우', 'x'],
            ['기울기가 빠진 경우', { lookbackBars: 20, emaPeriod: 20 }],
            [
                '기울기가 유한하지 않은 경우',
                { slopeAtr: Infinity, lookbackBars: 20, emaPeriod: 20 },
            ],
            [
                '기울기가 문자열인 경우',
                { slopeAtr: '1.2', lookbackBars: 20, emaPeriod: 20 },
            ],
            ['기간이 빠진 경우', { slopeAtr: 1.2, lookbackBars: 20 }],
            ['룩백이 빠진 경우', { slopeAtr: 1.2, emaPeriod: 20 }],
            [
                '룩백이 정수가 아닌 경우',
                { slopeAtr: 1.2, lookbackBars: 20.5, emaPeriod: 20 },
            ],
            [
                'EMA 기간이 정수가 아닌 경우',
                { slopeAtr: 1.2, lookbackBars: 20, emaPeriod: 19.5 },
            ],
            [
                '룩백이 0 이하인 경우',
                { slopeAtr: 1.2, lookbackBars: 0, emaPeriod: 20 },
            ],
            [
                'EMA 기간이 0 이하인 경우',
                { slopeAtr: 1.2, lookbackBars: 20, emaPeriod: -20 },
            ],
        ])(
            'trendBasis가 %s 키 자체를 만들지 않는다 (보정 없이 버린다)',
            (_label, trendBasis) => {
                const result = normalizeCachedAnalysisResponse({ trendBasis });

                expect('trendBasis' in result).toBe(false);
            }
        );

        it('문자열로 저장된 캐시 JSON도 파싱한 뒤 정규화한다', () => {
            const result = normalizeCachedAnalysisResponse(
                JSON.stringify({
                    summary: '문자열 캐시',
                    trend: 'bullish',
                    patternSummaries: [
                        {
                            id: 'string-pattern-id',
                            patternName: '문자열 패턴',
                            skillName: '테스트 스킬',
                            detected: true,
                            trend: 'bullish',
                            summary: '패턴 요약',
                            confidenceWeight: 0.77,
                        },
                    ],
                    analyzedAt: '2026-05-06T00:00:00.000Z',
                })
            );

            expect(result.summary).toBe('문자열 캐시');
            expect(result.trend).toBe('bullish');
            expect(result.patternSummaries[0]).toMatchObject({
                id: 'string-pattern-id',
                confidenceWeight: 0.77,
            });
            expect(result.analyzedAt).toBe('2026-05-06T00:00:00.000Z');
        });

        it('renderConfig.type이 유효하지 않으면 renderConfig를 undefined로 떨어뜨린다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        id: 'no-type-pattern',
                        patternName: '타입없는패턴',
                        skillName: '테스트 스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '요약',
                        confidenceWeight: 0.5,
                        renderConfig: { show: true, color: '#abc' },
                    },
                ],
            });

            expect(result.patternSummaries[0].renderConfig).toBeUndefined();
        });

        it('renderConfig가 객체가 아니면 undefined로 떨어뜨린다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        id: 'string-render',
                        patternName: '문자열렌더',
                        skillName: '테스트 스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '요약',
                        confidenceWeight: 0.5,
                        renderConfig: 'not-an-object',
                    },
                ],
            });

            expect(result.patternSummaries[0].renderConfig).toBeUndefined();
        });

        it('renderConfig에 type만 있으면 show/color/label에 기본값을 채운다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        id: 'type-only-pattern',
                        patternName: '타입만',
                        skillName: '테스트 스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '요약',
                        confidenceWeight: 0.5,
                        renderConfig: { type: 'line' },
                    },
                ],
            });

            expect(result.patternSummaries[0].renderConfig).toEqual({
                type: 'line',
                show: false,
                color: '',
                label: '',
            });
        });

        it('renderConfig 필드 타입이 잘못되면 해당 필드만 기본값으로 떨어뜨린다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        id: 'wrong-types-pattern',
                        patternName: '잘못된타입',
                        skillName: '테스트 스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '요약',
                        confidenceWeight: 0.5,
                        renderConfig: {
                            type: 'marker',
                            show: 'truthy',
                            color: 123,
                            label: null,
                        },
                    },
                ],
            });

            expect(result.patternSummaries[0].renderConfig).toEqual({
                type: 'marker',
                show: false,
                color: '',
                label: '',
            });
        });

        it('캐시 항목의 child 필드가 누락되면 보수적인 기본값으로 채운다', () => {
            const result = normalizeCachedAnalysisResponse({
                actionRecommendation: {
                    positionAnalysis: '현재가 분석',
                    entry: '진입',
                    exit: '청산',
                    riskReward: '1:2',
                    entryRecommendation: 'invalid',
                    entryPrices: [100, 'bad', 101],
                    reconciledLevels: {
                        stopLoss: 95,
                        takeProfitPrices: [110, null, 120],
                        exit: '보정 청산',
                    },
                },
            });

            expect(result.trend).toBe('neutral');
            expect(result.riskLevel).toBe('medium');
            expect(result.actionRecommendation).toMatchObject({
                positionAnalysis: '현재가 분석',
                entryRecommendation: undefined,
                entryPrices: [100, 101],
                reconciledLevels: {
                    stopLoss: 95,
                    takeProfitPrices: [110, 120],
                    exit: '보정 청산',
                    riskReward: '',
                    reason: '',
                },
            });
        });

        it('rawInput이 객체가 아니면(배열) 빈 객체로 취급해 fallback 결과를 만든다', () => {
            const result = normalizeCachedAnalysisResponse([1, 2, 3]);
            expect(result.summary).toBe(EMPTY_ANALYSIS_FALLBACK_SUMMARY);
            expect(result.patternSummaries).toEqual([]);
            expect(result.strategyResults).toEqual([]);
            expect(result.candlePatterns).toEqual([]);
        });

        it('객체가 아닌 캐시 항목(원시값/배열/null)은 정규화에서 탈락한다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: ['x', 1, null, ['a']],
                strategyResults: ['y', 2, null],
                candlePatterns: ['z', 3, null],
            });
            expect(result.patternSummaries).toEqual([]);
            expect(result.strategyResults).toEqual([]);
            expect(result.candlePatterns).toEqual([]);
        });

        it('confidenceWeight가 없는 캐시 패턴/전략은 UNMATCHED 기본값으로 채운다', () => {
            const result = normalizeCachedAnalysisResponse({
                patternSummaries: [
                    {
                        patternName: '패턴',
                        skillName: '스킬',
                        detected: true,
                        trend: 'bullish',
                        summary: '요약',
                    },
                ],
                strategyResults: [
                    {
                        strategyName: '전략',
                        trend: 'bullish',
                        summary: '요약',
                    },
                ],
            });
            expect(result.patternSummaries[0].confidenceWeight).toBe(
                UNMATCHED_SKILL_CONFIDENCE_WEIGHT
            );
            expect(result.strategyResults[0].confidenceWeight).toBe(
                UNMATCHED_SKILL_CONFIDENCE_WEIGHT
            );
        });

        describe('chartOverlays 정규화', () => {
            const validOverlay = {
                id: 'pattern:double_bottom:1',
                kind: 'pattern',
                skill: 'double_bottom',
                sourceRef: 'pattern_0',
                variant: 'primary',
                segments: [
                    {
                        from: { time: 1, price: 10 },
                        to: { time: 5, price: 12 },
                        role: 'pattern',
                        style: 'solid',
                        pane: 'price',
                    },
                ],
                levels: [],
                labels: [],
            };

            it('유효한 chartOverlays 항목을 그대로 보존한다', () => {
                const result = normalizeCachedAnalysisResponse({
                    chartOverlays: [validOverlay],
                });
                expect(result.chartOverlays).toEqual([validOverlay]);
            });

            it('malformed 항목(kind 오류)은 탈락시킨다', () => {
                const result = normalizeCachedAnalysisResponse({
                    chartOverlays: [{ ...validOverlay, kind: 'bogus' }],
                });
                expect(result.chartOverlays).toEqual([]);
            });

            it('chartOverlays가 없는 옛 캐시는 빈 배열로 정규화한다', () => {
                const result = normalizeCachedAnalysisResponse({});
                expect(result.chartOverlays).toEqual([]);
            });
        });
    });

    describe('enrichAnalysisWithConfidence — low-confidence patterns are kept', () => {
        it('keeps a pattern whose matched skill confidence is below 0.5', () => {
            const skills = [
                makeSkill({
                    name: 'Low Pattern',
                    description: '',
                    type: 'pattern' as const,
                    pattern: 'low_pattern',
                    indicators: [],
                    confidenceWeight: 0.2,
                    content: '',
                }),
            ];
            const raw = makeAnalysisResponse({
                patternSummaries: [
                    makePatternSummary({
                        patternName: 'Low Pattern',
                        skillName: 'Low Pattern',
                        trend: 'bullish',
                        summary: 's',
                    }),
                ],
            });
            const result = enrichAnalysisWithConfidence(raw, skills);
            expect(result.patternSummaries).toHaveLength(1);
            expect(result.patternSummaries[0].confidenceWeight).toBe(0.2);
        });
    });

    describe('isFallbackAnalysis', () => {
        const base = (): AnalysisResponse => ({
            summary: EMPTY_ANALYSIS_FALLBACK_SUMMARY,
            trend: 'neutral',
            indicatorResults: [],
            riskLevel: 'medium',
            keyLevels: { support: [], resistance: [] },
            priceTargets: {
                bullish: { targets: [], condition: '' },
                bearish: { targets: [], condition: '' },
            },
            patternSummaries: [],
            strategyResults: [],
            candlePatterns: [],
            trendlines: [],
        });

        it('summary와 모든 배열이 비어 있으면 true를 반환한다', () => {
            expect(isFallbackAnalysis(base())).toBe(true);
        });

        it('summary가 fallback 문자열이 아니면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({ ...base(), summary: '실제 분석 내용' })
            ).toBe(false);
        });

        it('indicatorResults가 비어 있지 않으면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({
                    ...base(),
                    indicatorResults: [{ indicatorName: 'RSI', signals: [] }],
                })
            ).toBe(false);
        });

        it('patternSummaries가 비어 있지 않으면 false를 반환한다', () => {
            const pattern: PatternResult = {
                id: 'p_0',
                patternName: 'head_and_shoulders',
                skillName: '헤드앤숄더',
                detected: true,
                trend: 'bearish',
                summary: '패턴 요약',
                confidenceWeight: 0.8,
            };
            expect(
                isFallbackAnalysis({ ...base(), patternSummaries: [pattern] })
            ).toBe(false);
        });

        it('strategyResults가 비어 있지 않으면 false를 반환한다', () => {
            const strategy: StrategyResult = {
                id: 's_0',
                strategyName: '모멘텀 전략',
                trend: 'bullish',
                summary: '전략 요약',
                confidenceWeight: 0.7,
            };
            expect(
                isFallbackAnalysis({ ...base(), strategyResults: [strategy] })
            ).toBe(false);
        });

        it('candlePatterns가 비어 있지 않으면 false를 반환한다', () => {
            const candle: CandlePatternSummary = {
                id: 'c_0',
                patternName: 'doji',
                detected: true,
                trend: 'neutral',
                summary: '캔들 요약',
            };
            expect(
                isFallbackAnalysis({ ...base(), candlePatterns: [candle] })
            ).toBe(false);
        });

        it('trendlines가 비어 있지 않으면 false를 반환한다', () => {
            const trendline: Trendline = {
                direction: 'ascending',
                start: { time: 0, price: 100 },
                end: { time: 1, price: 110 },
            };
            expect(
                isFallbackAnalysis({ ...base(), trendlines: [trendline] })
            ).toBe(false);
        });

        it('keyLevels.support가 비어 있지 않으면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({
                    ...base(),
                    keyLevels: {
                        support: [{ price: 100, reason: '지지선' }],
                        resistance: [],
                    },
                })
            ).toBe(false);
        });

        it('keyLevels.resistance가 비어 있지 않으면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({
                    ...base(),
                    keyLevels: {
                        support: [],
                        resistance: [{ price: 110, reason: '저항선' }],
                    },
                })
            ).toBe(false);
        });

        it('priceTargets.bullish.targets가 비어 있지 않으면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({
                    ...base(),
                    priceTargets: {
                        bullish: {
                            targets: [{ price: 120, basis: '목표가' }],
                            condition: '돌파 시',
                        },
                        bearish: null,
                    },
                })
            ).toBe(false);
        });

        it('priceTargets.bearish.targets가 비어 있지 않으면 false를 반환한다', () => {
            expect(
                isFallbackAnalysis({
                    ...base(),
                    priceTargets: {
                        bullish: null,
                        bearish: {
                            targets: [{ price: 90, basis: '하방 목표' }],
                            condition: '이탈 시',
                        },
                    },
                })
            ).toBe(false);
        });

        it('bearish가 null이어도 나머지가 비어 있으면 fallback으로 판정한다', () => {
            // bearish가 null이면 `bearish?.targets.length ?? 0` 의 `?? 0`
            // fallback 분기를 탄다 (앞 조건이 모두 true여야 도달).
            expect(
                isFallbackAnalysis({
                    ...base(),
                    priceTargets: {
                        bullish: { targets: [], condition: '' },
                        bearish: null,
                    },
                })
            ).toBe(true);
        });
    });
});

describe('enrichAnalysisWithConfidence — allowedPatternSkills (WP-16)', () => {
    const skills = [
        makeSkill({
            name: 'Cup Guide',
            type: 'pattern',
            pattern: 'cup_and_handle',
        }),
        makeSkill({
            name: 'Flag Guide',
            type: 'pattern',
            pattern: 'bull_flag',
        }),
    ];
    const raw = makeAnalysisResponse({
        patternSummaries: [
            makePatternSummary({ patternName: 'Cup', skillName: 'Cup Guide' }),
            makePatternSummary({
                patternName: 'Flag',
                skillName: 'Flag Guide',
            }),
            makePatternSummary({
                patternName: 'Broadening Formation',
                skillName: 'Broadening Formation',
            }),
        ],
    });
    const names = (allowed?: readonly string[]) =>
        enrichAnalysisWithConfidence(raw, skills, allowed).patternSummaries.map(
            p => p.skillName
        );

    it('keeps every entry when the list is omitted', () => {
        expect(names()).toEqual([
            'Cup Guide',
            'Flag Guide',
            'Broadening Formation',
        ]);
    });

    it('keeps only entries of listed pattern skills and drops an unlisted catalog pattern and an unknown one', () => {
        expect(names(['Cup Guide'])).toEqual(['Cup Guide']);
    });

    it('matches the listed name ignoring case, spaces and separators, and by the pattern id fallback', () => {
        const byId = enrichAnalysisWithConfidence(
            makeAnalysisResponse({
                patternSummaries: [
                    makePatternSummary({
                        patternName: 'bull_flag',
                        skillName: 'bull_flag',
                    }),
                ],
            }),
            skills,
            ['flag-guide']
        );
        expect(byId.patternSummaries.map(p => p.skillName)).toEqual([
            'Flag Guide',
        ]);
    });

    it('drops every pattern entry when the prompt listed none', () => {
        expect(names([])).toEqual([]);
    });

    it('leaves the other card lists alone', () => {
        const result = enrichAnalysisWithConfidence(
            makeAnalysisResponse({
                patternSummaries: [makePatternSummary()],
                strategyResults: [makeStrategyResult()],
            }),
            skills,
            []
        );
        expect(result.strategyResults).toHaveLength(1);
    });
});

describe('unlisted chart pattern with geometry survives end-to-end when no allow-list is given (legacy path, allowedPatternSkills omitted)', () => {
    it('keeps a pattern whose skillName matches no active skill (UNMATCHED weight, not dropped), and appends its measured/conservative targets after post-processing', () => {
        const raw = makeAnalysisResponse({
            patternSummaries: [
                makePatternSummary({
                    patternName: 'Broadening Formation',
                    skillName: 'Broadening Formation', // not present in the active `skills` list below
                    geometry: {
                        breakoutLevel: 100,
                        extremeLevel: 85,
                        direction: 'up',
                    },
                }),
            ],
        });

        const enriched = enrichAnalysisWithConfidence(raw, [makeSkill()]);
        expect(enriched.patternSummaries[0].confidenceWeight).toBe(
            UNMATCHED_SKILL_CONFIDENCE_WEIGHT
        );
        expect(enriched.patternSummaries[0].geometry).toEqual({
            breakoutLevel: 100,
            extremeLevel: 85,
            direction: 'up',
        });

        const reconciled = postProcessAnalysisWithReconcile(
            enriched,
            undefined,
            undefined,
            []
        );
        expect(reconciled.patternSummaries[0].keyPrices).toEqual([
            { label: '측정 목표가', price: 115 }, // height 15, up -> breakout + height
            { label: '보수 목표가(50%)', price: 107.5 }, // breakout + height / 2
        ]);
    });
});
