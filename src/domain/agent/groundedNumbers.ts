/** ISO date fragment (YYYY-MM-DD), excluded from number extraction. */
const DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/g;
/** Clock time fragment (H:MM or HH:MM:SS), excluded from number extraction. */
const TIME_RE = /\b\d{1,3}:\d{2}(?::\d{2})?\b/g;
/** Markdown-style ordered list marker ("1. " / "12) "), excluded. */
const LIST_MARKER_RE = /^[ \t]*(\d+)[.)][ \t]/gm;
/**
 * Index/benchmark names paired with the numbers that are actually part of
 * their name (not a value claim) — "S&P 500" names an index, "나스닥 100"
 * names an index. Deliberately NOT "any number after the name": a real
 * value claim routinely follows the same name ("나스닥 26,655.16에 마감",
 * "코스피 2,650선") and must still be checked. Kept as one documented map so
 * a new benchmark/constituent-count is a one-line addition.
 */
const INDEX_NAME_NUMBERS: Readonly<Record<string, readonly number[]>> = {
    'S&P': [100, 400, 500, 600],
    Nasdaq: [100],
    나스닥: [100],
    Russell: [1000, 2000, 3000],
    러셀: [1000, 2000, 3000],
    KOSPI: [50, 100, 200],
    코스피: [50, 100, 200],
    KOSDAQ: [150],
    코스닥: [150],
    Dow: [30],
    다우: [30],
    FTSE: [100, 250],
    Nikkei: [225],
    니케이: [225],
    Stoxx: [50, 600],
    DAX: [40],
    CAC: [40],
};
/** Escapes regex metacharacters in a literal string for embedding inside a `RegExp` source (e.g. a "." in a future prefix like "U.S. 30"). */
function escapeRegExp(literal: string): string {
    return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/**
 * One alternative per index name, each requiring the number that directly
 * (optionally with one space) follows the name to be exactly one of that
 * name's own numbers — not followed by another digit, a decimal point, or a
 * comma-then-digit (the next thousands group of a longer number), so
 * "코스피 200" (the name) is distinct from "코스피 200.5" / "코스피 2005" /
 * "다우 30,214.55" (a value that merely starts the same digits). Matching is
 * case-insensitive (`i`) so one English key covers "Nasdaq"/"NASDAQ"/"nasdaq"
 * — safe here since neither Hangul characters nor digits have a case, so `i`
 * only affects the ASCII/Latin prefixes. No capturing group is needed: the
 * trailing digit run of the whole match is always the number span (see its
 * use in {@link ignorableSpans}, which also requires an *exact* span match
 * rather than mere overlap — see that function's doc for why).
 * Known accepted ceiling: a genuine value claim that happens to exactly
 * equal the name's number right after the name (e.g. "코스피 200선 돌파"
 * meaning the index crossed exactly 200) is still skipped — indistinguishable
 * from the name itself with a regex, and the result only feeds a
 * non-blocking log.
 */
const INDEX_NAME_NUMBER_RE = new RegExp(
    Object.entries(INDEX_NAME_NUMBERS)
        .map(
            ([prefix, numbers]) =>
                `${escapeRegExp(prefix)}[ \\t]?(?:${numbers.join('|')})(?!\\d|\\.|,\\d)`
        )
        .join('|'),
    'giu'
);
/**
 * A period-length indicator label, not a claim: "200일선", "50-day",
 * "20일 이동평균". The optional decimal part matches the full digit run
 * `NUMBER_RE` itself would extract (e.g. "12.5-day"), so the ignorable span
 * covers the whole token instead of only its integer part.
 */
const DAY_PERIOD_SUFFIX_RE = /\d+(?:\.\d+)?(?=일선|-day|일 이동평균)/g;
/*
 * "MA200" / "EMA50" need no dedicated pattern: {@link NUMBER_RE}'s own
 * `(?<![\d\p{L}])` lookbehind already refuses to start a number match right
 * after a letter, so the digits in "MA200"/"EMA50" (immediately preceded by
 * "A") are never extracted as a claim in the first place.
 */
/**
 * A signed, comma-grouped, optionally decimal, optionally percent number.
 * The leading sign is only consumed when NOT immediately preceded by a digit
 * or letter, so a range/subtraction separator ("5-10%", "5~10%") is not
 * mistaken for a unary minus on the second number — a genuine negative
 * ("총합은 -3입니다") is still preceded by whitespace/punctuation and matches.
 * The digit body is `\d(?:[\d,]*\d)?` rather than `\d[\d,]*` so it always
 * ends on a digit: a bare trailing comma (as in "S&P 500, 나스닥 100", where
 * "," is prose punctuation, not a thousands separator) is never swallowed
 * into the token.
 */
const NUMBER_RE = /(?<![\d\p{L}])[+-]?\d(?:[\d,]*\d)?(?:\.\d+)?%?/gu;
/** Same leading-sign and no-trailing-comma rule as {@link NUMBER_RE}, plus an optional exponent — used only as a fallback over non-JSON tool-result text (see {@link collectToolNumbers}). */
const TOOL_NUMBER_RE =
    /(?<![\d\p{L}])[+-]?\d(?:[\d,]*\d)?(?:\.\d+)?(?:[eE][+-]?\d+)?/gu;
/** Korean magnitude units immediately adjacent to a number, e.g. "1.2억원". */
const KOREAN_UNIT_MULTIPLIER: Readonly<Record<string, number>> = {
    만: 1e4,
    억: 1e8,
    조: 1e12,
};

const YEAR_MIN = 1900;
const YEAR_MAX = 2100;

type Span = readonly [start: number, end: number];

function overlaps(a: Span, b: Span): boolean {
    return a[0] < b[1] && a[1] > b[0];
}

function sameSpan(a: Span, b: Span): boolean {
    return a[0] === b[0] && a[1] === b[1];
}

/**
 * Ignorable spans come in two flavors with different matching rules:
 * - `overlap`: a date/time/list-marker fragment may only ever be a *part* of
 *   a larger digit run the model wrote by coincidence (there is no such
 *   coincidence in practice for these patterns), so any overlap is enough.
 * - `exact`: an index-name number or a day-period label is a short digit run
 *   that can legitimately sit right next to a much longer, unrelated number
 *   ("다우 30,214.55" — "30" is the name, "214.55" is the next thousands
 *   group of the real value). Matching by overlap would let that short span
 *   swallow the entire longer `NUMBER_RE` token it merely touches; requiring
 *   the ignorable span to *exactly* equal the candidate token's span (see
 *   {@link sameSpan}) makes that impossible — the candidate is skipped only
 *   when the ignorable pattern matched the whole thing, never a prefix of it.
 */
interface IgnorableSpans {
    overlap: Span[];
    exact: Span[];
}

/** Character ranges in `text` that look like dates, times, list markers, index-name numbers or day-period labels — see {@link IgnorableSpans} for how each is matched. */
function ignorableSpans(text: string): IgnorableSpans {
    const overlap: Span[] = [];
    const exact: Span[] = [];
    for (const re of [DATE_RE, TIME_RE]) {
        re.lastIndex = 0;
        for (let m = re.exec(text); m !== null; m = re.exec(text)) {
            overlap.push([m.index, m.index + m[0].length]);
        }
    }
    LIST_MARKER_RE.lastIndex = 0;
    for (
        let m = LIST_MARKER_RE.exec(text);
        m !== null;
        m = LIST_MARKER_RE.exec(text)
    ) {
        const digitsStart = m.index + m[0].indexOf(m[1]);
        overlap.push([digitsStart, digitsStart + m[1].length]);
    }
    INDEX_NAME_NUMBER_RE.lastIndex = 0;
    for (
        let m = INDEX_NAME_NUMBER_RE.exec(text);
        m !== null;
        m = INDEX_NAME_NUMBER_RE.exec(text)
    ) {
        // No capture group (see the regex's own doc) — the number is always
        // the trailing digit run of the whole match.
        const digits = /\d+$/.exec(m[0])![0];
        const digitsStart = m.index + m[0].length - digits.length;
        exact.push([digitsStart, digitsStart + digits.length]);
    }
    DAY_PERIOD_SUFFIX_RE.lastIndex = 0;
    for (
        let m = DAY_PERIOD_SUFFIX_RE.exec(text);
        m !== null;
        m = DAY_PERIOD_SUFFIX_RE.exec(text)
    ) {
        exact.push([m.index, m.index + m[0].length]);
    }
    return { overlap, exact };
}

/** A plain integer (no separators) is not a meaningful claim below 3 digits. */
function isIgnorableInteger(digits: string): boolean {
    if (digits.length < 3) return true;
    if (digits.length === 4) {
        const year = Number(digits);
        return year >= YEAR_MIN && year <= YEAR_MAX;
    }
    return false;
}

function isIgnorableToken(token: string): boolean {
    const unsigned = token.replace(/^[+-]/, '');
    const isPlainInteger = !/[.,%]/.test(unsigned);
    return isPlainInteger && isIgnorableInteger(unsigned);
}

interface ParsedNumber {
    value: number;
    /** Decimal digits shown in the token; used to round tool numbers to the same precision. */
    decimals: number;
    /** Whether the token carries an explicit leading `+` or `-`. */
    signed: boolean;
}

function parseToken(token: string): ParsedNumber {
    const withoutPercent = token.endsWith('%') ? token.slice(0, -1) : token;
    const normalized = withoutPercent.replace(/,/g, '');
    const dotIndex = normalized.indexOf('.');
    return {
        value: Number(normalized),
        signed: /^[+-]/.test(normalized),
        decimals: dotIndex === -1 ? 0 : normalized.length - dotIndex - 1,
    };
}

/**
 * Extracts numbers from free text via regex — the fallback path for non-JSON
 * tool output and for string leaves. A number written with a Korean magnitude
 * unit ("매출 1,132억 달러" inside an analysis summary) is also pushed at its
 * full value, so the answer restating it as "1,132억" grounds through the unit
 * path (which compares full value ÷ multiplier) instead of being flagged.
 */
function collectRegexNumbers(text: string, out: number[]): void {
    TOOL_NUMBER_RE.lastIndex = 0;
    for (
        let m = TOOL_NUMBER_RE.exec(text);
        m !== null;
        m = TOOL_NUMBER_RE.exec(text)
    ) {
        const value = Number(m[0].replace(/,/g, ''));
        out.push(value);
        const multiplier = KOREAN_UNIT_MULTIPLIER[text[m.index + m[0].length]];
        if (multiplier !== undefined) out.push(value * multiplier);
    }
}

/**
 * Walks a parsed JSON value collecting every number leaf verbatim (so
 * exponents/negatives/comma-grouping ambiguity never touch a regex) and
 * every string leaf through the regex fallback, since a string can itself
 * carry a human-formatted number (e.g. a summary sentence).
 */
function collectJsonNumbers(value: unknown, out: number[]): void {
    if (typeof value === 'number') {
        if (Number.isFinite(value)) out.push(value);
        return;
    }
    if (typeof value === 'string') {
        collectRegexNumbers(value, out);
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectJsonNumbers(item, out);
        return;
    }
    if (value !== null && typeof value === 'object') {
        for (const item of Object.values(value)) collectJsonNumbers(item, out);
    }
}

/**
 * Every numeric value appearing anywhere in `results`. Tool results are
 * almost always JSON, so each is parsed and walked (numbers taken as-is,
 * strings scanned by regex); a result that fails to parse falls back to
 * scanning its raw text by regex.
 */
function collectToolNumbers(results: readonly string[]): number[] {
    const numbers: number[] = [];
    for (const result of results) {
        try {
            collectJsonNumbers(JSON.parse(result), numbers);
        } catch {
            collectRegexNumbers(result, numbers);
        }
    }
    return numbers;
}

/**
 * A token is grounded when some tool number equals it exactly, or rounds to
 * it at the token's own decimal precision — {@link roundsTo} covers both cases
 * in one comparison (an exact value is within half a step of itself).
 */
function isGrounded(
    parsed: ParsedNumber,
    toolNumbers: readonly number[]
): boolean {
    return toolNumbers.some(n => roundsTo(n, parsed));
}

/** How many characters after a "%" token are searched for a direction word. */
const DIRECTION_WINDOW = 8;

const RISE_WORDS = ['오른', '올라', '올랐', '상승', '늘어', '뛰'] as const;
const FALL_WORDS = [
    '내린',
    '내려',
    '내렸',
    '하락',
    '떨어',
    '줄어',
    '빠진',
] as const;

type Direction = 'rise' | 'fall';

/**
 * The direction the answer states right after a "%" token, within the same
 * clause (the next {@link DIRECTION_WINDOW} characters, cut at punctuation or a
 * line break). `undefined` when no rise or fall word follows.
 */
function directionAfter(answer: string, end: number): Direction | undefined {
    const clause = answer
        .slice(end, end + DIRECTION_WINDOW)
        .split(/[.,;:!?\n]/)[0];
    if (RISE_WORDS.some(w => clause.includes(w))) return 'rise';
    if (FALL_WORDS.some(w => clause.includes(w))) return 'fall';
    return undefined;
}

/**
 * A "%" token written without a sign states a move's size and puts its
 * direction in words ("2.89% 내린"), while the tool prints the move signed
 * ({"changePct": -2.89}). So an unsigned "%" token also grounds against the
 * magnitude of a negative tool number. An explicit sign stays strict ("-2.89%"
 * must not ground against a tool +2.89: that contradicts the direction), and
 * this is deliberately NOT applied to plain numbers, where "300-500" must not
 * ground its "500" against a tool -500.
 *
 * The magnitude rule never overrides a direction word that contradicts the
 * tool's sign: "2.89% 올랐어요" is not grounded by a tool -2.89 (a rise word
 * after the token, a negative value). {@link restrictByDirection} applies the
 * same check to a positive tool value and a fall word.
 */
function isGroundedMagnitude(
    parsed: ParsedNumber,
    toolNumbers: readonly number[],
    direction: Direction | undefined
): boolean {
    return (
        !parsed.signed &&
        direction !== 'rise' &&
        toolNumbers.some(n => n < 0 && roundsTo(-n, parsed))
    );
}

/**
 * Drops the tool numbers a stated direction contradicts: a fall word ("내린")
 * cannot be backed by a positive tool value. Only for an unsigned "%" token;
 * a signed token already carries its own direction.
 */
function restrictByDirection(
    parsed: ParsedNumber,
    toolNumbers: readonly number[],
    direction: Direction | undefined
): readonly number[] {
    if (parsed.signed || direction !== 'fall') return toolNumbers;
    return toolNumbers.filter(n => n <= 0);
}

/**
 * Float-noise slack on the half-step bound, in units of the value's own
 * representable precision (`Number.EPSILON` × magnitude), so an exact half
 * stored as 26333.03499… cannot land on the wrong side of the comparison.
 *
 * Must scale with **float resolution**, never as a fixed fraction of the value:
 * `1e-9 × |value|` widened a 3.5e12 market cap's `decimals: 0` tolerance to
 * ±3,500 and grounded numbers thousands apart. Float error at 3.5e12 is ~5e-4,
 * so a few ulps is enough and stays far below any displayed step.
 */
const FLOAT_NOISE_ULPS = 8;

/**
 * Whether `n` rounds to the token at the token's own precision — the tool value
 * lies within half a display step of the stated number.
 *
 * Not `toFixed` string equality: `toFixed` rounds the binary value, so an exact
 * half like 26333.035 came out as `26333.03` while the model wrote the
 * half-up `26,333.04`, and a correct index level was logged as ungrounded
 * (observed on a real index level from a market-overview tool result). Both neighbours
 * of an exact half are accepted — either rounding convention states the fact.
 */
function roundsTo(n: number, parsed: ParsedNumber): boolean {
    const halfStep = 0.5 * 10 ** -parsed.decimals;
    const floatNoise =
        FLOAT_NOISE_ULPS *
        Number.EPSILON *
        Math.max(1, Math.abs(n), Math.abs(parsed.value));
    return Math.abs(n - parsed.value) <= halfStep + floatNoise;
}

/** Same comparison as {@link isGrounded}, but the tool number is first converted into the answer's magnitude unit (e.g. 억 = ÷1e8) before rounding. */
function isGroundedWithUnit(
    parsed: ParsedNumber,
    multiplier: number,
    toolNumbers: readonly number[]
): boolean {
    return toolNumbers.some(n => roundsTo(n / multiplier, parsed));
}

/** A tool ratio expressed as a fraction (0.3317) is the same fact as the model stating it as a percent (33.17%) — dividing by this "unit" converts fraction → percent, reusing {@link isGroundedWithUnit}'s n/multiplier math. */
const PERCENT_FRACTION_UNIT = 0.01;

/**
 * Upper bound (absolute value) for a tool number to plausibly be a fraction
 * meant for ×100 percent conversion. A financial ratio like a margin or ROE
 * fits comfortably under this (ROE of 1000% would still be 10.0); an actual
 * count, price or PE ratio does not.
 */
const PERCENT_FRACTION_MAX_ABS = 10;

/**
 * Whether `n` plausibly represents a fraction the model could restate as a
 * percent by multiplying by 100. Excludes integers outright — a whole number
 * like `count: 3` is never a fraction, so it must not back a fabricated
 * "300%" — and excludes anything whose magnitude is implausible for a ratio
 * (e.g. a PE ratio of 37.93 must not back "3793%").
 */
function isPlausiblePercentFraction(n: number): boolean {
    return !Number.isInteger(n) && Math.abs(n) <= PERCENT_FRACTION_MAX_ABS;
}

/**
 * A "%" token grounds against a tool number directly, or against a tool
 * fraction × 100 (e.g. operatingMargin: 0.3317 backs "33.17%") — restricted
 * to tool numbers that plausibly are such a fraction (see
 * {@link isPlausiblePercentFraction}) so an unrelated integer count or a
 * large ratio (PE, price) cannot ground an arbitrary percent claim.
 */
function isGroundedPercent(
    parsed: ParsedNumber,
    toolNumbers: readonly number[],
    percentFractionToolNumbers: readonly number[],
    direction: Direction | undefined
): boolean {
    const direct = restrictByDirection(parsed, toolNumbers, direction);
    const fractions = restrictByDirection(
        parsed,
        percentFractionToolNumbers,
        direction
    );
    return (
        isGrounded(parsed, direct) ||
        isGroundedMagnitude(parsed, toolNumbers, direction) ||
        isGroundedWithUnit(parsed, PERCENT_FRACTION_UNIT, fractions) ||
        isGroundedMagnitude(
            parsed,
            percentFractionToolNumbers.map(n => n / PERCENT_FRACTION_UNIT),
            direction
        )
    );
}

/**
 * Picks the right grounding check for a candidate token: a Korean-unit
 * number converts by that unit's multiplier, a "%" token allows the ×100
 * fraction fallback, anything else is a plain exact/rounded match.
 */
function isTokenGrounded(
    token: string,
    parsed: ParsedNumber,
    unitMultiplier: number | undefined,
    toolNumbers: readonly number[],
    percentFractionToolNumbers: readonly number[],
    direction: Direction | undefined
): boolean {
    if (unitMultiplier !== undefined) {
        return isGroundedWithUnit(parsed, unitMultiplier, toolNumbers);
    }
    if (token.endsWith('%')) {
        return isGroundedPercent(
            parsed,
            toolNumbers,
            percentFractionToolNumbers,
            direction
        );
    }
    return isGrounded(parsed, toolNumbers);
}

/**
 * Finds numeric claims in an agent's answer that do not trace back to any
 * tool result — a lightweight grounding check for a "never quote a number
 * from memory" policy. Pure and side-effect free: it does not log, block or
 * alter anything by itself. `RunAgentTurnResult` already carries both inputs
 * a consumer needs — call this with `assistant.content` as `answer` and
 * `intermediate.filter(m => m.role === 'tool').map(m => m.content)` as
 * `toolResults`, then log (or otherwise act on) the return value; core has
 * no call site of its own.
 *
 * Known ceilings, deliberately not solved here:
 * - Derived numbers the model computes from grounded inputs (e.g. a spread
 *   or percentage change it calculates itself) are reported as ungrounded
 *   even though every input was real.
 * - Grounding is value-only: a number that is genuinely present but attached
 *   to the wrong symbol/field in a multi-tool-call turn still counts as
 *   grounded.
 * - Only single-unit Korean magnitude shorthand is converted (e.g. "1.2억").
 *   A compound form ("3조 5천억") is not decomposed; its leftover digits
 *   ("5") are handled as plain digits, typically too short to be flagged
 *   either way — the claim is effectively skipped rather than mis-graded.
 * - A "%" claim also grounds against a tool fraction × 100, but only when
 *   that fraction is non-integer and its absolute value is ≤ 10 (see
 *   {@link isPlausiblePercentFraction}) — a plain integer count or a large
 *   ratio (PE, price) is never treated as a percent-fraction source, so it
 *   cannot ground an arbitrary/fabricated percent claim. The gate cannot tell
 *   a margin/ROE fraction from any other small decimal ratio, though: a tool
 *   P/B or current ratio of 2.5 still grounds a fabricated "250%". Accepted
 *   because the result only feeds a non-blocking log.
 * - The integer exclusion above is a blunt instrument: a ratio that happens
 *   to be a whole number (ROE exactly `1.0` meaning 100%) is excluded from
 *   the ×100 path along with genuine non-ratio integers, so "ROE 100%" can
 *   be reported ungrounded even though the underlying fact is real. Accepted
 *   for the same reason — a false "ungrounded" here is far cheaper than the
 *   `count: 3` → "300%" false negative the exclusion prevents.
 * - `toolResults` is trusted verbatim. If the caller's tool executor
 *   truncates a result string mid-number before it reaches here (cutting
 *   "26333.0391" down to "26333.0"), `JSON.parse` fails, the regex fallback
 *   extracts the truncated (wrong) number, and a genuinely-grounded value can
 *   be reported as ungrounded. This function cannot detect or repair
 *   truncation — the fix is for the caller to truncate at a JSON-safe
 *   boundary (or not truncate) before appending a tool message to the
 *   transcript passed in as `toolResults`.
 *
 * @param answer - The assistant's final answer text.
 * @param toolResults - Raw tool result strings from the same turn (as
 * appended to the transcript), searched for matching numeric values.
 * @returns Ungrounded numeric token strings, distinct, in order of first
 * appearance in `answer`.
 */
export function findUngroundedNumbers(
    answer: string,
    toolResults: readonly string[]
): string[] {
    const skip = ignorableSpans(answer);
    const toolNumbers = collectToolNumbers(toolResults);
    // Filtered once per call — every "%" token in the answer reuses it.
    const percentFractionToolNumbers = toolNumbers.filter(
        isPlausiblePercentFraction
    );
    const seen = new Set<string>();
    const ungrounded: string[] = [];

    NUMBER_RE.lastIndex = 0;
    for (
        let m = NUMBER_RE.exec(answer);
        m !== null;
        m = NUMBER_RE.exec(answer)
    ) {
        const token = m[0];
        const start = m.index;
        let end = start + token.length;

        let unitMultiplier: number | undefined;
        let displayToken = token;
        if (!token.endsWith('%')) {
            const nextChar = answer[end];
            const multiplier =
                nextChar !== undefined
                    ? KOREAN_UNIT_MULTIPLIER[nextChar]
                    : undefined;
            if (multiplier !== undefined) {
                unitMultiplier = multiplier;
                displayToken = token + nextChar;
                end += 1;
            }
        }

        const span: Span = [start, end];
        if (skip.overlap.some(s => overlaps(s, span))) continue;
        if (skip.exact.some(s => sameSpan(s, span))) continue;
        if (unitMultiplier === undefined && isIgnorableToken(token)) continue;
        if (seen.has(displayToken)) continue;
        seen.add(displayToken);

        const parsed = parseToken(token);
        const grounded = isTokenGrounded(
            token,
            parsed,
            unitMultiplier,
            toolNumbers,
            percentFractionToolNumbers,
            token.endsWith('%') ? directionAfter(answer, end) : undefined
        );
        if (!grounded) ungrounded.push(displayToken);
    }
    return ungrounded;
}
