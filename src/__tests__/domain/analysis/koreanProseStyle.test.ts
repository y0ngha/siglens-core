import { describe, expect, it } from 'vitest';
import { AGENT_WRITING_STYLE } from '@/domain/agent/agentWritingStyle';
import { buildMarketBriefingPrompt } from '@/domain/analysis/marketBriefingPrompt';
import { KOREAN_PROSE_STYLE } from '@/domain/analysis/outputLocale';
import {
    aiSystemPrompt,
    congressSystemPrompt,
    financialsSystemPrompt,
    fundamentalSystemPrompt,
    investorFlowsSystemPrompt,
    newsCardSystemPrompt,
    newsSystemPrompt,
    optionsSystemPrompt,
    overallSystemPrompt,
} from '@/domain/analysis/systemPrompt';
import { buildEconomicEventAnalysisPrompt } from '@/domain/economy/economicEventPrompt';
import { buildMacroBriefingPrompt } from '@/domain/economy/macroBriefingPrompt';
import { buildAnalysisPrompt } from '@/domain/analysis/prompt';
import { calculateIndicators } from '@/domain/indicators';
import type { PositionBucket } from '@/domain/types';
import { chartFixture } from '@/__tests__/domain/patterns/fixtures/chartFixture';
import bounceChart from '@/__tests__/fixtures/charts/trend-bounce-above-ema20.json';
import krwDeepDownLeg from '@/__tests__/fixtures/charts/daily-deep-down-leg-negative-fib-extension-krw.json';
import {
    expectNoDottedOrDashedKorean,
    HANGUL_DOT_OR_DASH,
    KOREAN_VERBATIM_ALLOWLIST,
} from '@/__tests__/helpers/koreanProseGuard';

/**
 * 사용자가 읽는 한국어 산문은 해요체, 가운데 점·em dash 없음이 운영자 규칙이다.
 * 규칙은 `KOREAN_PROSE_STYLE` 한 블록에 있고, 한국어를 쓰는 모든 프롬프트가 그
 * 블록을 그대로 싣는다. 새 프롬프트가 블록을 빠뜨리면 그 화면만 합니다체로 돌아간다.
 */
const NOW = new Date('2026-06-15T00:00:00Z');

const KOREAN_OUTPUT_PROMPTS: ReadonlyArray<{
    readonly name: string;
    readonly text: string;
}> = [
    { name: 'technical system', text: aiSystemPrompt('ko') },
    { name: 'overall system', text: overallSystemPrompt('ko') },
    { name: 'news system', text: newsSystemPrompt('ko') },
    { name: 'news card system', text: newsCardSystemPrompt('ko') },
    { name: 'fundamental system', text: fundamentalSystemPrompt('ko') },
    { name: 'financials system', text: financialsSystemPrompt('ko') },
    { name: 'congress system', text: congressSystemPrompt('ko') },
    {
        name: 'investor flows system (us)',
        text: investorFlowsSystemPrompt('ko', 'us'),
    },
    {
        name: 'investor flows system (kr)',
        text: investorFlowsSystemPrompt('ko', 'kr'),
    },
    { name: 'options system', text: optionsSystemPrompt('ko') },
    {
        name: 'market briefing',
        text: buildMarketBriefingPrompt(
            [
                {
                    symbol: 'GSPC',
                    fmpSymbol: '^GSPC',
                    displayName: 'S&P 500',
                    koreanName: '미국 대형주 500',
                    price: 5200.5,
                    changesPercentage: 0.45,
                },
            ],
            [
                {
                    symbol: 'XLK',
                    sectorName: 'Technology',
                    koreanName: '기술',
                    price: 210,
                    changesPercentage: 1.2,
                },
            ],
            {
                marketLabel: '미국 증시',
                volatility: { label: 'VIX', level: 18.3 },
            }
        ).dynamic,
    },
    {
        name: 'macro briefing',
        text: buildMacroBriefingPrompt(
            { indicators: [], treasury: null, calendar: [] },
            NOW
        ).dynamic,
    },
    {
        name: 'economic event',
        text: buildEconomicEventAnalysisPrompt({
            region: '미국',
            event: 'CPI MoM',
            impact: 'High',
            actual: 0.2,
            estimate: 0.3,
            previous: 0.4,
            unit: '%',
        }).dynamic,
    },
];

/**
 * 합니다체 종결. "~습니다", 명사 + "입니다"뿐 아니라 ㅂ니다 꼴(합니다, 됩니다, 집니다)도
 * 문장 경계에서 잡는다. 문체 블록 자신은 합니다체를 금지 대상으로 인용하므로 지우고 본다.
 */
const HAMNIDA_ENDING = /[가-힣]니다(?=[.!?)"'\s]|$)/u;

describe('Korean prose style block', () => {
    it.each(KOREAN_OUTPUT_PROMPTS)(
        '$name carries the shared block',
        ({ text }) => {
            expect(text).toContain(KOREAN_PROSE_STYLE);
            expect(text).not.toContain('존댓말');
        }
    );

    /**
     * 프롬프트 속 한국어 예시는 모델이 그대로 흉내 낸다. 문체 블록 자신(합니다체를
     * 금지 대상으로 인용한다)을 뺀 나머지에 합니다체 예시나 가운데 점·em dash가
     * 붙은 한국어가 남으면 지시와 예시가 서로 반대를 가르친다.
     */
    it.each(KOREAN_OUTPUT_PROMPTS)(
        '$name has no 합니다체 or dotted/dashed Korean example outside the block',
        ({ text }) => {
            const rest = text.split(KOREAN_PROSE_STYLE).join('');
            expect(rest).not.toMatch(HAMNIDA_ENDING);
            expectNoDottedOrDashedKorean(text);
        }
    );

    /**
     * 기술적 분석 유저 프롬프트는 실제 차트 픽스처로 렌더한다(USD, KRW, 보유자 힌트 포함).
     * 나머지 축의 유저 프롬프트는 각 빌더의 테스트 파일이 자기 픽스처로 같은 헬퍼를 부른다.
     */
    it.each([
        { name: 'USD daily', file: bounceChart, currency: 'USD' as const },
        { name: 'KRW daily', file: krwDeepDownLeg, currency: 'KRW' as const },
    ])(
        'technical user prompt ($name) has no dotted/dashed Korean',
        ({ file, currency }) => {
            const { bars } = chartFixture(file);
            for (const positionBucket of [
                undefined,
                'deep-profit',
                'profit',
                'near-breakeven',
                'loss',
                'deep-loss',
            ] satisfies (PositionBucket | undefined)[]) {
                const { stable, dynamic } = buildAnalysisPrompt({
                    symbol: currency === 'KRW' ? '005930.KS' : 'AAPL',
                    companyName: currency === 'KRW' ? '삼성전자' : 'Apple Inc.',
                    bars,
                    indicators: calculateIndicators(bars),
                    timeframe: '1Day',
                    currency,
                    positionBucket,
                });
                expectNoDottedOrDashedKorean(`${stable}\n\n${dynamic}`);
            }
        }
    );

    it('the allowlist names only verbatim values, and the guard still catches the rest', () => {
        for (const allowed of KOREAN_VERBATIM_ALLOWLIST) {
            expect(allowed).toMatch(HANGUL_DOT_OR_DASH);
        }
        expect(() =>
            expectNoDottedOrDashedKorean('주봉 상승 — EMA20이 올랐어요')
        ).toThrow();
        expect(() =>
            expectNoDottedOrDashedKorean('보고서: 임원·주요주주 소유상황보고')
        ).not.toThrow();
    });

    it('the agent writing style bans the middle dot and the em dash and asks for 해요체', () => {
        expect(AGENT_WRITING_STYLE).toContain(
            'No em dashes (—) and no middle dots (·) in the answer'
        );
        expect(AGENT_WRITING_STYLE).toContain('write every sentence in 해요체');
        expect(AGENT_WRITING_STYLE).not.toContain('공포·탐욕');
        expect(AGENT_WRITING_STYLE).not.toContain('원자력·SMR');
    });
});
