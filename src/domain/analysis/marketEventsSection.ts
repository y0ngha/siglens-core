import { eventCategoryLabel } from '@/domain/analysis/earningsEvents';
import {
    marketEventHeadline,
    type AnchoredMarketEvent,
    type SelectedMarketEvents,
} from '@/domain/analysis/marketEvents';
import { barTimeMs } from '@/domain/analysis/priorAnalysis';
import {
    formatBarDateTime,
    TIMEFRAME_LABEL,
} from '@/domain/analysis/promptFormat';
import type { Bar, MarketEvent, Timeframe } from '@/domain/types';

/** @internal Heading of the events published after the last bar's period. */
export const AFTER_LAST_BAR_HEADING =
    '### After the last bar (not in the bars above)';

/**
 * The headline as a quoted tail, `''` without one. Backslashes are escaped with the double
 * quotes, so a headline that ends in one cannot swallow the closing quote.
 */
function formatHeadline(entry: MarketEvent): string {
    const text = marketEventHeadline(entry);
    return text === '' ? '' : ` — "${text.replace(/["\\]/g, '\\$&')}"`;
}

/** What an event was: its classification, then its headline when it has one. */
function describeEvent(
    entry: MarketEvent,
    earningsDates: readonly string[] | undefined
): string {
    return `${eventCategoryLabel(entry, earningsDates)}, ${entry.sentiment}, ${entry.impact} impact${formatHeadline(entry)}`;
}

/** One event after the last bar: it has no bar to line up with, so the line carries its UTC time. */
function formatLaterEvent(
    entry: MarketEvent,
    earningsDates: readonly string[] | undefined
): string {
    const at = entry.publishedAt.toISOString().slice(0, 16).replace('T', ' ');
    return `- ${at} UTC: ${describeEvent(entry, earningsDates)}`;
}

/** One event line, anchored to the bar it belongs to. */
function formatEvent(
    { event, barIndex }: AnchoredMarketEvent,
    bars: readonly Bar[],
    earningsDates: readonly string[] | undefined
): string {
    const barsAgo = bars.length - 1 - barIndex;
    // Same helper `formatBarRow` and `## Prior Analyses` use, so this stamp
    // appears verbatim in the bar rows above and the model can line the event
    // up with the candle it belongs to.
    const at = formatBarDateTime(barTimeMs(bars[barIndex]));

    return `- ${barsAgo} bars ago (${at}): ${describeEvent(event, earningsDates)}`;
}

/**
 * @internal
 *
 * Renders the selected market events (see `selectMarketEvents`) into a `## Market Events`
 * prompt section.
 *
 * Only the classification and the one-line `headline` are rendered, never a
 * body. The model needs to know *that* a high-impact earnings event landed on
 * a given bar, and what it was in one line, to explain a gap; reading the
 * article is the news and overall axes' job.
 *
 * Events published after the last bar's period go under
 * {@link AFTER_LAST_BAR_HEADING}.
 *
 * Returns `''` when nothing renders, following the same "empty section is
 * skipped by the caller" contract `buildAnalysisPrompt` already uses for
 * `positionHint` and `## Prior Analyses`.
 *
 * @param selected - The events to print.
 * @param bars - OHLCV history the events were selected for, oldest-first.
 * @param symbol - Ticker symbol, for the section header.
 * @param timeframe - Chart timeframe, for the section header label.
 * @param earningsDates - `YYYY-MM-DD` report dates of this company. An `earnings`
 *   row off every date renders as earnings-themed news; when omitted no row is
 *   ever presented as the company's own report (conservative default).
 */
export function formatMarketEventsSection(
    { onBars, afterLastBar }: SelectedMarketEvents,
    bars: readonly Bar[],
    symbol: string,
    timeframe: Timeframe,
    earningsDates?: readonly string[]
): string {
    if (onBars.length === 0 && afterLastBar.length === 0) return '';

    const header = `## Market Events (${symbol} · ${TIMEFRAME_LABEL[timeframe]} · what landed on the bars above)`;
    const laterLines =
        afterLastBar.length === 0
            ? []
            : [
                  AFTER_LAST_BAR_HEADING,
                  ...afterLastBar.map(entry =>
                      formatLaterEvent(entry, earningsDates)
                  ),
              ];
    return [
        header,
        ...onBars.map(entry => formatEvent(entry, bars, earningsDates)),
        ...laterLines,
    ].join('\n');
}
