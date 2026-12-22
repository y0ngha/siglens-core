# domain/agent/

The agent frame: the system prompt around the consumer's tools. The general prompt rules are in
`src/domain/CLAUDE.md`; this file holds the part of DOM-9 and DOM-15 that concerns tool text.

Core ships no tools: tool descriptions, routing rows and result notes live in the consumer's
`AgentToolSet`. These bullets bind core only where the frame states the matching generic rule, and
they are the reference for writing tool text against that frame.

## Tool descriptions, routing rows and result notes (`src/domain/CLAUDE.md#DOM-9`)

- A closed-list tool's off-list branch forbids the substitute call explicitly, in both the
  tool description and its routing row ("never call it with a neighbouring entry as a
  stand-in"); "say no match" alone is read as permission to call the nearest entry.
  ❌ frame says "say no match" and stops. ✅ "say no match; never call a neighbouring entry as a stand-in".
  A second tool that reuses the same closed list (e.g. a chart tool taking the same `theme`
  argument) copies the carve-out too, in its description and its conditional row text; a row
  sentence naming another tool is emitted only when that tool is available.
- A tool that returns enum status codes has its description say to describe each in words
  and never print the code; a description that lists the codes and says "say the status"
  gets the raw code quoted to the user.
  ❌ "report the status (no_13f_period)" ✅ "say there is no 13F period yet; never print the status code"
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
  description edit changes rendered bytes, so it bumps the cache version
  (`src/infrastructure/CLAUDE.md#INF-4`).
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

## Conditions in tool text (`src/domain/CLAUDE.md#DOM-15`)

- A routing row or first-step rule is matched before any tool result exists, so a condition that
  reads a tool result (a session flag, a found/degraded field) says to call that tool first and
  decide in a later step; it never gates a first-step parallel call on a fact that does not exist
  yet. The same holds for an exclusion or boundary between two routes ("not when you already have
  the figures from a tool"): word it as a shape of the question ("a comparison of a few current
  values with no time axis"), and keep its examples disjoint from the neighbouring row's own
  examples (a 2-symbol compare, a quarterly trend), or the model cannot tell which row wins.
- A row that names a tool is gated by the same availability condition as that tool.
- A described output field must also be one the executor can compute at the cost the tool is
  allowed to spend, and a contract never encodes an unverified provider behaviour: promise what
  one bounded read yields ("in the page read") plus an explicit flag for "more exists", not an
  exact total that would need every item fetched (or billed). Otherwise the model quotes a number
  nobody computed.
- A note or description condition names only fields the executor sees in the result (such as
  `range.bars`), never a count or cause it cannot observe ("too little history to rank", loaded
  bars versus the rows returned). Where the cause is unknown the wording is cause-free, and a
  condition that touches a field another rule already governs (an unconfirmed earnings date:
  search versus do not search) is checked against that rule so the two agree.
