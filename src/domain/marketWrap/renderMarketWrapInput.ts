import type {
    MarketWrapActiveIssue,
    MarketWrapArticle,
    MarketWrapExpectation,
    MarketWrapInput,
    MarketWrapRow,
    MarketWrapScheduleItem,
} from '@/domain/marketWrap/types';

/** @internal */
export const NONE_LINE = '- (none)';

function renderRow(row: MarketWrapRow): string {
    const change = row.changePct === null ? '' : ` (${row.changePct})`;
    const note = row.note === null ? '' : ` [${row.note}]`;
    return `- ${row.label}: ${row.value}${change}${note}`;
}

/** @internal */
export function renderRows(rows: readonly MarketWrapRow[]): string[] {
    return rows.length === 0 ? [NONE_LINE] : rows.map(renderRow);
}

function renderScheduleItem(item: MarketWrapScheduleItem): string {
    return item.detail === null
        ? `- ${item.label}`
        : `- ${item.label}: ${item.detail}`;
}

/** @internal */
export function renderSchedule(
    items: readonly MarketWrapScheduleItem[]
): string[] {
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
export function renderExpectations(
    input: Pick<MarketWrapInput, 'expectations'>
): string[] {
    const expectations = input.expectations ?? [];
    if (expectations.length === 0) return [];
    return [
        '## Market expectations (what each source says; not articles)',
        ...expectations.map(renderExpectation),
        '',
    ];
}

/**
 * @internal
 * The active-issues section, left out when there are none so an input without
 * `activeIssues` renders as it always did. The rule travels with the data (the
 * system prompts do not change), and the reviewer reads the same block.
 *
 * @param paragraph - The paragraph topic that may mention issues.
 */
export function renderActiveIssues(
    input: { readonly activeIssues?: readonly MarketWrapActiveIssue[] },
    paragraph: 'drivers' | 'today_schedule'
): string[] {
    const issues = input.activeIssues ?? [];
    if (issues.length === 0) return [];
    return [
        '## Active issues (ongoing market issues; not articles, no outlet, no id)',
        `Rule: the ${paragraph} paragraph may name at most 2 of these issues by title and may state only facts printed in that issue's summary. Add no fact beyond the summary, give no cause or outlook for an issue, and write no other paragraph about them. Skip them entirely when that paragraph is not written. They have no sourceIds. Any claim about an issue that its summary does not print is an unsupported fact.`,
        ...issues.map(
            issue =>
                `- ${issue.title} (topic: ${issue.topic}, first seen ${issue.firstSeenAt}): ${issue.summary}`
        ),
        '',
    ];
}

/** Left out when nothing is missing, so an input without `missing` renders as it always did. */
export function renderMissing(
    input: Pick<MarketWrapInput, 'missing'>
): string[] {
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

/** @internal */
export function renderArticles(
    articles: readonly MarketWrapArticle[]
): string[] {
    if (articles.length === 0) return [NONE_LINE];
    return articles.flatMap(article => [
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
        ...renderActiveIssues(input, 'drivers'),
        '## Earlier summaries (not sources for a cause)',
        ...renderEarlierSummaries(input),
        '',
        '## Articles (the only sources for a cause)',
        ...renderArticles(input.articles),
    ].join('\n');
}
