import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    AGENT_GLOBAL_LIMITS,
    AGENT_LIMITS,
    AGENT_TURN_CAPS,
    TOOL_TIMEOUT_MS,
} from '@/application/agent/limits';
import {
    runAgentTurn,
    WEB_SEARCH_BUDGET_EXHAUSTED_LOG,
} from '@/application/agent/runAgentTurn';
import type {
    AgentCounters,
    AgentTurnEvent,
    RunAgentTurnDependencies,
    RunAgentTurnParams,
    ToolExecutionContext,
} from '@/application/agent/types';
import type {
    AgentMessage,
    AgentProviderResult,
    CallAgentProviderOptions,
} from '@/domain/ports/agentProvider';
import type { CounterStore } from '@/domain/ports/counterStore';
import { CounterStoreUnavailableError } from '@/domain/ports/counterStore';
import {
    AGENT_PROMPT_VERSION,
    buildAgentTurnContext,
    composeAgentUserMessage,
} from '@/domain/agent/buildAgentSystemPrompt';
import { AGENT_IMAGES_PER_MESSAGE_MAX } from '@/domain/agent/attachedImages';
import type { AgentToolDefinition, AgentToolSet } from '@/domain/agent/toolSet';
import {
    TEST_AGENT_TOOL_NAMES,
    TEST_AGENT_TOOL_SET,
} from '@/__tests__/fixtures/agentToolSet';
import type { Tier } from '@/domain/types';

const USAGE = {
    promptTokens: 10,
    cachedTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 5,
};

type MemoryCounter = CounterStore & { count: number };

function memoryCounter(limit = Infinity): MemoryCounter {
    const store = {
        count: 0,
        async consume(_s: string, l: number) {
            if (store.count + 1 > Math.min(l, limit)) return false;
            store.count += 1;
            return true;
        },
        async refund() {
            // No clamp: a double refund must surface as a negative count.
            store.count -= 1;
        },
        async remaining(_s: string, l: number) {
            return Math.max(0, Math.min(l, limit) - store.count);
        },
    };
    return store;
}

/** Counter whose `consume` rejects like a fail-closed store during an outage. */
function unavailableCounter(): MemoryCounter {
    const store = memoryCounter();
    store.consume = async () => {
        throw new CounterStoreUnavailableError('test');
    };
    return store;
}

type MemoryCounters = { [K in keyof AgentCounters]: MemoryCounter };

function counters(): MemoryCounters {
    return {
        turns: memoryCounter(),
        premiumTurns: memoryCounter(),
        freshAnalysis: memoryCounter(),
        webSearchUser: memoryCounter(),
        webSearchGlobalDay: memoryCounter(),
        webSearchGlobalMonth: memoryCounter(),
    };
}

/** Scripted provider: each call pops the next result; emits text deltas for `.text`. */
function scriptedProvider(script: AgentProviderResult[]) {
    const calls: CallAgentProviderOptions[] = [];
    const call = vi.fn(async (o: CallAgentProviderOptions) => {
        calls.push(o);
        const next = script.shift();
        if (!next) throw new Error('script exhausted');
        if (next.text) o.onEvent({ type: 'text', delta: next.text });
        for (const c of next.toolCalls)
            o.onEvent({ type: 'tool_call', call: c });
        o.onEvent({ type: 'usage', usage: next.usage });
        o.onEvent({ type: 'stop', reason: next.stopReason });
        return next;
    });
    return { call, calls };
}

const quoteCall = { id: 'c1', name: 'get_quote', args: { symbols: ['AAPL'] } };

function params(
    overrides: Partial<RunAgentTurnParams> = {}
): RunAgentTurnParams {
    return {
        userId: 'u1',
        tier: 'member',
        model: 'deepseek-v4.1-flash',
        locale: 'ko',
        history: [],
        userMessage: 'AAPL 지금 얼마야?',
        availableTools: new Set([
            'search_ticker',
            'get_quote',
            'get_bars_indicators',
            'get_cached_analysis',
            'get_news',
            'get_options_summary',
            'get_my_portfolio',
            'run_fresh_analysis',
            'web_search',
        ]),
        toolSet: TEST_AGENT_TOOL_SET,
        now: new Date('2026-09-12T14:30:00Z'),
        ...overrides,
    };
}

function deps(
    provider: Pick<ReturnType<typeof scriptedProvider>, 'call'>,
    overrides: Partial<Omit<RunAgentTurnDependencies, 'counters'>> = {}
): RunAgentTurnDependencies & {
    events: AgentTurnEvent[];
    counters: MemoryCounters;
} {
    const events: AgentTurnEvent[] = [];
    return {
        callAgentProvider: provider.call,
        executeTool: vi.fn(async (name: string) => ({
            tool: name,
            price: 231.42,
            symbol: 'AAPL',
        })),
        counters: counters(),
        onEvent: e => events.push(e),
        events,
        ...overrides,
    };
}

function toolResults(options: CallAgentProviderOptions): unknown[] {
    return options.messages
        .filter(m => m.role === 'tool')
        .map(m => JSON.parse(m.content));
}

function failingProvider(error: unknown) {
    return {
        call: vi.fn(async (): Promise<AgentProviderResult> => {
            throw error;
        }),
    };
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('runAgentTurn webSearchMetering', () => {
    const search = (id: string) => ({
        id,
        name: 'web_search',
        args: { query: 'x' },
    });
    const oneToolStep = (
        ...toolCalls: Array<{
            id: string;
            name: string;
            args: Record<string, unknown>;
        }>
    ) =>
        scriptedProvider([
            { text: '', toolCalls, stopReason: 'tool_use', usage: USAGE },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);

    /** Executor that claims `claims` times and returns the claim results. */
    function claimingExecutor(claims: number) {
        return vi.fn(
            async (
                name: string,
                _args: Record<string, unknown>,
                ctx: ToolExecutionContext
            ) => {
                if (ctx.claimWebSearchUnit === undefined)
                    return { tool: name, claimed: 'absent' };
                const results = await Array.from({ length: claims }).reduce<
                    Promise<unknown[]>
                >(
                    async (acc, _) => [
                        ...(await acc),
                        await ctx.claimWebSearchUnit?.(),
                    ],
                    Promise.resolve([])
                );
                return { tool: name, results };
            }
        );
    }

    it('gate 모드(기본): 실행기 컨텍스트에 claimWebSearchUnit이 없고 전역 카운터는 호출 전에 소비된다', async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, { executeTool: claimingExecutor(1) });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { tool: 'web_search', claimed: 'absent' },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it("'gate'를 명시해도 기본값과 같다", async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(1),
            webSearchMetering: 'gate',
        });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { tool: 'web_search', claimed: 'absent' },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
    });

    it('executor 모드: 실행기가 claim하지 않으면 전역 consume이 한 번도 없다', async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(0),
            webSearchMetering: 'executor',
        });
        const day = vi.spyOn(d.counters.webSearchGlobalDay, 'consume');
        const month = vi.spyOn(d.counters.webSearchGlobalMonth, 'consume');
        await runAgentTurn(params(), d);
        expect(day).not.toHaveBeenCalled();
        expect(month).not.toHaveBeenCalled();
        expect(d.executeTool).toHaveBeenCalledTimes(1);
    });

    it('executor 모드: claim은 일 → 월을 한 번씩 소비하고 ok를 돌려준다', async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(1),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { tool: 'web_search', results: [{ ok: true }] },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it('executor 모드: 같은 호출에서 claim을 또 불러도 같은 결과, 추가 소비 없음', async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(3),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            {
                tool: 'web_search',
                results: [{ ok: true }, { ok: true }, { ok: true }],
            },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it('executor 모드: 서로 다른 web_search 호출은 각자 한 단위를 쓴다', async () => {
        const p = oneToolStep(search('w1'), search('w2'));
        const d = deps(p, {
            executeTool: claimingExecutor(2),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params(), d);
        expect(d.counters.webSearchGlobalDay.count).toBe(2);
        expect(d.counters.webSearchGlobalMonth.count).toBe(2);
    });

    it('executor 모드: 일 예산 소진 → quota global_day와 알람 마커, 월은 건드리지 않는다', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(2),
            webSearchMetering: 'executor',
            globalLimits: { webSearchPerDay: 7, webSearchPerMonth: 70 },
        });
        d.counters.webSearchGlobalDay = memoryCounter(0);
        await runAgentTurn(params(), d);
        const refusal = {
            ok: false,
            refusal: { error: 'quota', scope: 'global_day' },
        };
        expect(toolResults(p.calls[1]!)).toEqual([
            { tool: 'web_search', results: [refusal, refusal] },
        ]);
        expect(warn).toHaveBeenCalledWith(WEB_SEARCH_BUDGET_EXHAUSTED_LOG, {
            scope: 'global_day',
            limit: 7,
        });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(0);
    });

    it('executor 모드: 월 예산 소진 → 일 단위 환불, quota global_month와 알람 마커', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(1),
            webSearchMetering: 'executor',
            globalLimits: { webSearchPerDay: 7, webSearchPerMonth: 70 },
        });
        d.counters.webSearchGlobalMonth = memoryCounter(0);
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            {
                tool: 'web_search',
                results: [
                    {
                        ok: false,
                        refusal: { error: 'quota', scope: 'global_month' },
                    },
                ],
            },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
        expect(warn).toHaveBeenCalledWith(WEB_SEARCH_BUDGET_EXHAUSTED_LOG, {
            scope: 'global_month',
            limit: 70,
        });
    });

    it('executor 모드: 한도가 Infinity면 그 카운터는 건드리지 않는다', async () => {
        const p = oneToolStep(search('w1'));
        const d = deps(p, {
            executeTool: claimingExecutor(1),
            webSearchMetering: 'executor',
            globalLimits: {
                webSearchPerDay: Infinity,
                webSearchPerMonth: Infinity,
            },
        });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { tool: 'web_search', results: [{ ok: true }] },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
        expect(d.counters.webSearchGlobalMonth.count).toBe(0);
    });

    it.each(['webSearchGlobalDay', 'webSearchGlobalMonth'] as const)(
        'executor 모드: %s 장애 → unavailable, 이미 쓴 일 단위는 돌려준다',
        async counter => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const p = oneToolStep(search('w1'));
            const d = deps(p, {
                executeTool: claimingExecutor(1),
                webSearchMetering: 'executor',
            });
            d.counters[counter] = unavailableCounter();
            await runAgentTurn(params(), d);
            expect(toolResults(p.calls[1]!)).toEqual([
                {
                    tool: 'web_search',
                    results: [{ ok: false, refusal: { error: 'unavailable' } }],
                },
            ]);
            expect(d.counters.webSearchGlobalDay.count).toBe(0);
        }
    );

    it('executor 모드: 턴이 abort된 뒤의 claim은 카운터를 건드리지 않는다', async () => {
        const controller = new AbortController();
        const p = oneToolStep(search('w1'));
        const results: unknown[] = [];
        const d = deps(p, {
            executeTool: vi.fn(
                async (
                    _name: string,
                    _args: Record<string, unknown>,
                    ctx: ToolExecutionContext
                ) => {
                    controller.abort();
                    results.push(await ctx.claimWebSearchUnit?.());
                    return { done: true };
                }
            ),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params({ signal: controller.signal }), d);
        expect(results).toEqual([
            { ok: false, refusal: { error: 'unavailable' } },
        ]);
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
        expect(d.counters.webSearchGlobalMonth.count).toBe(0);
    });

    it('executor 모드: web_search가 아닌 도구에는 claim 클로저를 주지 않는다', async () => {
        const seen: Array<[string, boolean]> = [];
        const p = oneToolStep(search('w1'), quoteCall);
        const d = deps(p, {
            executeTool: vi.fn(
                async (
                    name: string,
                    _args: Record<string, unknown>,
                    ctx: ToolExecutionContext
                ) => {
                    seen.push([name, ctx.claimWebSearchUnit !== undefined]);
                    return { ok: true };
                }
            ),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params(), d);
        expect(seen).toEqual(
            expect.arrayContaining([
                ['web_search', true],
                ['get_quote', false],
            ])
        );
        expect(seen).toHaveLength(2);
    });

    it('executor 모드: 턴당 상한은 claim이 아니라 호출 수로 센다', async () => {
        const cap = AGENT_TURN_CAPS.maxWebSearch;
        const p = oneToolStep(
            ...Array.from({ length: cap + 1 }, (_, i) => search(`w${i}`))
        );
        const d = deps(p, {
            executeTool: claimingExecutor(0),
            webSearchMetering: 'executor',
        });
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
    });
});

describe('runAgentTurn', () => {
    it('툴 없이 끝나는 턴: 1 호출, 텍스트 스트림, 턴 1 소비, 잔여 계산', async () => {
        const p = scriptedProvider([
            { text: '안녕', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.assistant).toEqual({ role: 'assistant', content: '안녕' });
        expect(r.intermediate).toEqual([]);
        expect(r.usage.steps).toBe(1);
        expect(r.promptVersion).toBe(AGENT_PROMPT_VERSION);
        // Signed-in turns, fresh analyses and web search are uncapped: nothing
        // is counted and every allowance reads null (JSON-safe "no limit").
        expect(r.remaining).toEqual({ turns: null, fresh: null, search: null });
        expect(d.counters.turns.count).toBe(0);
        expect(d.events.map(e => e.type)).toEqual(['text', 'usage', 'stop']);
        expect(p.calls[0]!.messages.at(-1)).toEqual({
            role: 'user',
            content: expect.stringMatching(
                /^## Now\n[\s\S]*\n\n## Message\nAAPL 지금 얼마야\?$/
            ),
        });
        expect(p.calls[0]!.system).toContain('Answer in Korean');
    });

    /**
     * DeepSeek 컨텍스트 캐시는 바이트가 같은 접두사만 재사용한다. 시각처럼 턴마다
     * 바뀌는 값이 시스템 프롬프트에 있으면 시스템과 그 뒤 히스토리 전부가 매 턴
     * 캐시를 놓친다 — 바뀌는 값은 최신 사용자 메시지에만 실린다.
     */
    it('시스템 프롬프트와 히스토리는 턴(시각)이 바뀌어도 바이트 동일하다 — 시각은 최신 사용자 메시지에만', async () => {
        const history = [
            { role: 'user' as const, content: '엔비디아 어때?' },
            { role: 'assistant' as const, content: 'RSI 54로 중립입니다.' },
        ];
        const run = async (now: Date) => {
            const p = scriptedProvider([
                { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
            await runAgentTurn(params({ history, now }), deps(p));
            return p.calls[0]!;
        };
        const a = await run(new Date('2026-09-14T15:00:00Z')); // 월 11:00 ET
        const b = await run(new Date('2026-09-14T21:37:00Z')); // 월 17:37 ET

        expect(a.system).toBe(b.system);
        expect(a.system).not.toContain("User's local time:");
        expect(a.messages.slice(0, -1)).toEqual(history);
        expect(b.messages.slice(0, -1)).toEqual(history);
        expect(a.messages.at(-1)!.content).toContain(
            "User's local time: 2026-09-15 00:00 KST"
        );
        expect(a.messages.at(-1)!.content).toContain(
            '- US stocks (NYSE/Nasdaq): open; closes Mon 2026-09-14 16:00 ET (Tue 2026-09-15 05:00 KST) (in 5h 0m)'
        );
        expect(b.messages.at(-1)!.content).toContain(
            '- US stocks (NYSE/Nasdaq): after-hours; opens Tue 2026-09-15 09:30 ET (Tue 2026-09-15 22:30 KST) (in 15h 53m)'
        );
    });

    it('portfolioSymbols는 시스템 프롬프트에 들어간다', async () => {
        const p = scriptedProvider([
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(
            params({ portfolioSymbols: ['MSFT', '005930.KS'] }),
            deps(p)
        );
        expect(p.calls[0]!.system).toContain('MSFT, 005930.KS');
    });

    it('도구 결과 없는 이전 답변이 있으면(게스트 이어 묻기) 첫 스텝만 도구 호출을 강제한다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(
            params({
                history: [
                    { role: 'user', content: '엔비디아 어때?' },
                    { role: 'assistant', content: 'RSI 54로 중립입니다.' },
                ],
                userMessage: '지표별 근거 자세히 알려줘',
            }),
            deps(p)
        );
        expect(p.calls.map(c => c.toolChoice)).toEqual(['required', undefined]);
    });

    it('도구 결과가 이미 있으면 도구 호출을 강제하지 않는다', async () => {
        const withTools = scriptedProvider([
            { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(
            params({
                history: [
                    { role: 'user', content: '엔비디아 어때?' },
                    {
                        role: 'assistant',
                        content: '',
                        toolCalls: [quoteCall],
                    },
                    {
                        role: 'tool',
                        content: '{"price":1}',
                        toolCallId: 'c1',
                        toolName: 'get_quote',
                    },
                    { role: 'assistant', content: '1달러입니다.' },
                ],
            }),
            deps(withTools)
        );
        expect(withTools.calls[0].toolChoice).toBeUndefined();
    });

    it('도구 결과 없는 기록이라도 인사·맞장구에는 도구 호출을 강제하지 않는다', async () => {
        const thanks = scriptedProvider([
            {
                text: '천만에요.',
                toolCalls: [],
                stopReason: 'end',
                usage: USAGE,
            },
        ]);
        const result = await runAgentTurn(
            params({
                history: [
                    { role: 'user', content: '엔비디아 어때?' },
                    { role: 'assistant', content: 'RSI 54로 중립입니다.' },
                ],
                userMessage: '아 그렇구나 고마워',
            }),
            deps(thanks)
        );
        expect(thanks.calls[0].toolChoice).toBeUndefined();
        expect(result.ok).toBe(true);
    });

    it.each(['고마워 근데 주봉은?', '네'])(
        '감사에 질문이 붙거나 제안을 수락하는 %j는 도구 호출을 계속 강제한다',
        async userMessage => {
            const p = scriptedProvider([
                {
                    text: '',
                    toolCalls: [quoteCall],
                    stopReason: 'tool_use',
                    usage: USAGE,
                },
                { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
            await runAgentTurn(
                params({
                    history: [
                        { role: 'user', content: '엔비디아 어때?' },
                        { role: 'assistant', content: 'RSI 54로 중립입니다.' },
                    ],
                    userMessage,
                }),
                deps(p)
            );
            expect(p.calls[0].toolChoice).toBe('required');
        }
    );

    it('첫 질문이면 도구 호출을 강제하지 않는다', async () => {
        const first = scriptedProvider([
            { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(params(), deps(first));
        expect(first.calls[0].toolChoice).toBeUndefined();
    });

    it('도구가 없으면 첫 스텝도 도구 호출을 강제하지 않는다', async () => {
        const noTools = scriptedProvider([
            { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(
            params({
                availableTools: new Set(),
                history: [
                    { role: 'user', content: '엔비디아 어때?' },
                    { role: 'assistant', content: 'RSI 54로 중립입니다.' },
                ],
                userMessage: '지표별 근거 자세히 알려줘',
            }),
            deps(noTools)
        );
        expect(noTools.calls[0].toolChoice).toBeUndefined();
    });

    it('툴 1회 왕복: 실행 결과가 tool 메시지로 다음 호출에 들어간다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            {
                text: '231.42달러입니다',
                toolCalls: [],
                stopReason: 'end',
                usage: USAGE,
            },
        ]);
        const d = deps(p);
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(d.executeTool).toHaveBeenCalledWith(
            'get_quote',
            { symbols: ['AAPL'] },
            expect.objectContaining({ userId: 'u1' })
        );
        expect(r.intermediate).toEqual([
            { role: 'assistant', content: '', toolCalls: [quoteCall] },
            {
                role: 'tool',
                content: JSON.stringify({
                    tool: 'get_quote',
                    price: 231.42,
                    symbol: 'AAPL',
                }),
                toolCallId: 'c1',
                toolName: 'get_quote',
            },
        ]);
        expect(p.calls[1]!.messages.slice(-3)).toEqual([
            {
                role: 'user',
                content: expect.stringMatching(
                    /## Message\nAAPL 지금 얼마야\?$/
                ),
            },
            ...r.intermediate,
        ]);
        // 같은 턴의 두 번째 호출도 첫 호출과 접두사가 같다(같은 노트, 같은 시스템).
        expect(p.calls[1]!.messages[0]).toEqual(p.calls[0]!.messages[0]);
        expect(p.calls[1]!.system).toBe(p.calls[0]!.system);
        expect(r.usage.steps).toBe(2);
        expect(r.usage.promptTokens).toBe(20);
        expect(r.toolsUsed).toEqual(['get_quote']);
        const types = d.events.map(e => e.type);
        expect(types).toContain('tool_start');
        expect(types).toContain('tool_end');
    });

    it('스키마 위반 인자는 실행하지 않고 오류를 tool 결과로 돌려준다', async () => {
        const bad = { id: 'c1', name: 'get_quote', args: { symbol: 'AAPL' } };
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [bad],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        expect(d.executeTool).not.toHaveBeenCalled();
        expect(toolResults(p.calls[1]!)[0]).toMatchObject({
            error: 'invalid_args',
        });
    });

    it('미지 툴 이름 → unknown_tool', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [{ id: 'c1', name: 'nope', args: {} }],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(params(), deps(p));
        expect(toolResults(p.calls[1]!)).toEqual([{ error: 'unknown_tool' }]);
    });

    it('병렬 툴 호출은 동시에 실행되고 순서대로 append', async () => {
        const calls = [
            quoteCall,
            { id: 'c2', name: 'get_news', args: { symbol: 'AAPL' } },
        ];
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: calls,
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        let inFlight = 0;
        let maxInFlight = 0;
        // The first call finishes last, so append order can't come from completion order.
        const d = deps(p, {
            executeTool: vi.fn(async (name: string) => {
                inFlight += 1;
                maxInFlight = Math.max(maxInFlight, inFlight);
                await new Promise(resolve =>
                    setTimeout(resolve, name === 'get_quote' ? 20 : 1)
                );
                inFlight -= 1;
                return { tool: name };
            }),
        });
        const r = await runAgentTurn(params(), d);
        if (!r.ok) throw new Error('expected ok');
        expect(maxInFlight).toBe(2);
        expect(
            r.intermediate.filter(m => m.role === 'tool').map(m => m.toolCallId)
        ).toEqual(['c1', 'c2']);
    });

    it('run_fresh_analysis는 턴당 상한까지 실행·일일 한도 소비, 초과분은 quota 오류', async () => {
        const cap = AGENT_TURN_CAPS.maxFreshAnalysis;
        const fresh = (id: string) => ({
            id,
            name: 'run_fresh_analysis',
            args: { symbol: 'AAPL', kind: 'technical' },
        });
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: Array.from({ length: cap + 1 }, (_, i) =>
                    fresh(`f${i}`)
                ),
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        // Uncapped daily quota: no counter is touched at all.
        expect(d.counters.freshAnalysis.count).toBe(0);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
        const start = d.events.find(
            e => e.type === 'tool_start' && e.name === 'run_fresh_analysis'
        );
        expect(
            start && 'estimatedSeconds' in start ? start.estimatedSeconds : 0
        ).toBeGreaterThan(0);
    });

    it('get_company_filings 본문 읽기는 턴당 상한까지만 실행하고, 목록 조회는 세지 않는다', async () => {
        const cap = AGENT_TURN_CAPS.maxFilingReads;
        const read = (id: string) => ({
            id,
            name: 'get_company_filings',
            args: { symbol: 'IONQ', accession: `0001193125-26-00000${id}` },
        });
        const list = (id: string, extra: Record<string, unknown> = {}) => ({
            id,
            name: 'get_company_filings',
            args: { symbol: 'IONQ', ...extra },
        });
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    list('l0'),
                    list('l1', { accession: '  ' }),
                    ...Array.from({ length: cap + 1 }, (_, i) => read(`${i}`)),
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(
            params({ availableTools: new Set(['get_company_filings']) }),
            d
        );
        // 목록 2건(accession 없음·공백)은 상한과 무관하게 실행되고, 본문은 cap건만 실행된다.
        expect(d.executeTool).toHaveBeenCalledTimes(2 + cap);
        expect(toolResults(p.calls[1]!)[2 + cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
    });

    it('get_x_posts는 턴당 상한까지만 실행하고 초과분은 per_turn quota로 거절한다', async () => {
        const cap = AGENT_TURN_CAPS.maxXPostCalls;
        // cap + 1 distinct symbols: a repeated call must not be what gets refused.
        const symbols = ['TSLA', 'NVDA', 'AAPL', 'PLTR'];
        expect(symbols.length).toBe(cap + 1);
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: Array.from({ length: cap + 1 }, (_, i) => ({
                    id: `x${i}`,
                    name: 'get_x_posts',
                    args: { symbol: symbols[i % symbols.length] },
                })),
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(
            params({ availableTools: new Set(['get_x_posts']) }),
            d
        );
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
    });

    it('show_chart는 턴당 상한까지만 실행하고 초과분은 per_turn quota로 거절한다', async () => {
        const cap = AGENT_TURN_CAPS.maxCharts;
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: Array.from({ length: cap + 1 }, (_, i) => ({
                    id: `ch${i}`,
                    name: 'show_chart',
                    args: {
                        kind: 'heatmap',
                        market: i % 2 === 0 ? 'us' : 'kr',
                    },
                })),
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(
            params({ availableTools: new Set(['show_chart']) }),
            d
        );
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
    });

    it('게스트(free): 턴은 하루 한도로 세고, 새 분석·웹 검색은 제한 없이 실행한다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    {
                        id: 'f1',
                        name: 'run_fresh_analysis',
                        args: { symbol: 'AAPL', kind: 'technical' },
                    },
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        const r = await runAgentTurn(params({ tier: 'free' }), d);
        expect(r.ok).toBe(true);
        expect(d.executeTool).toHaveBeenCalledTimes(2);
        expect(d.counters.turns.count).toBe(1);
        expect(r.ok && r.remaining.turns).toBe(9);
        // Only the shared Brave budget is still counted.
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(p.calls[0]!.system).toContain('The user is not logged in');
        expect(p.calls[0]!.system).toContain(
            'Their own holdings need logging in'
        );
    });

    it.each([
        ['webSearchGlobalDay', 'global_day'],
        ['webSearchGlobalMonth', 'global_month'],
    ] as const)(
        '공용 검색 예산(%s) 소진 → 운영자 알람용 마커를 남긴다',
        async (counter, scope) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const p = scriptedProvider([
                {
                    text: '',
                    toolCalls: [
                        { id: 'w1', name: 'web_search', args: { query: 'x' } },
                    ],
                    stopReason: 'tool_use',
                    usage: USAGE,
                },
                { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
            const d = deps(p);
            d.counters[counter] = memoryCounter(0);
            await runAgentTurn(params(), d);
            expect(toolResults(p.calls[1]!)).toEqual([
                { error: 'quota', scope },
            ]);
            expect(warn).toHaveBeenCalledWith(
                WEB_SEARCH_BUDGET_EXHAUSTED_LOG,
                expect.objectContaining({ scope })
            );
        }
    );

    it('globalLimits를 주면 공용 검색 예산을 그 값으로 센다(기본값은 AGENT_GLOBAL_LIMITS)', async () => {
        const script = () =>
            scriptedProvider([
                {
                    text: '',
                    toolCalls: [
                        { id: 'w1', name: 'web_search', args: { query: 'x' } },
                    ],
                    stopReason: 'tool_use',
                    usage: USAGE,
                },
                { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
        const limitsSeen = async (globalLimits?: {
            webSearchPerDay: number;
            webSearchPerMonth: number;
        }) => {
            const d = deps(script());
            if (globalLimits) d.globalLimits = globalLimits;
            const day = vi.spyOn(d.counters.webSearchGlobalDay, 'consume');
            const month = vi.spyOn(d.counters.webSearchGlobalMonth, 'consume');
            await runAgentTurn(params(), d);
            return [day.mock.calls[0]?.[1], month.mock.calls[0]?.[1]];
        };
        expect(await limitsSeen()).toEqual([
            AGENT_GLOBAL_LIMITS.webSearchPerDay,
            AGENT_GLOBAL_LIMITS.webSearchPerMonth,
        ]);
        expect(
            await limitsSeen({ webSearchPerDay: 500, webSearchPerMonth: 5000 })
        ).toEqual([500, 5000]);
    });

    it.each([
        ['webSearchGlobalDay', 'global_day', 7],
        ['webSearchGlobalMonth', 'global_month', 70],
    ] as const)(
        '주입한 globalLimits가 소진되면 소진 로그의 limit에 그 값을 남긴다(%s)',
        async (counter, scope, limit) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const p = scriptedProvider([
                {
                    text: '',
                    toolCalls: [
                        { id: 'w1', name: 'web_search', args: { query: 'x' } },
                    ],
                    stopReason: 'tool_use',
                    usage: USAGE,
                },
                { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
            const d = deps(p);
            d.globalLimits = { webSearchPerDay: 7, webSearchPerMonth: 70 };
            d.counters[counter] = memoryCounter(0);
            await runAgentTurn(params(), d);
            expect(warn).toHaveBeenCalledWith(
                WEB_SEARCH_BUDGET_EXHAUSTED_LOG,
                expect.objectContaining({ scope, limit })
            );
        }
    );

    it('globalLimits로 올린 일 한도 안이면 기본 한도를 넘는 호출도 통과한다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        d.counters.webSearchGlobalDay.count =
            AGENT_GLOBAL_LIMITS.webSearchPerDay;
        d.globalLimits = { webSearchPerDay: 500, webSearchPerMonth: 5000 };
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(1);
        expect(d.counters.webSearchGlobalDay.count).toBe(
            AGENT_GLOBAL_LIMITS.webSearchPerDay + 1
        );
    });

    it('web_search는 유저·전역 일·전역 월 카운터를 모두 소비하고 하나라도 막히면 quota', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        d.counters.webSearchGlobalMonth = memoryCounter(0);
        await runAgentTurn(params(), d);
        expect(d.executeTool).not.toHaveBeenCalled();
        expect(toolResults(p.calls[1]!)).toEqual([
            { error: 'quota', scope: 'global_month' },
        ]);
        expect(d.counters.webSearchUser.count).toBe(0);
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
    });

    it('web_search 전역 카운터 장애 → unavailable, 유저 카운터 환불, 턴은 계속', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        d.counters.webSearchGlobalDay = unavailableCounter();
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        expect(d.executeTool).not.toHaveBeenCalled();
        expect(toolResults(p.calls[1]!)).toEqual([{ error: 'unavailable' }]);
        expect(d.counters.webSearchUser.count).toBe(0);
    });

    it('신선 분석은 일일 한도가 없어 카운터 장애와 무관하게 실행된다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    {
                        id: 'f1',
                        name: 'run_fresh_analysis',
                        args: { symbol: 'AAPL', kind: 'news' },
                    },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        d.counters.freshAnalysis = unavailableCounter();
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        expect(d.executeTool).toHaveBeenCalledTimes(1);
    });

    it('턴당 심볼 상한 초과 → quota per_turn_symbols', async () => {
        const cap = AGENT_TURN_CAPS.maxDistinctSymbols;
        const letters = Array.from({ length: cap + 1 }, (_, i) =>
            String.fromCharCode(65 + i)
        );
        const many = letters.map((s, i) => ({
            id: `q${i}`,
            name: 'get_options_summary',
            args: { symbol: s },
        }));
        const p = scriptedProvider([
            { text: '', toolCalls: many, stopReason: 'tool_use', usage: USAGE },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(d.executeTool).not.toHaveBeenCalledWith(
            'get_options_summary',
            { symbol: letters[cap] },
            expect.anything()
        );
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn_symbols',
        });
    });

    it('턴당 툴 호출 상한 초과 → quota per_turn_tools', async () => {
        const cap = AGENT_TURN_CAPS.maxToolCalls;
        const nine = Array.from({ length: cap + 1 }, (_, i) => ({
            ...quoteCall,
            id: `q${i}`,
        }));
        const p = scriptedProvider([
            { text: '', toolCalls: nine, stopReason: 'tool_use', usage: USAGE },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn_tools',
        });
    });

    it('툴 결과의 ISO 시각은 사용자 시간대로 바뀐 채 모델에 전달된다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, {
            executeTool: vi.fn(async () => ({
                price: 332.27,
                asOf: '2026-09-11T21:42:00.000Z',
            })),
        });
        await runAgentTurn(params({ timeZone: 'America/Los_Angeles' }), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { price: 332.27, asOf: '2026-09-11 14:42 PDT' },
        ]);
        expect(p.calls[0]!.messages.at(-1)!.content).toContain(
            "User's local time: 2026-"
        );
        expect(p.calls[0]!.messages.at(-1)!.content).toMatch(
            / P[DS]T \(\w+day; this week /
        );
    });

    it('실행 결과가 순환 참조/BigInt면 직렬화 실패를 unserializable_result로 돌려준다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const circular: Record<string, unknown> = {};
        circular.self = circular;
        const d = deps(p, {
            executeTool: vi.fn(async () => circular),
        });
        await runAgentTurn(params(), d);
        expect(toolResults(p.calls[1]!)).toEqual([
            { error: 'unserializable_result' },
        ]);
    });

    it('한 스텝에서 web_search 상한+1회 → 초과분은 per_turn quota, 실행기는 상한까지만', async () => {
        const cap = AGENT_TURN_CAPS.maxWebSearch;
        const search = (id: string) => ({
            id,
            name: 'web_search',
            args: { query: 'x' },
        });
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: Array.from({ length: cap + 1 }, (_, i) =>
                    search(`w${i}`)
                ),
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        await runAgentTurn(params(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(cap);
        expect(toolResults(p.calls[1]!)[cap]).toEqual({
            error: 'quota',
            scope: 'per_turn',
        });
    });

    it('MAX_STEPS 초과 시 마지막 스텝은 tools 없이 호출되고 종료(stopReason end)', async () => {
        const loop = {
            text: '',
            toolCalls: [quoteCall],
            stopReason: 'tool_use' as const,
            usage: USAGE,
        };
        const steps = AGENT_TURN_CAPS.maxSteps;
        const p = scriptedProvider(
            Array.from({ length: steps + 1 }, () => ({ ...loop }))
        );
        const d = deps(p);
        const r = await runAgentTurn(params(), d);
        expect(r.ok).toBe(true);
        expect(r.ok && r.stopReason).toBe('end');
        expect(p.call).toHaveBeenCalledTimes(steps);
        expect(p.calls[0]!.tools.length).toBeGreaterThan(0);
        expect(p.calls[steps - 1]!.tools).toEqual([]);
    });

    it('툴 타임아웃 → {error:"timeout"}', async () => {
        vi.useFakeTimers();
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, { executeTool: () => new Promise(() => {}) });
        const pending = runAgentTurn(params(), d);
        // get_quote is costClass 'free' — advance past that class's ceiling.
        await vi.advanceTimersByTimeAsync(TOOL_TIMEOUT_MS.free + 1);
        const r = await pending;
        expect(r.ok).toBe(true);
        expect(toolResults(p.calls[1]!)).toEqual([{ error: 'timeout' }]);
    });

    it('executeTool이 undefined를 반환해도 tool 메시지 content는 문자열', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, { executeTool: vi.fn(async () => undefined) });
        const r = await runAgentTurn(params(), d);
        if (!r.ok) throw new Error('expected ok');
        expect(r.intermediate[1]!.content).toBe('null');
    });

    it('일일 턴 한도 초과 → turn_limit, 프로바이더 미호출', async () => {
        const p = scriptedProvider([]);
        const d = deps(p);
        d.counters.turns = memoryCounter(0);
        const r = await runAgentTurn(params({ tier: 'free' }), d);
        expect(r).toEqual({ ok: false, error: 'turn_limit' });
        expect(p.call).not.toHaveBeenCalled();
    });

    it('무제한 턴(member)은 턴 카운터 장애와 무관하게 정상 완료된다 — 세지 않으므로 server_busy가 아니다', async () => {
        const p = scriptedProvider([
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p);
        d.counters.turns = unavailableCounter();
        d.counters.freshAnalysis = unavailableCounter();
        d.counters.webSearchUser = unavailableCounter();
        const r = await runAgentTurn(params({ tier: 'member' }), d);
        expect(r.ok).toBe(true);
        expect(r.ok && r.remaining).toEqual({
            turns: null,
            fresh: null,
            search: null,
        });
        expect(p.call).toHaveBeenCalledTimes(1);
    });

    it('턴 카운터 장애 → server_busy, 프로바이더 미호출', async () => {
        const p = scriptedProvider([]);
        const d = deps(p);
        d.counters.turns = unavailableCounter();
        const r = await runAgentTurn(params({ tier: 'free' }), d);
        expect(r).toEqual({ ok: false, error: 'server_busy' });
        expect(p.call).not.toHaveBeenCalled();
    });

    it('회원 모델은 premium 카운터도 소비, 초과 시 turns를 되돌린다', async () => {
        const p = scriptedProvider([]);
        const d = deps(p);
        d.counters.premiumTurns = memoryCounter(0);
        const r = await runAgentTurn(
            params({ tier: 'free', model: 'claude-sonnet-5-5' }),
            d
        );
        expect(r).toEqual({ ok: false, error: 'premium_turn_limit' });
        expect(d.counters.turns.count).toBe(0);
    });

    it('premium 카운터 장애 → server_busy, turns 환불', async () => {
        const p = scriptedProvider([]);
        const d = deps(p);
        d.counters.premiumTurns = unavailableCounter();
        const r = await runAgentTurn(
            params({ tier: 'free', model: 'claude-sonnet-5-5' }),
            d
        );
        expect(r).toEqual({ ok: false, error: 'server_busy' });
        expect(d.counters.turns.count).toBe(0);
        expect(p.call).not.toHaveBeenCalled();
    });

    it('회원 모델 턴은 premium_model 사용 로그를 남기고, 로그 실패는 무시한다', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = scriptedProvider([
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const recordUsage = vi.fn(async () => {
            throw new Error('db down');
        });
        const d = deps(p, { usageLogs: { recordUsage } });
        const r = await runAgentTurn(params({ model: 'claude-sonnet-5-5' }), d);
        expect(r.ok).toBe(true);
        expect(recordUsage).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: 'u1',
                actionType: 'premium_model',
                modelUsed: 'claude-sonnet-5-5',
                date: '2026-09-12',
            })
        );
        expect(d.counters.premiumTurns.count).toBe(1);
    });

    it('deps.maxOutputTokens가 프로바이더 호출에 그대로 전달된다', async () => {
        const p = scriptedProvider([
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, { maxOutputTokens: 1234 });
        await runAgentTurn(params(), d);
        expect(p.calls[0]!.maxOutputTokens).toBe(1234);
    });

    it('회원 모델 성공 + usageLogs 미주입 → ok, 예외 없음', async () => {
        const p = scriptedProvider([
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, { usageLogs: undefined });
        const r = await runAgentTurn(params({ model: 'claude-sonnet-5-5' }), d);
        expect(r.ok).toBe(true);
    });

    it('프로바이더 429 → rate_limited + 턴 환불', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = failingProvider(
            Object.assign(new Error('rl'), { status: 429 })
        );
        const d = deps(p);
        // `free` so the turn is actually counted and the refund is observable.
        const r = await runAgentTurn(params({ tier: 'free' }), d);
        expect(r).toEqual({
            ok: false,
            error: 'rate_limited',
            turnAt: expect.any(String),
        });
        expect(d.counters.turns.count).toBe(0);
    });

    it('프리미엄 모델 턴의 프로바이더 실패 → premium 카운터 환불(pro: 턴은 무제한, premium은 유한)', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = failingProvider(
            Object.assign(new Error('rl'), { status: 429 })
        );
        const d = deps(p);
        const r = await runAgentTurn(
            params({ tier: 'pro', model: 'claude-sonnet-5-5' }),
            d
        );
        expect(r).toEqual({
            ok: false,
            error: 'rate_limited',
            turnAt: expect.any(String),
        });
        expect(d.counters.premiumTurns.count).toBe(0);
        expect(d.counters.turns.count).toBe(0);
    });

    it('abort → aborted, 부분 텍스트 반환, 환불 없음', async () => {
        const controller = new AbortController();
        const p = {
            call: vi.fn(
                async (
                    o: CallAgentProviderOptions
                ): Promise<AgentProviderResult> => {
                    o.onEvent({ type: 'text', delta: '부분' });
                    controller.abort();
                    throw Object.assign(new Error('aborted'), {
                        name: 'AbortError',
                    });
                }
            ),
        };
        const d = deps(p);
        const r = await runAgentTurn(
            params({ tier: 'free', signal: controller.signal }),
            d
        );
        expect(r).toEqual({
            ok: false,
            error: 'aborted',
            partialText: '부분',
            turnAt: expect.any(String),
        });
        expect(d.counters.turns.count).toBe(1);
    });

    it('툴 실행 중 abort → 다음 프로바이더 호출 없이 aborted', async () => {
        const controller = new AbortController();
        const p = scriptedProvider([
            {
                text: '확인 중',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, {
            executeTool: vi.fn(async () => {
                controller.abort();
                return { error: 'aborted' };
            }),
        });
        const r = await runAgentTurn(
            params({ tier: 'free', signal: controller.signal }),
            d
        );
        expect(r).toEqual({
            ok: false,
            error: 'aborted',
            partialText: '확인 중',
            turnAt: expect.any(String),
        });
        expect(p.call).toHaveBeenCalledTimes(1);
        expect(d.counters.turns.count).toBe(1);
    });

    it('턴 마감 타이머: 응답 없는 프로바이더 → deadline, 환불 없음', async () => {
        vi.useFakeTimers();
        let providerSignal: AbortSignal | undefined;
        const p = {
            call: vi.fn((o: CallAgentProviderOptions) => {
                providerSignal = o.signal;
                return new Promise<AgentProviderResult>(() => {});
            }),
        };
        const d = deps(p);
        const pending = runAgentTurn(params({ tier: 'free' }), d);
        await vi.advanceTimersByTimeAsync(600_001);
        const r = await pending;
        expect(r).toEqual({
            ok: false,
            error: 'deadline',
            turnAt: expect.any(String),
        });
        expect(providerSignal?.aborted).toBe(true);
        expect(d.counters.turns.count).toBe(1);
    });

    it('시그널을 무시하는 툴 실행 중 abort → 300초를 기다리지 않고 aborted', async () => {
        const controller = new AbortController();
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    {
                        id: 'f1',
                        name: 'run_fresh_analysis',
                        args: { symbol: 'AAPL', kind: 'overall' },
                    },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, {
            executeTool: vi.fn(() => {
                setTimeout(() => controller.abort(), 5);
                return new Promise<unknown>(() => {});
            }),
        });
        const r = await runAgentTurn(
            params({ tier: 'free', signal: controller.signal }),
            d
        );
        expect(r).toEqual({
            ok: false,
            error: 'aborted',
            turnAt: expect.any(String),
        });
        expect(p.call).toHaveBeenCalledTimes(1);
        expect(d.counters.turns.count).toBe(1);
    });

    it('시그널을 무시하는 프로바이더가 abort 후 보낸 이벤트는 전달되지 않는다', async () => {
        const controller = new AbortController();
        let lateEmitted = false;
        const p = {
            call: vi.fn((o: CallAgentProviderOptions) => {
                setTimeout(() => controller.abort(), 1);
                setTimeout(() => {
                    o.onEvent({ type: 'text', delta: 'late' });
                    lateEmitted = true;
                }, 10);
                return new Promise<AgentProviderResult>(() => {});
            }),
        };
        const d = deps(p);
        const r = await runAgentTurn(params({ signal: controller.signal }), d);
        expect(r).toEqual({
            ok: false,
            error: 'aborted',
            turnAt: expect.any(String),
        });
        await vi.waitFor(() => expect(lateEmitted).toBe(true));
        expect(d.events).toEqual([]);
    });

    it('쿼터 소비 중 abort → 실행기 미호출, 유저 일일 카운터 환불', async () => {
        const controller = new AbortController();
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
        ]);
        const d = deps(p);
        const month = d.counters.webSearchGlobalMonth;
        const consume = month.consume.bind(month);
        month.consume = async (subject, limit) => {
            const ok = await consume(subject, limit);
            controller.abort();
            return ok;
        };
        const r = await runAgentTurn(params({ signal: controller.signal }), d);
        expect(r).toEqual({
            ok: false,
            error: 'aborted',
            turnAt: expect.any(String),
        });
        expect(d.executeTool).not.toHaveBeenCalled();
        expect(d.counters.webSearchUser.count).toBe(0);
        expect(d.events.some(e => e.type === 'tool_start')).toBe(false);
    });

    it('우리 시그널이 abort되지 않은 SDK AbortError → server_error + 턴 환불', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = failingProvider(
            Object.assign(new Error('aborted'), { name: 'AbortError' })
        );
        const d = deps(p);
        const r = await runAgentTurn(params({ tier: 'free' }), d);
        expect(r).toEqual({
            ok: false,
            error: 'server_error',
            turnAt: expect.any(String),
        });
        expect(d.counters.turns.count).toBe(0);
    });

    it('web_search 실행 실패 → 유저 일일 한도는 무제한이라 소비되지 않고, 전역 카운터는 유지', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, {
            executeTool: vi.fn(async () => ({ error: 'search_failed' })),
        });
        await runAgentTurn(params(), d);
        expect(d.counters.webSearchUser.count).toBe(0);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it('웹 검색 타임아웃 → 공용 검색 예산은 소비된 채 유지(요청이 이미 나갔을 수 있음)', async () => {
        vi.useFakeTimers();
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [
                    { id: 'w1', name: 'web_search', args: { query: 'x' } },
                ],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const d = deps(p, { executeTool: () => new Promise(() => {}) });
        const pending = runAgentTurn(params(), d);
        await vi.advanceTimersByTimeAsync(TOOL_TIMEOUT_MS.external + 1);
        const r = await pending;
        expect(r.ok).toBe(true);
        expect(toolResults(p.calls[1]!)).toEqual([{ error: 'timeout' }]);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it('max_tokens 종료는 ok + stopReason max_tokens', async () => {
        const p = scriptedProvider([
            {
                text: '잘린',
                toolCalls: [],
                stopReason: 'max_tokens',
                usage: USAGE,
            },
        ]);
        const r = await runAgentTurn(params(), deps(p));
        expect(r.ok && r.stopReason).toBe('max_tokens');
    });
});

describe('runAgentTurn — 첨부 이미지', () => {
    const image = { mediaType: 'image/webp' as const, data: 'AAAA' };
    const answer = (): AgentProviderResult => ({
        text: '답',
        toolCalls: [],
        stopReason: 'end',
        usage: USAGE,
    });

    it('이번 턴 user 메시지에만 이미지를 싣는다', async () => {
        const p = scriptedProvider([answer()]);
        await runAgentTurn(
            params({
                history: [
                    {
                        role: 'user',
                        content: '이전 질문\n[attached images: 1]',
                    },
                    { role: 'assistant', content: '이전 답' },
                ],
                userMessage: '이 차트 어때?',
                userImages: [image],
            }),
            deps(p)
        );
        const sent = p.calls[0]!.messages;
        expect(sent.at(-1)).toMatchObject({ role: 'user', images: [image] });
        expect(sent.slice(0, -1).every(m => m.images === undefined)).toBe(true);
    });

    it('기록 메시지에 남은 이미지는 다시 보내지 않는다', async () => {
        const p = scriptedProvider([answer()]);
        await runAgentTurn(
            params({
                history: [
                    { role: 'user', content: '이전 질문', images: [image] },
                    { role: 'assistant', content: '이전 답' },
                ],
            }),
            deps(p)
        );
        const sent = p.calls[0]!.messages;
        expect(sent.some(m => m.images !== undefined)).toBe(false);
        expect(sent[0]).toEqual({
            role: 'user',
            content: '이전 질문\n[attached images: 1]',
        });
    });

    it('소비자가 이미 붙인 표식은 다시 붙이지 않는다', async () => {
        const p = scriptedProvider([answer()]);
        await runAgentTurn(
            params({
                history: [
                    {
                        role: 'user',
                        content: '이전 질문\n[attached images: 1]',
                        images: [image],
                    },
                    { role: 'assistant', content: '이전 답' },
                ],
            }),
            deps(p)
        );
        expect(p.calls[0]!.messages[0]!.content).toBe(
            '이전 질문\n[attached images: 1]'
        );
    });

    it('형식이 맞지 않거나 데이터가 빈 이미지는 보내지 않는다', async () => {
        const p = scriptedProvider([answer()]);
        const bogus = [
            { mediaType: 'image/gif', data: 'AAAA' },
            { mediaType: 'image/png', data: '' },
        ] as unknown as NonNullable<RunAgentTurnParams['userImages']>;
        await runAgentTurn(params({ userImages: [...bogus, image] }), deps(p));
        expect(p.calls[0]!.messages.at(-1)!.images).toEqual([image]);
    });

    it('상한을 넘는 이미지는 앞에서부터 상한까지만 보낸다', async () => {
        const p = scriptedProvider([answer()]);
        const images = Array.from(
            { length: AGENT_IMAGES_PER_MESSAGE_MAX + 2 },
            (_, i) => ({ mediaType: 'image/png' as const, data: `D${i}` })
        );
        await runAgentTurn(params({ userImages: images }), deps(p));
        expect(p.calls[0]!.messages.at(-1)!.images).toEqual(
            images.slice(0, AGENT_IMAGES_PER_MESSAGE_MAX)
        );
    });

    it('이미지가 없으면 images 필드를 두지 않는다', async () => {
        const p = scriptedProvider([answer()]);
        await runAgentTurn(params({ userImages: [] }), deps(p));
        expect(p.calls[0]!.messages.at(-1)).not.toHaveProperty('images');
    });

    it('텍스트 없이 이미지만 있어도 턴을 진행한다', async () => {
        const p = scriptedProvider([answer()]);
        const result = await runAgentTurn(
            params({ userMessage: '', userImages: [image] }),
            deps(p)
        );
        expect(result.ok).toBe(true);
    });

    it('이미지 턴도 도구 결과 없는 이전 답변이 있으면 첫 스텝 도구 호출을 강제한다', async () => {
        const p = scriptedProvider([
            {
                text: '',
                toolCalls: [quoteCall],
                stopReason: 'tool_use',
                usage: USAGE,
            },
            answer(),
        ]);
        await runAgentTurn(
            params({
                history: [
                    { role: 'user', content: '엔비디아 어때?' },
                    { role: 'assistant', content: 'RSI 54로 중립입니다.' },
                ],
                userMessage: '이건 어때?',
                userImages: [image],
            }),
            deps(p)
        );
        expect(p.calls[0]!.toolChoice).toBe('required');
    });
});

describe('runAgentTurn — turn note persistence and prefix stability', () => {
    /** One member turn: a tool call, then the answer. */
    const toolThenAnswer = (): AgentProviderResult[] => [
        {
            text: '',
            toolCalls: [quoteCall],
            stopReason: 'tool_use',
            usage: USAGE,
        },
        { text: '답', toolCalls: [], stopReason: 'end', usage: USAGE },
    ];
    const answerOnly = (): AgentProviderResult[] => [
        { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
    ];

    /** Unwraps a lookup that must succeed, instead of a `!` assertion. */
    function must<T>(value: T | undefined): T {
        if (value === undefined) throw new Error('expected a value');
        return value;
    }

    /** The only provider call of a single-call turn. */
    const onlyCall = (p: { calls: CallAgentProviderOptions[] }) =>
        must(p.calls.at(-1));

    interface Request {
        /** Turn the request belongs to (1-based). */
        turn: number;
        system: string;
        tools: unknown;
        messages: AgentMessage[];
    }
    interface Simulated {
        requests: Request[];
        turnAts: string[];
        rows: AgentMessage[];
    }

    /**
     * Runs `turnCount` member turns, storing history exactly as a consumer
     * does: the user row with the returned `turnAt`, then the
     * intermediate rows, then the assistant.
     */
    function simulate(
        turnCount: number,
        paramOverrides: (
            turn: number
        ) => Partial<RunAgentTurnParams> = () => ({}),
        executeTool?: RunAgentTurnDependencies['executeTool']
    ): Promise<Simulated> {
        const turns = Array.from({ length: turnCount }, (_, i) => i + 1);
        return turns.reduce<Promise<Simulated>>(
            async (previous, turn) => {
                const state = await previous;
                const p = scriptedProvider(toolThenAnswer());
                const userMessage = `질문 ${turn}`;
                const r = await runAgentTurn(
                    params({
                        history: state.rows,
                        userMessage,
                        now: new Date(Date.UTC(2026, 8, 12, 14, 30 + turn * 7)),
                        ...paramOverrides(turn),
                    }),
                    deps(p, executeTool ? { executeTool } : {})
                );
                if (!r.ok || r.turnAt === undefined)
                    throw new Error('expected ok with a turn instant');
                return {
                    requests: [
                        ...state.requests,
                        ...p.calls.map(c => ({
                            turn,
                            system: c.system,
                            tools: c.tools,
                            messages: c.messages,
                        })),
                    ],
                    turnAts: [...state.turnAts, r.turnAt],
                    rows: [
                        ...state.rows,
                        {
                            role: 'user' as const,
                            content: userMessage,
                            turnAt: r.turnAt,
                        },
                        ...r.intermediate,
                        r.assistant,
                    ],
                };
            },
            Promise.resolve({ requests: [], turnAts: [], rows: [] })
        );
    }

    const firstOfTurn = (requests: readonly Request[], turn: number): Request =>
        must(requests.find(r => r.turn === turn));
    const lastOfTurn = (requests: readonly Request[], turn: number): Request =>
        must(requests.filter(r => r.turn === turn).at(-1));

    const startsWith = (
        whole: readonly AgentMessage[],
        prefix: readonly AgentMessage[]
    ): boolean =>
        prefix.length <= whole.length &&
        prefix.every((m, i) => JSON.stringify(m) === JSON.stringify(whole[i]));

    /** Over the 1,400-char keep limit, so it flips to a marker once old. */
    const bigExecutor = async (name: string) => ({
        tool: name,
        symbol: 'AAPL',
        text: 'x'.repeat(2_000),
    });

    it("turn N+1 extends turn N's last request, except at the turns where a tool result flips to omitted", async () => {
        const { requests } = await simulate(9, () => ({}), bigExecutor);
        const extendsPrevious = (turn: number): boolean =>
            startsWith(
                firstOfTurn(requests, turn).messages,
                lastOfTurn(requests, turn - 1).messages
            );

        [2, 3, 4, 6, 8].forEach(turn =>
            expect(extendsPrevious(turn)).toBe(true)
        );
        [5, 7, 9].forEach(turn => expect(extendsPrevious(turn)).toBe(false));
        const first = firstOfTurn(requests, 1);
        Array.from({ length: 8 }, (_, i) => i + 2).forEach(turn => {
            expect(firstOfTurn(requests, turn).system).toBe(first.system);
            expect(firstOfTurn(requests, turn).tools).toEqual(first.tools);
        });
    });

    it('small tool results stay verbatim, so no turn flips and every request extends the previous one', async () => {
        const { requests } = await simulate(9);
        Array.from({ length: 8 }, (_, i) => i + 2).forEach(turn =>
            expect(
                startsWith(
                    firstOfTurn(requests, turn).messages,
                    lastOfTurn(requests, turn - 1).messages
                )
            ).toBe(true)
        );
        const sent = lastOfTurn(requests, 9).messages;
        expect(
            sent.filter(
                m => m.role === 'tool' && m.content.includes('"omitted"')
            )
        ).toHaveLength(0);
    });

    /** A mid-minute instant with milliseconds: the note's lead ("in 22m") reads them. */
    const AT = new Date('2026-11-20T14:08:41.250Z');
    const FIRST = '엔비디아 어때?';
    const replayHistory = (turnAt: string): AgentMessage[] => [
        { role: 'user', content: FIRST, turnAt },
        { role: 'assistant', content: 'RSI 54로 중립입니다.' },
    ];
    const firstMessageSent = (p: { calls: CallAgentProviderOptions[] }) =>
        must(onlyCall(p).messages.at(0)).content;
    const liveMessageSent = (p: { calls: CallAgentProviderOptions[] }) =>
        must(onlyCall(p).messages.at(-1)).content;

    it('a history message with turnAt = T replays byte-identical to the live message sent at T', async () => {
        const live = scriptedProvider(answerOnly());
        const liveResult = await runAgentTurn(
            params({ userMessage: FIRST, now: AT }),
            deps(live)
        );
        if (!liveResult.ok) throw new Error('expected ok');
        const later = scriptedProvider(answerOnly());
        await runAgentTurn(
            params({
                history: replayHistory(must(liveResult.turnAt)),
                now: new Date('2026-11-21T03:00:00.000Z'),
            }),
            deps(later)
        );
        expect(firstMessageSent(later)).toBe(liveMessageSent(live));
        expect(firstMessageSent(later)).toContain('(in 22m)');
    });

    it('turnAt round-trips through toISOString at millisecond precision', async () => {
        const p = scriptedProvider(answerOnly());
        const r = await runAgentTurn(params({ now: AT }), deps(p));
        if (!r.ok) throw new Error('expected ok');
        expect(r.turnAt).toBe('2026-11-20T14:08:41.250Z');
        expect(new Date(must(r.turnAt)).getTime()).toBe(AT.getTime());
    });

    it('a different time zone on the later turn changes only that message note (one cache miss)', async () => {
        const live = scriptedProvider(answerOnly());
        await runAgentTurn(params({ userMessage: FIRST, now: AT }), deps(live));
        const later = scriptedProvider(answerOnly());
        await runAgentTurn(
            params({
                history: replayHistory(AT.toISOString()),
                timeZone: 'America/Los_Angeles',
            }),
            deps(later)
        );
        const replayed = firstMessageSent(later);
        expect(replayed).not.toBe(liveMessageSent(live));
        expect(replayed).toBe(
            composeAgentUserMessage(
                buildAgentTurnContext({
                    locale: 'ko',
                    now: AT,
                    timeZone: 'America/Los_Angeles',
                }),
                FIRST
            )
        );
        expect(onlyCall(later).messages.slice(1, 2)).toEqual([
            { role: 'assistant', content: 'RSI 54로 중립입니다.' },
        ]);
    });

    it.each([
        ['', 'empty'],
        ['garbage', 'not a date'],
        ['2026-11-20', 'date only'],
        ['2026-11-20T14:08:41Z', 'no milliseconds'],
        ['2026-13-45T00:00:00.000Z', 'impossible date'],
    ])(
        'an invalid turnAt (%s: %s) replays the message without a note',
        async value => {
            const p = scriptedProvider(answerOnly());
            await runAgentTurn(
                params({ history: replayHistory(value) }),
                deps(p)
            );
            expect(onlyCall(p).messages.slice(0, 1)).toEqual([
                { role: 'user', content: FIRST },
            ]);
        }
    );

    it('never hands a provider a turnAt key', async () => {
        const { requests } = await simulate(4);
        const keys = requests.flatMap(r => r.messages.map(m => 'turnAt' in m));
        expect(keys.length).toBeGreaterThan(0);
        expect(keys.every(has => !has)).toBe(true);
    });

    it('history without turnAt is sent as stored', async () => {
        const history: AgentMessage[] = [
            { role: 'user', content: '엔비디아 어때?' },
            { role: 'assistant', content: 'RSI 54로 중립입니다.' },
        ];
        const p = scriptedProvider(answerOnly());
        await runAgentTurn(params({ history }), deps(p));
        expect(onlyCall(p).messages.slice(0, -1)).toEqual(history);
    });

    it('strips turnAt from assistant and tool messages without adding a note or touching content', async () => {
        const history: AgentMessage[] = [
            { role: 'user', content: FIRST },
            {
                role: 'assistant',
                content: '',
                toolCalls: [quoteCall],
                turnAt: AT.toISOString(),
            },
            {
                role: 'tool',
                content: '{"price":1}',
                toolCallId: quoteCall.id,
                toolName: quoteCall.name,
                turnAt: AT.toISOString(),
            },
            { role: 'assistant', content: '답', turnAt: AT.toISOString() },
        ];
        const p = scriptedProvider(answerOnly());
        await runAgentTurn(params({ history }), deps(p));
        const sent = onlyCall(p).messages;
        expect(sent.slice(0, 4)).toEqual([
            { role: 'user', content: FIRST },
            { role: 'assistant', content: '', toolCalls: [quoteCall] },
            {
                role: 'tool',
                content: '{"price":1}',
                toolCallId: quoteCall.id,
                toolName: quoteCall.name,
            },
            { role: 'assistant', content: '답' },
        ]);
        expect(sent.some(m => 'turnAt' in m)).toBe(false);
    });

    it('returns the turn instant on success and on a provider failure, never on a gate refusal', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const ok = await runAgentTurn(
            params({ now: AT }),
            deps(scriptedProvider(answerOnly()))
        );
        expect(ok).toMatchObject({ ok: true, turnAt: AT.toISOString() });

        const failed = await runAgentTurn(
            params({ tier: 'free', now: AT }),
            deps(
                failingProvider(Object.assign(new Error('rl'), { status: 429 }))
            )
        );
        expect(failed).toMatchObject({
            ok: false,
            error: 'rate_limited',
            turnAt: AT.toISOString(),
        });

        const gated = deps(scriptedProvider([]));
        gated.counters.turns = memoryCounter(0);
        const refused = await runAgentTurn(params({ tier: 'free' }), gated);
        expect(refused).toEqual({ ok: false, error: 'turn_limit' });
        expect('turnAt' in refused).toBe(false);
    });

    it('passes krSession into the note and keeps the system prompt independent of it', async () => {
        const krSession = {
            kind: 'scheduled' as const,
            timeZone: 'Asia/Seoul',
            openMinute: 540,
            closeMinute: 930,
            weekendDays: [0, 6],
        };
        const withKr = scriptedProvider(answerOnly());
        const without = scriptedProvider(answerOnly());
        await runAgentTurn(params({ krSession }), deps(withKr));
        await runAgentTurn(params(), deps(without));
        expect(must(onlyCall(withKr).messages.at(-1)).content).toContain(
            '- Korean stocks (KRX): closed; opens Mon 2026-09-14 09:00 KST'
        );
        expect(must(onlyCall(without).messages.at(-1)).content).not.toContain(
            'KRX'
        );
        expect(onlyCall(withKr).system).toBe(onlyCall(without).system);
    });

    it('the system prompt is byte-identical for any now', async () => {
        const { requests } = await simulate(3, turn => ({
            now: new Date(Date.UTC(2026, 8, 12 + turn * 9, turn * 5)),
        }));
        expect(new Set(requests.map(r => r.system)).size).toBe(1);
    });
});

function required<T>(value: T | undefined): T {
    if (value === undefined) throw new Error('expected a value');
    return value;
}

describe('runAgentTurn toolSet', () => {
    const schemaWith = (property: string) =>
        ({
            type: 'object',
            properties: { [property]: { type: 'string' } },
            required: [property],
            additionalProperties: false,
        }) as const;
    const lookup: AgentToolDefinition = {
        name: 'lookup_thing',
        description: 'Look a thing up.',
        costClass: 'free',
        inputSchema: schemaWith('id'),
        // Only ids other than "free" use the cap, like a read next to a listing.
        perTurn: { max: 2, counts: args => args.id !== 'free' },
    };
    const scan: AgentToolDefinition = {
        name: 'scan_web',
        description: 'Scan the web.',
        costClass: 'external',
        inputSchema: schemaWith('q'),
        meter: 'webSearch',
    };
    const slow: AgentToolDefinition = {
        name: 'slow_job',
        description: 'A slow job.',
        costClass: 'expensive',
        inputSchema: schemaWith('mode'),
        estimatedSeconds: args => (args.mode === 'long' ? 99 : undefined),
    };
    const customSet: AgentToolSet = {
        ...TEST_AGENT_TOOL_SET,
        version: 'custom.1',
        tools: [lookup, scan, slow],
        routingRows: [
            { requires: ['lookup_thing'], text: 'Things → lookup_thing.' },
        ],
    };
    const customParams = (overrides: Partial<RunAgentTurnParams> = {}) =>
        params({
            toolSet: customSet,
            availableTools: new Set(['lookup_thing', 'scan_web', 'slow_job']),
            ...overrides,
        });
    const oneStep = (
        ...toolCalls: Array<{
            id: string;
            name: string;
            args: Record<string, unknown>;
        }>
    ) =>
        scriptedProvider([
            { text: '', toolCalls, stopReason: 'tool_use', usage: USAGE },
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);

    it('executor 계량: 쿼터 확인이 실패하면 경고 로그에 소비자가 정한 도구 이름이 찍힌다', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = oneStep({ id: 's1', name: 'scan_web', args: { q: 'x' } });
        const d = deps(p, {
            webSearchMetering: 'executor',
            executeTool: vi.fn(
                async (
                    _name: string,
                    _args: Record<string, unknown>,
                    ctx: ToolExecutionContext
                ) => ({ claim: await ctx.claimWebSearchUnit?.() })
            ),
            globalLimits: { webSearchPerDay: 7, webSearchPerMonth: 70 },
        });
        // An outage (CounterStoreUnavailableError) is silent by design; any other
        // failure is the one that logs.
        d.counters.webSearchGlobalDay.consume = async () => {
            throw new Error('boom');
        };
        await runAgentTurn(customParams(), d);
        expect(warn).toHaveBeenCalledWith(
            '[runAgentTurn] tool quota check failed',
            expect.objectContaining({ name: 'scan_web' })
        );
    });

    it('제공자에는 묶음의 도구만, 부가 필드 없이 정의한 키 순서대로 간다', async () => {
        const p = scriptedProvider([
            { text: 'hi', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        await runAgentTurn(
            customParams({
                availableTools: new Set([
                    'lookup_thing',
                    'slow_job',
                    'search_ticker',
                ]),
            }),
            deps(p)
        );
        const first = required(p.calls.find(() => true));
        expect(first.tools.map(t => t.name)).toEqual([
            'lookup_thing',
            'slow_job',
        ]);
        expect(first.tools.map(t => Object.keys(t))).toEqual([
            ['name', 'description', 'costClass', 'inputSchema'],
            ['name', 'description', 'costClass', 'inputSchema'],
        ]);
        expect(first.system).toContain('- Things → lookup_thing.');
        expect(first.system).not.toContain('search_ticker');
    });

    it('묶음에 없는 도구는 availableTools에 있어도 unknown_tool이다', async () => {
        const p = oneStep({
            id: 'c1',
            name: 'get_quote',
            args: { symbols: ['AAPL'] },
        });
        const d = deps(p);
        await runAgentTurn(
            customParams({
                availableTools: new Set(['lookup_thing', 'get_quote']),
            }),
            d
        );
        expect(d.executeTool).not.toHaveBeenCalled();
        expect(toolResults(required(p.calls[1]))).toEqual([
            { error: 'unknown_tool' },
        ]);
    });

    it('perTurn.max는 counts가 받아들인 호출만 세고, 초과분은 per_turn quota다', async () => {
        const call = (id: string, thing: string) => ({
            id,
            name: 'lookup_thing',
            args: { id: thing },
        });
        const p = oneStep(
            call('a', 'free'),
            call('b', 'x'),
            call('c', 'free'),
            call('d', 'y'),
            call('e', 'z'),
            call('f', 'free')
        );
        const d = deps(p);
        await runAgentTurn(customParams(), d);
        expect(
            toolResults(required(p.calls[1])).map(
                r => (r as { error?: string }).error
            )
        ).toEqual([
            undefined,
            undefined,
            undefined,
            undefined,
            'quota',
            undefined,
        ]);
        expect(d.executeTool).toHaveBeenCalledTimes(5);
    });

    it("meter 'webSearch'인 도구는 이름과 무관하게 웹 검색 카운터를 쓴다", async () => {
        const p = oneStep(
            { id: 's', name: 'scan_web', args: { q: 'x' } },
            { id: 'l', name: 'lookup_thing', args: { id: 'x' } }
        );
        const d = deps(p);
        await runAgentTurn(customParams(), d);
        expect(d.executeTool).toHaveBeenCalledTimes(2);
        expect(d.counters.webSearchGlobalDay.count).toBe(1);
        expect(d.counters.webSearchGlobalMonth.count).toBe(1);
    });

    it('이름이 web_search여도 meter가 없으면 웹 검색 카운터를 쓰지 않는다', async () => {
        const noMeterSet: AgentToolSet = {
            ...customSet,
            tools: [{ ...scan, name: 'web_search', meter: undefined }],
        };
        const p = oneStep({
            id: 'w',
            name: 'web_search',
            args: { q: 'y' },
        });
        const d = deps(p);
        await runAgentTurn(
            customParams({
                toolSet: noMeterSet,
                availableTools: new Set(['web_search']),
            }),
            d
        );
        expect(d.executeTool).toHaveBeenCalledTimes(1);
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
        expect(d.counters.webSearchGlobalMonth.count).toBe(0);
    });

    it('executor 계량에서는 meter 도구에만 claim 클로저를 준다', async () => {
        const p = oneStep(
            { id: 's', name: 'scan_web', args: { q: 'x' } },
            { id: 'l', name: 'lookup_thing', args: { id: 'x' } }
        );
        const seen = new Map<string, boolean>();
        const d = deps(p, {
            webSearchMetering: 'executor',
            executeTool: vi.fn(
                async (
                    name: string,
                    _a: unknown,
                    ctx: ToolExecutionContext
                ) => {
                    seen.set(name, ctx.claimWebSearchUnit !== undefined);
                    return { ok: true };
                }
            ),
        });
        await runAgentTurn(customParams(), d);
        expect(Object.fromEntries(seen)).toEqual({
            scan_web: true,
            lookup_thing: false,
        });
        expect(d.counters.webSearchGlobalDay.count).toBe(0);
    });

    describe("meter 'sharedWebSearch'", () => {
        const fallback: AgentToolDefinition = {
            name: 'find_thing',
            description: 'Find a thing, searching the web only when needed.',
            costClass: 'external',
            inputSchema: schemaWith('id'),
            meter: 'sharedWebSearch',
        };
        const sharedSet: AgentToolSet = {
            ...customSet,
            tools: [lookup, scan, fallback],
        };
        const sharedParams = () =>
            customParams({
                toolSet: sharedSet,
                availableTools: new Set([
                    'lookup_thing',
                    'scan_web',
                    'find_thing',
                ]),
            });
        const find = (id: string) => ({
            id,
            name: 'find_thing',
            args: { id: 'x' },
        });
        /** Claims once when `search` is true, like an executor that hit its fallback. */
        const fallbackExecutor = (search: boolean) =>
            vi.fn(
                async (
                    name: string,
                    _args: Record<string, unknown>,
                    ctx: ToolExecutionContext
                ) => ({
                    tool: name,
                    offered: ctx.claimWebSearchUnit !== undefined,
                    claim: search ? await ctx.claimWebSearchUnit?.() : null,
                })
            );

        // Every tier's `webSearchPerDay` is `Infinity`, which never touches the
        // per-user counter, so "no per-user unit" is only observable under a finite limit.
        const limits = AGENT_LIMITS.webSearchPerDay as Record<Tier, number>;
        const original = limits.member;
        afterEach(() => {
            limits.member = original;
        });

        it.each(['gate', 'executor'] as const)(
            '%s 계량: 검색하지 않는 호출은 유저 쿼터도 공용 예산도 쓰지 않고, claim 클로저는 받는다',
            async metering => {
                limits.member = 5;
                const p = oneStep(find('f1'));
                const d = deps(p, {
                    webSearchMetering: metering,
                    executeTool: fallbackExecutor(false),
                });
                await runAgentTurn(sharedParams(), d);
                expect(toolResults(required(p.calls[1]))).toEqual([
                    { tool: 'find_thing', offered: true, claim: null },
                ]);
                expect(d.counters.webSearchUser.count).toBe(0);
                expect(d.counters.webSearchGlobalDay.count).toBe(0);
                expect(d.counters.webSearchGlobalMonth.count).toBe(0);
            }
        );

        it.each(['gate', 'executor'] as const)(
            '%s 계량: 실행기가 claim하면 공용 일·월 예산을 한 단위씩 쓰고 유저 쿼터는 쓰지 않는다',
            async metering => {
                limits.member = 5;
                const p = oneStep(find('f1'));
                const d = deps(p, {
                    webSearchMetering: metering,
                    executeTool: fallbackExecutor(true),
                });
                await runAgentTurn(sharedParams(), d);
                expect(toolResults(required(p.calls[1]))).toEqual([
                    {
                        tool: 'find_thing',
                        offered: true,
                        claim: { ok: true },
                    },
                ]);
                expect(d.counters.webSearchUser.count).toBe(0);
                expect(d.counters.webSearchGlobalDay.count).toBe(1);
                expect(d.counters.webSearchGlobalMonth.count).toBe(1);
            }
        );

        it("같은 조건에서 meter 'webSearch' 도구는 유저 쿼터를 쓴다(대조)", async () => {
            limits.member = 5;
            const p = oneStep({ id: 's', name: 'scan_web', args: { q: 'x' } });
            const d = deps(p);
            await runAgentTurn(sharedParams(), d);
            expect(d.counters.webSearchUser.count).toBe(1);
        });

        it('공용 예산이 찼으면 claim이 거절을 돌려주고, 실행기는 계속 실행된다', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const p = oneStep(find('f1'));
            const d = deps(p, {
                executeTool: fallbackExecutor(true),
                globalLimits: { webSearchPerDay: 0, webSearchPerMonth: 70 },
            });
            await runAgentTurn(sharedParams(), d);
            expect(d.executeTool).toHaveBeenCalledTimes(1);
            expect(toolResults(required(p.calls[1]))).toEqual([
                {
                    tool: 'find_thing',
                    offered: true,
                    claim: {
                        ok: false,
                        refusal: { error: 'quota', scope: 'global_day' },
                    },
                },
            ]);
            expect(d.counters.webSearchGlobalMonth.count).toBe(0);
        });

        it('월 공용 예산이 찼으면 global_month로 거절하고, 잡아 둔 일 단위는 돌려준다', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const p = oneStep(find('f1'));
            const d = deps(p, {
                executeTool: fallbackExecutor(true),
                globalLimits: { webSearchPerDay: 7, webSearchPerMonth: 0 },
            });
            await runAgentTurn(sharedParams(), d);
            expect(toolResults(required(p.calls[1]))).toEqual([
                {
                    tool: 'find_thing',
                    offered: true,
                    claim: {
                        ok: false,
                        refusal: { error: 'quota', scope: 'global_month' },
                    },
                },
            ]);
            expect(d.counters.webSearchGlobalDay.count).toBe(0);
            expect(d.counters.webSearchUser.count).toBe(0);
        });

        it('gate 계량에서 다른 도구의 claim 유무는 그대로다', async () => {
            const p = oneStep(
                find('f'),
                { id: 's', name: 'scan_web', args: { q: 'x' } },
                { id: 'l', name: 'lookup_thing', args: { id: 'x' } }
            );
            const seen = new Map<string, boolean>();
            const d = deps(p, {
                executeTool: vi.fn(
                    async (
                        name: string,
                        _a: unknown,
                        ctx: ToolExecutionContext
                    ) => {
                        seen.set(name, ctx.claimWebSearchUnit !== undefined);
                        return { ok: true };
                    }
                ),
            });
            await runAgentTurn(sharedParams(), d);
            expect(Object.fromEntries(seen)).toEqual({
                find_thing: true,
                scan_web: false,
                lookup_thing: false,
            });
        });
    });

    it('estimatedSeconds는 tool_start에 실리고, undefined면 키가 없다', async () => {
        const p = oneStep(
            { id: 'l', name: 'slow_job', args: { mode: 'long' } },
            { id: 'q', name: 'slow_job', args: { mode: 'quick' } },
            { id: 'n', name: 'lookup_thing', args: { id: 'x' } }
        );
        const d = deps(p);
        await runAgentTurn(customParams(), d);
        const starts = d.events.flatMap(e =>
            e.type === 'tool_start'
                ? [[e.id, e.estimatedSeconds, 'estimatedSeconds' in e]]
                : []
        );
        expect(starts).toEqual([
            ['l', 99, true],
            ['q', undefined, false],
            ['n', undefined, false],
        ]);
    });

    describe('dailyQuota', () => {
        // Every tier's `freshAnalysisPerDay` is `Infinity`, which never touches the
        // counter, so the routing is only observable under a finite limit.
        const limits = AGENT_LIMITS.freshAnalysisPerDay as Record<Tier, number>;
        const original = limits.member;
        afterEach(() => {
            limits.member = original;
        });

        const twoCalls = (name: string) =>
            oneStep(
                { id: 'a', name, args: { mode: 'long' } },
                { id: 'b', name, args: { mode: 'quick' } }
            );
        const runWith = async (tool: AgentToolDefinition) => {
            limits.member = 1;
            const p = twoCalls(tool.name);
            const d = deps(p);
            await runAgentTurn(
                customParams({
                    toolSet: { ...customSet, tools: [tool] },
                    availableTools: new Set([tool.name]),
                }),
                d
            );
            return {
                results: toolResults(required(p.calls[1])),
                counted: d.counters.freshAnalysis.count,
                executed: vi.mocked(d.executeTool).mock.calls.length,
            };
        };

        it("dailyQuota 'freshAnalysis'인 도구는 이름과 무관하게 일일 분석 쿼터를 쓴다", async () => {
            const r = await runWith({
                ...slow,
                name: 'deep_run',
                dailyQuota: 'freshAnalysis',
            });
            expect(r.counted).toBe(1);
            expect(r.executed).toBe(1);
            expect(r.results[1]).toEqual({ error: 'quota', scope: 'daily' });
        });

        it('dailyQuota가 없으면 이름이 run_fresh_analysis여도 일일 분석 쿼터를 쓰지 않는다', async () => {
            // The name-keyed fallback went away with the built-in tool set:
            // only the definition's field decides.
            const r = await runWith({ ...slow, name: 'run_fresh_analysis' });
            expect(r.counted).toBe(0);
            expect(r.executed).toBe(2);
            expect(r.results).not.toContainEqual({
                error: 'quota',
                scope: 'daily',
            });
        });

        it('dailyQuota가 없고 다른 이름인 도구는 일일 분석 쿼터를 쓰지 않는다', async () => {
            const r = await runWith(slow);
            expect(r.counted).toBe(0);
            expect(r.executed).toBe(2);
            expect(r.results).not.toContainEqual({
                error: 'quota',
                scope: 'daily',
            });
        });

        it('테스트 묶음의 run_fresh_analysis는 정의의 dailyQuota로 쿼터를 쓴다', async () => {
            limits.member = 1;
            const fresh = (id: string) => ({
                id,
                name: 'run_fresh_analysis',
                args: { symbol: 'AAPL', kind: 'technical' },
            });
            const p = oneStep(fresh('a'), fresh('b'));
            const d = deps(p);
            await runAgentTurn(params(), d);
            expect(d.counters.freshAnalysis.count).toBe(1);
            expect(toolResults(required(p.calls[1]))[1]).toEqual({
                error: 'quota',
                scope: 'daily',
            });
        });
    });
});

describe("runAgentTurn distinctSymbols: 'uncounted'", () => {
    const SCAN_MAX = 2;
    const listTool = (
        name: string,
        extra: Partial<AgentToolDefinition> = {}
    ): AgentToolDefinition => ({
        name,
        description: `${name} description`,
        costClass: 'free',
        inputSchema: {
            type: 'object',
            properties: {
                symbols: { type: 'array', items: { type: 'string' } },
            },
            required: ['symbols'],
            additionalProperties: false,
        },
        ...extra,
    });
    const uncountedScan = listTool('scan_list', {
        distinctSymbols: 'uncounted',
    });
    const cappedScan = listTool('capped_scan', {
        distinctSymbols: 'uncounted',
        perTurn: { max: SCAN_MAX },
    });
    const countedScan = listTool('counted_list');
    const read: AgentToolDefinition = {
        name: 'read_symbol',
        description: 'Read one symbol.',
        costClass: 'free',
        inputSchema: {
            type: 'object',
            properties: { symbol: { type: 'string' } },
            required: ['symbol'],
            additionalProperties: false,
        },
    };
    const tools = [uncountedScan, cappedScan, countedScan, read];
    const SEVEN = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const EXECUTED = { ok: true };
    const refused = (scope: string) => ({ error: 'quota', scope });
    const scanCall = (name: string, symbols: readonly string[] = SEVEN) => ({
        name,
        args: { symbols: [...symbols] },
    });
    const readCall = (symbol: string) => ({
        name: 'read_symbol',
        args: { symbol },
    });

    /** Runs one turn with the given steps; returns every tool result in model order. */
    const run = async (
        ...steps: ReadonlyArray<
            ReadonlyArray<{ name: string; args: Record<string, unknown> }>
        >
    ) => {
        const p = scriptedProvider([
            ...steps.map((calls, step) => ({
                text: '',
                toolCalls: calls.map((c, i) => ({ ...c, id: `s${step}c${i}` })),
                stopReason: 'tool_use' as const,
                usage: USAGE,
            })),
            { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
        ]);
        const executeTool = vi.fn(async () => EXECUTED);
        await runAgentTurn(
            params({
                toolSet: { ...TEST_AGENT_TOOL_SET, tools, routingRows: [] },
                availableTools: new Set(tools.map(t => t.name)),
            }),
            deps(p, { executeTool })
        );
        return {
            results: toolResults(required(p.calls.at(-1))),
            executeTool,
        };
    };

    it('runs one call that names more symbols than the cap', async () => {
        expect(SEVEN.length).toBeGreaterThan(
            AGENT_TURN_CAPS.maxDistinctSymbols
        );
        const { results, executeTool } = await run([scanCall('scan_list')]);
        expect(results).toEqual([EXECUTED]);
        expect(executeTool).toHaveBeenCalledExactlyOnceWith(
            'scan_list',
            { symbols: SEVEN },
            expect.anything()
        );
    });

    it('leaves later per-symbol calls the full allowance, and the sixth distinct symbol is refused', async () => {
        const { results } = await run(
            [scanCall('scan_list')],
            // A, B and C were in the list; X, Y and Z were not.
            ['A', 'B', 'X', 'C', 'Y', 'Z'].map(readCall)
        );
        expect(results).toEqual([
            EXECUTED,
            EXECUTED,
            EXECUTED,
            EXECUTED,
            EXECUTED,
            EXECUTED,
            refused('per_turn_symbols'),
        ]);
    });

    it('refuses the same list on a tool without the field', async () => {
        const { results, executeTool } = await run([scanCall('counted_list')]);
        expect(results).toEqual([refused('per_turn_symbols')]);
        expect(executeTool).not.toHaveBeenCalled();
    });

    it('still applies the perTurn cap of the tool', async () => {
        const { results } = await run([
            scanCall('capped_scan'),
            scanCall('capped_scan'),
            scanCall('capped_scan'),
        ]);
        expect(results).toEqual([EXECUTED, EXECUTED, refused('per_turn')]);
    });

    it('still counts toward the global maxToolCalls', async () => {
        const cap = AGENT_TURN_CAPS.maxToolCalls;
        const { results, executeTool } = await run(
            Array.from({ length: cap + 1 }, () => scanCall('scan_list'))
        );
        expect(results).toEqual([
            ...Array.from({ length: cap }, () => EXECUTED),
            refused('per_turn_tools'),
        ]);
        expect(executeTool).toHaveBeenCalledTimes(cap);
    });

    it('does not change which counted call of a mixed step is refused', async () => {
        const { results } = await run([
            readCall('A'),
            readCall('B'),
            scanCall('scan_list'),
            scanCall('counted_list', ['C', 'D', 'E']),
            readCall('F'),
            // The turn is full: a list still runs, and so does a symbol already counted.
            scanCall('scan_list', ['H', 'I', 'J', 'K', 'L', 'M']),
            readCall('A'),
        ]);
        expect(results).toEqual([
            EXECUTED,
            EXECUTED,
            EXECUTED,
            EXECUTED,
            refused('per_turn_symbols'),
            EXECUTED,
            EXECUTED,
        ]);
    });
});

describe('runAgentTurn per-tool caps of the test tool set (reference table)', () => {
    // Expected outcomes are written out by hand from AGENT_TURN_CAPS (web 4,
    // fresh 3, filing reads 2, X 3, charts 3, tool calls 30), not read back from
    // the definitions, so a changed cap or a lost `counts` fails here.
    const RUN = [
        ...Array.from({ length: 6 }, (_, i) => ({
            id: `w${i}`,
            name: 'web_search',
            args: { query: `q${i}` },
        })),
        ...['technical', 'overall', 'news', 'options', 'technical'].map(
            (kind, i) => ({
                id: `f${i}`,
                name: 'run_fresh_analysis',
                args: { symbol: 'AAPL', kind },
            })
        ),
        {
            id: 'r0',
            name: 'get_company_filings',
            args: { symbol: 'AAPL', accession: 'a0' },
        },
        { id: 'r1', name: 'get_company_filings', args: { symbol: 'AAPL' } },
        {
            id: 'r2',
            name: 'get_company_filings',
            args: { symbol: 'AAPL', accession: 'a2' },
        },
        {
            id: 'r3',
            name: 'get_company_filings',
            args: { symbol: 'AAPL', accession: 'a3' },
        },
        {
            id: 'r4',
            name: 'get_company_filings',
            args: { symbol: 'AAPL', accession: '  ' },
        },
        ...Array.from({ length: 5 }, (_, i) => ({
            id: `x${i}`,
            name: 'get_x_posts',
            args: { symbol: 'AAPL' },
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
            id: `c${i}`,
            name: 'show_chart',
            args: { kind: 'portfolio' },
        })),
        { id: 'u', name: 'nope', args: {} },
        ...Array.from({ length: 14 }, (_, i) => ({
            id: `q${i}`,
            name: 'get_quote',
            args: { symbols: ['AAPL'] },
        })),
    ];
    const refused = (scope: string) => ({ error: 'quota', scope });
    const EXPECTED: Record<string, unknown> = {
        w4: refused('per_turn'),
        w5: refused('per_turn'),
        f3: refused('per_turn'),
        f4: refused('per_turn'),
        r3: refused('per_turn'),
        x3: refused('per_turn'),
        x4: refused('per_turn'),
        c3: refused('per_turn'),
        c4: refused('per_turn'),
        u: { error: 'unknown_tool' },
        q13: refused('per_turn_tools'),
    };

    it.each(['gate', 'executor'] as const)(
        '한 스텝의 혼합 호출은 정해진 호출만 거절한다 (%s 계량)',
        async metering => {
            const p = scriptedProvider([
                {
                    text: '',
                    toolCalls: RUN,
                    stopReason: 'tool_use',
                    usage: USAGE,
                },
                { text: 'ok', toolCalls: [], stopReason: 'end', usage: USAGE },
            ]);
            const d = deps(p, {
                webSearchMetering: metering,
                executeTool: vi.fn(
                    async (
                        name: string,
                        _a: unknown,
                        ctx: ToolExecutionContext
                    ) => {
                        await ctx.claimWebSearchUnit?.();
                        return { ok: name };
                    }
                ),
            });
            await runAgentTurn(
                params({ availableTools: new Set(TEST_AGENT_TOOL_NAMES) }),
                d
            );
            const byId = Object.fromEntries(
                required(p.calls[1])
                    .messages.filter(m => m.role === 'tool')
                    .map(m => [m.toolCallId, JSON.parse(m.content)])
            );
            const actual = Object.fromEntries(
                RUN.flatMap(c => {
                    const r = byId[c.id];
                    return r && typeof r === 'object' && 'error' in r
                        ? [[c.id, r]]
                        : [];
                })
            );
            expect(actual).toEqual(EXPECTED);
            // 4 web + 3 fresh + 4 filing (2 reads, 2 listings) + 3 X + 3 charts = 17,
            // then 13 quotes reach the 30-call cap and the 14th is refused.
            expect(d.executeTool).toHaveBeenCalledTimes(30);
            expect(d.counters.webSearchGlobalDay.count).toBe(4);
            expect(d.counters.webSearchGlobalMonth.count).toBe(4);
        }
    );
});
