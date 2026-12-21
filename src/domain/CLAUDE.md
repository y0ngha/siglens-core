# domain/

Pure business logic layer. Zero I/O, zero side effects, zero external dependencies.

## Responsibility

This layer owns all calculation logic: technical indicators, candle pattern detection,
chart pattern analysis, signal detection, and prompt construction.
If it can be expressed as a pure function, it belongs here.

The layer also owns the **port interfaces** (`domain/ports/`) — contracts the domain
requires from the outside world (caches, repositories, providers, dispatchers).
Adapters that fulfill these ports live in `infrastructure/`; the domain never imports
them, only the port type.

## Ports

`domain/ports/` declares every external-system contract the library needs. Each port
is a pure interface — no behavior, no implementation, no SDK references. Adapters in
`infrastructure/<module>/` import the port and implement it (`implements` for classes,
explicit return-type annotation for factory functions).

Ports are migrated module-by-module. Until a module is migrated, its port interface
still lives in `infrastructure/<module>/types.ts`. Do not import from a
`domain/ports/<x>` path that does not exist yet.

**Authoring rules:**
- One conceptual contract per file. Co-locate option / argument types used by that
  contract (e.g. `GetBarsOptions` next to `MarketDataProvider`) — do not push them
  to `domain/types.ts`.
- Tag the interface JSDoc with `@port` so adapters and reviewers can identify it.
- Keep the existing naming convention (`Provider`, `Repository`, `Dispatcher`,
  `Store`) — natural language over a forced `Port` suffix.
- DTOs the port returns or receives (`Bar`, `MarketQuote`, `Skill`, …) stay in
  `domain/types.ts`. Ports reference them via import.
- Document any data convention that callers' logic relies on (for example daily
  `Bar.time` at UTC midnight) on the port or on the consuming function. Behavior that
  silently depends on an undocumented provider convention breaks when a provider changes.

**Example:**
```typescript
// domain/ports/cache.ts
/**
 * @port
 * Generic key-value cache contract the domain depends on for memoizing
 * expensive analyses.
 */
export interface CacheProvider {
    get<T>(key: string): Promise<T | null>;
    set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
    delete(key: string): Promise<void>;
    // Optional `SET NX EX` — backs cross-instance generation dedupe.
    setIfAbsent?<T>(key: string, value: T, ttlSeconds: number): Promise<boolean>;
    // Optional atomic compare-and-delete — releases only a lock this caller owns.
    deleteIfEquals?(key: string, value: string): Promise<boolean>;
}

// infrastructure/cache/redis.ts — adapter
import type { CacheProvider } from '@/domain/ports/cache';

/** @adapter implements {@link CacheProvider} */
export function createCacheProvider(): CacheProvider | null { ... }
```

## Indicator Confluence (`signals/confluence.ts`)

`evaluateConfluence(bars, options)` owns the multi-signal entry/exit rule that consumers
used to each re-implement. It is pure: the
caller fetches every bar series, including the higher-timeframe one, and passes them in.
Fetching is a consumer concern; the rule is not.

Three things it does that a naive "count the signals" version does not:

- **Counts indicator families, not signal types.** The 36 counted members of `SignalType`
  derive from 14 indicators — RSI contributes 4, MACD 4, Bollinger 6 — so counting types
  treats transforms of one close series as independent votes. `SIGNAL_FAMILY` collapses
  them; unmapped types fall back to their own name so a new detector is never worth zero.
  The four price-structure types (`new_52w_high`/`low`, `gap_up`/`down`) are the exception:
  they have never been measured as votes, so `CONFLUENCE_EXCLUDED_TYPES` keeps them out of
  the snapshot rather than letting each become a full-vote family.
- **Weighs `expected` phase at half.** `support_proximity_bullish` is a positional state,
  not a completed cross. Phase is recovered from the type name (the two unions are
  disjoint), which keeps `phase` out of the snapshot so previously stored snapshots stay
  re-scorable.
- **Separates the validated part from the invented part.** The trigger snaps (92 / 8)
  come from a backtested rule; the continuous 50 ± `span` band does not. The band stays
  narrow for that reason, and `scoreConfluence` clamps a corrupt `span` or
  `expectedWeight` rather than letting a round-tripped snapshot invert the score.

**The higher-timeframe gate has a mode (`htfMode`), and the default is not the measured
one.** `'uptrend'` (default) requires the higher timeframe to be rising; `'notUptrend'`
requires it *not* to be. The default exists because it is what every consumer already
runs — but the only forward-return measurement of this gate (16 US symbols × one year of
1-hour bars, entry window, first trigger per symbol-day, excess over each symbol's own
mean) found the uptrend requirement selecting entries at **−0.54% next-day** (n=230,
t −2.1), the gate off at +0.10% (noise) and the uptrend excluded at +0.45% (n=413,
t 2.2, median ≈ 0). Bullish hourly confluence on top of an already-extended daily trend
is a late chase; elsewhere it behaves like bounce confirmation. One year, one regime —
so it is an opt-in recorded in `params.htfMode`, not a new default. `params.htfMode` is
optional because snapshots stored before the option existed lack it (they all ran as
`'uptrend'`).

**Every tightening is entry-only, by design.** The higher-timeframe and volume gates make
a trigger harder to reach — the point for entries, exactly backwards for exits. A missed
entry costs opportunity; a missed exit costs money. `exitTrigger` therefore references
neither gate, **and carries its own threshold** (`CONFLUENCE_EXIT_MIN`, lower than
`CONFLUENCE_MIN`).

The separate threshold is not cosmetic. When entry and exit shared one, raising the entry
bar silently raised the exit bar with it and sharply cut liquidation signals —
the gates were correctly entry-only while the *constant behind them* was not. Any future
tightening has to declare which side it lands on; "it's just a threshold" is how the last
one slipped through.

Every tunable is an option, and the resolved set is written back onto the snapshot as
`params`. A stored snapshot is then self-describing: it records not just what was
detected but the thresholds it was judged against, which is what makes before/after
comparison possible when a consumer tunes the rule.

## Deterministic Metrics in the analysis prompt (`analysis/confluenceSection.ts`)

The chart prompt used to instruct the model to tally confluence itself — *"Count
confirming signals from different categories … Strong confluence: 3+ categories agree."*
Two problems. The tally happened inside the model, so only the count reached the output
and nothing about it could be checked. And the categories were coarser than the data
warrants: every trend indicator was one bucket, while RSI, StochRSI and Connors RSI —
three transforms of the same close series, all rendered separately in `## Indicator
Values` — could each be read as independent confirmation. `evaluateConfluence` already
answers that question correctly, so the section renders its output and the instruction
now says *do not recount*.

**The tally is descriptive, not evidence.** It used to be rendered with backtest authority.
A later out-of-sample re-measurement of this exact daily configuration, against an
any-day baseline over a 10-day horizon, found entry-rule days did *not* beat the baseline,
and exit-rule days beat it only in some periods. Every `Reliability:`
line therefore says "descriptive only — no measured forward edge", and the verdict rules no
longer treat bullish confluence as a reason for "enter" or bearish confluence as a reason
for "avoid". Do not reintroduce authority without a forward-return-vs-baseline measurement.

`CONFLUENCE_PARAMS_BY_TIMEFRAME` is the one place the rule varies by chart. `1Day`
restores the thresholds the original backtest used (3 families, `expected` at full
weight); every intraday row runs 2.5 / 0.5. **Neither is the backtested rule** — that one
counted signal types — so the rendered reliability line says which part is measured and
which is inherited by argument. Writing "70% win rate" next to a modified rule is the
specific mistake this wording exists to prevent. `exitMin` stays at the module default on
every timeframe, including the daily one where `min` rises: raising an entry bar must not
raise the exit bar with it.

The section used to render a **structural risk:reward from the current price** (the nearest
level above divided by the nearest level below) with two verdict sentences, and Step 1 turned a
sub-1.0 ratio into "put the zone at a named pullback level". WP-18 removed the block, the
sentences and the Step 1 bullet. Measured on the 65-symbol daily replay set (41,036 days):
both anchors sat a median 0.53 ATR from the close, inside one bar's range; the ratio's rank
correlation with the next 10 sessions' return was 0.001; and the printed levels held no more
often than a price at the same distance on another date (49.6% against 49.7% of 550,171
touches, `PRICE_LEVEL_BASE_RATE` in the generated `measuredBaseRates.ts`). A verdict sentence on a number that carries no information is
a claim the data contradict (DOM-9, DOM-12). No level score exists either: a fitted score of
kinds, touches, volume and recency did not beat its own placebo out of sample
(`scripts/replay/levelEval.ts`, gate L-gate). The measured statement is in the market reference
framing (`formatLevelHoldFraming`, numbers on `1Day`, none on intraday), and the plan's own
risk:reward stays arithmetic on its own stop and target (`planCheck`, the `riskReward` line).

The **at-price noise band** stays: levels closer than half the mean bar range of the last 14
bars are flagged `atPrice` and are not stop or entry candidates. Without that floor a stop
landed on whichever level touched the price (hourly AAPL paired a 0.06% "resistance" with a
0.01% "support"). `### Stop & Target Spacing` now carries the sentence that says so ("Levels
within X% of the current price ... are skipped in the lists below"), next to the lists it
describes. Two upstream fixes remove most such levels at the source: intraday pivots are
computed from the **prior session** (not the prior bar, whose pivot sits on the price) grouped
by the listing's own calendar date (Eastern for U.S. equities, KST for KRW, UTC for crypto),
and round-number steps follow one continuous rule — the smallest 1/2.5/5×10ⁿ at or above 2% of
price (a flat 10 put `Round 77110` next to BTC; the old $1–$1,000 tier table jumped 20× at
its seams).

`splitBySide` flags levels inside that band `atPrice` and keeps at most two of them **outside**
the six-per-side cap, so an at-price cluster cannot fill every slot and leave a side empty.

**One zone rule (WP-18, N46).** The close is read against the plan's entry zone by exact edges
everywhere: `in_zone` is `zoneLow <= close <= zoneTop`, above the top is `above_zone`, below the
low is `below_zone` (`positionAgainstZone`, shared by `planCheck.exceedsEntryZone`, `buildPlanState`
and the outcome labeller's approach). WP-15's 1% band above the top called a plan `in_zone` /
`enter` while the model had written a pullback plan (the zone's high under the close) and the
labeller filled it only on a dip; with the band gone the three agree. The last close is printed
in `### Entry Zone vs Last Close` (the zone's own price formatter) because Step 1 sits in the
cross-symbol byte-stable prefix and cannot carry a per-chart number.

## Short-term washout (`signals/pullback.ts`)

`evaluatePullback(bars)` reads the last daily bar as a washout inside a long-term uptrend
(close above MA200, Williams %R(14) ≤ −90), a near washout (−90 < %R ≤ −80 above MA200), a
washout below MA200, or none. It is the classic short-term mean-reversion reading
(RSI(2) < 10 above MA200); on independent out-of-sample data it stayed ahead of the
any-day-above-MA200 baseline in every period tested, and most MA5-exit trades were
profitable. Williams %R is the classifier because it measured as well as or better than RSI(2)
and is the oscillator the chart prompt already prints; `rsi2` is reported for reference.

- **Daily only.** The measurement is on daily bars and MA200 on an intraday chart is a
  different object — `formatDeterministicMetricsSection` renders the block on `1Day` only,
  and consumers gate on the timeframe too.
- **Base rates travel with the reading.** `PULLBACK_BASE_RATES` holds the measured sentence
  per reading. Tool results and the prompt carry it verbatim so a model quotes the figures
  instead of inventing them. Each sentence opens with "Historical base rate, not an
  instruction" — the reading names a chart state, never an action.
- **The interaction with the tally is the point.** On washout days the confluence tally
  reads bearish about two thirds of the time; without the reading beside it the tally pulls
  the verdict the wrong way on exactly the charts with the measured edge.
- **The washout verdict is the rule engine's, not the model's.** Asked to judge it, the
  model effectively never chose "enter" (across repeated A/B runs): it read the reading's
  normal companions — a bearish tally, a red Elder Impulse — as
  missing confirmation. A `washoutInUptrend` block therefore prints `Entry verdict
  (computed): enter — sell-off path` and Step 1 tells the model to copy it. Near and below-MA200 readings carry no
  verdict — their edge is too thin or their loss tail too heavy to decide in code.
- **News-driven drops suspend the verdict.** The measurement does not cover washouts caused
  by earnings, guidance or regulatory news — the setup's largest failures. The verdict tells
  the model not to re-judge, so it must not print on those days: `newsDrivenWashoutEvent`
  looks for such an event (impact high/medium, not bullish) in the last 3 sessions and the
  block then prints `Entry verdict (computed): none — …`. Consumers that pass no
  `marketEvents` get the ungated verdict — pass them wherever the drop could be news.

## Prompt number rendering (`analysis/promptFormat.ts`)

Every price-axis value in the chart prompt renders at one precision picked from the
snapshot close by `priceDecimalPlaces`: cents at or above one unit and four significant
digits below it for equities, five significant digits for crypto, whole won for `KRW`. A
fixed two decimals rendered SHIBUSD's bars as `O:0.00 H:0.00 L:0.00 C:0.00`. Differences of
prices (MACD, ATR, momentum, Elder-Ray) take `differenceDecimalPlaces` instead — three
significant digits of ATR, never fewer decimals than the prices — because whole-won
precision erased KRX crossovers. `formatNullableNumber` renders non-finite values as `N/A`
and drops the sign from a value that rounds to zero.

Currency is **supplied**, never inferred from the symbol (see `CurrencyCode`): builders take
the listing currency as a parameter and `equityListingContext(currency)` picks the framing —
the U.S. sentence stays byte-identical. Statement amounts are a second currency: they carry
the filer's `reportedCurrency` (an ADR files in its home currency — TSM in TWD) and stay
unlabelled when it is unknown.

## Prompt Changes

IDs are stable; cite them as `src/domain/CLAUDE.md#DOM-7`.

<a id="DOM-7"></a>
#### DOM-7 — A prompt change meant to change model output is validated on real data

Unit tests that check the prompt text cannot tell whether the model's visible answer got
better. Render the new values over real charts, and for a change in model behavior run a
real-LLM A/B on the visible result (OLD against NEW, same inputs, enough runs). Count side
effects too (a card leaving its own field empty) and treat small differences at small n as
no improvement. When the visible output does not improve, revert the change.

A rule that exempts one kind of value (from rounding, a budget, a format) names the kinds it
does NOT cover; the model stretches an unqualified exemption onto neighbouring values. A fact
the model would otherwise derive itself (a time converted to another zone, a ratio) is computed
and printed by code, because the model's own derivation is the part that goes wrong.
❌ "per-share amounts keep their decimals" ✅ "per-share amounts keep their decimals; indicator readings and changes still round"

Why: a floor on the (since removed) structural risk:reward leg passed every unit test and
still flipped a third of verdicts on real charts.

<a id="DOM-8"></a>
#### DOM-8 — Precomputed prompt values reuse the engine's own rules

A number rendered into a prompt uses the same thresholds, rounding and detector logic as
the engine that consumers (and the grounded-number checks) recompute from. Gap lines compare
`size >= GAP_MIN_ATR_MULT * atr` like the gap detector does. Use fixed tolerances, not ones
that scale with the value's magnitude, and round inputs to the displayed precision before
computing derived values, so a recomputation from the rendered text matches. A state or gate
that code derives from a printed figure (a %B zone, an R² label, "newly lit this bar") reads
the printed value from the same single computation the prompt line uses, never a second
derivation from the unrounded inputs.

<a id="DOM-9"></a>
#### DOM-9 — Model-facing text is exact and internally consistent

Core ships no tools: tool descriptions, routing rows and result notes live in the consumer's
`AgentToolSet`. In core these bullets govern the agent frame and the analysis prompts; the
tool-text bullets bind core only where the frame states the matching generic rule.

- Tool descriptions and rules say exactly what the engine does ("the bullish or the bearish
  trigger conditions all held", not "every condition" when the exit side has no such gate).
- Rules inside one prompt never contradict. Required wording (a mandated caveat) gets an
  explicit carve-out in any style rule that could suppress it.
  A prompt line that describes a code-side fallback ("code then sets the stop") also says the
  model must not compute it, and no other line may instruct the opposite; otherwise the model
  computes the value itself and writes an ungrounded number.
- A rule split by condition (depth level, tool availability) keeps null and absence handling
  in every branch; otherwise the uncovered branch fills the gap with an unsupported guess.
  A rule that quotes a field (a date "from the result's `asOf`") also states the absent case
  ("otherwise no basis clause, never a date inferred elsewhere"), or the model invents one.
- A closed-list tool's off-list branch forbids the substitute call explicitly, in both the
  tool description and its routing row ("never call it with a neighbouring entry as a
  stand-in"); "say no match" alone is read as permission to call the nearest entry.
  ❌ frame says "say no match" and stops. ✅ "say no match; never call a neighbouring entry as a stand-in".
  A second tool that reuses the same closed list (e.g. a chart tool taking the same `theme`
  argument) copies the carve-out too, in its description and its conditional row text; a row
  sentence naming another tool is emitted only when that tool is available.
- Style rules never override required content. A new formatting rule (a markdown table for
  side-by-side figures) is scoped to the explicit ask it serves and counted against each
  answer level's figure budget, so it cannot expand a level that caps figures.
- A rule restated in two places (section intro and writing rules) changes in both together.
- Before adding a prohibition ("never say X"), read every existing rule that mentions the
  same output; a new ban must not contradict gap-reporting or required-wording rules.
- Positional or exclusive wording ("the very last line", "only", "always") is checked
  against every other rule that places content at that position or names that kind of
  source (a source line vs a follow-up marker line, source attribution vs a plain-language
  step); give the competing rule an explicit order or carve-out instead of leaving two
  rules that cannot both hold.
- Keep internal-only signals (resemblance hints, scoring artifacts) out of the prompt
  instead of instructing the model not to mention them; listed text gets narrated.
- A tool that returns enum status codes has its description say to describe each in words
  and never print the code; a description that lists the codes and says "say the status"
  gets the raw code quoted to the user.
  ❌ "report the status (no_13f_period)" ✅ "say there is no 13F period yet; never print the status code"
- A rule that restricts which evidence may explain an outcome (news for a move) is checked
  against the most common question form, today's in-progress move, not only historical ones.
- A general guard in a prompt rule is its own sentence ("Either way, ..."), not a clause
  joined by a semicolon to one branch, which scopes it to that branch.
- When content is split into stable and dynamic halves, each half reads on its own (a moved
  bullet list keeps a heading).
- A rule that enumerates markers or values the renderer emits is built from the renderer's
  single exported list, never retyped; otherwise it silently covers only the first marker
  once the renderer grows another.
- A claim that one tool's figure equals another's ("the 1/3/12-month returns equal
  `calendarChange`") states its exact conditions (no session in progress, only the windows
  both tools have), or it is omitted; an unconditional equality is false at the first
  open session or on a window one tool lacks.
- A routing change re-reads the tool's argument descriptions too: the model reads them at
  call time, and a `symbols` text saying "put every symbol in one call" contradicts a row
  saying "more than three go in parallel calls".
- A description that quotes result field names is pinned by a test that runs the real
  function and compares the quoted names with the emitted keys in both directions (an
  allow-list for names that are deliberately not fields), so neither a stale nor a missing
  name passes.
- Adding a branch to a tool (a new argument, market, timeframe or variant) rewrites the
  description's opening and defaults, it does not append a clause to an opening that still
  describes only the old scope: the model picks tools from the opening. Cover every branch the
  consumer emits, state the default for an unqualified question, and tell the retry
  instruction to keep the new discriminating argument. State what each shared argument (a
  `range`, a limit) means on the new branch, since its old meaning may not carry over. A
  description edit changes rendered bytes (bump per the bullet below).
- A new value or branch also sweeps the rest of the prompt: every rule that lists, gates on or
  names the old set (supported timeframes, markers, "first" vs "new" reads, exemptions) is
  updated in the same change, and a new section is read against the sections around it before
  it ships. Wording that classifies input (small talk, follow-up) must not capture input that
  another rule treats as a request.
- A description names a data source only when it holds for every market the tool serves (or
  the source is named by a result field), a per-call cap is reported to the model (an error
  or a row), not applied by silently dropping items, and a rule that sends a question to a
  tool is checked against the tool's own "never for X" wording.
- A billed tool's trigger examples (in its description and its routing row) each name the
  billed venue; a venue-less phrase that other free tools can answer sends the model to pay
  for a read it did not need. The one exception is a question the free tools cannot fully
  answer alone ("what is new with this company" — its own posts are part of the answer): a
  venue-less trigger is allowed only when the row scopes it to one symbol, calls the billed
  tool in the same step as the free one, and lists the high-volume questions it excludes
  (price, outlook, "why did it move", several stocks, the whole market). Pin a removed
  venue-less example absent by test. A trigger
  verb must not also match the row it excludes ("posted" vs "said" against the filings
  row), and one test asserts the shared trigger list against both the row and the
  description so neither drifts.

  ```text
  ❌ trigger: "what did the CEO say"          // answerable from filings/news
  ✅ trigger: "what did the CEO post on X"    // names the billed venue
  ```
- A result note (text attached when a field is null; the notes are the consumer's, the frame
  owns the "Result notes" rule) is conditioned on the question, and the frame rule says a note
  about a field the answer does not need is no reason to mention it, search or call a tool;
  notes attach on null, not on relevance, so an unconditioned "follow the notes" makes every
  note fire on every result. Notes about the window or dates behind a
  quoted figure always apply.
- Moving a clause from a tool description into a note is validated per clause by a live case
  that triggers it; a clause whose case regresses is restored in the description while the
  note stays. Re-read every other restatement of the same field's rule for a contradiction.
- Routing text for a tool that overlaps an existing tool's window names the argument for each
  common phrasing ("this time last year" maps to `period`, not `from`), so both tools print
  the same figure.
- Any change to rendered bytes also bumps the cache version
  (`src/infrastructure/CLAUDE.md#INF-4`).

<a id="DOM-11"></a>
#### DOM-11 — Render prompt data in the form you want the model to print

A model copies whatever shape the prompt data has. Ungrouped integers come back ungrouped,
internal English label ids come back as English in a localized answer, and statistical forms
such as `z=1.8` come back as jargon. Fix the rendering (grouped digits, localized or
human-readable labels, plain-language wording) rather than adding a rule that asks the model
to reformat.

```typescript
// ❌ `flow: 1234567890, label: net_buy, z=1.8`   // the answer repeats all three
// ✅ `flow: 1,234,567,890 (net buying, well above its usual range)`
// ❌ a generic rule "print the unit as rendered here" while the rendered unit is English ("shares", "% of class")
// ✅ render Korean units/terms for Korean output (주, 지분율), and state unit rules per language
```

<a id="DOM-12"></a>
#### DOM-12 — A flag or rendered claim states only what the code proved

A boolean field, a parameter, or a sentence a renderer emits asserts exactly what the code
established. Do not infer a cause from absence (null metrics do not prove "source
unavailable"): the caller that knows passes an explicit flag, and the renderer reads it.
Name the flag after the fact proven, not the conclusion you hope for. A measured claim
(a hit rate, a reliability sentence) carries the scope it was measured on (daily bars, one
market) and comes from a committed result, so it is not rendered on a prompt outside that
scope or beside text that calls the same values unmeasured, and a figure measured on a
pooled sample is worded as pooled, never as per-market or per-cell (a published table
whose fallback rows hold other data is read only through an accessor that returns null for
them, and a figure derived by approximation says so). An unknown input
states nothing (never "0 of N"), and a total is rendered only together with the data that
proves it (a session count needs the holiday calendar, else "N so far").

```typescript
// ❌ metrics === null ? 'FINRA unavailable' : ...   // null also means "nothing reported"
// ❌ offeringsProvided: boolean                     // implies more than "no filings found"
// ✅ renderShortInterest(metrics, { finraUnavailable })   // explicit caller flag
// ✅ noFilingsOnRecord: boolean
// ❌ direction = sharesNow > sharesPrev ? 'increase' : 'decrease'   // a split changes shares without any trade
// ✅ direction only when the change survives the split guard; otherwise 'unknown'
```

A gap in the data is not a fact about the market. When the series ends before the asked
date, say the data has no value yet and name the latest value; assert "no session" or
"closed" only when the gap is provably so (a weekend directly after the last session, with
no weekday in between). Input cleaning that drops rows (non-positive, NaN, duplicates)
returns what it dropped, and downstream wording separates "row unusable" from "no row"
instead of claiming the date had no trading; a "no events" result likewise carries what
could not be evaluated, and measurement scripts do not count those cases as quiet. An
attribution helper never assigns an input outside its window to an in-window bucket; it
counts those separately.

<a id="DOM-13"></a>
#### DOM-13 — A rendered comparison names its basis

A delta, "previous" value or baseline is rendered together with what it is measured against
(the filing date, the period start, "before the window"). A bare `prev` reads as "the
immediately preceding observation" to a model, even when the value is a pre-window baseline
or an earlier unrelated filing. A derived score likewise carries the inputs it was computed from.

```typescript
// ❌ `stake: 5.2% (prev 4.1%)`                          // which "previous"?
// ✅ `stake: 5.2% (4.1% as of the last filing before this window, 2026-03-02)`
// ❌ pastLonger = pastDaysToExtreme > currentDaysSinceStart   // extreme vs last close: two bases
// ✅ compare the same span on both sides (start-to-extreme with start-to-extreme)
// ❌ "given the open leg at age a": past = legs.filter(l => l.endDays > a)   // ignores that the open leg's start is confirmed
// ✅ select past episodes by every state the open leg is in: startConfirmedDays <= a && a < endDays
```

<a id="DOM-14"></a>
#### DOM-14 — Merge records only on a strong identity key

Rows are merged (joint filers, duplicate filings) only when a key that proves they describe
the same event matches (accession number, position match). An empty or absent field is
"unknown", never a match: grouping on a blank URL merges unrelated filers, and merging
joint filers without an accession or position match double-counts or misattributes. Rows
without a usable key stay separate.

```typescript
// ❌ groupBy(rows, r => r.url)                          // '' groups every blank-URL row together
// ✅ r.accession ? groupBy key `${r.accession}` : keep the row as its own group
```

<a id="DOM-15"></a>
#### DOM-15 — A prompt rule's condition names a fact the tool output actually carries

In core this binds the frame and analysis prompts; a tool row or description is the consumer's
(`AgentToolSet`), and a frame rule never names a consumer tool.

An instruction of the form "when X, do Y" or "use field F" is only followable if X and F
appear in what the model sees: the tool's real return shape, not the shape you intend a
consumer to add later. Check each condition against the tool description and the payload the
consumer returns today; if the field is not there yet, word the rule so it degrades safely
when the field is absent, and name the consumer action in the `PUBLIC_API.md` row. A rule
that holds at only one of the answer levels it governs (summary vs detail) is applied at
all of them. A rule is not triggered by the mere presence of a field every result carries
("when the result carries `latest.oscillatorSummary`"): it would fire on every answer and
override the level's figure budget; trigger it on the shape of the question or answer and
state the budget in the rule. A routing row or first-step rule is matched before any tool result exists, so a
condition that reads a tool result (a session flag, a found/degraded field) says to call that
tool first and decide in a later step; it never gates a first-step parallel call on a fact
that does not exist yet. The same holds for an exclusion or boundary between two routes
("not when you already have the figures from a tool"): word it as a shape of the question
("a comparison of a few current values with no time axis"), and keep its examples disjoint
from the neighbouring row's own examples (a 2-symbol compare, a quarterly trend), or the
model cannot tell which row wins. Every field a rule reads is in the described result shape, and a
row that names a tool is gated by the same availability condition as that tool. A described
output field must also be one the executor can compute at the cost the tool is allowed to
spend, and a contract never encodes an unverified provider behaviour: promise what one bounded
read yields ("in the page read") plus an explicit flag for "more exists", not an exact total
that would need every item fetched (or billed). Otherwise the model quotes a number nobody
computed.

A quote template takes every number it names from a field the output carries (add the field,
e.g. a `positive` count, rather than make the model derive it); when two fields could answer
the same phrasing, the description says which one answers which.

A rule that interprets a signed change (a revision, a delta, growth on a base that can be
negative) covers every sign branch the data allows, including the base crossing zero and a
change that grows the loss; a pair of counters (up/down) is mapped field by field to its
meaning, never left as prose the model must pair up. Otherwise the model improvises the branch
the rule skipped, and a "higher" figure on a negative base gets read as good news.

A note or description condition names only fields the executor sees in the result (such as
`range.bars`), never a count or cause it cannot observe ("too little history to rank", loaded
bars versus the rows returned). Where the cause is unknown the wording is cause-free, and a
condition that touches a field another rule already governs (an unconfirmed earnings date:
search versus do not search) is checked against that rule so the two agree.

```typescript
// ❌ 'A positive change means estimates rose.'   // on negative EPS, or across zero?
// ✅ 'revisionsUp = analysts raising, revisionsDown = lowering. Change on negative EPS:
//     toward zero = smaller loss, crossing zero = turned profitable, away = larger loss.'
```

```typescript
// ❌ 'Judge the zone from latest.rsiZone.'            // consumers do not return rsiZone yet
// ✅ 'Use latest.rsiZone when present; otherwise treat 30-70 as neutral.'
```

<a id="DOM-16"></a>
#### DOM-16 — Prompt examples carry no copyable concrete values

The model copies an example's wording, language and facts into its answer, even when the prompt forbids outside knowledge. Write examples with abstract placeholders, and make each example match the output locale so a Korean-only term never leaks into an English answer. Verify on a real-LLM run (`src/domain/CLAUDE.md#DOM-7`).
❌ `e.g. "Census Bureau staff conduct the survey"` ✅ `e.g. "<agency> conducts <survey>"`

## Overall axis weighting (`analysis/overallScore.ts`)

The overall prompt hands five axis reports to one model and asks it to synthesize. The only
thing telling it how to weigh them was a prose sentence per timeframe — *"Technical,
fundamental, and news inputs carry roughly equal weight"*. Prose weighting cannot be
diffed, cannot be tuned, and leaves no record of what a past synthesis actually weighed.

`OVERALL_AXIS_WEIGHTS` is that sentence as numbers: technical dominates intraday,
fundamental and financials climb toward the daily chart. They are **judgment, not
measurement** — no backtest sets them; the integers encode relative emphasis and the sum
is meaningless because this is a weighted average.

Two decisions worth keeping:

- **Three-value axes map to 25/50/75, not 0/50/100.** A `bullish` from the news axis is a
  direction, not a magnitude. On the wider scale one axis drags the composite fifty points
  on evidence that distinguishes three states.
- **An absent axis abstains — weight 0, out of the denominator — it does not vote
  neutral.** A crypto symbol has no fundamentals by definition, and a neutral vote would
  pull every crypto composite toward the middle for a reason unrelated to the asset.

**No verdict threshold is attached, deliberately.** Over three-value enums the composite
lands on a small discrete set, and no cutoff has been measured on that distribution.
Naming one would repeat the mistake of picking a boundary from intuition about a single
axis instead of from the distribution it actually produces. The prompt says as much to the
model, and a test holds the wording.

Congress is **not** an axis here and was not added. A 30–45 day disclosure lag cannot
answer a 30-minute question, but on a daily chart the data may still carry information, so
leaving it out is not a verdict on its value. Adding it would mean plumbing the congress report into
`buildOverallAnalysisPrompt`, which nothing does today.

## Plan check (`analysis/planCheck.ts`)

`buildPlanCheck` attaches deterministic arithmetic to **every** recommendation, comparing
the plan against the price that actually exists. It exists because `riskReward` is an
LLM-authored prose string — the single most decision-relevant number in the analysis was
neither computed nor checkable — and because the one deterministic risk:reward this
codebase did produce lived on `reconciledLevels`, which is populated *only when a level
fails validation*. The arithmetic was missing from every healthy analysis.

`riskRewardAtEntry` and `riskRewardAtCurrent` are reported separately on purpose: a
take-profit above the recommended entry passes validation while sitting below the price
the reader is looking at. `0` and `null` are different answers — `0` means the targets
exist and the market has passed all of them, `null` means the inputs cannot support a
ratio — and collapsing them would turn a finding into a shrug. `belowStopLoss` exists for
the same reason: without it, a plan the market has already stopped out of is
indistinguishable from one with no stop at all.

It is **not** in `TECHNICAL_RESPONSE_SCHEMA`. Asking the model to emit a field the domain
always overwrites spends tokens and invites it to author the very number the field exists
to take away from it. It rides the `stoploss`+`target` tier gate, since it is arithmetic
over exactly those two fields.

## Dependency Rules

```
domain ← NO external imports (npm packages, AI libraries, technical-indicator libs, etc.)
         NO imports from infrastructure/ or application/
         NO Date.now(), fetch, console.*, process.env
         Pure TypeScript only
```

**Allowed imports inside domain/:**
- Other files within `domain/` (e.g. `domain/types.ts`, peer files in same sub-folder)
- Node built-in types that are purely type-level (no runtime I/O)

These rules are enforced by ESLint (`eslint.config.mjs`, the `src/domain/**` override), with
imports judged by the path they resolve to. A type-only `node:*` import passes; any other
external or `node:*` import, `console`, `process`, `fetch`, timers, `performance`, `crypto`,
`globalThis`, `Date.now()`, `Date()` and `Math.random()` fail lint. A bare `new Date()` is left
to review because of the DOM-3 fallback pattern.

**Prohibited:**
```typescript
// ❌ External library
import { RSI } from 'technicalindicators';

// ❌ Infrastructure import
import { redisCache } from '@/infrastructure/cache/redis';

// ❌ Side effects
const now = Date.now();
console.log(closes);
const key = process.env.API_KEY;
```

## Coding Rules

**Functions must be pure:** same input → same output, no side effects.

**Immutability:** never mutate input arguments.
```typescript
// ❌ bars.push(bar)      ✅ [...bars, bar]
// ❌ bar.close = 100     ✅ { ...bar, close: 100 }
// ❌ arr.sort()          ✅ arr.toSorted()
// ❌ arr.reverse()       ✅ arr.toReversed()
```

**Types live in `domain/types.ts`**, not in individual implementation files.
```typescript
// ❌ Define MACDResult inside macd.ts
// ✅ Define MACDResult in domain/types.ts, import it in macd.ts
```

**Subdirectory `types.ts` exception** — when a feature area introduces 10+ cohesive types
(currently `domain/options/types.ts`), defining them in a feature-local `types.ts` is
permitted **provided** `domain/types.ts` re-exports the full set, so all consumers still
use the canonical `@/domain/types` import path. The exception exists because inlining a
large feature's types would push `domain/types.ts` past 2,200 lines and dilute its
discoverability. Implementation files in that feature folder must still NOT define their
own types — they import from the feature-local `types.ts`.

Also exempted: `domain/indicators/marketFearGreed/types.ts` and
`domain/indicators/cryptoFearGreed/types.ts` — index-specific input/factor/snapshot types
kept beside their module; all public ones are re-exported from `domain/types.ts`.
`domain/investorFlows/types.ts` (investor flows / 수급: snapshot, scorecard, squeeze-score and AI-response types, 60+) follows the same rule and is re-exported from `domain/types.ts`.
`domain/outcomes/types.ts` (outcome labeller: subject, window, label and internal helper-shape types, 30+) follows the same rule and is re-exported from `domain/types.ts`; the internal shapes stay `@internal`.

```typescript
// ✅ domain/options/types.ts defines OptionsContract, OptionsChain, ...
// ✅ domain/types.ts re-exports the full set
// ✅ Consumers: import type { OptionsChain } from '@/domain/types'
// ❌ Define OptionsContract inside domain/options/sanitizeOptionsChain.ts
```

**No hardcoded literals:** extract to constants files.
```typescript
// ❌ period = 14
// ✅ period = RSI_DEFAULT_PERIOD  (domain/indicators/constants.ts or domain/constants/)
```

**Null for uninitialized periods:**
```typescript
// Initial period values must be null, not 0 or undefined
const result: (number | null)[] = new Array(period - 1).fill(null);
```

**Exported functions must declare explicit return types:**
```typescript
export function calculateRSI(closes: number[], period: number): (number | null)[] { ... }
```

**Named interfaces over inline return types:**
```typescript
// ❌ function compute(): { gain: number; loss: number } { ... }
// ✅ interface GainLoss { gain: number; loss: number }
//    function compute(): GainLoss { ... }
```

### Numeric, Time & Semantics Guardrails

IDs are stable and never renumbered; cite them as `src/domain/CLAUDE.md#DOM-4`.

<a id="DOM-1"></a>
#### DOM-1 — Non-finite results are `null`, never `NaN`; validate inputs

A calculation whose result can be undefined (warm-up, division by zero) returns `null`.
`NaN` in a cached result or prompt corrupts parsing, sorting and rendering downstream.

- Financial inputs get range guards, not just `Number.isFinite`: prices `> 0`, a take-profit
  that equals the entry yields no ratio, `tp <= entry` on a long cannot produce a reward;
  a percent change over a base price checks the base `> 0` first (a zero base prints `Infinity`).
- Public numeric options that index arrays or define windows (horizons, periods) are
  filtered to valid integers (`Number.isInteger(n) && n > 0`) before use; derived values
  pass `Number.isFinite` before aggregation.

```typescript
// ❌ return (next - prev) / prev;                       // NaN when prev === 0
// ✅ const change = (next - prev) / prev; return Number.isFinite(change) ? change : null;
// ❌ /^\d{4}-\d{2}-\d{2}$/.test(d)    // '2020-13-01' passes the shape and yields NaN days
// ✅ shape check, then round-trip: Date.UTC(y, m - 1, day) must give back the same y, m, day
```

<a id="DOM-2"></a>
#### DOM-2 — Sentinel values propagate unchanged

A sentinel (`-1`, `null`) passes through the call chain unchanged. Wrapping it in
`Math.max(0, x)` or `?? fallback` before the check silently converts it into a real value.

```typescript
// ❌ Math.max(0, sentinel ?? fallback)                 // -1 becomes 0
// ✅ sentinel === -1 ? -1 : Math.max(0, sentinel)
```

<a id="DOM-3"></a>
#### DOM-3 — Use the injected clock everywhere

A function that takes `now` (or `occurredAt`) uses it for every time read; a bare
`new Date()` next to it breaks clock control in tests. When the clock is always needed,
make `now` required rather than optional.

```typescript
// ❌ const time = new Date();                          // ignores options.now
// ✅ const time = options.now ?? new Date();  // or take `now: Date` and use it directly
```

Calendar-relative periods ("year to date", "this year", "today") take their anchor from an
injected exchange-local date, never from the latest data row: between Jan 1 and the first
session the last row still belongs to the previous year. Use the later of the injected date
and the last close, and note when the injected date is invalid.

<a id="DOM-4"></a>
#### DOM-4 — Calendar-day differences use date components, not rounded milliseconds

`Math.round((target - now) / MS_PER_DAY)` is off by one depending on the time of day
(13:00 UTC today and midnight tomorrow round to 0, not 1). Reduce both sides to calendar
dates in one zone first, then subtract.

```typescript
// ✅ UTC calendar dates (use the ET session helpers when the market date matters)
function daysUntilCalendarDate(future: Date, now: Date): number {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const target = Date.UTC(
        future.getUTCFullYear(),
        future.getUTCMonth(),
        future.getUTCDate()
    );
    return Math.round((target - today) / MS_PER_DAY);
}
```

<a id="DOM-5"></a>
#### DOM-5 — Encode semantics at build time instead of re-deriving them

When the code that builds a value knows its meaning (which side of a level counts as a
breach), store that meaning on the value. A later consumer that re-derives it from geometry
(`price` versus the last pivot) misreads the cases where the geometry is unusual, such as a
wave 5 that edges past its cap within tolerance.

<a id="DOM-6"></a>
#### DOM-6 — Error codes and types live in the layer that produces them

A code produced by application logic or infrastructure I/O (a duplicate-check failure, a
limit error) is defined in `application/` or `infrastructure/`, not `domain/`. The domain
holds only the error cases of its own pure validation.

<a id="DOM-10"></a>
#### DOM-10 — Sufficiency gates count only usable evidence, under one as-of rule

An axis (or input group) is "sufficient" only when it holds evidence the consumer can act on:

- Data that carries no direction (an axis with only non-directional rows) is insufficient, so
  the axis abstains; it never votes neutral (see the overall axis weighting section).
- Rows dated after the reference date (`now` or the analysis as-of date) are excluded before
  counting. Future-dated rows must not make a gate pass.
- Every axis applies the same as-of rule. One shared predicate answers "is this row
  usable at the reference date"; do not let each axis re-derive it.
- Every time-series input (daily bars, quotes) carries the same max-age gate as its sibling
  inputs. An old series must not satisfy a gate that fresher siblings are held to.

```typescript
// ❌ rows.length >= MIN_ROWS            // counts future-dated and non-directional rows
// ✅ rows.filter(r => isUsableAsOf(r, now)).length >= MIN_ROWS
```


## Lazy Evaluation

Use generator pipelines for large datasets (1,000+ Bar records, multi-stage transforms).

```typescript
// ✅ Define lazy pipeline; materialize only at the final step
function* slidingWindow<T>(items: T[], size: number): Generator<T[]> {
    for (let i = 0; i + size <= items.length; i++) {
        yield items.slice(i, i + size);
    }
}
```

**Rule:** generator pipeline definitions belong in `domain/`. Materialization (spread / `Array.from`)
happens only as the last step inside the exported function.

## Performance Exceptions

A `for` loop with a local mutable accumulator is allowed when `reduce + spread` causes O(N²):
- All three conditions must hold: pure contract, no mutation of inputs, returned array is immutable to callers.

```typescript
// ✅ O(N) accumulator pattern (state-machine indicators)
const results: Result[] = new Array(bars.length);
let state = initialState;
for (let i = 0; i < bars.length; i++) {
    const { state: next, result } = nextStep(state, bars[i]);
    results[i] = result;
    state = next;
}
return results;
```

## Testing

- Coverage target: **90% branch coverage** (required).
- Test file location: `src/__tests__/domain/<sub-folder>/<file>.test.ts`
- No mocks needed — pure functions are trivially testable with direct inputs.

Required cases for period-based indicators:

| Case | description |
|------|-------------|
| Empty array | returns empty array |
| Input shorter than period | returns all-null array |
| Initial null range | first `period - 1` values are null |
| Valid value range | values from index `period - 1` onward are non-null numbers |
| Calculation accuracy | first computed value matches the spec |
