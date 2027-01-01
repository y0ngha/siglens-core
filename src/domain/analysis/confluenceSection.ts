import {
    eventCategoryLabel,
    isCompanyEarningsEvent,
} from '@/domain/analysis/earningsEvents';
import { barEndMs } from '@/domain/analysis/barEnd';
import { NOT_FINAL_NOTE } from '@/domain/analysis/barProgress';
import { instrumentNoticeOf } from '@/domain/analysis/instrumentContext';
import { ANALYSIS_TREND_MIN_BARS } from '@/domain/analysis/analysisTrend';
import {
    formatNullableNumber,
    formatQuotedPrice,
    formatSignedNumber,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';
import { ATR_DEFAULT_PERIOD } from '@/domain/indicators/constants';
import { formatStopTargetSpacing } from '@/domain/analysis/stopTargetSpacing';
import {
    evaluateConfluence,
    type SignalFreshness,
    isExpectedSignal,
    signalFamily,
    CONFLUENCE_MIN_BARS,
    type ConfluenceSnapshot,
} from '@/domain/signals/confluence';
import {
    evaluatePullback,
    PULLBACK_BASE_RATES,
    PULLBACK_TREND_MA_PERIOD,
    PULLBACK_WILLIAMS_R_PERIOD,
    type PullbackReading,
    type PullbackSnapshot,
} from '@/domain/signals/pullback';
import {
    TREND_EMA_PERIOD,
    TREND_SLOPE_LOOKBACK,
    TREND_SLOPE_MIN_ATR,
} from '@/domain/signals/constants';
import type {
    AnalysisInstrument,
    AnalysisTrendReading,
    AssetClass,
    Bar,
    CurrencyCode,
    MarketEvent,
    MarketReference,
    MarketSessionSpec,
    NewsCategory,
    NewsImpact,
    PullbackEventCaveatInput,
    Timeframe,
} from '@/domain/types';

/**
 * Deterministic chart facts rendered into the analysis prompt.
 *
 * Numbers the model was previously asked to produce itself now arrive pre-computed: the
 * indicator-confluence tally, the short-term washout reading (daily charts), the trend
 * and the stop and target spacing.
 *
 * **Why confluence moved out of the model.** The prompt used to instruct: *"Count
 * confirming signals from different categories … Strong confluence: 3+ categories agree."*
 * The tally happened inside the model, so only the count survived into the output and
 * nothing about it could be checked. The categories were also coarser than the data
 * warrants — every trend indicator collapsed into one bucket while RSI, StochRSI and
 * Connors RSI, which are three transforms of the same close series, could each be read as
 * separate confirmation. The rule engine counts **indicator families**, which is the
 * correction.
 *
 * **What the tally is not.** It was rendered with backtest authority. A later
 * out-of-sample re-measurement of this exact daily configuration, against an any-day
 * baseline over a 10-day horizon, found days with the entry rule met did *not* beat the
 * baseline, and exit-rule days beat it only in some periods. The tally is rendered as a
 * description of indicator agreement, not as evidence for or against entering.
 *
 * **Why the washout reading is here.** The same re-measurement found a different
 * reading — a short-term washout inside a long-term uptrend — ahead of
 * its baseline in every period tested. On those days the tally reads bearish about two thirds of
 * the time, so without the reading next to it the tally pulls the verdict the wrong way on
 * exactly the charts where the measured edge is.
 *
 * **Why the structural risk:reward is gone (WP-18).** The block divided the distance to the
 * nearest level above by the distance to the nearest level below and told the model that a
 * ratio under 1.0 meant "entering here risks more than the next move offers". Across the
 * 65-symbol daily replay set both anchors sat a median 0.53 ATR from the close (inside one
 * bar's range), the ratio's rank correlation with the next 10 sessions' return was 0.001,
 * and the printed levels held no more often than a price at the same distance on another
 * date. A verdict sentence on a number that carries no information is a claim the data
 * contradict (DOM-9, DOM-12), so the ratio and its sentences were removed; the measured
 * level statement is in the market reference framing and the plan's own risk:reward is
 * arithmetic on its own stop and target (`planCheck`).
 */

/**
 * @internal
 *
 * Header for the deterministic block. Exported so tests assert the rendered text.
 */
export const DETERMINISTIC_METRICS_HEADER = '## Deterministic Metrics';

/**
 * @internal
 *
 * Confluence tunables that differ by chart timeframe.
 */
export interface TimeframeConfluenceParams {
    /** Weighted indicator families the entry rule requires. */
    min: number;
    /** Vote weight of an `expected`-phase signal. */
    expectedWeight: number;
}

/**
 * @internal
 *
 * Per-timeframe confluence parameters.
 *
 * The daily row restores the two **constants** the original backtest used — a threshold of
 * three and `expected` signals counted in full. That backtest ran on daily bars with a
 * ten-day hold and won its comparison at 70% versus 61.5% for an LLM read over the same
 * window. **It did not survive re-measurement against a baseline**: this daily
 * configuration's met entry rule did not beat the any-day baseline over 10 days, and the
 * original rule was indistinguishable from its baseline over a long sample. The constants stay (they define the tally the prompt describes);
 * the authority does not — see {@link CONFLUENCE_RELIABILITY}.
 *
 * It is **not** a restoration of the backtested rule. The engine counts indicator families
 * where the measured rule counted signal types, and that difference is not undone here.
 * Family counting can only tighten (type count is always >= family count), so the daily
 * configuration is at most as permissive as the one that was measured — but its win rate
 * is inherited by argument, not by measurement, and nothing rendered into the prompt may
 * claim otherwise.
 *
 * Every intraday row is the modified rule: 2.5 families and half-weight `expected`
 * signals. A 30-minute bar is not a small daily bar — the same "three signals" threshold
 * is reached far more often and by weaker evidence — so the intraday side trades the
 * backtest's authority for constants that produce a comparable signal rate. **The intraday
 * variant has not been backtested at all.** (A consumer's 1-hour measurement of its own
 * gated variant found no advantage over the baseline after costs.)
 */
export const CONFLUENCE_PARAMS_BY_TIMEFRAME: Record<
    Timeframe,
    TimeframeConfluenceParams
> = {
    '5Min': { min: 2.5, expectedWeight: 0.5 },
    '15Min': { min: 2.5, expectedWeight: 0.5 },
    '30Min': { min: 2.5, expectedWeight: 0.5 },
    '1Hour': { min: 2.5, expectedWeight: 0.5 },
    '4Hour': { min: 2.5, expectedWeight: 0.5 },
    '1Day': { min: 3, expectedWeight: 1 },
    // The daily rule's parameters on weekly bars: not measured there, and the
    // reliability line says so.
    '1Week': { min: 3, expectedWeight: 1 },
};

/**
 * How much authority a met rule carries on each timeframe — as measured, none.
 *
 * Every row says the same thing in the chart's own terms: the tally describes how many
 * indicator families agree, and neither rule has a measured forward edge. The daily row
 * carries the numbers because the daily configuration is the one that was measured
 * directly; intraday rows point at the 1-hour measurement, the only intraday one there is.
 */
const INTRADAY_RELIABILITY =
    'Intraday, descriptive only — the rule has no measured forward edge on intraday bars (1-hour backtests found no advantage over the baseline after costs). Report the tally as how many indicator groups agree; do not treat a met entry or exit rule as a reason to enter or exit.';

const CONFLUENCE_RELIABILITY: Record<Timeframe, string> = {
    '5Min': INTRADAY_RELIABILITY,
    '15Min': INTRADAY_RELIABILITY,
    '30Min': INTRADAY_RELIABILITY,
    '1Hour': INTRADAY_RELIABILITY,
    '4Hour': INTRADAY_RELIABILITY,
    '1Day': 'Daily, descriptive only — measured 2000–2026, days with this entry rule met were followed by below-baseline 10-day returns in every period, and exit-rule days by returns above the baseline in three of five, level with it in a fourth and below it in 2007–09. Report the tally as how many indicator groups agree, not as evidence for or against entering.',
    '1Week':
        'Weekly, not measured: descriptive only. Report the tally as how many indicator groups agree.',
};

/**
 * `short_ma_bullish_cross(ma)`, or for an anticipated signal
 * `support_proximity_bullish(level, half weight — anticipated, …)`. "Half weight" is left out
 * where the timeframe counts anticipated signals in full.
 */
function describeSignal(type: string, expectedWeight: number): string {
    const family = signalFamily(type);
    if (!isExpectedSignal(type)) return `${type}(${family})`;
    const weightNote = expectedWeight === 1 ? '' : 'half weight — ';
    return `${type}(${family}, ${weightNote}anticipated, not a completed event)`;
}

/** Whole numbers of indicator families on one side of the tally; no family is in both. */
interface FamilyCounts {
    /** Families with at least one completed (confirmed) signal. */
    readonly completed: number;
    /** Families whose every active signal is anticipated. */
    readonly anticipatedOnly: number;
}

/**
 * The split behind `confluenceFamilyWeight`, which gives a family its strongest member's
 * weight: `completed + anticipatedOnly * expectedWeight` is that weighted sum.
 */
function countFamilies(types: readonly string[]): FamilyCounts {
    const all = new Set(types.map(signalFamily));
    const completed = new Set(
        types.filter(t => !isExpectedSignal(t)).map(signalFamily)
    );
    return {
        completed: completed.size,
        anticipatedOnly: all.size - completed.size,
    };
}

/**
 * The tally as whole numbers. A weighted sum such as `1.5` was quoted by the model as a count of
 * groups, so anticipated-only groups are listed apart, with their weight in the rules said once.
 */
function agreeingGroupsLine(
    snapshot: ConfluenceSnapshot,
    expectedWeight: number
): string {
    const bullish = countFamilies(snapshot.bullish);
    const bearish = countFamilies(snapshot.bearish);
    const completed = `Agreeing indicator groups with a completed signal: ${bullish.completed} bullish vs ${bearish.completed} bearish`;
    const anticipated = [
        { side: 'bullish', count: bullish.anticipatedOnly },
        { side: 'bearish', count: bearish.anticipatedOnly },
    ]
        .filter(({ count }) => count > 0)
        .map(({ side, count }) => `${count} ${side}`);
    return anticipated.length === 0
        ? completed
        : `${completed}; with anticipated signals only: ${anticipated.join(', ')} (each weighs ${expectedWeight} in the entry and exit rules above, where a group with a completed signal weighs 1)`;
}

function signalLine(
    label: string,
    types: readonly string[],
    expectedWeight: number,
    note = ''
): string {
    return types.length === 0
        ? `${label}: none`
        : `${label}: ${types.map(t => describeSignal(t, expectedWeight)).join(', ')}${note}`;
}

/**
 * Render the confluence half of the block.
 *
 * The rule's own clauses are printed alongside the verdict. A bare "MET" would be another
 * opaque number; the model needs to see which clause carried it in order to weigh a rule
 * that passed on three confirmed crosses differently from one that passed on two crosses
 * plus a proximity state.
 */
function formatConfluence(
    snapshot: ConfluenceSnapshot,
    timeframe: Timeframe,
    quoting: PriceQuoting,
    lastBarInProgress: boolean
): string[] {
    const params = snapshot.params;
    const freshNote = lastBarInProgress ? ` ${NOT_FINAL_NOTE}` : '';
    const maText =
        snapshot.ma50 === null
            ? 'SMA50 unavailable (short history)'
            : `close ${formatQuotedPrice(snapshot.close, quoting)} vs SMA50 ${formatQuotedPrice(snapshot.ma50, quoting)} (${
                  snapshot.close > snapshot.ma50 ? 'above' : 'at or below'
              })`;

    return [
        `### Indicator Agreement (computed, ${timeframe} bars)`,
        signalLine('Bullish signals', snapshot.bullish, params.expectedWeight),
        signalLine('Bearish signals', snapshot.bearish, params.expectedWeight),
        signalLine(
            'Newly lit on this bar (bullish)',
            snapshot.freshBullish,
            params.expectedWeight,
            freshNote
        ),
        signalLine(
            'Newly lit on this bar (bearish)',
            snapshot.freshBearish,
            params.expectedWeight,
            freshNote
        ),
        `Trend filter: ${maText}`,
        `Entry rule (summed weight of bullish groups >= ${params.min}, >= 1 newly lit, close above SMA50): ${
            snapshot.entryTrigger ? 'MET' : 'not met'
        }`,
        `Exit rule (summed weight of bearish groups >= ${params.exitMin}, >= 1 newly lit, close below SMA50): ${
            snapshot.exitTrigger ? 'MET' : 'not met'
        }`,
        // No 0-100 score: the model quoted it ("47/100") as if it were a finding. The group
        // counts carry the same direction in a form that reads as what it is.
        agreeingGroupsLine(snapshot, params.expectedWeight),
        `Reliability: ${CONFLUENCE_RELIABILITY[timeframe]}`,
        // Families (the prompt calls them groups everywhere, so the answer has one name for
        // them), not indicator names, are what the count is over. Without this line the
        // model sees four RSI-derived rows elsewhere in the prompt and reasonably reads
        // them as four confirmations.
        'Counting unit: indicator groups. RSI, StochRSI and Connors RSI are one group (they transform the same close series); MACD line/signal/histogram are one; every Bollinger read is one. Do not recount the raw indicator list as independent confirmations.',
    ];
}

const PULLBACK_HEADER = '### Short-term sell-off check (computed, 1Day bars)';

/**
 * Sessions, counted back from the last bar and including it, in which a company event
 * suspends the washout verdict. A drop that follows an earnings print or a guidance cut
 * usually lands the same session or the next; three covers a report released after the
 * close plus the day the washout closed.
 */
const WASHOUT_NEWS_LOOKBACK_SESSIONS = 3;
/** One calendar day. Daily bars are stamped at UTC midnight, so a same-day article is later. */
const DAY_MS = 86_400_000;
/**
 * The drops the skill and the measurement name as not covered — earnings, guidance and
 * regulatory news were the setup's big failures. M&A and product news are left out: they
 * rarely produce a washout and did not show up among the failures.
 */
const WASHOUT_NEWS_CATEGORIES: readonly NewsCategory[] = [
    'earnings',
    'guidance',
    'regulation',
];
const WASHOUT_NEWS_IMPACTS: readonly NewsImpact[] = ['high', 'medium'];

/** Publish times, in epoch ms, that {@link newsDrivenWashoutEvent} reads. */
interface WashoutNewsWindow {
    readonly fromMs: number;
    /** Exclusive. */
    readonly toMs: number;
}

/** The third-last daily bar's stamp to a day past the last one; `null` without bars. */
function lastSessionsWindow(bars: readonly Bar[]): WashoutNewsWindow | null {
    const from = bars.at(-WASHOUT_NEWS_LOOKBACK_SESSIONS) ?? bars.at(0);
    const last = bars.at(-1);
    if (from === undefined || last === undefined) return null;
    return { fromMs: from.time * 1000, toMs: last.time * 1000 + DAY_MS };
}

/**
 * The window of the prompt's own gate: every event `## Market Events` puts on one of the last
 * three bars or after the last bar. It starts where the fourth-last session closed, because news
 * after that close belongs to the next bar, and has no end: the caller has already dropped
 * events dated after the analysis instant. A series of three bars or fewer starts at its first
 * bar; `null` without bars.
 */
function promptWashoutWindow(
    bars: readonly Bar[],
    session: MarketSessionSpec | undefined
): WashoutNewsWindow | null {
    const window = lastSessionsWindow(bars);
    if (window === null) return null;
    const before = bars.at(-WASHOUT_NEWS_LOOKBACK_SESSIONS - 1);
    return {
        fromMs:
            before === undefined || session === undefined
                ? window.fromMs
                : Math.min(window.fromMs, barEndMs(before, '1Day', session)),
        toMs: Number.POSITIVE_INFINITY,
    };
}

/**
 * The company event that makes this washout a news-driven drop, or `null`.
 *
 * Why the verdict needs this: `WASHOUT_ENTRY_VERDICT` tells the model not to re-judge, so
 * without a gate it overrides the one case the measurement does not cover. In the A/B that
 * introduced the verdict, 3 of 23 "enter" days fell within 3 days of an earnings date (one
 * lost 9.6% on the MA5 exit).
 *
 * The default window starts at the third-last bar's stamp and runs to a day past the last one,
 * because a daily bar is stamped at UTC midnight and an article from that session is published
 * after it. `computeRiskLevel` reads that window, and so does `pullbackEventCaveat` without a
 * clock. The prompt passes a wider one ({@link promptWashoutWindow}) over `marketEvents` and
 * `freshMarketEvents` together (`pullbackEventCaveat` with a clock passes the same), so an event
 * of the kinds below that it prints on one of the last three bars or after the last bar holds
 * the verdict back, which is the safe side.
 *
 * Bullish-labelled events are ignored: they do not explain a washout.
 *
 * `earnings` is a theme label on news cards, not proof the company reported. With
 * `earningsDates` supplied, an `earnings` row counts only within the report-date window
 * ({@link isCompanyEarningsEvent}); guidance and regulation are unchanged. With it omitted
 * or empty (calendar unknown) the row still counts — suspending the verdict is the safe side when a real report cannot
 * be ruled out — but the verdict text calls it "earnings-related news", never a report.
 *
 * @internal
 * @param events - Market events for this symbol, any order.
 * @param bars - Daily bars, oldest first.
 * @param earningsDates - `YYYY-MM-DD` report dates of this company, past and upcoming.
 * @param window - Publish times that count; the last three sessions when omitted.
 * @returns The first qualifying event, or `null` when the drop is not news-driven.
 */
export function newsDrivenWashoutEvent(
    events: readonly MarketEvent[],
    bars: readonly Bar[],
    earningsDates?: readonly string[],
    window: WashoutNewsWindow | null = lastSessionsWindow(bars)
): MarketEvent | null {
    if (window === null) return null;
    const { fromMs, toMs } = window;
    return (
        events.find(event => {
            const at = event.publishedAt.getTime();
            return (
                at >= fromMs &&
                at < toMs &&
                event.sentiment !== 'bullish' &&
                WASHOUT_NEWS_CATEGORIES.includes(event.category) &&
                WASHOUT_NEWS_IMPACTS.includes(event.impact) &&
                (event.category !== 'earnings' ||
                    earningsDates === undefined ||
                    earningsDates.length === 0 ||
                    isCompanyEarningsEvent(event.publishedAt, earningsDates))
            );
        }) ?? null
    );
}

/** Where an event sits, for a sentence that names it. */
const landedText = (afterLastBar: boolean): string =>
    afterLastBar
        ? 'after the last bar'
        : `within the last ${WASHOUT_NEWS_LOOKBACK_SESSIONS} sessions`;

/**
 * A short English caveat for a consumer to attach as `pullback.caveat` when company news
 * suspends the sell-off base rate, or `null` when none does.
 *
 * - With `marketClock`: the check of the analysis prompt itself. It covers news from the close
 *   before the third-last bar up to `marketClock.now`, after the last bar included (a weekend
 *   guidance cut after a Friday sell-off), and ignores events dated after `now`. For the same
 *   events, bars and report dates the caveat and the prompt's suspended verdict agree.
 * - Without it: news from the third-last bar's stamp to a day past the last bar's stamp, so
 *   weekend news after a Friday bar gives `null`.
 *
 * @param input - Market events, the company's report dates, the daily bars and, optionally, the
 *   market clock.
 * @returns The caveat text, or `null` when no event is within the gate.
 */
export function pullbackEventCaveat(
    input: PullbackEventCaveatInput
): string | null {
    const { events, bars, earningsDates, marketClock } = input;
    const event =
        marketClock === undefined
            ? newsDrivenWashoutEvent(events, bars, earningsDates)
            : newsDrivenWashoutEvent(
                  events.filter(entry => entry.publishedAt <= marketClock.now),
                  bars,
                  earningsDates,
                  promptWashoutWindow(bars, marketClock.session)
              );
    const last = bars.at(-1);
    if (event === null || last === undefined) return null;
    const afterLastBar =
        marketClock !== undefined &&
        event.publishedAt.getTime() >=
            barEndMs(last, '1Day', marketClock.session);
    return `A ${event.impact}-impact ${eventCategoryLabel(event, earningsDates)} event (${event.sentiment}, published ${event.publishedAt.toISOString().slice(0, 10)}) landed ${landedText(afterLastBar)}. The sell-off base rate was measured without news-driven drops, so it may not apply to this drop.`;
}

/**
 * The verdict for the washout reading, decided here rather than by the model.
 *
 * Asked to judge it, the model never chose "enter": across repeated A/B runs,
 * `entryRecommendation` was "wait" every time. It read the
 * reading's normal companions — a bearish tally, a red Elder
 * Impulse, price under the short averages — as missing confirmation, and asked for a
 * reversal candle or a close back above MA5. That confirmation is exactly what the
 * measurement found costs the edge (waiting for %R to cross back lost it in every
 * period). Rewriting the rule alone moved only some washout days to "enter"; printing the
 * verdict as a rule-engine value, like the tally, moved all of them and left
 * every near-washout day at "wait".
 */
const WASHOUT_ENTRY_VERDICT =
    'Entry verdict (computed): enter — sell-off path. Put the entry zone at the snapshot close area so the close is inside it, and the verdict follows the Step 1 state ("enter" when the close is in the zone and a target lies at least one ATR above it); do not re-judge it. The exit reference is MA5 (or about 10 trading days), and the prose names the downside risks and where the reading fails (a close under MA200). No confirmation candle is required.';

/**
 * The suspended verdict names the event itself rather than pointing at `## Market Events`:
 * that section keeps at most a handful of events, so the article this gate caught can be
 * absent from it.
 */
const washoutNewsVerdict = (
    event: MarketEvent,
    earningsDates: readonly string[] | undefined,
    afterLastBar: boolean
): string =>
    `Entry verdict (computed): none — a ${event.impact}-impact ${eventCategoryLabel(event, earningsDates)} event (${event.sentiment}, published ${event.publishedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC) landed ${landedText(afterLastBar)}. The measured sell-off history does not cover news-driven drops, which were its largest failures. Place the entry zone yourself from the event and the chart (code sets entryRecommendation from where the close sits against it), and say that the sell-off base rate does not apply to this drop.`;

const PULLBACK_READING_TEXT: Record<PullbackReading, string> = {
    washoutInUptrend:
        'sell-off in an uptrend — close above MA200 and Williams %R(14) at or below -90',
    nearWashoutInUptrend:
        'near sell-off in an uptrend — close above MA200 and Williams %R(14) between -90 and -80',
    washoutBelowMa200:
        'sell-off below MA200 — Williams %R(14) at or below -90 with the close at or under MA200',
    none: 'none — no short-term sell-off on this bar',
};

/**
 * @internal
 *
 * Which listings the measured sell-off sentences may describe (DOM-12). They were measured on
 * U.S. large caps:
 *
 * - `us`: printed as they are.
 * - `kr`, `fund` (an ETF or ETN with no daily multiple): printed with what they were measured on.
 * - `none` (crypto, and a product that resets daily to a multiple, whose distance to MA200 does
 *   not mean what it means on a stock): not printed, and neither is the entry verdict, which
 *   rests on them.
 */
export type SellOffRateScope = 'us' | 'kr' | 'fund' | 'none';

/** @internal The scope of a listing, from the asset class, quote currency and product the caller supplied. */
export function sellOffRateScopeOf(
    assetClass: AssetClass,
    currency: CurrencyCode,
    instrument: AnalysisInstrument | undefined
): SellOffRateScope {
    if (assetClass === 'crypto' || instrument?.kind === 'crypto') return 'none';
    const notice = instrumentNoticeOf(instrument);
    if (notice === 'leveraged_etf' || notice === 'inverse_etf') return 'none';
    if (notice === 'etf') return 'fund';
    return currency === 'KRW' ? 'kr' : 'us';
}

/** What the Measured line says about its own scope, per scope that prints one. */
const MEASURED_SCOPE_NOTE: Readonly<
    Record<Exclude<SellOffRateScope, 'none'>, string>
> = {
    us: '',
    kr: ' These figures were measured on U.S. large caps, not on Korean stocks.',
    fund: ' These figures were measured on U.S. large caps, not on funds or notes.',
};

/** @internal What the sell-off block needs besides the bars and the events. */
export interface SellOffContext {
    readonly rateScope: SellOffRateScope;
    /** Session of the listing: it says which bar news after a close belongs to. */
    readonly session?: MarketSessionSpec;
}

/**
 * Render the washout half of the block — daily charts only.
 *
 * The inputs precede the reading so the model can check the conclusion against the numbers. The
 * base rate is printed only for a reading that has one; `none` carries no claim. A `none` scope
 * prints the values and the reading alone.
 */
function formatPullback(
    snapshot: PullbackSnapshot,
    quoting: PriceQuoting,
    newsEvent: MarketEvent | null,
    earningsDates: readonly string[] | undefined,
    rateScope: SellOffRateScope,
    lastBarEndMs: number
): string[] {
    const measuredExit =
        rateScope === 'none'
            ? ''
            : ' — the measured sell-off is treated as resolved on the first daily close above it, or after about 10 trading days';
    const side = snapshot.close > snapshot.ma200 ? 'above' : 'at or below';
    const lines = [
        PULLBACK_HEADER,
        `Close ${formatQuotedPrice(snapshot.close, quoting)} vs MA200 ${formatQuotedPrice(snapshot.ma200, quoting)} (${formatNullableNumber(snapshot.closeVsMa200Pct)}%, ${side})`,
        `Williams %R(14): ${formatNullableNumber(snapshot.williamsR)} / RSI(2): ${formatNullableNumber(snapshot.rsi2)}`,
        `Exit reference MA5: ${formatQuotedPrice(snapshot.ma5, quoting)}${measuredExit}`,
        `Reading: ${PULLBACK_READING_TEXT[snapshot.reading]}`,
    ];
    if (snapshot.reading === 'none' || rateScope === 'none') return lines;
    const measured = `Measured: ${PULLBACK_BASE_RATES[snapshot.reading]}${MEASURED_SCOPE_NOTE[rateScope]}`;
    if (snapshot.reading !== 'washoutInUptrend') return [...lines, measured];
    const verdict =
        newsEvent === null
            ? WASHOUT_ENTRY_VERDICT
            : washoutNewsVerdict(
                  newsEvent,
                  earningsDates,
                  newsEvent.publishedAt.getTime() >= lastBarEndMs
              );
    return [...lines, verdict, measured];
}

/**
 * Why there is no reading. Only the bar count is a cause this code knows; with enough bars
 * `evaluatePullback` returns `null` for several reasons, so the sentence names what the reading
 * needs and not which part was missing (DOM-12). This form has no `Reading:` line: the guideline
 * that keeps the check out of the summary tells the two forms apart by that.
 */
const pullbackNotMeasurable = (barCount: number): string => {
    const need =
        barCount < PULLBACK_TREND_MA_PERIOD
            ? `${PULLBACK_TREND_MA_PERIOD} daily bars for MA200 and received ${barCount}`
            : `a usable last close, MA200 (${PULLBACK_TREND_MA_PERIOD} daily bars) and Williams %R(${PULLBACK_WILLIAMS_R_PERIOD}), and at least one of them is unavailable here`;
    return `Not measurable: the reading needs ${need}. This is an absence of measurement, not an absence of a sell-off.`;
};

/**
 * The washout block for a chart, or nothing on intraday timeframes. The measurement is on
 * daily bars, and MA200 on an intraday chart is a different object — rendering it there
 * would put an unmeasured claim in front of the model.
 */
function formatPullbackSection(
    bars: readonly Bar[],
    timeframe: Timeframe,
    quoting: PriceQuoting,
    events: readonly MarketEvent[],
    earningsDates: readonly string[] | undefined,
    { rateScope, session }: SellOffContext
): string[] {
    if (timeframe !== '1Day') return [];
    const snapshot = evaluatePullback(bars);
    return snapshot !== null
        ? formatPullback(
              snapshot,
              quoting,
              newsDrivenWashoutEvent(
                  events,
                  bars,
                  earningsDates,
                  promptWashoutWindow(bars, session)
              ),
              earningsDates,
              rateScope,
              barEndMs(bars[bars.length - 1], '1Day', session)
          )
        : [PULLBACK_HEADER, pullbackNotMeasurable(bars.length)];
}

const ENTRY_ZONE_HEADER = '### Entry Zone vs Last Close';

/**
 * The close the plan state is judged against, printed with the zone's own formatter (DOM-8,
 * DOM-11) so the model can read its zone against it. It does not ask for a zone at the close:
 * "make the zone contain the last close" put 78% of plans at the price in the real-LLM A/B
 * (zone top == close in 320 of 588), where the analysis named a pullback level. It lives here and not in the Step 1
 * rule because that rule sits in the cross-symbol byte-stable prefix and cannot carry a
 * per-chart number. Empty without a usable last close.
 */
function formatEntryZoneRule(
    bars: readonly Bar[],
    quoting: PriceQuoting
): string[] {
    const close = bars.at(-1)?.close;
    if (close === undefined || !Number.isFinite(close) || close <= 0) {
        return [];
    }
    return [
        ENTRY_ZONE_HEADER,
        `Last close ${formatQuotedPrice(close, quoting)}. Code reads entryPrices against this close with exact edges: the zone contains it when its low <= close <= its high; a zone whose high is below the close is a pullback plan; a zone above the close needs a rise into it. Step 1 of the action rules gives the entryRecommendation for each. Place the zone where your analysis puts the entry; it contains this close only when the close itself sits at that level or Step 1's sell-off path applies.`,
    ];
}

/** @internal The line under `## Deterministic Metrics`: every figure below it is computed from this chart's bars. */
export const METRICS_INTRO =
    'Computed from the same bars given to you. These are arithmetic facts about this chart — cite them, do not recompute or override them.';

/**
 * The same line once the higher-timeframe or market-backdrop block is present: those blocks name
 * their own bars, so "the same bars" would no longer be true (DOM-9). It is printed only then,
 * so a prompt without them keeps its bytes. The replay's H2b gate (`withoutHtfBlocks`) restores
 * {@link METRICS_INTRO} from this exact text.
 *
 * @internal
 */
export const METRICS_INTRO_WITH_CONTEXT_BLOCKS =
    'Computed from the same bars given to you, except the blocks that name their own bars (Higher Timeframe, Market Backdrop). These are arithmetic facts about this chart — cite them, do not recompute or override them.';

/** @internal What the market clock adds to the section: see {@link formatDeterministicMetricsSection}. */
export interface IntraBarContext {
    /** Whether the chart's last bar is still forming. */
    readonly lastBarInProgress: boolean;
    /** The lines of `### Session (computed)`, empty when the chart has none. */
    readonly sessionBlock: readonly string[];
}

/**
 * Why there is no tally. `evaluateConfluence` returns `null` for two reasons only: too few bars,
 * or a last close that is not a finite positive number.
 */
const confluenceNotMeasurable = (barCount: number): string => {
    const need =
        barCount <= CONFLUENCE_MIN_BARS
            ? `more than ${CONFLUENCE_MIN_BARS} bars and received ${barCount}`
            : 'a usable last close, and it is unavailable here';
    return `Not measurable: the check needs ${need}. This is an absence of measurement, not an absence of agreement — judge the indicators yourself for this chart.`;
};

const TREND_HEADER = '### Trend (computed)';

/**
 * The computed trend as a prompt block (WP-15 C13). The numbers printed are the ones the
 * label was decided on, so recomputing the label from the text gives the same label.
 * Present on every timeframe: the rule is in ATR units and carries no measured claim.
 *
 * `reading === null` is the unmeasurable case: the block says so and hands the judgement
 * back to the model, because an unmeasurable input (short history, no usable ATR or close)
 * is not evidence of "neutral".
 */
function formatTrendBlock(
    reading: AnalysisTrendReading | null,
    barCount: number,
    quoting: PriceQuoting
): string[] {
    if (reading === null) {
        return [
            TREND_HEADER,
            `Not measurable: the rule needs at least ${ANALYSIS_TREND_MIN_BARS} bars (EMA${TREND_EMA_PERIOD} ${TREND_SLOPE_LOOKBACK} bars back), a positive ATR(${ATR_DEFAULT_PERIOD}) and a positive close; received ${barCount} bars. Judge the top-level trend yourself.`,
        ];
    }
    const closeVsEma =
        reading.close > reading.emaLast
            ? 'above'
            : reading.close < reading.emaLast
              ? 'below'
              : 'equal to';
    const min = formatNullableNumber(TREND_SLOPE_MIN_ATR, 0);
    return [
        TREND_HEADER,
        `Trend: ${reading.trend}. EMA${TREND_EMA_PERIOD} moved ${formatSignedNumber(reading.slopeAtr)} ATR(${ATR_DEFAULT_PERIOD}) over the last ${TREND_SLOPE_LOOKBACK} bars (from ${formatQuotedPrice(reading.emaFrom, quoting)} to ${formatQuotedPrice(reading.emaLast, quoting)}) and the close ${formatQuotedPrice(reading.close, quoting)} is ${closeVsEma} EMA${TREND_EMA_PERIOD}.`,
        `Rule: bullish when EMA${TREND_EMA_PERIOD} rose by at least ${min} ATR(${ATR_DEFAULT_PERIOD}) over the last ${TREND_SLOPE_LOOKBACK} bars and the close is above EMA${TREND_EMA_PERIOD}; bearish when it fell by at least ${min} ATR(${ATR_DEFAULT_PERIOD}) and the close is below EMA${TREND_EMA_PERIOD}; otherwise neutral. Copy this value into the top-level "trend" field and state this trend in summary, in the response language's own word for it (do not print the English label there). A longer-term picture that differs (for example a close under MA200) is context for the prose, not a different trend.`,
    ];
}

/**
 * @internal
 *
 * Build the deterministic-metrics section, or `''` when nothing can be computed.
 *
 * An empty string is filtered out by the caller rather than rendering an empty header.
 * When the bar history is too short for the detector catalogue to be complete, the section
 * says so explicitly instead of vanishing — a silently absent section reads to the model
 * as "no confluence", which is a different and stronger claim than "not measurable".
 *
 * `trend` is `buildAnalysisPrompt`'s one computation of the trend reading: a reading prints
 * the `### Trend (computed)` block and `null` prints its "not measurable" form. It is required
 * on purpose: a caller that omitted it would silently leave the model's own trend unframed.
 *
 * `contextBlocks` are the lines of the higher-timeframe and market-backdrop blocks
 * (`higherTimeframeSection.ts`), printed right after the trend block they refer to; empty (the
 * default) leaves the section byte-identical to what it printed without them. They are
 * descriptive and never reach the confluence gate below.
 *
 * `intraBar.lastBarInProgress` marks the `Newly lit on this bar` signals as provisional while the last
 * bar is forming, and `intraBar.sessionBlock` is the `### Session (computed)` block
 * (`intradaySessionSection.ts`), printed after the context blocks. Its bars are this chart's
 * own, so it leaves the intro line alone. Omitted, neither changes a byte.
 *
 * `events` must hold none dated after the analysis instant: the sell-off block reads them up to
 * their end. `sellOff.rateScope` decides whether that block prints its measured sentences (see
 * {@link SellOffRateScope}); it defaults to `'us'`, the market they were measured on.
 */
export function formatDeterministicMetricsSection(
    bars: readonly Bar[],
    timeframe: Timeframe,
    reference: MarketReference,
    quoting: PriceQuoting = { dp: 2, krxTick: null },
    events: readonly MarketEvent[] = [],
    earningsDates: readonly string[] | undefined,
    trend: AnalysisTrendReading | null,
    freshness?: SignalFreshness,
    contextBlocks: readonly string[] = [],
    intraBar: IntraBarContext = { lastBarInProgress: false, sessionBlock: [] },
    sellOff: SellOffContext = { rateScope: 'us' }
): string {
    const { min, expectedWeight } = CONFLUENCE_PARAMS_BY_TIMEFRAME[timeframe];
    // `exitMin` is deliberately not raised alongside `min` on the daily chart. Raising the
    // entry bar is the intent; raising the exit bar with it is the defect that principle
    // guards against — a missed entry costs opportunity, a missed exit costs money. The
    // asymmetry it leaves on `1Day` (entry 3, exit 2.5) is the correct direction.
    // The alignment gate stays off: `### Higher Timeframe (computed)` is descriptive (the
    // daily-and-weekly agreement showed no forward edge), so it never reaches this backtested
    // rule. That is the intended configuration on `1Day` (there is no natural timeframe above
    // it for the backtested rule) and an accepted looseness on intraday charts.
    const snapshot = evaluateConfluence(bars, {
        timeframe,
        min,
        expectedWeight,
        freshness,
    });

    const confluence =
        snapshot !== null
            ? formatConfluence(
                  snapshot,
                  timeframe,
                  quoting,
                  intraBar.lastBarInProgress
              )
            : [
                  `### Indicator Agreement (computed, ${timeframe} bars)`,
                  confluenceNotMeasurable(bars.length),
              ];

    const pullback = formatPullbackSection(
        bars,
        timeframe,
        quoting,
        events,
        earningsDates,
        sellOff
    );
    const spacing = formatStopTargetSpacing(
        reference,
        bars,
        timeframe,
        quoting
    );

    return [
        DETERMINISTIC_METRICS_HEADER,
        contextBlocks.length === 0
            ? METRICS_INTRO
            : METRICS_INTRO_WITH_CONTEXT_BLOCKS,
        ...formatTrendBlock(trend, bars.length, quoting),
        ...contextBlocks,
        ...intraBar.sessionBlock,
        ...confluence,
        ...pullback,
        ...spacing,
        ...formatEntryZoneRule(bars, quoting),
    ].join('\n');
}
