/**
 * Per-turn hard caps. Ceilings, not targets: the model decides how
 * many lookups a question needs, so simple questions still end in one or two
 * steps. Sized so a "news + overall + options + technical +
 * fundamentals" question on a few symbols fits in one turn. `maxWebSearch`
 * stays low because the global Brave budget (`AGENT_GLOBAL_LIMITS` by default) is shared
 * by every user.
 *
 * The per-tool fields are the values the consumer's tool definitions put in
 * `perTurn` (`AgentToolPerTurnCap`); `TurnBudget` enforces whatever a
 * definition declares. Lives in `domain/` and is re-exported from
 * `application/agent/limits.ts`.
 */
export const AGENT_TURN_CAPS = {
    maxSteps: 10,
    maxToolCalls: 30,
    maxWebSearch: 4,
    maxFreshAnalysis: 3,
    /**
     * Filing texts one turn may read (SIGLENS: a filings call with
     * `accession`). A text is thousands of characters, so a third read would
     * crowd the context the answer still needs. Listing filings is not
     * counted.
     */
    maxFilingReads: 2,
    /**
     * X posts calls one turn may make. Each call reads up to two
     * accounts' recent posts and X bills per post read, so a comparison across
     * many symbols must not fan out. Every call counts, including one that
     * finds no account (the budget cannot know the outcome when it reserves),
     * so the cap leaves room for a three-symbol comparison. The global daily
     * budget is the consumer's to enforce.
     */
    maxXPostCalls: 3,
    /**
     * Chart calls one turn may make. The chat shows at most three charts under one answer, so a fourth would be
     * drawn for nobody; the prompt asks for two at most, this is the hard stop.
     */
    maxCharts: 3,
    /**
     * Distinct symbols the calls of one turn may name in `symbol` and `symbols`.
     * A tool whose definition sets `distinctSymbols: 'uncounted'` is left out.
     */
    maxDistinctSymbols: 5,
    turnDeadlineMs: 600_000,
} as const;
