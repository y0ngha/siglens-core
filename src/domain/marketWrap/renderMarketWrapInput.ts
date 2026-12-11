import type {
    MarketWrapActiveIssue,
    MarketWrapArticle,
    MarketWrapExpectation,
    MarketWrapInput,
    MarketWrapRow,
    MarketWrapScheduleItem,
    MarketWrapUsOvernight,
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

function isPrinted(text: string | null | undefined): text is string {
    return text !== undefined && text !== null && text.trim() !== '';
}

function renderExpectation(expectation: MarketWrapExpectation): string {
    const reflection =
        expectation.reflection === null || expectation.sourceKind !== 'futures'
            ? ''
            : ` | reflection: ${expectation.reflection}`;
    const estimate = isPrinted(expectation.estimate)
        ? ` | 시장 예상치 ${expectation.estimate}`
        : '';
    const trackRecord = isPrinted(expectation.trackRecord)
        ? ` | 적중 기록: ${expectation.trackRecord}`
        : '';
    return `- ${expectation.label} (source kind: ${expectation.sourceKind}, as of ${expectation.asOf}): ${expectation.outcomes}${reflection}${estimate}${trackRecord}`;
}

/**
 * The rules for the two optional figures of an expectation line. They travel with
 * the data, printed only when some line carries the figure, so the system prompts
 * and an input without them render as they always did (the active-issues pattern).
 */
function expectationFigureRules(
    expectations: readonly MarketWrapExpectation[]
): string[] {
    const rules: string[] = [];
    if (expectations.some(e => isPrinted(e.estimate))) {
        rules.push(
            "Rule: 시장 예상치 is the calendar consensus of that release (what economists expect). It is not a probability, not a futures reflection and not priced in. Write it as 시장 예상치 with the figure exactly as printed, on the line that prints it, beside that line's odds. Never subtract it from or compare it with an odds figure, never average or merge it with the odds, and never write it for a line that prints none."
        );
    }
    if (expectations.some(e => isPrinted(e.trackRecord))) {
        rules.push(
            'Rule: 적중 기록 is a past count the site kept, not a forecast. Quote it only on the line that prints it, with every number exactly as printed. Never compute a rate, percentage or streak from it, never say the record will repeat or applies this time, and cite no record for a line that prints none.'
        );
    }
    return rules;
}

/** The section is left out, not printed as `(none)`, so an input without expectations renders as it always did. */
export function renderExpectations(
    input: Pick<MarketWrapInput, 'expectations'>
): string[] {
    const expectations = input.expectations ?? [];
    if (expectations.length === 0) return [];
    return [
        '## Market expectations (what each source says; not articles)',
        ...expectationFigureRules(expectations),
        ...expectations.map(renderExpectation),
        '',
    ];
}

/**
 * @internal
 * A titled rows section that is left out when the rows are absent or empty, so an
 * input without the field (every U.S. input) renders as it always did.
 */
export function renderOptionalRows(
    heading: string,
    rows: readonly MarketWrapRow[] | undefined
): string[] {
    if (rows === undefined || rows.length === 0) return [];
    return [heading, ...renderRows(rows), ''];
}

/** @internal The U.S. overnight context of a Korean article, left out when absent or empty. */
export function renderUsOvernight(
    overnight: MarketWrapUsOvernight | undefined
): string[] {
    if (overnight === undefined) return [];
    const summary = isPrinted(overnight.summary) ? [overnight.summary] : [];
    if (summary.length === 0 && overnight.rows.length === 0) return [];
    return [
        '## U.S. session overnight (context only; not a source for a cause)',
        ...summary,
        ...overnight.rows.map(renderRow),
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
        `Rule: the ${paragraph} paragraph may name at most 2 of these issues by title and may state only facts printed in that issue's summary. Add no fact beyond the summary, give no cause or outlook for an issue, and write no other paragraph about them. Skip them entirely when that paragraph is not written. They have no sourceIds. Any claim about an issue that its summary does not print is an unsupported fact. Write an issue only when the day's tables or articles support it, never against a table (an issue saying a release was hotter than expected while its table row shows actual equal to estimate is left out), and never restate its summary verbatim.`,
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
    const venue = input.market === 'kr' ? ' (KRX)' : '';
    const sessionLine = input.earlyClose
        ? `Session: ${input.dateLabel}${venue}, the regular session ended early.`
        : `Session: ${input.dateLabel}${venue}, a regular full session.`;
    return [
        sessionLine,
        '',
        '## Indices',
        ...renderRows(input.indices),
        '',
        ...renderOptionalRows(
            '## KOSPI 200 futures, change against the previous close',
            input.futures
        ),
        '## Sectors',
        ...renderRows(input.sectors),
        '',
        ...renderOptionalRows(
            '## Net buying by investor group (negative: net selling)',
            input.investorFlows
        ),
        ...renderOptionalRows('## Exchange rates', input.fx),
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
        ...renderUsOvernight(input.usOvernight),
        '## Earlier summaries (not sources for a cause)',
        ...renderEarlierSummaries(input),
        '',
        '## Articles (the only sources for a cause)',
        ...renderArticles(input.articles),
    ].join('\n');
}
