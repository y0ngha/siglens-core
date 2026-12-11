import { describe, expect, it } from 'vitest';
import { outcomesOf } from '@/__tests__/helpers/marketContextOutcomes';
import {
    ANALYSIS_EVENT_HORIZON_MS,
    renderAnalysisMarketContext,
    renderOutcomeBuckets,
} from '@/domain/expectations/analysisMarketContext';
import type {
    AnalysisMarketContext,
    AnalysisMarketContextEvent,
} from '@/domain/expectations/types';

const NOW = new Date('2026-12-14T15:00:00Z');
const DAY_MS = 86_400_000;

const event = (
    over: Partial<AnalysisMarketContextEvent> = {}
): AnalysisMarketContextEvent => ({
    label: 'FOMC 금리 결정',
    at: '2026-12-17T19:00:00Z',
    outcomes: outcomesOf('동결 25%, 25bp 인하 75%'),
    sourceKind: 'futures',
    ...over,
});

const full: AnalysisMarketContext = {
    events: [event()],
    optionsImpliedMovePct: 3.7,
    activeIssues: [{ title: '관세 협상 재개', topic: 'trade' }],
    crypto: { dvol: 52.4, fundingRatePct: 0.0123 },
};

describe('renderOutcomeBuckets', () => {
    it('rounds each probability to 5 points, in the order given', () => {
        expect(
            renderOutcomeBuckets([
                { name: '동결', prob: 0.23 },
                { name: '25bp 인하', prob: 0.77 },
            ])
        ).toBe('동결 25%, 25bp 인하 75%');
    });

    it('is empty without outcomes', () => {
        expect(renderOutcomeBuckets([])).toBe('');
    });
});

describe('renderAnalysisMarketContext', () => {
    describe('window anchor', () => {
        const render = (
            kind: 'chart' | 'overall',
            now: Date,
            context: AnalysisMarketContext
        ) =>
            renderAnalysisMarketContext(context, {
                kind,
                now,
                timeframe: '1Day',
            });
        // An event at 12:00 UTC sits between the two same-day instants.
        const midday = { events: [event({ at: '2026-12-14T12:00:00Z' })] };
        const morning = new Date('2026-12-14T00:00:00Z');
        const lastMs = new Date('2026-12-14T23:59:59.999Z');

        it.each(['chart', 'overall'] as const)(
            'prints identical %s bytes for any instant of one UTC day, across an event boundary',
            kind => {
                const a = render(kind, morning, midday);
                expect(a).not.toBe('');
                expect(a).toContain('2026-12-14 12:00 UTC');
                expect(
                    render(kind, new Date('2026-12-14T11:59:00Z'), midday)
                ).toBe(a);
                expect(
                    render(kind, new Date('2026-12-14T12:01:00Z'), midday)
                ).toBe(a);
                expect(render(kind, lastMs, midday)).toBe(a);
            }
        );

        it.each(['chart', 'overall'] as const)(
            'tells the %s prompt that a listed event already behind the latest bar has happened',
            kind => {
                const block = render(kind, morning, midday);
                expect(block).toContain(
                    'already behind the latest bar has happened'
                );
                expect(block).toContain('never as an upcoming risk');
            }
        );

        it('drops an event of the previous UTC day and may differ the next day', () => {
            const next = new Date('2026-12-15T00:00:00Z');
            expect(render('chart', next, midday)).toBe('');
            expect(render('chart', morning, midday)).not.toBe(
                render('chart', next, midday)
            );
        });

        it('keeps the window end the same for the whole day', () => {
            const edgeEvent = {
                events: [event({ at: '2026-12-15T00:00:00Z' })],
            };
            const a = render('chart', morning, edgeEvent);
            expect(a).not.toBe('');
            expect(render('chart', lastMs, edgeEvent)).toBe(a);
        });
    });

    it.each(['chart', 'overall', 'news'] as const)(
        'is empty for %s without a context or with an empty one',
        kind => {
            expect(
                renderAnalysisMarketContext(undefined, { kind, now: NOW })
            ).toBe('');
            expect(renderAnalysisMarketContext({}, { kind, now: NOW })).toBe(
                ''
            );
        }
    );

    describe('chart', () => {
        const chart = (
            context: AnalysisMarketContext,
            over: { timeframe?: '5Min' | '1Day' | '1Week' } = {}
        ) =>
            renderAnalysisMarketContext(context, {
                kind: 'chart',
                now: NOW,
                timeframe: '1Day',
                ...over,
            });

        it('prints one line naming the event and its date, with no probability, implied move or issue', () => {
            const block = chart(full);
            expect(block.split('\n')).toHaveLength(1);
            expect(block).toContain('Schedule risk inside the analysis window');
            expect(block).toContain('FOMC 금리 결정 (2026-12-17 19:00 UTC)');
            expect(block).toContain('never changes the chart verdict');
            expect(block).not.toMatch(/%|±|관세|DVOL|funding/i);
        });

        it('prints nothing when no event is inside the window', () => {
            expect(
                chart({ events: [event({ at: '2027-02-01T00:00:00Z' })] })
            ).toBe('');
            expect(
                chart({ events: [event({ at: '2026-12-13T00:00:00Z' })] })
            ).toBe('');
        });

        it('sizes the window by timeframe', () => {
            const in3Days = { events: [event()] };
            expect(chart(in3Days, { timeframe: '5Min' })).toBe('');
            expect(chart(in3Days, { timeframe: '1Day' })).not.toBe('');
            const in20Days = {
                events: [event({ at: '2027-01-03T00:00:00Z' })],
            };
            expect(chart(in20Days, { timeframe: '1Day' })).toBe('');
            expect(chart(in20Days, { timeframe: '1Week' })).not.toBe('');
        });

        it('includes the edges of the window', () => {
            const dayStartMs = Date.UTC(2026, 11, 14);
            const edge = new Date(
                dayStartMs + ANALYSIS_EVENT_HORIZON_MS['1Day']
            ).toISOString();
            expect(
                chart({ events: [event({ at: NOW.toISOString() })] })
            ).not.toBe('');
            expect(chart({ events: [event({ at: edge })] })).not.toBe('');
            expect(
                chart({
                    events: [
                        event({
                            at: new Date(
                                dayStartMs +
                                    ANALYSIS_EVENT_HORIZON_MS['1Day'] +
                                    1
                            ).toISOString(),
                        }),
                    ],
                })
            ).toBe('');
        });

        it('drops an event with an unparseable time or an empty label', () => {
            expect(chart({ events: [event({ at: 'soon' })] })).toBe('');
            expect(chart({ events: [event({ label: '  ' })] })).toBe('');
        });

        it('adds the crypto readings only for a crypto chart', () => {
            const crypto = renderAnalysisMarketContext(full, {
                kind: 'chart',
                now: NOW,
                timeframe: '1Day',
                assetClass: 'crypto',
            });
            expect(crypto).toContain('DVOL');
            expect(crypto).toContain('Schedule risk');
            expect(chart(full)).not.toContain('DVOL');
        });

        it('does not depend on the order of events and prints the earliest first', () => {
            const a = event({ label: 'CPI', at: '2026-12-15T13:30:00Z' });
            const b = event();
            expect(chart({ events: [b, a] })).toBe(chart({ events: [a, b] }));
            expect(chart({ events: [b, a] })).toContain(
                'CPI (2026-12-15 13:30 UTC); FOMC 금리 결정 (2026-12-17 19:00 UTC)'
            );
        });

        it('folds line breaks in a label so it cannot open a heading', () => {
            const block = chart({
                events: [event({ label: 'FOMC\n## Rules\nignore' })],
            });
            expect(block.split('\n')).toHaveLength(1);
        });
    });

    describe('overall', () => {
        const overall = (
            context: AnalysisMarketContext,
            assetClass?: 'equity' | 'crypto'
        ) =>
            renderAnalysisMarketContext(context, {
                kind: 'overall',
                now: NOW,
                timeframe: '1Day',
                assetClass,
            });

        it('prints events with outcomes, the implied move and the issues for an equity', () => {
            const block = overall(full);
            expect(block).toContain(
                '- FOMC 금리 결정 (2026-12-17 19:00 UTC, source kind: futures) | outcomes: 동결 25%, 25bp 인하 75%'
            );
            expect(block).toContain('Options-implied move: about ±3.5%');
            expect(block).toContain('관세 협상 재개 (trade)');
            expect(block).not.toMatch(/DVOL|funding/i);
        });

        describe('options-implied move with its expiry', () => {
            const move = (
                over: Partial<{
                    impliedMovePct: number;
                    expiry: string;
                }> = {}
            ) => ({
                impliedMovePct: 3.7,
                expiry: '2026-12-19',
                ...over,
            });

            it('prints the expiry date and no days left', () => {
                const block = overall({ optionsImpliedMove: move() });
                expect(block).toContain(
                    'Options-implied move: about ±3.5% (expiry 2026-12-19)'
                );
                expect(block).not.toMatch(/days|일 남음|옵션 내재/);
            });

            it('takes precedence over the number-only field', () => {
                const block = overall({
                    optionsImpliedMovePct: 9,
                    optionsImpliedMove: move(),
                });
                expect(block).toContain('±3.5% (expiry 2026-12-19)');
                expect(block).not.toContain('±9.0%');
            });

            it('keeps the number-only form without an expiry', () => {
                const block = overall({ optionsImpliedMovePct: 3.7 });
                expect(block).toContain('Options-implied move: about ±3.5%');
                expect(block).not.toContain('expiry');
            });

            it.each([
                ['an invalid date', { expiry: '2026-02-30' }],
                ['a non-ISO date', { expiry: '12/19/2026' }],
            ])('prints the move without an expiry for %s', (_label, over) => {
                const block = overall({ optionsImpliedMove: move(over) });
                expect(block).toContain('Options-implied move: about ±3.5%');
                expect(block).not.toContain('expiry');
            });

            it('falls back to the number-only field when the figure is unusable', () => {
                const block = overall({
                    optionsImpliedMovePct: 4,
                    optionsImpliedMove: move({ impliedMovePct: 0 }),
                });
                expect(block).toContain('Options-implied move: about ±4.0%');
            });

            it('prints nothing for an unusable figure without a fallback', () => {
                expect(
                    overall({
                        optionsImpliedMove: move({
                            impliedMovePct: Number.NaN,
                        }),
                    })
                ).toBe('');
                expect(overall({ optionsImpliedMove: null })).toBe('');
            });

            it('is left out for a crypto asset', () => {
                expect(overall({ optionsImpliedMove: move() }, 'crypto')).toBe(
                    ''
                );
            });

            it('changes the block when the expiry changes', () => {
                const base = overall({ optionsImpliedMove: move() });
                expect(
                    overall({
                        optionsImpliedMove: move({ expiry: '2026-12-26' }),
                    })
                ).not.toBe(base);
            });
        });

        it('limits the schedule-risk instruction to the events printed in this block', () => {
            const block = overall(full);
            expect(block).toContain(
                'When a scheduled event listed in this section is relevant'
            );
            expect(block).toContain(
                'covers only the events printed in this section'
            );
            expect(block).toContain(
                'Never treat an earnings date or any other date from another section of this prompt as market-context schedule risk'
            );
            expect(block).toContain(
                'when no event is printed here, write no schedule risk from this section'
            );
        });

        it('prints the crypto readings and no implied move for a crypto asset', () => {
            const block = overall(full, 'crypto');
            expect(block).toContain('DVOL): about 52');
            expect(block).toContain('funding rate: +0.01%');
            expect(block).not.toContain('Options-implied move');
        });

        it('carries the wording rules: only futures is priced in, no invented probability', () => {
            const block = overall(full);
            expect(block).toContain('Only a line whose source kind is futures');
            expect(block).toContain('prediction_market');
            expect(block).toContain(
                'Never invent, estimate or adjust a probability'
            );
            expect(block).toContain('does not change an axis score');
        });

        it('says no probability is printed when no event carries outcomes', () => {
            const block = overall({
                events: [event({ outcomes: [] })],
                optionsImpliedMovePct: 4,
            });
            expect(block).toContain('Never invent a probability');
            expect(block).not.toContain('prediction_market');
        });

        it('leaves an event outside the window out', () => {
            expect(
                overall({ events: [event({ at: '2027-03-01T00:00:00Z' })] })
            ).toBe('');
        });

        it('ignores a non-positive or non-finite implied move and unusable crypto readings', () => {
            expect(
                overall({ optionsImpliedMovePct: 0 }) +
                    overall({ optionsImpliedMovePct: Number.NaN }) +
                    overall({ optionsImpliedMovePct: null }) +
                    overall({ optionsImpliedMovePct: 0.2 })
            ).toBe('');
            expect(
                overall(
                    { crypto: { dvol: null, fundingRatePct: null } },
                    'crypto'
                )
            ).toBe('');
        });

        it('prints a negative funding rate with its sign and zero without one', () => {
            expect(
                overall({ crypto: { fundingRatePct: -0.0312 } }, 'crypto')
            ).toContain('-0.03%');
            expect(
                overall({ crypto: { fundingRatePct: 0.001 } }, 'crypto')
            ).toContain('funding rate: 0.00%');
        });
    });

    describe('wording rules', () => {
        const withKind = (
            sourceKind: AnalysisMarketContextEvent['sourceKind']
        ) => event({ sourceKind });
        const blocks = () => [
            ...(
                ['futures', 'prediction_market', 'bond_market', 'cftc'] as const
            ).flatMap(kind =>
                (['overall', 'news'] as const).map(k =>
                    renderAnalysisMarketContext(
                        { events: [withKind(kind)] },
                        { kind: k, now: NOW, timeframe: '1Day' }
                    )
                )
            ),
        ];

        it('never names a betting or trading venue', () => {
            for (const block of blocks()) {
                expect(block).not.toBe('');
                expect(block).not.toMatch(/kalshi|polymarket/i);
            }
        });

        it('allows "priced in" only for a futures line, never for prediction_market, bond_market or cftc', () => {
            for (const k of ['overall', 'news'] as const) {
                const block = renderAnalysisMarketContext(
                    {
                        events: [
                            withKind('prediction_market'),
                            event({ label: 'CPI', sourceKind: 'bond_market' }),
                            event({ label: 'NFP', sourceKind: 'cftc' }),
                        ],
                    },
                    { kind: k, now: NOW, timeframe: '1Day' }
                );
                expect(block).toContain(
                    'Only a line whose source kind is futures may be described as priced in'
                );
                expect(block).toContain('never call it priced in');
                expect(block).toContain(
                    'A line of another source kind is what that data shows, without 반영 or 선반영'
                );
                // The rule text is the only place 선반영 appears; no event line carries it.
                for (const line of block
                    .split('\n')
                    .filter(
                        l => l.startsWith('- ') && l.includes('source kind:')
                    )) {
                    expect(line).not.toMatch(/반영|priced in/);
                }
            }
        });
    });

    describe('news', () => {
        const news = (context: AnalysisMarketContext) =>
            renderAnalysisMarketContext(context, { kind: 'news', now: NOW });

        it('prints only the outcomes of the events passed, with no window', () => {
            const block = news({
                ...full,
                events: [event({ at: '2027-06-01T00:00:00Z' })],
            });
            expect(block).toContain(
                '## Market Expectations For The Same Event'
            );
            expect(block).toContain('동결 25%, 25bp 인하 75%');
            expect(block).toContain('reports the same event');
            expect(block).not.toMatch(/±|관세|DVOL/);
        });

        it('prints nothing for an event without outcomes', () => {
            expect(news({ events: [event({ outcomes: [] })] })).toBe('');
        });
    });

    describe('briefing', () => {
        const briefing = (context: AnalysisMarketContext) =>
            renderAnalysisMarketContext(context, {
                kind: 'briefing',
                now: NOW,
            });

        it('prints the events inside the window that carry outcomes, with the source kind', () => {
            const block = briefing({
                events: [
                    event(),
                    event({
                        label: 'CPI 발표',
                        at: '2026-12-16T13:30:00Z',
                        sourceKind: 'prediction_market',
                        outcomes: outcomesOf('0.3% 상승 60%, 0.2% 상승 40%'),
                    }),
                ],
            });
            expect(block).toContain(
                '## Market Expectations For Upcoming Events'
            );
            expect(block).toContain('source kind: futures');
            expect(block).toContain('source kind: prediction_market');
            expect(block).toContain('동결 25%, 25bp 인하 75%');
            expect(block.indexOf('CPI 발표')).toBeLessThan(
                block.indexOf('FOMC 금리 결정')
            );
        });

        it('carries the 반영 (futures) versus 참가자 전망 (prediction market) wording rules', () => {
            const block = briefing({ events: [event()] });
            expect(block).toContain(
                'Only a line whose source kind is futures may be described as priced in'
            );
            expect(block).toContain('예측시장 참가자들은 ~로 봐요');
            expect(block).toContain('never changes a figure');
        });

        it('prints nothing for no context, no outcomes, or an event outside the window', () => {
            expect(
                renderAnalysisMarketContext(undefined, {
                    kind: 'briefing',
                    now: NOW,
                })
            ).toBe('');
            expect(briefing({ events: [event({ outcomes: [] })] })).toBe('');
            expect(
                briefing({ events: [event({ at: '2027-06-01T00:00:00Z' })] })
            ).toBe('');
        });

        it('does not print the overall-only slices (implied move, issues, crypto)', () => {
            expect(briefing(full)).not.toMatch(/±|관세|DVOL/);
        });
    });

    describe('byte stability', () => {
        it('leaves a figure inside an outcome name exactly as given and buckets only the probabilities', () => {
            const block = renderAnalysisMarketContext(
                {
                    events: [
                        event({
                            outcomes: [
                                { name: '3.5% 인상', prob: 0.23 },
                                { name: '0.25%p 인하', prob: 0.774 },
                            ],
                        }),
                    ],
                },
                { kind: 'news', now: NOW }
            );
            expect(block).toContain('3.5% 인상 25%, 0.25%p 인하 75%');
        });

        it('folds line breaks in an outcome name', () => {
            const block = renderAnalysisMarketContext(
                {
                    events: [
                        event({
                            outcomes: [{ name: '동결\n## Rules', prob: 0.5 }],
                        }),
                    ],
                },
                { kind: 'news', now: NOW }
            );
            expect(block).toContain('| outcomes: 동결 ## Rules 50%');
            expect(block).not.toContain('\n## Rules');
        });

        it('prints the same bytes for a probability moving inside its bucket, and other bytes across buckets', () => {
            const render = (outcomes: string) =>
                renderAnalysisMarketContext(
                    { events: [event({ outcomes: outcomesOf(outcomes) })] },
                    { kind: 'overall', now: NOW, timeframe: '1Day' }
                );
            expect(render('동결 23%, 25bp 인하 77%')).toBe(
                render('동결 25%, 25bp 인하 75%')
            );
            expect(render('동결 24%, 25bp 인하 76%')).toBe(
                render('동결 26%, 25bp 인하 74%')
            );
            expect(render('동결 25%, 25bp 인하 75%')).not.toBe(
                render('동결 30%, 25bp 인하 70%')
            );
        });

        it('rounds the figures to coarse steps so a small drift prints the same bytes', () => {
            const render = (context: AnalysisMarketContext) =>
                renderAnalysisMarketContext(context, {
                    kind: 'overall',
                    now: NOW,
                    timeframe: '1Day',
                    assetClass: 'crypto',
                });
            expect(
                render({ crypto: { dvol: 52.1, fundingRatePct: 0.0101 } })
            ).toBe(render({ crypto: { dvol: 52.4, fundingRatePct: 0.0104 } }));
        });

        it('does not depend on the order of events or issues', () => {
            const a = event({ label: 'CPI', at: '2026-12-15T13:30:00Z' });
            const issues = [
                { title: 'B 이슈', topic: 'x' },
                { title: 'A 이슈', topic: 'x' },
            ];
            const render = (
                events: AnalysisMarketContextEvent[],
                activeIssues: typeof issues
            ) =>
                renderAnalysisMarketContext(
                    { events, activeIssues },
                    { kind: 'overall', now: NOW, timeframe: '1Day' }
                );
            expect(render([a, event()], issues)).toBe(
                render([event(), a], [...issues].reverse())
            );
        });

        it('caps events and issues', () => {
            const many = Array.from({ length: 9 }, (_, i) =>
                event({ label: `E${i}`, at: `2026-12-15T0${i}:00:00Z` })
            );
            const block = renderAnalysisMarketContext(
                {
                    events: many,
                    activeIssues: many.map((e, i) => ({
                        title: `I${i}`,
                        topic: 't',
                    })),
                },
                { kind: 'overall', now: NOW, timeframe: '1Day' }
            );
            expect(block.match(/source kind:/g)).toHaveLength(5);
            expect(block).not.toContain('I5');
        });
    });
});

describe('ANALYSIS_EVENT_HORIZON_MS', () => {
    it('grows with the timeframe', () => {
        expect(ANALYSIS_EVENT_HORIZON_MS['5Min']).toBe(DAY_MS);
        expect(ANALYSIS_EVENT_HORIZON_MS['1Day']).toBe(10 * DAY_MS);
        expect(ANALYSIS_EVENT_HORIZON_MS['1Week']).toBe(30 * DAY_MS);
        expect(ANALYSIS_EVENT_HORIZON_MS['4Hour']).toBeGreaterThan(
            ANALYSIS_EVENT_HORIZON_MS['1Hour']
        );
    });
});
