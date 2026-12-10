import type {
    MarketWrapExpectation,
    MarketWrapInput,
    MarketWrapRow,
    MarketWrapScheduleItem,
} from '@/domain/marketWrap/types';

const NONE_LINE = '- (none)';

function renderRow(row: MarketWrapRow): string {
    const change = row.changePct === null ? '' : ` (${row.changePct})`;
    const note = row.note === null ? '' : ` [${row.note}]`;
    return `- ${row.label}: ${row.value}${change}${note}`;
}

function renderRows(rows: readonly MarketWrapRow[]): string[] {
    return rows.length === 0 ? [NONE_LINE] : rows.map(renderRow);
}

function renderScheduleItem(item: MarketWrapScheduleItem): string {
    return item.detail === null
        ? `- ${item.label}`
        : `- ${item.label}: ${item.detail}`;
}

function renderSchedule(items: readonly MarketWrapScheduleItem[]): string[] {
    return items.length === 0 ? [NONE_LINE] : items.map(renderScheduleItem);
}

function renderReleasedEvents(input: MarketWrapInput): string[] {
    if (input.releasedEvents.length === 0) return [NONE_LINE];
    return input.releasedEvents.map(event => {
        const parts = [`result ${event.actual}`];
        if (event.estimate !== null) parts.push(`forecast ${event.estimate}`);
        if (event.previous !== null) parts.push(`previous ${event.previous}`);
        const note =
            event.interpretation === null ? '' : ` | ${event.interpretation}`;
        return `- ${event.name}: ${parts.join(', ')}${note}`;
    });
}

function renderExpectation(expectation: MarketWrapExpectation): string {
    const reflection =
        expectation.reflection === null || expectation.sourceKind !== 'futures'
            ? ''
            : ` | reflection: ${expectation.reflection}`;
    return `- ${expectation.label} (source kind: ${expectation.sourceKind}, as of ${expectation.asOf}): ${expectation.outcomes}${reflection}`;
}

/** The section is left out, not printed as `(none)`, so an input without expectations renders as it always did. */
function renderExpectations(input: MarketWrapInput): string[] {
    const expectations = input.expectations ?? [];
    if (expectations.length === 0) return [];
    return [
        '## Market expectations (what each source says; not articles)',
        ...expectations.map(renderExpectation),
        '',
    ];
}

/** Left out when nothing is missing, so an input without `missing` renders as it always did. */
function renderMissing(input: MarketWrapInput): string[] {
    const missing = input.missing ?? [];
    if (missing.length === 0) return [];
    return [
        '## Unavailable data (could not be loaded: unknown, not none)',
        missing.join(', '),
        '',
    ];
}

function renderEarlierSummaries(input: MarketWrapInput): string[] {
    const lines: string[] = [];
    if (input.briefingSummary !== null) {
        lines.push(`Market briefing: ${input.briefingSummary}`);
    }
    if (input.newsDigest !== null) {
        lines.push(
            `News digest, main driver: ${input.newsDigest.currentDriver}`
        );
        for (const event of input.newsDigest.keyEvents) {
            lines.push(`News digest, key event: ${event}`);
        }
    }
    return lines.length === 0 ? [NONE_LINE] : lines;
}

function renderArticles(input: MarketWrapInput): string[] {
    if (input.articles.length === 0) return [NONE_LINE];
    return input.articles.flatMap(article => [
        `[id: ${article.id}] outlet: ${article.publisher}`,
        `title: ${article.title}`,
        `summary: ${article.summary}`,
    ]);
}

/**
 * @internal
 * Renders the input as the plain-text data block both the writer and the reviewer
 * read. One renderer for both keeps the two prompts looking at the same text
 * (DOM-11: the model copies the shape it is shown, so values are printed in the
 * form the article should use). Section headings are fixed; an empty section
 * prints `(none)` so absence is stated, not left to be guessed.
 *
 * @param input - The session data.
 * @returns The data block, without a trailing newline.
 */
export function renderMarketWrapInput(input: MarketWrapInput): string {
    const sessionLine = input.earlyClose
        ? `Session: ${input.dateLabel}, the regular session ended early.`
        : `Session: ${input.dateLabel}, a regular full session.`;
    return [
        sessionLine,
        '',
        '## Indices',
        ...renderRows(input.indices),
        '',
        '## Sectors',
        ...renderRows(input.sectors),
        '',
        '## Other assets',
        ...renderRows(input.assets),
        '',
        '## Treasury yields',
        ...renderRows(input.treasury),
        '',
        '## Economic releases of the session',
        ...renderReleasedEvents(input),
        '',
        `## Next trading day: ${input.nextSession.dateLabel}`,
        'Economic releases:',
        ...renderSchedule(input.nextSession.economic),
        'Earnings:',
        ...renderSchedule(input.nextSession.earnings),
        'Ex-dividend:',
        ...renderSchedule(input.nextSession.exDividends),
        '',
        ...renderExpectations(input),
        ...renderMissing(input),
        '## Earlier summaries (not sources for a cause)',
        ...renderEarlierSummaries(input),
        '',
        '## Articles (the only sources for a cause)',
        ...renderArticles(input),
    ].join('\n');
}
