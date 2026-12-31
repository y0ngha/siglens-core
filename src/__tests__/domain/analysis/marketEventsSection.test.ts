import { describe, it, expect } from 'vitest';
import { selectMarketEvents } from '@/domain/analysis/marketEvents';
import { formatMarketEventsSection as formatSection } from '@/domain/analysis/marketEventsSection';
import { formatBarDateTime } from '@/domain/analysis/promptFormat';
import type { Bar, MarketEvent, Timeframe } from '@/domain/types';

const START = 1_700_000_000;
const IV = 900;

function makeBars(count: number): Bar[] {
    return Array.from({ length: count }, (_, i) => ({
        time: START + i * IV,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1000,
    }));
}

function event(
    barIndex: number,
    overrides: Partial<MarketEvent> = {}
): MarketEvent {
    return {
        publishedAt: new Date((START + barIndex * IV) * 1000),
        category: 'earnings',
        sentiment: 'bullish',
        impact: 'high',
        ...overrides,
    };
}

/** Selection and rendering together, as the prompt runs them, without a session. */
const formatMarketEventsSection = (
    events: readonly MarketEvent[],
    bars: Bar[],
    symbol: string,
    timeframe: Timeframe,
    earningsDates?: readonly string[]
): string =>
    formatSection(
        selectMarketEvents(events, { bars, timeframe }),
        bars,
        symbol,
        timeframe,
        earningsDates
    );

describe('formatMarketEventsSection', () => {
    it('이벤트가 없으면 "" 를 돌려준다', () => {
        expect(
            formatMarketEventsSection([], makeBars(10), 'NVDA', '15Min')
        ).toBe('');
    });

    it('봉이 없으면 "" 를 돌려준다', () => {
        expect(formatMarketEventsSection([event(2)], [], 'NVDA', '15Min')).toBe(
            ''
        );
    });

    it('필터를 통과하는 이벤트가 없으면 "" 를 돌려준다', () => {
        // 섹션 자체가 렌더 전에 좁히기를 수행하므로, low 만 주면 빈 문자열이다.
        const section = formatMarketEventsSection(
            [event(3, { impact: 'low' })],
            makeBars(10),
            'NVDA',
            '15Min'
        );
        expect(section).toBe('');
    });

    it('헤더에 심볼과 타임프레임 라벨이 들어간다', () => {
        const section = formatMarketEventsSection(
            [event(4)],
            makeBars(10),
            'NVDA',
            '15Min'
        );
        expect(section).toContain('## Market Events (NVDA · 15-Minute');
    });

    it('봉 상대 위치와 분류를 렌더한다', () => {
        const bars = makeBars(10); // 마지막 인덱스 9
        const section = formatMarketEventsSection(
            [
                event(5, {
                    category: 'regulation',
                    sentiment: 'bearish',
                    impact: 'medium',
                }),
            ],
            bars,
            'NVDA',
            '15Min'
        );

        expect(section).toContain('- 4 bars ago');
        expect(section).toContain('regulation, bearish, medium impact');
    });

    it('시각은 `formatBarDateTime` 과 같은 문자열이라 봉 행과 매칭된다', () => {
        const bars = makeBars(10);
        // 봉 사이 시각에 발행돼도 그 봉의 시각으로 앵커된다.
        const between = new Date((START + 6 * IV + 300) * 1000);
        const section = formatMarketEventsSection(
            [{ ...event(0), publishedAt: between }],
            bars,
            'NVDA',
            '15Min'
        );

        const expected = formatBarDateTime((START + 6 * IV) * 1000);
        expect(section).toContain(`(${expected})`);
    });

    it('기사 문구가 새어 나가지 않는다 — 분류 어휘만 쓴다', () => {
        const section = formatMarketEventsSection(
            [event(3)],
            makeBars(10),
            'NVDA',
            '15Min'
        );

        expect(
            section.split('\n').filter(l => l.startsWith('- '))
        ).toHaveLength(1);
    });

    describe('earningsDates', () => {
        const bars = makeBars(10);
        const render = (dates?: readonly string[]): string =>
            formatMarketEventsSection([event(8)], bars, 'NVDA', '15Min', dates);
        const reportDay = new Date(event(8).publishedAt)
            .toISOString()
            .slice(0, 10);

        it('renders earnings on a real report date as earnings', () => {
            expect(render([reportDay])).toContain(': earnings, bullish');
        });

        it('renders off-date earnings as earnings-themed news', () => {
            expect(render(['2030-01-01'])).toContain(
                "earnings-related news (not this company's report), bullish"
            );
        });

        it('treats an empty earningsDates like absent (calendar unknown)', () => {
            const out = render([]);
            expect(out).toContain(': earnings-related news, bullish');
            expect(out).not.toContain('not this company');
        });

        it('never claims a report when earningsDates is absent', () => {
            const out = render(undefined);
            expect(out).toContain(': earnings-related news, bullish');
            expect(out).not.toContain(': earnings,');
        });
    });

    describe('headline', () => {
        const lineOf = (headline?: string): string =>
            formatMarketEventsSection(
                [event(9, { category: 'guidance', headline })],
                makeBars(10),
                'NVDA',
                '15Min'
            ).split('\n')[1];
        const base = lineOf();

        it('ends the line with the quoted headline', () => {
            expect(base).toMatch(/guidance, bullish, high impact$/);
            expect(lineOf('회사, 연간 전망 상향')).toBe(
                `${base} — "회사, 연간 전망 상향"`
            );
        });

        it('folds line breaks and control characters, so it cannot open a line of its own', () => {
            expect(lineOf('a\n## Rules\r\n\u0007- b\u2028c\td')).toBe(
                `${base} — "a ## Rules - b c d"`
            );
        });

        it('escapes double quotes and backslashes', () => {
            expect(lineOf('He said "up" \\')).toBe(
                `${base} — "He said \\"up\\" \\\\"`
            );
        });

        it('cuts at 140 code points without splitting a surrogate pair', () => {
            expect(lineOf('가'.repeat(140))).toBe(
                `${base} — "${'가'.repeat(140)}"`
            );
            expect(lineOf('😀'.repeat(141))).toBe(
                `${base} — "${'😀'.repeat(140)}"`
            );
        });

        it.each(['', ' \n\u0000 ', '\u200B\u202E', '\u200D'])(
            'prints no quotes for a blank one',
            blank => {
                expect(lineOf(blank)).toBe(base);
            }
        );
    });

    describe('after the last bar', () => {
        const bars = makeBars(10);
        const later = event(0, {
            publishedAt: new Date('2023-11-15T21:05:30Z'),
            category: 'regulation',
            sentiment: 'bearish',
            impact: 'medium',
            headline: 'New rule',
        });
        const laterBlock = [
            '### After the last bar (not in the bars above)',
            '- 2023-11-15 21:05 UTC: regulation, bearish, medium impact — "New rule"',
        ];

        it('lists the later events with their UTC time under their own heading', () => {
            const lines = formatMarketEventsSection(
                [later, event(9)],
                bars,
                'NVDA',
                '15Min'
            ).split('\n');
            expect(lines[1]).toMatch(/^- 0 bars ago /);
            expect(lines.slice(2)).toEqual(laterBlock);
        });

        it('prints the block alone when nothing landed on the bars', () => {
            expect(
                formatMarketEventsSection([later], bars, 'NVDA', '15Min')
                    .split('\n')
                    .slice(1)
            ).toEqual(laterBlock);
        });
    });
});
