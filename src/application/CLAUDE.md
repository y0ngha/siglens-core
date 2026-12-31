# application/

Orchestration layer. Composes domain and infrastructure into complete use-case flows.

## Responsibility

Each module in this layer is a **use-case** — a named, end-to-end operation that
a library consumer can call without knowing which infrastructure modules or domain
functions are involved.

## Dependency Rules

```
application ← MAY import from domain/
              MAY import from infrastructure/
              MAY NOT be imported by domain/ or infrastructure/   (ESLint enforced)
```

**Allowed:**
```typescript
import { buildAnalysisPrompt } from '@/domain/analysis/prompt';
import { analysisSeed } from '@/infrastructure/hash/analysisInput';
```

**Prohibited:**
```typescript
// ❌ domain importing application
// src/domain/analysis/prompt.ts
import { runAnalysis } from '@/application/market/runAnalysis'; // never

// ❌ infrastructure importing application
// src/infrastructure/cache/redis.ts
import { peekAnalysisCache } from '@/application/market/peekAnalysisCache'; // never
```

## What Belongs Here

A function belongs in `application/` when it must coordinate **two or more** infrastructure
modules, or when it sequences a domain call followed by an infrastructure call.

Use-cases are plain in-process `run*` functions: the caller awaits one promise, and there
is no job queue, job id or polling loop (see `src/application/market/runAnalysis.ts`).

```typescript
// ✅ application: cache lookup (infra) → domain prompt → AI call → domain post-processing
//    → infra cache write
export async function runAnalysis(
    symbol: string,
    companyName: string,
    timeframe: Timeframe,
    force?: boolean,
    fmpSymbol?: string,
    options: SubmitAnalysisOptions = {}
): Promise<RunAnalysisResult> {
    // injected cache, or the env factory → CacheProvider | null
    const cache = resolveCacheProvider(options.cache);
    const cached = await cache?.get<AnalysisResponse>(cacheKey);
    if (cached) return { status: 'cached', ...filterAnalysisResult(cached, tier, tierConfig) };
    const { stable, dynamic } = buildAnalysisPrompt(/* … */);
    // … call the model, post-process, write cache, etc.
}
```

If the logic touches only a single infrastructure module with trivial glue, it may belong
in that infrastructure module instead. Do not promote it to `application/` prematurely.

## Adapter Composition

Use-cases call **infrastructure adapter factories** directly. Factories return values typed
as the corresponding **domain port** (`CacheProvider`, `ChatTokenStore`, …), so the
contract between application and infrastructure is enforced by the compiler — application
code is written against the port, never against an adapter's concrete shape.

Do **not** push every dependency through a `deps: { … }` parameter. Library
consumers call use-cases with domain inputs only (`runAnalysis(symbol, …, options)`)
and should not be burdened with adapter wiring. The library owns wiring; the consumer
owns the call site.

**Intentional exception — externally-owned I/O providers:**
The data provider ports (`MarketDataProvider`, `FundamentalDataProvider`, …) and the chat and
agent model calls (`callAiProvider`, `callAgentProvider`) are injected as explicit parameters
because the *consumer* owns the real external I/O implementation; core only owns the port
contract. Injecting them is the right boundary: core must not hard-wire a specific FMP or
Alpaca adapter, or a specific AI provider SDK for chat and agent turns. The data providers are
required when a cache miss occurs (the fetch path) and must be supplied by the consumer's call
site. This is an intentional, permanent exception to the "library owns wiring" rule — do not
revert it to a factory call.

Analysis, briefing and article use-cases call the model differently: they use core's own
provider adapters in `infrastructure/ai/` through `callAnalysisAi` or `callBriefingAi`
(`application/analysis/`), so the consumer injects no model call there.

**Cache is injectable.** Every use-case resolves its cache through
`resolveCacheProvider(options.cache)` (`application/shared/`): a consumer may pass its own
`CacheProvider`, or `null` for no cache, via `CacheOptions`; omitting it keeps the Upstash
factory default. Never call `createCacheProvider()` directly in a use-case, never collapse
`null` into the default with `??`, and forward the resolved cache to any use-case you compose
(`runOverallAnalysis` → axis use-cases).

The general test-seam exception still applies: when a factory's return value is a
singleton or otherwise hard to substitute at runtime, mock the factory module with
`vi.mock` (see Testing).

## Dispatch contract — prompt assembly

`run*.ts` use-cases receive an `AssembledPrompt` (`{ stable, dynamic }`) from the
domain builder and dispatch it as **two separate fields**, not one combined user prompt:

- `system = aiSystemPrompt(locale) + '\n\n' + assembled.stable` (when `stable` is
  non-empty; otherwise just `aiSystemPrompt(locale)`) — the `always_on` skill digests live
  in the **system** prompt so providers (Gemini/OpenAI/Claude) cache the stable prefix.
  For technical analysis `stable` leads with the fixed Analysis Intent + Guidelines
  blocks — ahead of the always-on skill digests — so
  `persona → Intent → Guidelines` is byte-identical across symbols; the always-on set is
  tier-independent, so the whole system message is also identical across tiers.
- `prompt = assembled.dynamic` — the per-call half (symbol framing, fetched data,
  gated skills, request block), followed by the output-language reminder for the locale.
- `seed = analysisSeed(system + '\n\n' + prompt)` — computed over the full assembled
  content so the cache seed still reflects both halves.

## Coding Rules

**Define types in the module's `types.ts`**, not inside function files.

**Exported functions must declare explicit return types.**

**No hardcoded literals** — extract to constants.

**Error propagation:** application functions should not swallow errors from infrastructure.
Let them propagate to the caller. Only catch when you need to transform or add context.
Two exceptions: background work handed to `fireAndForget` (see `src/application/CLAUDE.md#APP-2`),
and cache reads and writes. Make those fail open: log the error with the source tag and continue
without the cache, so that a cache outage does not fail the call.

```typescript
// ❌ Silently swallowing
try {
    await cache.set(key, result, TTL);
} catch {
    // ignored — no retry, no log, no rethrow
}

// ✅ Let it propagate, or wrap with context
try {
    bars = await provider.getBars(options);
} catch (err) {
    throw new Error(`Failed to fetch bars for ${symbol}`, { cause: err });
}
```

### Use-case Gotchas

IDs are stable and never renumbered; cite them as `src/application/CLAUDE.md#APP-2`.

<a id="APP-1"></a>
#### APP-1 — A fallback that degrades returns a flag

`loadSkills().catch(() => [])` turns an outage into an empty result the caller cannot tell
from "no skills". Log the failure and expose the degradation on the return value
(`skillsDegraded`).

```typescript
// ❌ const skills = await loadSkills().catch(() => []);
// ✅ .catch(error => { console.error(TAG, error); return DEGRADED; }) and return
//    skillsDegraded alongside the data
```

<a id="APP-2"></a>
#### APP-2 — Fire-and-forget: read first, write destructively, then background

When one use-case reads prerequisites, mutates, and then triggers background work, keep
that order: capture every read the later steps need, then perform the destructive write,
then start the background calls from the captured data. Reading after the write finds
nothing (a cascade delete removes the tokens you meant to revoke).

Background work swallows errors only at the seam (`application/background.ts`): the promise
handed to `fireAndForget` catches and logs its own errors, so a background failure never reaches
the caller. Cache reads and writes fail open as described above; everywhere else the "don't
swallow errors" rule applies.

<a id="APP-3"></a>
#### APP-3 — I/O calls at the same call depth get the same protection

If one I/O call in a use-case is guarded (try/catch, fail-open), every I/O call at that
depth is guarded the same way. A guarded `recordUsage` next to an unguarded
`checkUsageAllowed` gives two failure modes for one outage.

<a id="APP-4"></a>
#### APP-4 — One authoritative source per configuration option

Accept a configuration option (`tierConfig`) once at the entry point and pass it down. If
both an outer and an inner options object accept it, callers can set conflicting values and
gating decisions diverge.

<a id="APP-5"></a>
#### APP-5 — Options that change model output flow into the key, the seed and every sub-call

`reasoning`, `skipEnqueueIfMiss` and similar options change what the model returns. Fold
them into the cache key, and force them into every sub-axis option
object. Otherwise on/off variants collide on one cache entry and the first caller decides
the output for everyone until the TTL expires. Copy the pattern of the sibling use-case
(`buildNewsCacheKey(..., reasoning)`); see
`src/infrastructure/CLAUDE.md#INF-4`.

<a id="APP-6"></a>
#### APP-6 — Related use-cases return the same shape for the same lifecycle concept

Use-cases that end the same kind of lifecycle (logout and account deletion both end a
session) return the same metadata shape, so a caller can chain the same follow-up logic.

<a id="APP-7"></a>
#### APP-7 — A per-turn agent cap is enforced in `TurnBudget`, not in the consumer executor

A cap on how many times a tool may run in one agent turn (`AGENT_TURN_CAPS` in
`src/domain/agent/turnCaps.ts`) is checked by `TurnBudget.reserve` in
`src/application/agent/runAgentTurn.ts`, which refuses the call with a quota scope. The
consumer executor has no turn identity and runs one step's calls in parallel, so a counter
there is racy and resets per call. Declare the cap on the tool's definition (`perTurn`, with
`counts` for calls that should not use it); never ask the consumer to count. A tool that reads a
whole list in one call opts its symbols out of `maxDistinctSymbols` with
`distinctSymbols: 'uncounted'`.

```typescript
// ❌ executor: if (++filingReads > 2) return { error: 'too_many' }   // no turn identity, parallel
// ✅ perTurn: { max: AGENT_TURN_CAPS.maxFilingReads, counts: isFilingRead }, refused in TurnBudget.reserve
```

<a id="APP-8"></a>
#### APP-8 — Reject unusable input before the first side effect

Check what a use-case can reject up front (a missing key, an unknown model id, empty or degraded required data) before it takes a lock, does I/O or makes a paid call, and fail with one descriptive error. A late check holds the lock or spends money for a call that cannot succeed.

```typescript
// ❌ await lock.acquire(key); const bars = await provider.getBars(o); if (!apiKey) throw ...
// ✅ if (!apiKey) throw ...;   then acquire and fetch
```

## Testing

- Coverage target: **90% branch coverage** (required).
- Test file location: `src/__tests__/application/<sub-folder>/<file>.test.ts`
- Mock the **adapter factory module**, not the port interface — use-cases call
  factories directly, so `vi.mock` on the factory's module is the natural seam.
- Domain functions can be called directly (they are pure) — no need to mock them.
- Never hit a real external service (Upstash, an AI provider) in tests.

```typescript
import type { CacheProvider } from '@/domain/ports/cache';
import { createCacheProvider } from '@/infrastructure/cache/redis';

vi.mock('@/infrastructure/cache/redis');
const mockCreateCacheProvider = vi.mocked(createCacheProvider);

const stubCache: CacheProvider = {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
};

beforeEach(() => {
    mockCreateCacheProvider.mockReturnValue(stubCache);
});
```
