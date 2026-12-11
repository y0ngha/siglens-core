import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callBriefingAi');
vi.mock('@/infrastructure/cache/redis');

import { runMacroBriefing } from '@/application/economy/runMacroBriefing';
import { peekMacroBriefingCache } from '@/application/economy/peekMacroBriefingCache';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import { callBriefingAi } from '@/application/analysis/callBriefingAi';
import { createCacheProvider } from '@/infrastructure/cache/redis';
import { MACRO_BRIEFING_CACHE_TTL } from '@/infrastructure/cache/config';
import type { EconomySnapshot } from '@/domain/types';

const mockCallBriefingAi = callBriefingAi as Mock;
const mockCreateCacheProvider = createCacheProvider as Mock;

const mockCacheGet = vi.fn();
const mockCacheSet = vi.fn();
const mockCacheProvider = {
    get: mockCacheGet,
    set: mockCacheSet,
    delete: vi.fn(),
};

const mockBriefingRaw = {
    summary: '연준 동결 기조 유지.',
    highlights: ['연방기금금리 동결'],
    regime: 'neutral',
};

const mockCachedBriefing = {
    summary: '캐시된 매크로 브리핑.',
    highlights: [],
    regime: 'risk_off',
};

const SNAP: EconomySnapshot = {
    indicators: [
        {
            name: 'federalFunds',
            latest: { date: '2026-07-01', value: 4.25 },
            previous: { date: '2026-06-01', value: 4.25 },
            trend: [],
        },
    ],
    treasury: { date: '2026-07-15', year2: 4.1, year10: 4.5 },
    calendar: [],
};

describe('runMacroBriefing', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-08-02T10:00:00.000Z'));
        mockCreateCacheProvider.mockReturnValue(mockCacheProvider);
        mockCacheGet.mockResolvedValue(null);
        mockCacheSet.mockResolvedValue(undefined);
        mockCallBriefingAi.mockResolvedValue(JSON.stringify(mockBriefingRaw));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('options.cache 주입', () => {
        const injectedGet = vi.fn();
        const injectedSet = vi.fn();
        const injectedCache = {
            get: injectedGet,
            set: injectedSet,
            delete: vi.fn(),
        };

        beforeEach(() => {
            injectedGet.mockReset();
            injectedSet.mockReset();
            injectedGet.mockResolvedValue(null);
            injectedSet.mockResolvedValue(undefined);
        });

        it('주입한 캐시에서 읽고, env 캐시는 만들지도 읽지도 않는다', async () => {
            injectedGet.mockResolvedValueOnce({
                briefing: mockCachedBriefing,
                generatedAt: '2026-08-02T10:00:00.000Z',
            });

            const result = await runMacroBriefing(SNAP, {
                cache: injectedCache,
            });

            expect(result.status).toBe('cached');
            expect(injectedGet).toHaveBeenCalledTimes(1);
            expect(mockCreateCacheProvider).not.toHaveBeenCalled();
            expect(mockCacheGet).not.toHaveBeenCalled();
            expect(mockCallBriefingAi).not.toHaveBeenCalled();
        });

        it('cache: null 이면 env 캐시로 폴백하지 않고 캐시 없이 실행한다', async () => {
            const result = await runMacroBriefing(SNAP, { cache: null });

            expect(result.status).toBe('done');
            expect(mockCreateCacheProvider).not.toHaveBeenCalled();
            expect(mockCacheGet).not.toHaveBeenCalled();
            expect(mockCacheSet).not.toHaveBeenCalled();
            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
        });
    });

    describe('cache hit', () => {
        it('cache hit → callBriefingAi NOT called, returns {status:"cached"}', async () => {
            mockCacheGet.mockResolvedValueOnce({
                briefing: mockCachedBriefing,
                generatedAt: '2026-08-02T10:00:00.000Z',
            });

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('cached');
            expect(mockCallBriefingAi).not.toHaveBeenCalled();
        });

        it('briefing == null인 envelope은 cache miss로 처리하고 LLM을 태운다', async () => {
            mockCacheGet.mockResolvedValueOnce({
                briefing: null,
                generatedAt: '2026-08-02T10:00:00.000Z',
            });

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('done');
            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
        });

        it('캐시 히트 시 generatedAt을 그대로 반환한다', async () => {
            const generatedAt = '2026-08-02T10:00:00.000Z';
            mockCacheGet.mockResolvedValueOnce({
                briefing: mockCachedBriefing,
                generatedAt,
            });

            const result = await runMacroBriefing(SNAP);

            if (result.status === 'cached') {
                expect(result.generatedAt).toBe(generatedAt);
            }
        });
    });

    describe('cache miss → LLM', () => {
        it('callBriefingAi를 1회 호출하고 done을 반환한다', async () => {
            const result = await runMacroBriefing(SNAP);

            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
            expect(result.status).toBe('done');
        });

        it('signal을 callBriefingAi에 그대로 전달한다', async () => {
            const controller = new AbortController();

            await runMacroBriefing(SNAP, { signal: controller.signal });

            expect(mockCallBriefingAi).toHaveBeenCalledWith(
                expect.objectContaining({ signal: controller.signal })
            );
        });

        it('결과를 MACRO_BRIEFING_CACHE_TTL로 캐시에 기록한다', async () => {
            await runMacroBriefing(SNAP);

            expect(mockCacheSet).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    briefing: expect.any(Object),
                    generatedAt: expect.any(String),
                }),
                MACRO_BRIEFING_CACHE_TTL
            );
        });
    });

    describe('regime은 코드가 정한 값으로 덮어쓴다', () => {
        const SLOWDOWN_SNAP: EconomySnapshot = {
            indicators: [
                {
                    name: 'totalNonfarmPayroll',
                    latest: { date: '2026-09-01', value: 158_990 },
                    previous: { date: '2026-08-01', value: 159_015 },
                    trend: [],
                },
            ],
            treasury: null,
            calendar: [],
        };

        it('모델이 expansion을 써도 done 결과와 캐시에 쓰는 값 모두 계산된 slowdown이다', async () => {
            mockCallBriefingAi.mockResolvedValue(
                JSON.stringify({ ...mockBriefingRaw, regime: 'expansion' })
            );
            const result = await runMacroBriefing(SLOWDOWN_SNAP);

            expect(result.status).toBe('done');
            expect(result.briefing.regime).toBe('slowdown');
            expect(result.briefing.summary).toBe(mockBriefingRaw.summary);
            expect(mockCacheSet).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    briefing: expect.objectContaining({ regime: 'slowdown' }),
                }),
                MACRO_BRIEFING_CACHE_TTL
            );
        });

        it('프롬프트에 계산된 regime 줄이 들어간다', async () => {
            await runMacroBriefing(SLOWDOWN_SNAP);
            const call = mockCallBriefingAi.mock.calls[0][0] as {
                prompt: string;
            };
            expect(call.prompt).toContain(
                'Regime (computed): slowdown — because: payrolls shrinking'
            );
        });

        it('캐시 히트로 돌려주는 값도 같은 규칙으로 맞춘다 (옛 항목이 다른 regime을 담고 있어도)', async () => {
            mockCacheGet.mockResolvedValueOnce({
                briefing: {
                    summary: '캐시된 브리핑',
                    highlights: [],
                    regime: 'expansion',
                },
                generatedAt: '2026-08-02T09:00:00.000Z',
            });
            const result = await runMacroBriefing(SLOWDOWN_SNAP);

            expect(result.status).toBe('cached');
            expect(result.briefing.regime).toBe('slowdown');
            expect(mockCallBriefingAi).not.toHaveBeenCalled();
        });
    });

    describe('캐시 키 날짜 버킷', () => {
        const keyUsedAt = async (iso: string): Promise<string> => {
            vi.setSystemTime(new Date(iso));
            mockCacheGet.mockClear();
            await runMacroBriefing(SNAP);
            return mockCacheGet.mock.calls[0][0] as string;
        };

        it('같은 UTC 날짜 안에서는 시간이 달라도 같은 키를 쓴다', async () => {
            const morning = await keyUsedAt('2026-08-02T00:05:00.000Z');
            const night = await keyUsedAt('2026-08-02T23:55:00.000Z');
            expect(morning).toBe(night);
            expect(morning).toContain('briefing:macro:2026-08-02:');
        });

        it('다음 UTC 날짜가 되면 다른 키를 쓴다', async () => {
            const today = await keyUsedAt('2026-08-02T23:55:00.000Z');
            const tomorrow = await keyUsedAt('2026-08-03T00:05:00.000Z');
            expect(tomorrow).not.toBe(today);
        });

        it('TTL은 하루다', () => {
            expect(MACRO_BRIEFING_CACHE_TTL).toBe(86_400);
        });
    });

    describe('캐시 프로바이더 없음', () => {
        it('cache provider null이면 조회 건너뛰고 LLM을 호출한다', async () => {
            mockCreateCacheProvider.mockReturnValueOnce(null);

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('done');
            expect(mockCacheGet).not.toHaveBeenCalled();
            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
        });
    });

    describe('in-flight 중복 제거', () => {
        it('같은 캐시 키 동시 호출은 LLM을 1회만 태운다', async () => {
            let resolveAi: (value: string) => void = () => {};
            mockCallBriefingAi.mockReturnValueOnce(
                new Promise<string>(resolve => {
                    resolveAi = resolve;
                })
            );

            const both = Promise.all([
                runMacroBriefing(SNAP),
                runMacroBriefing(SNAP),
            ]);

            resolveAi(JSON.stringify(mockBriefingRaw));
            const [a, b] = await both;

            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
            expect(a.status).toBe('done');
            expect(b.status).toBe('done');
        });
    });

    describe('캐시 장애 내성', () => {
        it('캐시 조회가 실패하면 로그만 남기고 LLM 브리핑 후 같은 키로 캐시에 기록한다', async () => {
            const errorSpy = vi
                .spyOn(console, 'error')
                .mockImplementation(() => undefined);
            mockCacheGet.mockRejectedValueOnce(new Error('redis down'));

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('done');
            expect(result.briefing.summary).toBe(mockBriefingRaw.summary);
            expect(mockCallBriefingAi).toHaveBeenCalledTimes(1);
            expect(mockCacheSet).toHaveBeenCalledWith(
                mockCacheGet.mock.calls[0][0],
                {
                    briefing: result.briefing,
                    generatedAt: '2026-08-02T10:00:00.000Z',
                },
                MACRO_BRIEFING_CACHE_TTL
            );
            expect(errorSpy).toHaveBeenCalledWith(
                '[RunMacroBriefing] Cache read failed:',
                expect.any(Error)
            );
            errorSpy.mockRestore();
        });

        it('캐시 쓰기가 실패해도 브리핑은 그대로 반환되고 오류는 로그로만 남는다', async () => {
            const errorSpy = vi
                .spyOn(console, 'error')
                .mockImplementation(() => undefined);
            const writeError = new Error('redis write failed');
            mockCacheSet.mockRejectedValueOnce(writeError);

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('done');
            expect(result.briefing.summary).toBe(mockBriefingRaw.summary);
            await vi.waitFor(() =>
                expect(errorSpy).toHaveBeenCalledWith(
                    '[RunMacroBriefing] Cache write failed:',
                    writeError
                )
            );
            errorSpy.mockRestore();
        });
    });

    describe('빈 브리핑', () => {
        it('LLM 응답에 summary가 없으면 경고를 남기고 빈 summary로 done을 반환한다', async () => {
            const warnSpy = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);
            mockCallBriefingAi.mockResolvedValueOnce(
                JSON.stringify({ highlights: ['부분 응답'] })
            );

            const result = await runMacroBriefing(SNAP);

            expect(result.status).toBe('done');
            expect(result.briefing.summary).toBe('');
            expect(warnSpy).toHaveBeenCalledWith(
                '[RunMacroBriefing] Empty briefing — summary field absent'
            );
            warnSpy.mockRestore();
        });

        it('summary가 있으면 빈 브리핑 경고를 남기지 않는다', async () => {
            const warnSpy = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);

            await runMacroBriefing(SNAP);

            expect(warnSpy).not.toHaveBeenCalled();
            warnSpy.mockRestore();
        });
    });
});

describe('runMacroBriefing marketContext', () => {
    const MARKET_CONTEXT: AnalysisMarketContext = {
        events: [
            {
                label: 'CPI 발표',
                at: '2026-08-05T12:30:00Z',
                sourceKind: 'prediction_market',
                outcomes: [
                    { name: '0.3% 상승', prob: 0.6 },
                    { name: '0.2% 상승', prob: 0.4 },
                ],
            },
        ],
    };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-08-02T10:00:00.000Z'));
        mockCreateCacheProvider.mockReturnValue(mockCacheProvider);
        mockCacheGet.mockResolvedValue(null);
        mockCacheSet.mockResolvedValue(undefined);
        mockCallBriefingAi.mockResolvedValue(JSON.stringify(mockBriefingRaw));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const promptOf = (): string =>
        (mockCallBriefingAi.mock.calls.at(-1)![0] as { prompt: string }).prompt;

    it('puts the market-expectations block in the prompt', async () => {
        await runMacroBriefing(SNAP, { marketContext: MARKET_CONTEXT });
        expect(promptOf()).toContain(
            '## Market Expectations For Upcoming Events'
        );
        expect(promptOf()).toContain('source kind: prediction_market');
    });

    it('leaves the prompt and the cache key unchanged without a context or with one that prints nothing', async () => {
        await runMacroBriefing(SNAP);
        const basePrompt = promptOf();
        const baseKey = mockCacheGet.mock.calls.at(-1)![0] as string;

        await runMacroBriefing(SNAP, { marketContext: { events: [] } });
        expect(promptOf()).toBe(basePrompt);
        expect(mockCacheGet.mock.calls.at(-1)![0]).toBe(baseKey);
        expect(basePrompt).not.toContain('Market Expectations');
    });

    it('keys the cache entry by the block, and the peek reads that same key', async () => {
        await runMacroBriefing(SNAP);
        const baseKey = mockCacheGet.mock.calls.at(-1)![0] as string;

        await runMacroBriefing(SNAP, { marketContext: MARKET_CONTEXT });
        const runKey = mockCacheGet.mock.calls.at(-1)![0] as string;
        expect(runKey).not.toBe(baseKey);

        await peekMacroBriefingCache(SNAP, undefined, {
            marketContext: MARKET_CONTEXT,
        });
        expect(mockCacheGet.mock.calls.at(-1)![0]).toBe(runKey);

        await peekMacroBriefingCache(SNAP);
        expect(mockCacheGet.mock.calls.at(-1)![0]).toBe(baseKey);
    });
});
