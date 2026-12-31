import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { peekAnalysisCache } from '@/application/market/peekAnalysisCache';
import {
    runAnalysis,
    runAnalysisForOverall,
} from '@/application/market/runAnalysis';
import type { SubmitAnalysisOptions } from '@/application/market/types';
import type { CacheProvider } from '@/domain/ports/cache';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import { US_EQUITY_SESSION } from '@/domain/session';
import type {
    AssembledPromptRecord,
    Bar,
    InstrumentKind,
    MarketEvent,
} from '@/domain/types';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');

/** What the cache key carries and what a result keeps, with the real prompt, key and normalizer. */

const mockCallAnalysisAi = callAnalysisAi as Mock;
const NOW = new Date('2026-12-22T17:02:00Z');
const LAST_BAR_MS = Date.UTC(2026, 11, 22);
const DAY_MS = 86_400_000;
const BARS: Bar[] = Array.from({ length: 420 }, (_, i) => {
    const close = 100 + i * 0.2 + Math.sin(i / 9) * 12;
    return {
        time: (LAST_BAR_MS - (419 - i) * DAY_MS) / 1000,
        open: close - Math.cos(i / 5),
        high: close + 2,
        low: close - 2,
        close,
        volume: 1_000_000 + (i % 7) * 50_000,
    };
});
const provider: MarketDataProvider = {
    getBars: async () => BARS,
    getQuote: async () => null,
};
const ANSWER = JSON.stringify({
    summary: '상승 추세가 이어지고 있어요.',
    // A value the model invents must never reach the result.
    instrumentNotice: 'inverse_etf',
    keyLevels: {
        support: [{ price: 170, reason: '최근 저점' }],
        resistance: [],
    },
});

const event: MarketEvent = {
    publishedAt: new Date('2026-12-22T14:30:00Z'),
    category: 'guidance',
    sentiment: 'bearish',
    impact: 'high',
};

let store: Map<string, unknown>;
let cache: CacheProvider;

type RunFn = typeof runAnalysis | typeof runAnalysisForOverall;

/** One run over the shared store, with the prompt it sent (`undefined` on a cache hit). */
async function run(
    options: Partial<SubmitAnalysisOptions> = {},
    runFn: RunFn = runAnalysis
) {
    const onPromptAssembled = vi.fn<(record: AssembledPromptRecord) => void>();
    const outcome = await runFn('TEST', 'Test Co', '1Day', false, undefined, {
        marketDataProvider: provider,
        session: US_EQUITY_SESSION,
        cache,
        onPromptAssembled,
        ...options,
    });
    if (outcome.status !== 'done' && outcome.status !== 'cached')
        throw new Error(`unexpected ${outcome.status}`);
    return {
        status: outcome.status,
        result: outcome.result,
        prompt: onPromptAssembled.mock.lastCall?.[0].dynamic,
    };
}

/** The keys one fresh run writes, and its prompt. */
async function freshRun(options: Partial<SubmitAnalysisOptions>) {
    store.clear();
    const { prompt } = await run(options);
    return { keys: [...store.keys()].toSorted(), prompt };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    store = new Map();
    cache = {
        get: async <T>(key: string) => (store.get(key) ?? null) as T | null,
        set: async (key, value) => {
            store.set(key, JSON.parse(JSON.stringify(value)));
        },
        delete: async key => {
            store.delete(key);
        },
    };
    vi.mocked(loadSkillsCached).mockResolvedValue({
        skills: [],
        skillsDegraded: false,
    });
    mockCallAnalysisAi.mockResolvedValue(ANSWER);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('what stays out of the cache key', () => {
    it('a headline changes the prompt, not the key', async () => {
        const plain = await freshRun({ marketEvents: [event] });
        const titled = await freshRun({
            marketEvents: [{ ...event, headline: 'Outlook cut' }],
        });
        expect(titled.keys).toEqual(plain.keys);
        expect(plain.prompt).not.toContain('Outlook cut');
        expect(titled.prompt).toContain('high impact — "Outlook cut"');
    });

    it('fresh events change the prompt, not the key', async () => {
        const plain = await freshRun({});
        const fresh = await freshRun({ freshMarketEvents: [event] });
        expect(plain.keys).toHaveLength(2);
        expect(fresh.keys).toEqual(plain.keys);
        expect(plain.prompt).not.toContain('## Market Events');
        expect(fresh.prompt).toContain(
            '- 0 bars ago (2026-12-22 00:00): guidance, bearish, high impact'
        );
    });

    it('an entry is served as it was written when a fresh event arrives later', async () => {
        await run();
        const later = await run({ freshMarketEvents: [event] });
        expect(later.status).toBe('cached');
        expect(mockCallAnalysisAi).toHaveBeenCalledTimes(1);
    });

    it('an earnings date inside the horizon prints with the instant of the run, outside the key', async () => {
        const plain = await freshRun({});
        const scheduled = await freshRun({ earningsDates: ['2026-12-29'] });
        expect(scheduled.keys).toEqual(plain.keys);
        expect(scheduled.prompt).toContain(
            '## Company Schedule\n- Earnings report: 2026-12-29 (Tuesday).'
        );
    });

    it("a fund's multiple and underlying", async () => {
        const three = await freshRun({
            instrument: { kind: 'leveraged_etf', leverage: 3 },
        });
        const two = await freshRun({
            instrument: { kind: 'leveraged_etf', leverage: 2, tracks: 'X' },
        });
        expect(two.keys).toEqual(three.keys);
        expect(two.prompt).not.toBe(three.prompt);
    });
});

describe('riskLevel', () => {
    it('ignores fresh events, on a sell-off chart whose verdict they hold back', async () => {
        const falling = BARS.map((bar, i) => {
            const close = i === BARS.length - 1 ? 270 : 100 + i * 0.5;
            return {
                ...bar,
                open: close,
                high: close + 1,
                low: close - 1,
                close,
            };
        });
        const riskOf = async (options: Partial<SubmitAnalysisOptions>) => {
            store.clear();
            const { result, prompt } = await run(
                {
                    marketDataProvider: {
                        ...provider,
                        getBars: async () => falling,
                    },
                    ...options,
                },
                runAnalysisForOverall
            );
            return { risk: result.riskLevel, prompt };
        };
        const plain = await riskOf({});
        const fresh = await riskOf({ freshMarketEvents: [event] });
        const keyed = await riskOf({ marketEvents: [event] });
        expect(plain.prompt).toContain('Entry verdict (computed): enter');
        expect(fresh.prompt).toContain('Entry verdict (computed): none');
        expect(fresh.risk).toBe(plain.risk);
        // The same event in the keyed list does move the grade, so the check can fail.
        expect(keyed.risk).not.toBe(plain.risk);
    });
});

describe('the instrument kind', () => {
    it('is the last segment of both keys, and adds nothing for a stock', async () => {
        const plain = await freshRun({});
        const stock = await freshRun({ instrument: { kind: 'stock' } });
        const etf = await freshRun({ instrument: { kind: 'etf' } });
        expect(stock).toEqual(plain);
        expect(etf.keys).toEqual(plain.keys.map(key => `${key}:inst=etf`));
    });

    it.each([
        ['etf', 'etf'],
        ['etn', 'etf'],
        ['leveraged_etf', 'leveraged_etf'],
        ['inverse_etf', 'inverse_etf'],
        ['stock', null],
        ['crypto', null],
        [undefined, null],
    ] as [InstrumentKind | undefined, string | null][])(
        '%s: the miss, the hit, the peek and the overall reuse all say %s',
        async (kind, notice) => {
            const options =
                kind === undefined ? {} : { instrument: { kind } as const };
            const miss = await run(options);
            const hit = await run(options);
            expect([miss.status, hit.status]).toEqual(['done', 'cached']);
            expect(miss.result.instrumentNotice).toBe(notice);
            expect(hit.result.instrumentNotice).toBe(notice);

            const peeked = await peekAnalysisCache(
                'TEST',
                '1Day',
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                { cache, instrumentKind: kind }
            );
            expect(peeked?.result.instrumentNotice).toBe(notice);

            // A new keyed event misses the exact key, so overall reads the peek pointer.
            const reused = await run(
                { ...options, marketEvents: [event] },
                runAnalysisForOverall
            );
            expect(reused.status).toBe('cached');
            expect(reused.result.instrumentNotice).toBe(notice);
        }
    );

    it("a read that gives the kind alone gets the writer's notice, on the run and on the peek", async () => {
        await run({ instrument: { kind: 'etf', leverage: 3 } });
        const hit = await run({ instrument: { kind: 'etf' } });
        expect(hit.status).toBe('cached');
        expect(hit.result.instrumentNotice).toBe('leveraged_etf');
        const peeked = await peekAnalysisCache(
            'TEST',
            '1Day',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { cache, instrumentKind: 'etf' }
        );
        expect(peeked?.result.instrumentNotice).toBe('leveraged_etf');
    });

    it('a peek by kind keeps the notice the multiple of a note decided', async () => {
        await run({ instrument: { kind: 'etn', leverage: 3 } });
        const peeked = await peekAnalysisCache(
            'TEST',
            '1Day',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { cache, instrumentKind: 'etn' }
        );
        expect(peeked?.result.instrumentNotice).toBe('leveraged_etf');
    });

    it('fills the notice of an entry stored without the field', async () => {
        const options = { instrument: { kind: 'etf' } } as const;
        await run(options);
        store.forEach((value, key) => {
            const { instrumentNotice: _, ...old } = value as Record<
                string,
                unknown
            >;
            store.set(key, old);
        });
        const hit = await run(options);
        expect(hit.status).toBe('cached');
        expect(hit.result.instrumentNotice).toBe('etf');
        const peeked = await peekAnalysisCache(
            'TEST',
            '1Day',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { cache, instrumentKind: 'etf' }
        );
        expect(peeked?.result.instrumentNotice).toBe('etf');
    });

    it('a peek that does not name the kind misses the entry of a fund', async () => {
        await run({ instrument: { kind: 'etf' } });
        expect(
            await peekAnalysisCache(
                'TEST',
                '1Day',
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                { cache }
            )
        ).toBeNull();
    });
});
