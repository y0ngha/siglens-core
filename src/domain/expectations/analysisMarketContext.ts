import { bucket5pp } from '@/domain/expectations/reflection';
import type {
    AnalysisMarketContext,
    AnalysisMarketContextEvent,
    AnalysisMarketContextKind,
    AnalysisMarketContextIssue,
    AnalysisMarketContextOutcome,
} from '@/domain/expectations/types';
import type { AssetClass, Timeframe } from '@/domain/types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How far ahead an event still counts as inside the analysis window, per
 * timeframe. The window is what the verdict is written for: a day on the short
 * intraday charts, up to a month on the weekly chart.
 */
export const ANALYSIS_EVENT_HORIZON_MS: Readonly<Record<Timeframe, number>> = {
    '5Min': DAY_MS,
    '15Min': DAY_MS,
    '30Min': DAY_MS,
    '1Hour': 2 * DAY_MS,
    '4Hour': 5 * DAY_MS,
    '1Day': 10 * DAY_MS,
    '1Week': 30 * DAY_MS,
};

/** Most events and issues one block prints. */
const MAX_EVENTS = 5;
const MAX_ISSUES = 5;
/** The options-implied move is shown to the nearest half point. */
const IMPLIED_MOVE_STEP_PCT = 0.5;

/** Options of {@link renderAnalysisMarketContext}. */
export interface RenderAnalysisMarketContextOptions {
    /** Which analysis the block is for; decides the slice that is printed. */
    readonly kind: AnalysisMarketContextKind;
    /** The analysis instant. The caller reads the clock once, for the cache key and the prompt alike. */
    readonly now: Date;
    /** Timeframe of the analysis, which sets the window of `chart` and `overall`. Ignored for `news`. */
    readonly timeframe?: Timeframe;
    /** Defaults to `'equity'`. */
    readonly assetClass?: AssetClass;
}

/** One line: line breaks and runs of spaces fold into a single space, so a label cannot open a heading or a rule. */
function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

/**
 * Renders outcome probabilities the way a context event expects them: each
 * probability rounded to 5 points, in the order given.
 *
 * @param outcomes - Outcome names with probabilities in `[0, 1]`. A name is only folded to one line; a number inside it is never rewritten.
 * @returns For example `동결 25%, 25bp 인상 75%`.
 */
export function renderOutcomeBuckets(
    outcomes: readonly AnalysisMarketContextOutcome[]
): string {
    return outcomes
        .map(outcome => `${oneLine(outcome.name)} ${bucket5pp(outcome.prob)}%`)
        .join(', ');
}

interface NormalizedEvent {
    readonly label: string;
    readonly date: string;
    readonly atMs: number;
    readonly outcomes: string;
    readonly sourceKind: AnalysisMarketContextEvent['sourceKind'];
}

function normalizeEvent(
    event: AnalysisMarketContextEvent
): NormalizedEvent | null {
    const atMs = Date.parse(event.at);
    const label = oneLine(event.label);
    if (!Number.isFinite(atMs) || label === '') return null;
    return {
        label,
        date: `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
        atMs,
        outcomes: renderOutcomeBuckets(event.outcomes ?? []),
        sourceKind: event.sourceKind,
    };
}

function compareEvents(a: NormalizedEvent, b: NormalizedEvent): number {
    return (
        a.atMs - b.atMs ||
        a.label.localeCompare(b.label, 'en') ||
        a.outcomes.localeCompare(b.outcomes, 'en')
    );
}

/** The events to print, earliest first, so the block does not depend on input order. */
function selectEvents(
    events: readonly AnalysisMarketContextEvent[] | undefined,
    window: { readonly fromMs: number; readonly toMs: number } | null
): NormalizedEvent[] {
    return (events ?? [])
        .map(normalizeEvent)
        .filter((event): event is NormalizedEvent => event !== null)
        .filter(
            event =>
                window === null ||
                (event.atMs >= window.fromMs && event.atMs <= window.toMs)
        )
        .toSorted(compareEvents)
        .slice(0, MAX_EVENTS);
}

/**
 * The window is anchored to the start of the UTC day of `now`, not to `now`
 * itself: `[dayStart, dayStart + horizon]`. The block is hashed into the cache
 * key, so every `now` inside one UTC day must print the same bytes, or a peek
 * made an hour after the writer would read a different key. The trade-off: an
 * event earlier the same day that has already passed still prints. Each line
 * carries the event's UTC time, so the model can tell whether it has happened.
 */
function eventWindow(
    options: RenderAnalysisMarketContextOptions
): { readonly fromMs: number; readonly toMs: number } | null {
    if (options.kind === 'news') return null;
    const nowMs = options.now.getTime();
    const fromMs = nowMs - (((nowMs % DAY_MS) + DAY_MS) % DAY_MS);
    return {
        fromMs,
        toMs: fromMs + ANALYSIS_EVENT_HORIZON_MS[options.timeframe ?? '1Day'],
    };
}

/** The one line the chart analysis gets. It carries its own rule, so nothing else is printed. */
function renderChartScheduleLine(events: readonly NormalizedEvent[]): string {
    if (events.length === 0) return '';
    const list = events
        .map(event => `${event.label} (${event.date})`)
        .join('; ');
    return `Schedule risk inside the analysis window (context only; it never changes the chart verdict, levels or plan, and the risk text may mention it in at most one short clause; an event whose listed time is already behind the latest bar has happened, so describe it as past, never as an upcoming risk): ${list}.`;
}

function renderEventLine(event: NormalizedEvent): string {
    const outcomes =
        event.outcomes === '' ? '' : ` | outcomes: ${event.outcomes}`;
    return `- ${event.label} (${event.date}, source kind: ${event.sourceKind})${outcomes}`;
}

function roundedImpliedMovePct(pct: number | null | undefined): number | null {
    if (pct === null || pct === undefined || !Number.isFinite(pct) || pct <= 0)
        return null;
    const rounded =
        Math.round(pct / IMPLIED_MOVE_STEP_PCT) * IMPLIED_MOVE_STEP_PCT;
    return rounded > 0 ? rounded : null;
}

/** `true` for a real calendar date written `YYYY-MM-DD`. */
function isIsoDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const ms = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value);
}

function impliedMoveLine(context: AnalysisMarketContext): string | null {
    const move = context.optionsImpliedMove;
    const movePct = roundedImpliedMovePct(move?.impliedMovePct);
    if (
        move !== null &&
        move !== undefined &&
        movePct !== null &&
        isIsoDate(move.expiry)
    ) {
        return `- Options-implied move: about ±${movePct.toFixed(1)}% (expiry ${move.expiry}): what the options market prices as the size of a move up to that expiry, not a direction`;
    }
    const pct = movePct ?? roundedImpliedMovePct(context.optionsImpliedMovePct);
    if (pct === null) return null;
    return `- Options-implied move: about ±${pct.toFixed(1)}% (what the options market prices as the size of a move, not a direction)`;
}

function renderIssues(
    issues: readonly AnalysisMarketContextIssue[] | undefined
): string | null {
    const items = (issues ?? [])
        .map(issue => ({
            title: oneLine(issue.title),
            topic: oneLine(issue.topic),
        }))
        .filter(issue => issue.title !== '')
        .toSorted(
            (a, b) =>
                a.topic.localeCompare(b.topic, 'en') ||
                a.title.localeCompare(b.title, 'en')
        )
        .slice(0, MAX_ISSUES);
    if (items.length === 0) return null;
    const list = items
        .map(item =>
            item.topic === '' ? item.title : `${item.title} (${item.topic})`
        )
        .join('; ');
    return `- Active market issues related to this sector (titles only; no cause or effect is known beyond them): ${list}`;
}

function cryptoLines(context: AnalysisMarketContext): string[] {
    const lines: string[] = [];
    const dvol = context.crypto?.dvol;
    if (
        dvol !== null &&
        dvol !== undefined &&
        Number.isFinite(dvol) &&
        dvol > 0
    ) {
        lines.push(
            `- Implied volatility index (DVOL): about ${Math.round(dvol)} (annualized, from the options market)`
        );
    }
    const funding = context.crypto?.fundingRatePct;
    if (funding !== null && funding !== undefined && Number.isFinite(funding)) {
        const rounded = Math.round(funding * 100) / 100;
        const sign = rounded > 0 ? '+' : '';
        lines.push(
            `- Perpetual funding rate: ${sign}${rounded.toFixed(2)}% (positive: longs pay shorts; negative: shorts pay longs)`
        );
    }
    return lines;
}

/**
 * The wording rules of a block that prints probabilities. A line whose source
 * kind is futures may be called priced in; any other source is what participants
 * expect or what the data shows.
 */
const EXPECTATION_WORDING_RULES = [
    '- Only a line whose source kind is futures may be described as priced in (가격에 반영돼 있어요, 선반영돼 있어요). A prediction_market line is what participants of that market expect: write it as "예측시장 참가자들은 ~로 봐요" and never call it priced in. A line of another source kind is what that data shows, without 반영 or 선반영.',
    '- Quote a percentage only as printed here. Never invent, estimate or adjust a probability, and never name a place to bet or trade.',
];

function renderOverall(
    context: AnalysisMarketContext,
    events: readonly NormalizedEvent[],
    assetClass: AssetClass
): string {
    const lines = [
        ...events.map(renderEventLine),
        ...(assetClass === 'equity' ? [impliedMoveLine(context)] : []),
        renderIssues(context.activeIssues),
        ...(assetClass === 'crypto' ? cryptoLines(context) : []),
    ].filter((line): line is string => line !== null);
    if (lines.length === 0) return '';
    return [
        '## Market Context (context only; not an analysis axis)',
        'Scheduled events inside the analysis window, the options-implied move, active issues and crypto readings, from outside the four axes.',
        ...lines,
        '- This section is context. It does not change an axis score, the weighting or the composite. When a scheduled event listed in this section is relevant, mention its schedule risk briefly in riskFactorsKo or integratedConclusionKo, attributed to this section.',
        '- The schedule-risk instruction covers only the events printed in this section. Never treat an earnings date or any other date from another section of this prompt as market-context schedule risk; when no event is printed here, write no schedule risk from this section.',
        '- An event whose listed time is already behind the latest bar has happened. Describe it as past, never as an upcoming risk.',
        ...(events.some(event => event.outcomes !== '')
            ? EXPECTATION_WORDING_RULES
            : [
                  '- Never invent a probability for an event; none is printed here.',
              ]),
    ].join('\n');
}

function renderNews(events: readonly NormalizedEvent[]): string {
    const withOutcomes = events.filter(event => event.outcomes !== '');
    if (withOutcomes.length === 0) return '';
    return [
        '## Market Expectations For The Same Event (context only)',
        ...withOutcomes.map(renderEventLine),
        '- Use a line only for an article above that reports the same event as the line. When no article reports it, ignore the line. It is context, never a reason to change a sentiment the articles do not support.',
        ...EXPECTATION_WORDING_RULES,
    ].join('\n');
}

function renderBriefing(events: readonly NormalizedEvent[]): string {
    const withOutcomes = events.filter(event => event.outcomes !== '');
    if (withOutcomes.length === 0) return '';
    return [
        '## Market Expectations For Upcoming Events (context only)',
        ...withOutcomes.map(renderEventLine),
        '- This section is context from outside the data above. It never changes a figure, a ranking, a sector list or the risk verdict that the data supports. Mention it in at most one short clause, attributed to this section, and only for an event printed here.',
        '- An event whose listed time is already behind the latest data has happened. Describe it as past, never as an upcoming event.',
        ...EXPECTATION_WORDING_RULES,
    ].join('\n');
}

/**
 * Renders the short block a prompt carries at the end of its dynamic part, from
 * the slice of `context` that analysis may use:
 *
 * - `chart`: one line, "schedule risk inside the analysis window", only when an
 *   event falls inside the window (`ANALYSIS_EVENT_HORIZON_MS` from `now`). No
 *   probability and nothing else, so the chart verdict does not move. A crypto
 *   chart adds the DVOL and funding lines.
 * - `overall`: events inside the window with their outcomes, the options-implied
 *   move (equity), the active issues of the sector, and for crypto the DVOL and
 *   funding lines.
 * - `news`: the outcomes of the events the caller passes (the caller passes the
 *   event the articles report; there is no window), for that event only.
 * - `briefing` (market briefing and macro briefing): the events inside the window
 *   (`timeframe` defaults to the daily window, 10 days) that carry outcomes, with the
 *   source-kind wording rules (futures: 반영; prediction market: 참가자 전망).
 *   Events without outcomes print nothing.
 *
 * Every probability prints rounded to 5 points and every figure rounded to a
 * coarse step (implied move 0.5, DVOL 1, funding 0.01), and events and issues
 * are sorted, so a small move of a source or a different input order produces
 * the same bytes. That byte stability is what the cache keys rely on: the key
 * carries a digest of this block, never the raw values.
 *
 * @param context - The market context, or `undefined`.
 * @param options - Which analysis it is for, the analysis instant and the window.
 * @returns The block, or `''` when there is nothing to print (the prompt then keeps the bytes it had without a context).
 */
export function renderAnalysisMarketContext(
    context: AnalysisMarketContext | undefined,
    options: RenderAnalysisMarketContextOptions
): string {
    if (context === undefined) return '';
    const assetClass = options.assetClass ?? 'equity';
    const events = selectEvents(context.events, eventWindow(options));
    switch (options.kind) {
        case 'chart': {
            const schedule = renderChartScheduleLine(events);
            const crypto = assetClass === 'crypto' ? cryptoLines(context) : [];
            if (crypto.length === 0) return schedule;
            const cryptoBlock = [
                '## Crypto Market Context (context only; it never changes the chart verdict)',
                ...crypto,
            ].join('\n');
            return schedule === ''
                ? cryptoBlock
                : `${schedule}\n\n${cryptoBlock}`;
        }
        case 'overall':
            return renderOverall(context, events, assetClass);
        case 'news':
            return renderNews(events);
        case 'briefing':
            return renderBriefing(events);
    }
}
