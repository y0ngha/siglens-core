import {
    NONE_LINE,
    renderActiveIssues,
    renderArticles,
    renderEarningsAndExDividends,
    renderExpectations,
    renderMissing,
    renderNewsWindow,
    renderOptionalRows,
    renderRows,
    renderScheduleResults,
    renderSchedule,
    renderUsOvernight,
} from '@/domain/marketWrap/renderMarketWrapInput';
import type { MarketWrapPreopenInput } from '@/domain/marketWrap/types';

/**
 * @internal
 * Renders the pre-open input as the plain-text data block both the pre-open
 * writer and its reviewer read. Same conventions as `renderMarketWrapInput`:
 * values are printed in the form the article should use, an empty section prints
 * `(none)`, and the expectations and unavailable-data sections are left out when
 * empty. `previousClose.url` is for the consumer and is never printed.
 *
 * @param input - The pre-open data.
 * @returns The data block, without a trailing newline.
 */
export function renderMarketWrapPreopenInput(
    input: MarketWrapPreopenInput
): string {
    const venue = input.market === 'kr' ? ' (KRX)' : '';
    const sessionLine = input.earlyClose
        ? `Session: ${input.dateLabel}${venue}, the regular session has not opened yet and will end early today.`
        : `Session: ${input.dateLabel}${venue}, the regular session has not opened yet.`;
    const previousClose =
        input.previousClose === undefined
            ? [NONE_LINE]
            : [input.previousClose.summary];
    return [
        sessionLine,
        '',
        '## Previous session (one-line recap)',
        ...previousClose,
        '',
        input.market === 'kr'
            ? '## KOSPI 200 futures, change against the previous close'
            : '## Index futures, change against the previous close',
        ...renderRows(input.futures),
        '',
        '## Pre-market movers',
        ...renderRows(input.premarketMovers ?? []),
        '',
        ...renderUsOvernight(input.usOvernight),
        ...renderOptionalRows('## Exchange rates', input.fx),
        ...renderOptionalRows(
            '## Net buying of the previous session by investor group (negative: net selling)',
            input.investorFlows
        ),
        ...renderScheduleResults(input, 'preopen'),
        `## Today: ${input.today.dateLabel}`,
        'Economic releases (Korean time):',
        ...renderSchedule(input.today.economic),
        ...renderEarningsAndExDividends(
            input.market,
            'Earnings (before the open):',
            input.today.earnings,
            input.today.exDividends
        ),
        '',
        ...renderExpectations(input),
        ...renderMissing(input),
        ...renderActiveIssues(input, 'today_schedule'),
        ...renderNewsWindow(input),
        '## Articles (the only sources for a cause)',
        ...renderArticles(input.articles ?? []),
    ].join('\n');
}
