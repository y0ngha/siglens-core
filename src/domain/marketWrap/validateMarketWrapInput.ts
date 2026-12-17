import type {
    MarketWrapInput,
    MarketWrapInputProblem,
    MarketWrapMarket,
    MarketWrapRow,
    MarketWrapSessionInput,
    MarketWrapUsOvernight,
} from '@/domain/marketWrap/types';

/** A mistake of the caller's code: a field the market must not carry, a blank string where `null` is meant. */
function invalid(field: string, reason: string): MarketWrapInputProblem {
    return { field, reason, kind: 'invalid_input' };
}

/** A gap in the day's data (an empty table, a blank cell): operational, the article cannot be written from it. */
function missing(field: string, reason: string): MarketWrapInputProblem {
    return { field, reason, kind: 'missing_data' };
}

function blank(text: string | null | undefined): boolean {
    return text === undefined || text === null || text.trim() === '';
}

function rowProblems(
    field: string,
    rows: readonly MarketWrapRow[] | undefined
): MarketWrapInputProblem[] {
    return (rows ?? []).flatMap((row, index) => [
        ...(blank(row.label)
            ? [missing(`${field}[${index}].label`, 'The label is empty.')]
            : []),
        ...(blank(row.value)
            ? [missing(`${field}[${index}].value`, 'The value is empty.')]
            : []),
    ]);
}

function hasOvernightMaterial(
    overnight: MarketWrapUsOvernight | undefined
): boolean {
    return (
        overnight !== undefined &&
        (!blank(overnight.summary) || overnight.rows.length > 0)
    );
}

/** The fields only a Korean input may carry, as present on this input. */
function krOnlyFields(input: MarketWrapSessionInput): string[] {
    const present: string[] = [];
    if (input.fx !== undefined) present.push('fx');
    if (input.investorFlows !== undefined) present.push('investorFlows');
    if (input.usOvernight !== undefined) present.push('usOvernight');
    // A close input's `futures` is Korean-only; the pre-open `futures` is every market's.
    if (input.session !== 'preopen' && input.futures !== undefined) {
        present.push('futures');
    }
    return present;
}

function expectationProblems(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    return (input.expectations ?? []).flatMap((expectation, index) =>
        (['estimate', 'trackRecord'] as const).flatMap(key => {
            const value = expectation[key];
            return value !== undefined && value !== null && blank(value)
                ? [
                      invalid(
                          `expectations[${index}].${key}`,
                          'Pass null or leave it out instead of an empty string.'
                      ),
                  ]
                : [];
        })
    );
}

/** A label printed on one line of the input: absent, or non-empty and on a single line. */
function labelProblem(
    field: string,
    label: string | undefined
): MarketWrapInputProblem[] {
    if (label === undefined) return [];
    if (blank(label)) {
        return [invalid(field, 'Leave it out instead of an empty string.')];
    }
    return /[\r\n]/.test(label)
        ? [invalid(field, 'The label must be on one line.')]
        : [];
}

/** The news window's `sinceLabel` and each article's `publishedLabel`, as printed in the input. */
function newsLabelProblems(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    return [
        ...labelProblem('newsWindow.sinceLabel', input.newsWindow?.sinceLabel),
        ...(input.articles ?? []).flatMap((article, index) =>
            labelProblem(
                `articles[${index}].publishedLabel`,
                article.publishedLabel
            )
        ),
    ];
}

function isCount(value: number): boolean {
    return Number.isInteger(value) && value >= 0;
}

/** A sector flow whose counts are not whole numbers or whose group has a blank name or average would print a broken line. */
function sectorFlowProblems(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    if (input.session === 'preopen' || input.sectorFlow === undefined)
        return [];
    const flow = input.sectorFlow;
    const counts =
        isCount(flow.advancing) &&
        isCount(flow.declining) &&
        isCount(flow.unchanged)
            ? []
            : [
                  invalid(
                      'sectorFlow',
                      'The counts must be whole numbers of zero or more.'
                  ),
              ];
    const groups = flow.groups.flatMap((group, index) =>
        blank(group.label) ||
        blank(group.averageChangePct) ||
        group.members.length === 0
            ? [
                  invalid(
                      `sectorFlow.groups[${index}]`,
                      'The label and average must not be empty, and the group needs members.'
                  ),
              ]
            : []
    );
    return [...counts, ...groups];
}

/** A large-cap stock row with a blank name or price would print a broken line; the caller leaves such a row out. */
function stockMoveProblems(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    if (input.session === 'preopen') return [];
    return (input.stockMoves ?? []).flatMap((row, index) =>
        blank(row.label) || blank(row.value)
            ? [
                  invalid(
                      `stockMoves[${index}]`,
                      'The label and the value must not be empty; leave the row out.'
                  ),
              ]
            : []
    );
}

function scheduleResultProblems(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    const earnings = (input.todayEarnings ?? []).flatMap((item, index) =>
        blank(item.label) || blank(item.detail)
            ? [
                  invalid(
                      `todayEarnings[${index}]`,
                      'The label and the detail must not be empty; leave the entry out.'
                  ),
              ]
            : []
    );
    const remarks = (input.remarks ?? []).flatMap((remark, index) => [
        ...(blank(remark.speaker) || blank(remark.role)
            ? [
                  invalid(
                      `remarks[${index}]`,
                      'The speaker and the role must not be empty.'
                  ),
              ]
            : []),
        ...remark.items.flatMap((item, itemIndex) =>
            blank(item.summary) || blank(item.outlet) || blank(item.sourceId)
                ? [
                      invalid(
                          `remarks[${index}].items[${itemIndex}]`,
                          'The summary, outlet and sourceId must not be empty.'
                      ),
                  ]
                : []
        ),
    ]);
    return [...earnings, ...remarks];
}

function closeKrProblems(input: MarketWrapInput): MarketWrapInputProblem[] {
    return [
        ...(input.indices.length === 0
            ? [
                  missing(
                      'indices',
                      'A Korean wrap-up needs at least one index row (코스피).'
                  ),
              ]
            : []),
        ...rowProblems('indices', input.indices),
        ...rowProblems('sectors', input.sectors),
        ...rowProblems('futures', input.futures),
        ...rowProblems('investorFlows', input.investorFlows),
        ...rowProblems('fx', input.fx),
        ...rowProblems('assets', input.assets),
        ...rowProblems('treasury', input.treasury),
        ...rowProblems('usOvernight.rows', input.usOvernight?.rows),
    ];
}

function preopenKrProblems(
    input: Extract<MarketWrapSessionInput, { session: 'preopen' }>
): MarketWrapInputProblem[] {
    const hasMaterial =
        input.futures.length > 0 || hasOvernightMaterial(input.usOvernight);
    return [
        ...(hasMaterial
            ? []
            : [
                  missing(
                      'futures',
                      'A Korean pre-open note needs KOSPI 200 futures rows or a U.S. overnight context.'
                  ),
              ]),
        ...rowProblems('futures', input.futures),
        ...rowProblems('premarketMovers', input.premarketMovers),
        ...rowProblems('investorFlows', input.investorFlows),
        ...rowProblems('fx', input.fx),
        ...rowProblems('usOvernight.rows', input.usOvernight?.rows),
    ];
}

/**
 * Checks an article input before any model call. Pure; `runMarketWrap` runs it, throws
 * with every `kind: 'invalid_input'` problem joined (a programmer error), and returns a
 * `data_only` result without calling the model when only `kind: 'missing_data'` problems
 * remain (an operational gap). A consumer may run it earlier to tell the two apart.
 *
 * Every market: an expectation's `estimate` or `trackRecord` is `null`, absent or
 * a non-empty string; `newsWindow.sinceLabel` and an article's `publishedLabel` are
 * absent or a non-empty single line. A `'us'` input (market absent or `'us'`) must not carry the
 * Korean-only fields (`fx`, `investorFlows`, `usOvernight`, and `futures` on a
 * close input): they would render sections the U.S. prompts do not know. A
 * `'kr'` input needs its core material (a close: at least one index row; a
 * pre-open: futures rows or a U.S. overnight context) and no row with an empty
 * label or value.
 *
 * @param input - The close or pre-open input.
 * @returns The problems found, each with its `kind` (`invalid_input` throws, `missing_data`
 *   degrades to `data_only`); empty when the input is usable.
 */
export function validateMarketWrapInput(
    input: MarketWrapSessionInput
): MarketWrapInputProblem[] {
    const market: MarketWrapMarket = input.market ?? 'us';
    const shared = [
        ...expectationProblems(input),
        ...newsLabelProblems(input),
        ...scheduleResultProblems(input),
        ...sectorFlowProblems(input),
        ...stockMoveProblems(input),
    ];
    if (market === 'us') {
        return [
            ...krOnlyFields(input).map(field =>
                invalid(
                    field,
                    'This field is for a Korean (market "kr") input only.'
                )
            ),
            ...shared,
        ];
    }
    return [
        ...(input.session === 'preopen'
            ? preopenKrProblems(input)
            : closeKrProblems(input)),
        ...shared,
    ];
}
