import { describe, expect, it } from 'vitest';
import {
    MARKET_ISSUE_KR_ONLY_METRICS,
    MARKET_ISSUE_KR_REACTION_THRESHOLDS,
    MARKET_ISSUE_SCHEDULED_EVENT_NAMES,
    MARKET_ISSUE_THRESHOLDS,
} from '@/domain/marketIssue/constants';
import { evaluateMarketIssue } from '@/domain/marketIssue/evaluateMarketIssue';
import { isScheduledMarketEvent } from '@/domain/marketIssue/isScheduledMarketEvent';
import { resolveMarketIssueThresholds } from '@/domain/marketIssue/resolveThresholds';
import type {
    EvaluateMarketIssueInput,
    MarketIssueReaction,
} from '@/domain/marketIssue/types';

const NOW = '2026-12-11T03:00:00Z';

function input(
    reactions: readonly MarketIssueReaction[],
    overrides: Partial<EvaluateMarketIssueInput> = {}
): EvaluateMarketIssueInput {
    return {
        topic: 'monetary_policy',
        scheduled: false,
        officialSource: false,
        articles: [
            { outlet: '연합뉴스', publishedAt: '2026-12-11T01:00:00Z' },
            { outlet: '한국경제', publishedAt: '2026-12-11T01:10:00Z' },
            { outlet: '매일경제', publishedAt: '2026-12-11T01:20:00Z' },
        ],
        reactions,
        marketsClosed: false,
        now: NOW,
        ...overrides,
    };
}

describe('Korean thresholds', () => {
    it('lays the Korean reaction values over the U.S. ones and leaves the rest alone', () => {
        const kr = resolveMarketIssueThresholds(undefined, 'kr');
        expect(kr.reaction).toEqual({
            ...MARKET_ISSUE_THRESHOLDS.reaction,
            kospi: 1,
            kosdaq: 1.5,
            index_futures: 0.8,
            usdkrw: 0.5,
        });
        expect(kr.minOutlets).toBe(MARKET_ISSUE_THRESHOLDS.minOutlets);
        expect(MARKET_ISSUE_KR_REACTION_THRESHOLDS).toEqual({
            kospi: 1,
            kosdaq: 1.5,
            index_futures: 0.8,
            usdkrw: 0.5,
        });
    });

    it('returns the constant itself for a U.S. call without overrides', () => {
        expect(resolveMarketIssueThresholds()).toBe(MARKET_ISSUE_THRESHOLDS);
        expect(resolveMarketIssueThresholds(undefined, 'us')).toBe(
            MARKET_ISSUE_THRESHOLDS
        );
    });

    it('lets caller overrides win over the Korean base', () => {
        const kr = resolveMarketIssueThresholds(
            { reaction: { kospi: 3 } },
            'kr'
        );
        expect(kr.reaction.kospi).toBe(3);
        expect(kr.reaction.usdkrw).toBe(0.5);
    });
});

describe('evaluateMarketIssue with market kr', () => {
    it('passes on a KOSPI move at the Korean threshold that the U.S. gate would not read', () => {
        const reactions = [{ metric: 'kospi' as const, value: -1.0 }];
        const kr = evaluateMarketIssue(input(reactions, { market: 'kr' }));
        expect(kr.verdict).toBe('pass');
        expect(kr.strength).toBeCloseTo(1);
        expect(kr.reasons).toContain('reaction_over_threshold');

        const us = evaluateMarketIssue(input(reactions));
        expect(us.verdict).toBe('reject');
        expect(us.strength).toBe(0);
        const usExplicit = evaluateMarketIssue(
            input(reactions, { market: 'us' })
        );
        expect(usExplicit.verdict).toBe('reject');
    });

    it('rejects a KOSPI move just under the threshold', () => {
        const result = evaluateMarketIssue(
            input([{ metric: 'kospi', value: 0.9 }], { market: 'kr' })
        );
        expect(result.verdict).toBe('reject');
        expect(result.reasons).toContain('reaction_below_threshold');
    });

    it('reads KOSDAQ at 1.5%', () => {
        expect(
            evaluateMarketIssue(
                input([{ metric: 'kosdaq', value: 1.4 }], { market: 'kr' })
            ).verdict
        ).toBe('reject');
        expect(
            evaluateMarketIssue(
                input([{ metric: 'kosdaq', value: -1.5 }], { market: 'kr' })
            ).verdict
        ).toBe('pass');
    });

    it('passes a won move of 0.5% for Korea where the U.S. threshold of 0.7% would not', () => {
        const reactions = [{ metric: 'usdkrw' as const, value: 0.55 }];
        expect(
            evaluateMarketIssue(input(reactions, { market: 'kr' })).verdict
        ).toBe('pass');
        expect(evaluateMarketIssue(input(reactions)).verdict).toBe('reject');
    });

    it('reads KOSPI 200 futures at 0.8%, a notch above the U.S. 0.7%', () => {
        const atKr = [{ metric: 'index_futures' as const, value: 0.8 }];
        expect(evaluateMarketIssue(input(atKr, { market: 'kr' })).verdict).toBe(
            'pass'
        );
        const between = [{ metric: 'index_futures' as const, value: 0.75 }];
        expect(
            evaluateMarketIssue(input(between, { market: 'kr' })).verdict
        ).toBe('reject');
        expect(evaluateMarketIssue(input(between)).verdict).toBe('pass');
    });

    it('passes every Korean metric at its own threshold and fails just under it', () => {
        const kr = resolveMarketIssueThresholds(undefined, 'kr').reaction;
        for (const metric of Object.keys(kr) as (keyof typeof kr)[]) {
            const at = evaluateMarketIssue(
                input([{ metric, value: kr[metric] }], { market: 'kr' })
            );
            const under = evaluateMarketIssue(
                input([{ metric, value: kr[metric] * 0.99 }], { market: 'kr' })
            );
            expect([metric, at.verdict]).toEqual([metric, 'pass']);
            expect([metric, under.verdict]).toEqual([metric, 'reject']);
        }
    });

    it('still reads the global metrics at the shared values', () => {
        expect(
            evaluateMarketIssue(
                input([{ metric: 'vix', value: 10 }], { market: 'kr' })
            ).verdict
        ).toBe('pass');
    });

    it('passes a scheduled Bank of Korea meeting without a reaction', () => {
        const result = evaluateMarketIssue(
            input([], { market: 'kr', scheduled: true })
        );
        expect(result.verdict).toBe('pass');
        expect(result.reasons).toContain('scheduled_event');
    });

    it('with the markets closed reads only btc, KRX indices included', () => {
        const result = evaluateMarketIssue(
            input([{ metric: 'kospi', value: -3 }], {
                market: 'kr',
                marketsClosed: true,
            })
        );
        expect(result.verdict).toBe('candidate');
    });

    it('keeps the outlet gate', () => {
        const result = evaluateMarketIssue(
            input([{ metric: 'kospi', value: -3 }], {
                market: 'kr',
                articles: [
                    { outlet: '연합뉴스', publishedAt: '2026-12-11T01:00:00Z' },
                ],
            })
        );
        expect(result.verdict).toBe('reject');
        expect(result.reasons).toEqual(['outlets_below_minimum:1']);
    });

    it('lets the override argument tune the Korean values', () => {
        const result = evaluateMarketIssue(
            input([{ metric: 'kospi', value: 0.9 }], { market: 'kr' }),
            { reaction: { kospi: 0.9 } }
        );
        expect(result.verdict).toBe('pass');
    });

    it('ignores a non-finite Korean reaction like any other', () => {
        const result = evaluateMarketIssue(
            input([{ metric: 'kospi', value: Number.NaN }], { market: 'kr' })
        );
        expect(result.strength).toBe(0);
    });
});

describe('a U.S. evaluation does not read the Korean-only metrics', () => {
    it.each(MARKET_ISSUE_KR_ONLY_METRICS)('%s', metric => {
        const result = evaluateMarketIssue(input([{ metric, value: -9 }]));
        expect(result.strength).toBe(0);
    });
});

describe('isScheduledMarketEvent', () => {
    it.each([
        ['kr', '금융통화위원회 기준금리 결정'],
        ['kr', '금통위'],
        ['kr', 'BOK Interest Rate Decision'],
        ['kr', 'FOMC Interest Rate Decision'],
        ['us', 'FOMC Interest Rate Decision'],
        ['us', 'CPI m/m'],
        ['us', 'Nonfarm Payrolls'],
    ] as const)('%s: %s is scheduled', (market, name) => {
        expect(isScheduledMarketEvent(market, name)).toBe(true);
    });

    it.each([
        ['kr', '수출입물가지수'],
        ['kr', ''],
        ['kr', '   '],
        ['us', '금융통화위원회 기준금리 결정'],
        ['us', 'Wholesale Inventories'],
    ] as const)('%s: %j is not scheduled', (market, name) => {
        expect(isScheduledMarketEvent(market, name)).toBe(false);
    });

    it('keeps its list lower-case, since the name is lower-cased before matching', () => {
        for (const names of Object.values(MARKET_ISSUE_SCHEDULED_EVENT_NAMES)) {
            for (const name of names) expect(name).toBe(name.toLowerCase());
        }
    });
});
