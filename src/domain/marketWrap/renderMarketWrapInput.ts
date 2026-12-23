import type {
    MarketWrapActiveIssue,
    MarketWrapArticle,
    MarketWrapEarningsResult,
    MarketWrapExpectation,
    MarketWrapInput,
    MarketWrapRemark,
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

/**
 * @internal
 * Printed for a Korean input in place of the earnings and ex-dividend lists when
 * both are empty. The consumer has no Korean earnings or ex-dividend calendar, so
 * an empty list means not covered, not none; printed as `(none)` or listed under
 * "Unavailable data", it led the writer to say nothing was scheduled and the
 * reviewer to block that sentence on almost every Korean article. The writer and
 * the reviewer both read this line in the data.
 */
export const KR_NO_CALENDAR_LINE =
    'Earnings and ex-dividend dates: not covered for the Korean market (there is no calendar for them). Write nothing about them: a sentence that says they are or are not scheduled is unsupported, and a schedule paragraph without them is complete.';

/**
 * @internal
 * The earnings and ex-dividend part of a schedule section. A Korean input with
 * both lists empty prints {@link KR_NO_CALENDAR_LINE} instead of the two labelled
 * lists; any other input prints them as before.
 *
 * @param market - The input's market; absent means `'us'`.
 * @param earningsLabel - The label line of the earnings list.
 * @param earnings - The earnings items.
 * @param exDividends - The ex-dividend items.
 * @returns The lines to print.
 */
export function renderEarningsAndExDividends(
    market: MarketWrapInput['market'],
    earningsLabel: string,
    earnings: readonly MarketWrapScheduleItem[],
    exDividends: readonly MarketWrapScheduleItem[]
): string[] {
    if (market === 'kr' && earnings.length === 0 && exDividends.length === 0) {
        return [KR_NO_CALENDAR_LINE];
    }
    return [
        earningsLabel,
        ...renderSchedule(earnings),
        'Ex-dividend:',
        ...renderSchedule(exDividends),
    ];
}

/**
 * The rule of the released section travels with the data, printed only when a
 * release is there, so an input without releases renders as it always did.
 */
const RELEASED_EVENTS_RULE =
    "Rule: these releases came out during the session, and the reader was told they were scheduled, so the article gives their results. In the macro paragraph (or drivers when the summary ties the day's move to a release), write each notable one, at most 3, with its result and its forecast copied exactly as printed, and say in words whether the result came in above, below or in line with the forecast when the line prints both. Never compute a difference. Use a printed interpretation only on its own line.";

function renderReleasedEvents(input: MarketWrapInput): string[] {
    if (input.releasedEvents.length === 0) return [NONE_LINE];
    return [
        RELEASED_EVENTS_RULE,
        ...input.releasedEvents.map(event => {
            const parts = [`result ${event.actual}`];
            if (event.estimate !== null)
                parts.push(`forecast ${event.estimate}`);
            if (event.previous !== null)
                parts.push(`previous ${event.previous}`);
            const note =
                event.interpretation === null
                    ? ''
                    : ` | ${event.interpretation}`;
            return `- ${event.name}: ${parts.join(', ')}${note}`;
        }),
    ];
}

/**
 * The sector flow lines and their rule, printed under the sector table only
 * when the consumer computed them, so an input without them renders as before.
 */
const SECTOR_FLOW_RULE =
    'Rule: these lines count the sector table and average each group of the market page. Use them to say in words how the session moved across the market, in one sentence of the summary or the sectors_stocks paragraph: whether most sectors rose or fell, and which group led or lagged (for example money moving into growth or into defensive sectors). Copy a group average only when it is the point, and it counts toward the figure limit. Never give a reason for the rotation that no article states.';

function renderSectorFlow(input: MarketWrapInput): string[] {
    const flow = input.sectorFlow;
    if (flow === undefined) return [];
    const total = flow.advancing + flow.declining + flow.unchanged;
    return [
        '## Sector flow (computed from the sector table)',
        SECTOR_FLOW_RULE,
        `- Rising ${flow.advancing}, falling ${flow.declining}, unchanged ${flow.unchanged} of ${total} sector rows`,
        ...flow.groups.map(
            group =>
                `- ${group.label} (${group.members.join(', ')}): average ${group.averageChangePct}`
        ),
        '',
    ];
}

/**
 * The large-cap stock block and its rule, printed under the sector flow only
 * when the consumer passes stock rows, so an input without them renders as before.
 */
const STOCK_MOVES_RULE =
    "Rule: these are the closing prices and day changes of the market's largest companies, as the market page lists them, not articles: no outlet, no id. In the sectors_stocks paragraph, name the ones that moved most or matter to the day, at most 3, with the price or change copied exactly as printed, and skip the rest: do not list them all. A move is a fact, not a cause: give a reason for a stock's move only when an article states it, and cite that article's id. Never compute a difference, an average or a ranking figure, and never state a figure no line prints. Reviewer: report a figure of the draft that no line prints as number, and a reason for a stock's move that no article states as unsourced_cause.";

function renderStockMoves(input: MarketWrapInput): string[] {
    const rows = input.stockMoves ?? [];
    if (rows.length === 0) return [];
    return [
        '## Large-cap stocks (closing price and day change; not articles)',
        STOCK_MOVES_RULE,
        ...renderRows(rows),
        '',
    ];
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

type ScheduleResultsInput = {
    readonly market?: MarketWrapInput['market'];
    readonly todayEarnings?: readonly MarketWrapEarningsResult[];
    readonly remarks?: readonly MarketWrapRemark[];
};

/** Where the schedule results go: the close article's paragraphs or the pre-open note's. */
type ScheduleResultsMode = 'close' | 'preopen';

function earningsResultRule(mode: ScheduleResultsMode): string {
    const where =
        mode === 'close'
            ? 'inside the sectors_stocks paragraph (or drivers when it fits better)'
            : 'inside the premarket paragraph (or overnight_futures when that paragraph is not written), as results of last night (간밤에 발표된 실적)';
    return `Rule: these are results reported ${mode === 'close' ? "during the session or after the previous close (each line says when; the reaction printed is this session's)" : 'after the previous close, overnight'}, not articles: no outlet, no id, and no reported-speech words (전했어요, 밝혔어요, 에 따르면). Write the ones that moved a stock or matter to investors, at most 3, ${where}, and skip the rest: do not list them all. For each, say how the result stood against its estimate (예상보다 높았어요, 낮았어요, 비슷했어요) and the share-price reaction, using only what that line prints, with every number copied exactly as printed. Never compute a difference, a surprise percentage or a growth rate, never state a figure the line does not print, and never give a reason for the reaction. Reviewer: report a figure of the draft that no line prints as number, and a reason or outlook for a result as unsupported_fact.`;
}

/**
 * The Korean variant: provisional results (잠정 실적) companies filed on DART. There
 * is no estimate to compare with, and DART gives only the filing date, not the
 * time, so a printed share-price move is the day's move and never a reaction.
 */
function krEarningsResultRule(mode: ScheduleResultsMode): string {
    const where =
        mode === 'close'
            ? 'inside the sectors_stocks paragraph (or drivers when it fits better)'
            : 'inside the premarket paragraph (write it for these results even when the pre-market table is empty), as results filed after the previous session (전 거래일 이후 공시된 잠정 실적)';
    const move =
        mode === 'close'
            ? " A line may print the stock's move in this session (정규장): state it as that day's move, never as a reaction to the results (실적 발표 후, 실적에 힘입어, 실적 영향으로), because the filing may have come after the close."
            : '';
    return `Rule: these are provisional results (잠정 실적) that companies filed on DART ${mode === 'close' ? 'on the session date' : 'since the previous session'}, not articles: no outlet, no id, and no reported-speech words (전했어요, 밝혔어요, 에 따르면). The filing time is not known. Write the ones of the largest companies or with the most notable change, at most 3, ${where}, and skip the rest: do not list them all. For each, say that the company filed provisional results (잠정 실적을 공시했어요) and give the figures and the changes from a year earlier (전년 동기 대비) exactly as that line prints them, with the basis it prints (연결 or 별도). There is no estimate: never say a result beat, missed or matched expectations (예상보다, 시장 기대, 컨센서스), and never call it 어닝 서프라이즈 or 어닝 쇼크.${move} Never compute a difference, a margin or a growth rate, never state a figure the line does not print, and never give a reason for a result. Reviewer: report a figure of the draft that no line prints as number, and a comparison with an estimate, a reason, an outlook or a price reaction for a result as unsupported_fact.`;
}

function remarksRule(mode: ScheduleResultsMode): string {
    const where =
        mode === 'close'
            ? "in the macro paragraph (or drivers when the summary links it to the day's move)"
            : "in the overnight_futures paragraph (or today_schedule when it fits today's schedule), as what was said overnight (간밤에 나온 발언)";
    return `Rule: each item below is a stored article summary of what the person said, and its id is a source id. Write a remark only when it matters to investors (monetary policy, rates, trade, the economy), ${where}, and skip the rest: do not report every remark. Always attribute it with the outlet printed on the item, as "<outlet>에 따르면 <person>은 ~라고 말했어요" in your own words without quotation marks, and put that item\'s id in the paragraph\'s "sourceIds". State only what the summary says: add no word the person did not say, no cause, no effect on prices and no outlook. Name each speaker with the role printed next to the name on first mention (e.g. 신현송 한국은행 총재, or the short form 한은 총재), and never replace a given role with a title you made up such as 인사 (a printed role that is itself 연준 인사 is written as given). A remark sentence states only what the person said: a number or market move in the summary that is not the person's own statement (an index level, a price change) is never attributed to the person. When the printed outlet is an aggregator or portal, write 보도에 따르면 without a name. Write nothing about a person who has no item here. Reviewer: report a remark written without attribution or without its item id in sourceIds as unsourced_cause, and a remark that goes beyond its summary as unsupported_fact.`;
}

function earningsHeading(mode: ScheduleResultsMode, kr: boolean): string {
    if (kr) {
        return mode === 'close'
            ? '## Provisional results filed on DART on the session date (not articles)'
            : '## Provisional results filed on DART since the previous session (not articles)';
    }
    return mode === 'close'
        ? '## Earnings reported during the session or after the previous close (not articles)'
        : '## Earnings reported overnight, after the previous close (not articles)';
}

/**
 * @internal
 * The results of the session's schedule that the consumer collected: company
 * earnings and what officials said. Each block, with its rule, is left out when it
 * has nothing to print, so an input without the fields renders as it always did.
 */
export function renderScheduleResults(
    input: ScheduleResultsInput,
    mode: ScheduleResultsMode
): string[] {
    const kr = input.market === 'kr';
    const earnings: readonly MarketWrapEarningsResult[] =
        input.todayEarnings ?? [];
    const remarks: readonly MarketWrapRemark[] = (input.remarks ?? []).filter(
        remark => remark.items.length > 0
    );
    return [
        ...(earnings.length === 0
            ? []
            : [
                  earningsHeading(mode, kr),
                  kr ? krEarningsResultRule(mode) : earningsResultRule(mode),
                  ...earnings.map(item => `- ${item.label}: ${item.detail}`),
                  '',
              ]),
        ...(remarks.length === 0
            ? []
            : [
                  `## What officials said ${mode === 'close' ? 'during the session' : 'overnight'} (each item is an article summary; its id is citable)`,
                  remarksRule(mode),
                  ...remarks.flatMap(remark => [
                      `- ${remark.speaker}(${remark.role})${
                          remark.event === null ? '' : `, at: ${remark.event}`
                      }`,
                      ...remark.items.flatMap(item => [
                          `  [id: ${item.sourceId}] outlet: ${item.outlet}`,
                          `  summary: ${item.summary}`,
                      ]),
                  ]),
                  '',
              ]),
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

/** @internal Printed after an article's header when it was published before the close. */
export const BEFORE_CLOSE_NOTE =
    ', before the close (its levels, moves and investor amounts are intraday, not the close)';

function articleHeader(article: MarketWrapArticle): string {
    return article.publishedLabel === undefined
        ? `[id: ${article.id}] outlet: ${article.publisher}`
        : `[id: ${article.id}] outlet: ${article.publisher}, published: ${article.publishedLabel}`;
}

/** @internal */
export function renderArticles(
    articles: readonly MarketWrapArticle[]
): string[] {
    if (articles.length === 0) return [NONE_LINE];
    return articles.flatMap(article => [
        `${articleHeader(article)}${article.beforeClose === true ? BEFORE_CLOSE_NOTE : ''}`,
        `title: ${article.title}`,
        `summary: ${article.summary}`,
    ]);
}

/**
 * @internal
 * The period the articles cover, with the weekend rule when the window spans a
 * break. Left out when the consumer passes no window, so an input without one
 * renders exactly as before.
 */
export function renderNewsWindow(
    input: Pick<MarketWrapInput, 'newsWindow'>
): string[] {
    const window = input.newsWindow;
    if (window === undefined) return [];
    return [
        '## News window',
        `The articles cover the news since ${window.sinceLabel}.`,
        ...(window.spansBreak
            ? [
                  'This window spans a weekend or a market holiday: the news paragraph gathers what happened while the market was closed, by day, in date order.',
              ]
            : []),
        '',
    ];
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
        ...renderSectorFlow(input),
        ...renderStockMoves(input),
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
        ...renderScheduleResults(input, 'close'),
        `## Next trading day: ${input.nextSession.dateLabel}`,
        'Economic releases:',
        ...renderSchedule(input.nextSession.economic),
        ...renderEarningsAndExDividends(
            input.market,
            'Earnings:',
            input.nextSession.earnings,
            input.nextSession.exDividends
        ),
        '',
        ...renderExpectations(input),
        ...renderMissing(input),
        ...renderActiveIssues(input, 'drivers'),
        ...renderUsOvernight(input.usOvernight),
        '## Earlier summaries (written before or during the session; not sources for a cause or a figure)',
        ...renderEarlierSummaries(input),
        '',
        ...renderNewsWindow(input),
        '## Articles (the only sources for a cause)',
        ...renderArticles(input.articles),
    ].join('\n');
}
