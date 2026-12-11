import { describe, expect, it } from 'vitest';
import {
    MARKET_ISSUE_KR_ONLY_METRICS,
    MARKET_ISSUE_THRESHOLDS,
    MARKET_ISSUE_TOPICS,
} from '@/domain/marketIssue/constants';
import { evaluateMarketIssue } from '@/domain/marketIssue/evaluateMarketIssue';
import type {
    EvaluateMarketIssueInput,
    MarketIssueArticle,
    MarketIssueReactionMetric,
} from '@/domain/marketIssue/types';

const NOW = '2026-12-10T12:00:00Z';

/** Three distinct outlets inside the window. */
const THREE_OUTLETS: readonly MarketIssueArticle[] = [
    { outlet: 'Reuters', publishedAt: '2026-12-10T08:00:00Z' },
    { outlet: 'Bloomberg', publishedAt: '2026-12-10T08:30:00Z' },
    { outlet: 'CNBC', publishedAt: '2026-12-10T09:00:00Z' },
];

/** A cluster that passes every gate through a 1.0 VIX-sized reaction unless overridden. */
function input(
    overrides: Partial<EvaluateMarketIssueInput> = {}
): EvaluateMarketIssueInput {
    return {
        topic: 'fiscal',
        scheduled: false,
        officialSource: false,
        articles: THREE_OUTLETS,
        reactions: [{ metric: 'index_futures', value: -0.9 }],
        marketsClosed: false,
        now: NOW,
        ...overrides,
    };
}

describe('evaluateMarketIssue: topic gate', () => {
    it('rejects topic other even when every other gate would pass', () => {
        const result = evaluateMarketIssue(input({ topic: 'other' }));

        expect(result.verdict).toBe('reject');
        expect(result.reasons).toEqual(['topic_not_market_wide']);
    });

    it.each(MARKET_ISSUE_TOPICS)('accepts the market-wide topic %s', topic => {
        // crypto reads BTC only, so it gets a BTC move; the others an index move
        const reactions =
            topic === 'crypto'
                ? [{ metric: 'btc' as const, value: -6 }]
                : input().reactions;
        expect(evaluateMarketIssue(input({ topic, reactions })).verdict).toBe(
            'pass'
        );
    });

    it('rejects a scheduled event whose topic is other', () => {
        expect(
            evaluateMarketIssue(input({ topic: 'other', scheduled: true }))
                .verdict
        ).toBe('reject');
    });
});

describe('evaluateMarketIssue: confirmation gate', () => {
    it('rejects two outlets', () => {
        const result = evaluateMarketIssue(
            input({ articles: THREE_OUTLETS.slice(0, 2) })
        );

        expect(result.verdict).toBe('reject');
        expect(result.reasons).toEqual(['outlets_below_minimum:2']);
    });

    it('counts one outlet once however many articles it published', () => {
        const result = evaluateMarketIssue(
            input({
                articles: [
                    ...THREE_OUTLETS.slice(0, 2),
                    {
                        outlet: ' reuters ',
                        publishedAt: '2026-12-10T08:10:00Z',
                    },
                    { outlet: 'REUTERS', publishedAt: '2026-12-10T08:20:00Z' },
                ],
            })
        );

        expect(result.verdict).toBe('reject');
        expect(result.reasons).toEqual(['outlets_below_minimum:2']);
    });

    it('counts an outlet published exactly 6 hours before now', () => {
        const result = evaluateMarketIssue(
            input({
                articles: [
                    { outlet: 'A', publishedAt: '2026-12-10T06:00:00Z' },
                    { outlet: 'B', publishedAt: '2026-12-10T08:00:00Z' },
                    { outlet: 'C', publishedAt: '2026-12-10T11:00:00Z' },
                ],
            })
        );

        expect(result.verdict).toBe('pass');
    });

    it('does not count an outlet published before the 6-hour window ending at now', () => {
        const result = evaluateMarketIssue(
            input({
                articles: [
                    { outlet: 'A', publishedAt: '2026-12-10T05:59:00Z' },
                    { outlet: 'B', publishedAt: '2026-12-10T08:00:00Z' },
                    { outlet: 'C', publishedAt: '2026-12-10T11:00:00Z' },
                ],
            })
        );

        expect(result.verdict).toBe('reject');
        expect(result.reasons).toEqual(['outlets_below_minimum:2']);
    });

    it('confirms a slow start: one outlet a day early, then three outlets inside the last 6 hours (the 41-article Fed cluster)', () => {
        const preview = Array.from({ length: 38 }, (_, i) => ({
            outlet: 'FX Street',
            publishedAt: new Date(
                Date.parse('2026-12-09T09:00:00Z') + i * 20 * 60_000
            ).toISOString(),
        }));
        const articles: MarketIssueArticle[] = [
            ...preview,
            { outlet: 'Reuters', publishedAt: '2026-12-10T09:00:00Z' },
            { outlet: 'CNBC', publishedAt: '2026-12-10T09:30:00Z' },
            { outlet: 'Bloomberg', publishedAt: '2026-12-10T10:00:00Z' },
        ];
        expect(articles).toHaveLength(41);

        const result = evaluateMarketIssue(input({ articles }));

        expect(result.verdict).toBe('pass');
        expect(result.reasons).toContain('outlets_confirmed:3');
    });

    it('stops counting an outlet once it falls out of the window as now moves on', () => {
        const articles: MarketIssueArticle[] = [
            { outlet: 'A', publishedAt: '2026-12-10T08:00:00Z' },
            { outlet: 'B', publishedAt: '2026-12-10T08:30:00Z' },
            { outlet: 'C', publishedAt: '2026-12-10T09:00:00Z' },
        ];

        expect(
            evaluateMarketIssue(
                input({ articles, now: '2026-12-10T14:00:00Z' })
            ).reasons[0]
        ).toBe('outlets_confirmed:3');
        expect(
            evaluateMarketIssue(
                input({ articles, now: '2026-12-10T14:01:00Z' })
            ).reasons[0]
        ).toBe('outlets_below_minimum:2');
    });

    it('ignores articles dated after now, unreadable times and blank outlets', () => {
        const result = evaluateMarketIssue(
            input({
                articles: [
                    ...THREE_OUTLETS.slice(0, 2),
                    { outlet: 'Future', publishedAt: '2026-12-10T13:00:00Z' },
                    { outlet: 'Broken', publishedAt: 'not a date' },
                    { outlet: '  ', publishedAt: '2026-12-10T09:00:00Z' },
                ],
            })
        );

        expect(result.reasons).toEqual(['outlets_below_minimum:2']);
    });

    it('rejects a live issue in a coverage lull and holds its stage', () => {
        const result = evaluateMarketIssue(
            input({
                articles: THREE_OUTLETS.slice(0, 1),
                previous: { stage: 'escalate', peak: 2 },
            })
        );

        expect(result.verdict).toBe('reject');
        expect(result.stage).toBe('escalate');
        expect(result.stageChanged).toBe(false);
    });

    it('rejects an empty cluster', () => {
        expect(evaluateMarketIssue(input({ articles: [] })).reasons).toEqual([
            'outlets_below_minimum:0',
        ]);
    });

    it('also requires three outlets for a scheduled event', () => {
        const result = evaluateMarketIssue(
            input({ scheduled: true, articles: THREE_OUTLETS.slice(0, 1) })
        );

        expect(result.verdict).toBe('reject');
    });
});

describe('evaluateMarketIssue: reaction gate', () => {
    // Just under and exactly at each threshold; us10y is in basis points, vix only counts upward.
    const T = MARKET_ISSUE_THRESHOLDS.reaction;
    // kospi and kosdaq are read for market 'kr' only (evaluateMarketIssueKr.test.ts)
    const metrics = (Object.keys(T) as MarketIssueReactionMetric[]).filter(
        metric => !MARKET_ISSUE_KR_ONLY_METRICS.includes(metric)
    );

    it.each(metrics)(
        '%s passes at its threshold and fails just under it',
        metric => {
            const at = evaluateMarketIssue(
                input({ reactions: [{ metric, value: T[metric] }] })
            );
            const under = evaluateMarketIssue(
                input({ reactions: [{ metric, value: T[metric] * 0.99 }] })
            );

            expect(at.verdict).toBe('pass');
            expect(at.reasons).toContain('reaction_over_threshold');
            expect(under.verdict).toBe('reject');
            expect(under.reasons).toContain('reaction_below_threshold');
        }
    );

    it.each(metrics.filter(metric => metric !== 'vix'))(
        '%s counts a fall as much as a rise',
        metric => {
            const result = evaluateMarketIssue(
                input({ reactions: [{ metric, value: -T[metric] * 2 }] })
            );

            expect(result.verdict).toBe('pass');
        }
    );

    it('does not count a VIX fall', () => {
        const result = evaluateMarketIssue(
            input({ reactions: [{ metric: 'vix', value: -25 }] })
        );

        expect(result.verdict).toBe('reject');
        expect(result.strength).toBe(0);
    });

    it('rejects when there is no reaction at all', () => {
        expect(evaluateMarketIssue(input({ reactions: [] })).verdict).toBe(
            'reject'
        );
    });

    it('ignores a non-finite value', () => {
        const result = evaluateMarketIssue(
            input({ reactions: [{ metric: 'wti', value: Number.NaN }] })
        );

        expect(result.verdict).toBe('reject');
        expect(result.strength).toBe(0);
    });

    it('takes the strongest of several reactions as the strength', () => {
        const result = evaluateMarketIssue(
            input({
                reactions: [
                    { metric: 'index_futures', value: -0.35 },
                    { metric: 'gold', value: 3 },
                    { metric: 'us10y', value: 4 },
                ],
            })
        );

        expect(result.verdict).toBe('pass');
        expect(result.strength).toBeCloseTo(2);
    });
});

describe('evaluateMarketIssue: replacements for the reaction gate', () => {
    const NO_REACTION = { reactions: [] };

    it('lets a scheduled event pass without a reaction', () => {
        const result = evaluateMarketIssue(
            input({ ...NO_REACTION, scheduled: true, topic: 'monetary_policy' })
        );

        expect(result.verdict).toBe('pass');
        expect(result.reasons).toContain('scheduled_event');
    });

    it('lets a scheduled event pass while markets are closed', () => {
        expect(
            evaluateMarketIssue(
                input({ ...NO_REACTION, scheduled: true, marketsClosed: true })
            ).verdict
        ).toBe('pass');
    });

    it('lets market_structure pass on an official source without a reaction', () => {
        const result = evaluateMarketIssue(
            input({
                ...NO_REACTION,
                topic: 'market_structure',
                officialSource: true,
            })
        );

        expect(result.verdict).toBe('pass');
        expect(result.reasons).toContain('official_source');
    });

    it('rejects market_structure without an official source and without a reaction', () => {
        expect(
            evaluateMarketIssue(
                input({ ...NO_REACTION, topic: 'market_structure' })
            ).verdict
        ).toBe('reject');
    });

    it('does not give an official source to any other topic', () => {
        expect(
            evaluateMarketIssue(
                input({ ...NO_REACTION, topic: 'fiscal', officialSource: true })
            ).verdict
        ).toBe('reject');
    });

    describe('macro surprise', () => {
        const surprise = (
            indicator: 'cpi_mom' | 'nfp' | 'unemployment',
            diff: number
        ) =>
            evaluateMarketIssue(
                input({
                    ...NO_REACTION,
                    topic: 'macro_surprise',
                    surprise: { indicator, diff },
                })
            );

        it.each([
            ['cpi_mom', 0.2],
            ['cpi_mom', -0.2],
            ['nfp', 75],
            ['nfp', -120],
            ['unemployment', 0.2],
            ['unemployment', -0.3],
        ] as const)('%s %s passes', (indicator, diff) => {
            const result = surprise(indicator, diff);

            expect(result.verdict).toBe('pass');
            expect(result.reasons).toContain('surprise_over_threshold');
        });

        it.each([
            ['cpi_mom', 0.1],
            ['nfp', 74],
            ['unemployment', -0.1],
        ] as const)('%s %s is below the threshold', (indicator, diff) => {
            expect(surprise(indicator, diff).verdict).toBe('reject');
        });

        it('treats 0.3 - 0.1 as the 0.2 threshold despite float error', () => {
            expect(surprise('cpi_mom', 0.3 - 0.1).verdict).toBe('pass');
        });

        it('lets a small surprise still pass on a reaction', () => {
            const result = evaluateMarketIssue(
                input({
                    topic: 'macro_surprise',
                    surprise: { indicator: 'cpi_mom', diff: 0.1 },
                })
            );

            expect(result.reasons).toContain('reaction_over_threshold');
        });

        it('ignores a surprise on another topic', () => {
            expect(
                evaluateMarketIssue(
                    input({
                        ...NO_REACTION,
                        topic: 'monetary_policy',
                        surprise: { indicator: 'nfp', diff: 500 },
                    })
                ).verdict
            ).toBe('reject');
        });
    });
});

describe('evaluateMarketIssue: closed markets', () => {
    const closed = (overrides: Partial<EvaluateMarketIssueInput>) =>
        evaluateMarketIssue(input({ marketsClosed: true, ...overrides }));

    it('keeps the cluster a candidate when no reaction can be measured', () => {
        const result = closed({ reactions: [] });

        expect(result.verdict).toBe('candidate');
        expect(result.reasons).toContain('markets_closed_awaiting_open');
        expect(result.stageChanged).toBe(false);
    });

    it('ignores a reaction of a closed market and stays a candidate', () => {
        const result = closed({
            reactions: [{ metric: 'index_futures', value: -3 }],
        });

        expect(result.verdict).toBe('candidate');
        expect(result.strength).toBe(0);
    });

    it('passes on BTC alone', () => {
        const result = closed({
            reactions: [
                { metric: 'index_futures', value: 0 },
                { metric: 'btc', value: -4.5 },
            ],
        });

        expect(result.verdict).toBe('pass');
        expect(result.stage).toBe('start');
    });

    it('stays a candidate when BTC is under its threshold', () => {
        expect(
            closed({ reactions: [{ metric: 'btc', value: 3.9 }] }).verdict
        ).toBe('candidate');
    });

    it('still rejects on a failed topic or confirmation gate', () => {
        expect(closed({ topic: 'other' }).verdict).toBe('reject');
        expect(closed({ articles: [] }).verdict).toBe('reject');
    });
});

describe('evaluateMarketIssue: stage', () => {
    it('starts a first pass and reports the change', () => {
        const result = evaluateMarketIssue(input());

        expect(result).toMatchObject({
            verdict: 'pass',
            stage: 'start',
            stageChanged: true,
        });
        expect(result.reasons).toContain('stage_start');
    });

    it('reports the strength as a multiple of the threshold', () => {
        expect(
            evaluateMarketIssue(
                input({ reactions: [{ metric: 'wti', value: 6 }] })
            ).strength
        ).toBeCloseTo(2);
    });

    const withPrevious = (
        stage: 'start' | 'escalate' | 'ease' | 'end',
        peak: number,
        reactions: EvaluateMarketIssueInput['reactions'],
        overrides: Partial<EvaluateMarketIssueInput> = {}
    ) =>
        evaluateMarketIssue(
            input({ previous: { stage, peak }, reactions, ...overrides })
        );

    it('escalates when the strength reaches 1.5 times the peak', () => {
        // peak 1.2 (index futures -0.84%), now 1.8 (-1.26%) = exactly 1.5x
        const result = withPrevious('start', 1.2, [
            { metric: 'index_futures', value: -1.26 },
        ]);

        expect(result).toMatchObject({
            verdict: 'pass',
            stage: 'escalate',
            stageChanged: true,
        });
        expect(result.reasons).toContain('stage_escalate');
    });

    it('does not escalate just under 1.5 times the peak', () => {
        const result = withPrevious('start', 1.2, [
            { metric: 'index_futures', value: -1.2 },
        ]);

        expect(result).toMatchObject({ stage: 'start', stageChanged: false });
    });

    it('stays escalated without reporting a new change', () => {
        const result = withPrevious('escalate', 1.2, [
            { metric: 'index_futures', value: -2 },
        ]);

        expect(result).toMatchObject({
            stage: 'escalate',
            stageChanged: false,
        });
        expect(result.reasons).not.toContain('stage_escalate');
    });

    it('eases when the strength falls below half the peak, even under the pass threshold', () => {
        // peak 2, now 0.6 (index futures 0.42%): below 1 so the gate would fail for a new issue
        const result = withPrevious('escalate', 2, [
            { metric: 'index_futures', value: 0.42 },
        ]);

        expect(result).toMatchObject({
            verdict: 'pass',
            stage: 'ease',
            stageChanged: true,
        });
        expect(result.reasons).toEqual([
            'outlets_confirmed:3',
            'continuing_issue',
            'stage_ease',
        ]);
    });

    it('does not ease at exactly half the peak', () => {
        const result = withPrevious('start', 2, [
            { metric: 'index_futures', value: 0.7 },
        ]);

        expect(result).toMatchObject({ stage: 'start', stageChanged: false });
    });

    it('eases on no reaction at all', () => {
        expect(withPrevious('start', 1.5, [])).toMatchObject({
            stage: 'ease',
            stageChanged: true,
        });
    });

    it('stays eased while the strength sits between half and 1.5 times the peak', () => {
        expect(
            withPrevious('ease', 2, [{ metric: 'index_futures', value: 1.05 }])
        ).toMatchObject({ stage: 'ease', stageChanged: false });
    });

    it('can escalate again from ease', () => {
        expect(
            withPrevious('ease', 1, [{ metric: 'index_futures', value: 1.05 }])
        ).toMatchObject({ stage: 'escalate', stageChanged: true });
    });

    it('does not ease while markets are closed, but BTC can still escalate', () => {
        const quiet = withPrevious('start', 2, [], { marketsClosed: true });
        const btc = withPrevious('start', 1, [{ metric: 'btc', value: 8 }], {
            marketsClosed: true,
        });

        expect(quiet).toMatchObject({ stage: 'start', stageChanged: false });
        expect(btc).toMatchObject({ stage: 'escalate', stageChanged: true });
    });

    it('treats a zero peak (a scheduled event) as escalating only from a full-threshold reaction', () => {
        const calm = withPrevious('start', 0, []);
        const hot = withPrevious('start', 0, [
            { metric: 'index_futures', value: 0.8 },
        ]);

        expect(calm).toMatchObject({ stage: 'start', stageChanged: false });
        expect(hot).toMatchObject({ stage: 'escalate', stageChanged: true });
    });

    it('starts over when an ended issue passes again with a reaction', () => {
        const result = withPrevious('end', 2, [
            { metric: 'index_futures', value: -0.9 },
        ]);

        expect(result).toMatchObject({
            verdict: 'pass',
            stage: 'start',
            stageChanged: true,
        });
        expect(result.reasons).toContain('reaction_over_threshold');
        expect(result.reasons).not.toContain('continuing_issue');
    });

    it('rejects an ended issue that reappears on outlets alone', () => {
        expect(withPrevious('end', 2, [])).toMatchObject({
            verdict: 'reject',
            stage: 'end',
            stageChanged: false,
        });
    });

    it('keeps an ended issue a candidate while markets are closed', () => {
        expect(
            withPrevious('end', 2, [], { marketsClosed: true })
        ).toMatchObject({ verdict: 'candidate', stage: 'end' });
    });

    it('never returns end', () => {
        const stages = [
            withPrevious('start', 1, []),
            withPrevious('ease', 1, []),
            withPrevious('escalate', 1, []),
        ].map(result => result.stage);

        expect(stages).not.toContain('end');
    });

    it('holds the previous stage on a rejected continuing issue', () => {
        const result = withPrevious('escalate', 2, [], { articles: [] });

        expect(result).toMatchObject({
            verdict: 'reject',
            stage: 'escalate',
            stageChanged: false,
        });
    });
});

describe('evaluateMarketIssue: crypto topic', () => {
    const crypto = (
        reactions: EvaluateMarketIssueInput['reactions'],
        extra = {}
    ) => input({ topic: 'crypto', reactions, ...extra });
    const T = MARKET_ISSUE_THRESHOLDS;

    it('uses a BTC threshold of 5 percent', () => {
        expect(T.cryptoBtcReaction).toBe(5);
    });

    it('passes on a BTC move of exactly the threshold in either direction', () => {
        for (const value of [5, -5]) {
            const result = evaluateMarketIssue(
                crypto([{ metric: 'btc', value }])
            );
            expect(result.verdict).toBe('pass');
            expect(result.strength).toBeCloseTo(1);
            expect(result.reasons).toContain('reaction_over_threshold');
        }
    });

    it('rejects a BTC move between the generic btc threshold (4) and the crypto one (5)', () => {
        const result = evaluateMarketIssue(
            crypto([{ metric: 'btc', value: -4.5 }])
        );

        expect(result.verdict).toBe('reject');
        expect(result.reasons).toContain('reaction_below_threshold');
    });

    it('reads no other metric: an equity move of the same hour cannot confirm it', () => {
        const result = evaluateMarketIssue(
            crypto([
                { metric: 'index_futures', value: -3 },
                { metric: 'vix', value: 40 },
                { metric: 'btc', value: 1 },
            ])
        );

        expect(result.verdict).toBe('reject');
        expect(result.strength).toBeCloseTo(0.2);
    });

    it('is never a candidate while markets are closed: BTC trades around the clock', () => {
        const flat = evaluateMarketIssue(
            crypto([{ metric: 'btc', value: 1 }], { marketsClosed: true })
        );
        const moved = evaluateMarketIssue(
            crypto([{ metric: 'btc', value: -10 }], { marketsClosed: true })
        );

        expect(flat.verdict).toBe('reject');
        expect(moved.verdict).toBe('pass');
    });

    it('still needs three outlets', () => {
        const result = evaluateMarketIssue(
            crypto([{ metric: 'btc', value: -10 }], {
                articles: THREE_OUTLETS.slice(0, 2),
            })
        );

        expect(result.reasons).toEqual(['outlets_below_minimum:2']);
    });

    it('judges ease while markets are closed, since BTC is measured', () => {
        const result = evaluateMarketIssue(
            crypto([{ metric: 'btc', value: 2 }], {
                marketsClosed: true,
                previous: { stage: 'start', peak: 2 },
            })
        );

        expect(result.stage).toBe('ease');
    });
});

describe('evaluateMarketIssue: thresholds override', () => {
    const base = input({
        reactions: [{ metric: 'index_futures', value: 0.5 }],
    });

    it('uses the constants without an override', () => {
        expect(evaluateMarketIssue(base).verdict).toBe('reject');
    });

    it('lowers one reaction threshold and keeps the rest', () => {
        const result = evaluateMarketIssue(base, {
            reaction: { index_futures: 0.4 },
        });

        expect(result.verdict).toBe('pass');
        expect(result.strength).toBeCloseTo(1.25);
        expect(
            evaluateMarketIssue(
                input({ reactions: [{ metric: 'gold', value: 1.4 }] }),
                { reaction: { index_futures: 0.4 } }
            ).verdict
        ).toBe('reject');
    });

    it('overrides the outlet minimum and the window length', () => {
        expect(
            evaluateMarketIssue(
                input({ articles: THREE_OUTLETS.slice(0, 2) }),
                { minOutlets: 2 }
            ).verdict
        ).toBe('pass');
        expect(
            evaluateMarketIssue(input(), { outletWindowHours: 3 }).reasons[0]
        ).toBe('outlets_below_minimum:1');
    });

    it('overrides the surprise and stage ratios, and an undefined value keeps the default', () => {
        const surprise = input({
            topic: 'macro_surprise',
            reactions: [],
            surprise: { indicator: 'nfp', diff: 50 },
        });

        expect(evaluateMarketIssue(surprise).verdict).toBe('reject');
        expect(
            evaluateMarketIssue(surprise, { surprise: { nfp: 40 } }).verdict
        ).toBe('pass');
        expect(
            evaluateMarketIssue(surprise, { surprise: { nfp: undefined } })
                .verdict
        ).toBe('reject');
        const continuing = input({ previous: { stage: 'start', peak: 1 } });
        expect(evaluateMarketIssue(continuing).stage).toBe('start');
        expect(
            evaluateMarketIssue(continuing, { escalateRatio: 1.2 }).stage
        ).toBe('escalate');
    });

    it('leaves the exported constants untouched', () => {
        const before = JSON.stringify(MARKET_ISSUE_THRESHOLDS);
        evaluateMarketIssue(base, { minOutlets: 1, reaction: { vix: 1 } });

        expect(JSON.stringify(MARKET_ISSUE_THRESHOLDS)).toBe(before);
    });
});

describe('evaluateMarketIssue: unreadable now', () => {
    it('anchors the window on the newest article', () => {
        const result = evaluateMarketIssue(input({ now: 'garbage' }));

        expect(result.reasons[0]).toBe('outlets_confirmed:3');
    });
});
