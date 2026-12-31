import { findLastIndex } from '@/domain/arrayCompat';

/**
 * Marker that opens the agent's follow-up line: `[[followups]] A | B | C`.
 * The system prompt asks for exactly this shape on the last line; the
 * consumer strips the line from the visible answer and renders the items as
 * tappable suggestions.
 */
export const AGENT_FOLLOW_UP_MARKER = '[[followups]]';

/** At most this many follow-ups are kept, whatever the model wrote. */
const MAX_FOLLOW_UPS = 3;

/** A follow-up longer than this is cut — a chip must stay a short, tappable line. */
const MAX_FOLLOW_UP_CHARS = 60;

const FOLLOW_UP_SEPARATOR = '|';

/**
 * The marker as the model actually writes it: any case, `follow-ups`,
 * `follow_ups`, `follow ups`, singular `followup`, spaces inside the brackets.
 */
const MARKER_PATTERN = /\[\[\s*follow[\s_-]?ups?\s*\]\]/i;

/** Characters the variants add; removed before a partial marker is compared. */
const MARKER_VARIANT_CHARS = /[\s_-]/g;

/** The two spellings every variant reduces to once its variant characters are removed. */
const MARKER_SPELLINGS = ['[[followups]]', '[[followup]]'] as const;

const MARKER_FIRST_CHAR = '[';

/**
 * A marker opening at the end of a line is looked for only in this many last
 * characters. The longest common variant (`[[ follow-ups ]]`) is 16; a longer
 * run of brackets and spaces is shown as text.
 */
const MAX_MARKER_OPENING_CHARS = 24;

/** Markdown decoration and whitespace only (empty included): text with no content. */
const DECORATION_ONLY = /^[\s>*_`#-]*$/;

/** Emphasis and spaces around the items (`**[[followups]]** A | B**`). */
const EDGE_DECORATION = /^[\s*_`]+|[\s*_`]+$/g;

/** Separator characters and line breaks inside a follow-up item being formatted. */
const ITEM_BREAKS = /[|\r\n]+/g;

const WHITESPACE_RUN = /\s+/g;

const DOUBLE_OPEN = '[[';
const DOUBLE_CLOSE = ']]';

/** The run of `[` an item starts with (empty when it starts with something else). */
const LEADING_BRACKETS = /^\[*/;

/** Markers repeated or closed at the end of an item: `A [[/followups]]`, `A [[Follow-Ups]]`. */
const TRAILING_MARKERS = /(?:\[\[[\s/]*follow[\s_-]?ups?\s*\]\]\s*)+$/i;

/** The run of `]]` an item ends with, alone or before sentence punctuation (`B]]]]?`). */
const TRAILING_DOUBLE_CLOSES = /(?:\]\])+(?=[\s.,!?…~。、，．！？]*$)/;

/** Every `[[` and `]]` of a text, in order. */
const DOUBLE_BRACKET_TOKENS = /\[\[|\]\]/g;

/** Sentence punctuation and spaces at the end of an item, ignored when items are compared. */
const TRAILING_PUNCTUATION = /[\s.,!?…~。、，．！？]+$/;

/** Result of {@link splitAgentFollowUps}: the visible answer and its follow-up suggestions. */
export interface SplitAgentFollowUps {
    /** The answer without its follow-up marker lines. Identical to the input when there is none. */
    body: string;
    /** Up to three short follow-up questions; empty when no marker has items. */
    followUps: string[];
}

/** What two follow-ups are compared by: case, runs of whitespace and trailing punctuation do not count. */
function followUpKey(item: string): string {
    return item
        .replace(WHITESPACE_RUN, ' ')
        .trim()
        .toLowerCase()
        .replace(TRAILING_PUNCTUATION, '');
}

/**
 * How many `[[` are still open at the end of `text`. Brackets nest, so this is a
 * depth count; a `]]` that nothing opened does not take it below zero.
 */
function openDoubleBrackets(text: string): number {
    return (text.match(DOUBLE_BRACKET_TOKENS) ?? []).reduce(
        (depth, token) =>
            token === DOUBLE_OPEN ? depth + 1 : Math.max(0, depth - 1),
        0
    );
}

/**
 * `item` without an unclosed `[[…` at its end (`B [[followups` → `B`). When the
 * unclosed brackets are the run the item starts with, only that run goes
 * unless a marker is being opened: `[[A | B]]` and `[[[[A | B]]]]` wrap a whole
 * list, and `[[A | B` forgot to close it; the first question must survive.
 */
function dropUnclosedOpening(item: string): string {
    if (openDoubleBrackets(item) === 0) return item;
    const open = item.lastIndexOf(DOUBLE_OPEN);
    const lead = (LEADING_BRACKETS.exec(item)?.[0] ?? '').length;
    if (open >= lead) return item.slice(0, open);
    const rest = item.slice(lead);
    return isMarkerOpening(`${DOUBLE_OPEN}${rest}`.replace('/', ''))
        ? ''
        : rest;
}

/**
 * `item` without the `]]` at its end that no `[[` opens (`B]]?` → `B?`,
 * `[[A]]]]` → `[[A]]`). The whole trailing run is settled in one pass, so a
 * very long run of brackets costs one scan, not one pass per bracket.
 */
function dropUnmatchedClosing(item: string): string {
    const match = TRAILING_DOUBLE_CLOSES.exec(item);
    if (match === null) return item;
    const before = item.slice(0, match.index);
    const closes = match[0].length / DOUBLE_CLOSE.length;
    const matched = Math.min(closes, openDoubleBrackets(before));
    if (matched === closes) return item;
    return (
        before +
        DOUBLE_CLOSE.repeat(matched) +
        item.slice(match.index + match[0].length)
    );
}

/**
 * The text inside `[[ ]]` when the brackets wrap the whole item (`[[A?]]` →
 * `A?`). One layer per call: a doubly wrapped item (`[[[[A?]]]]`) loses the
 * outer pair here and the inner one on the next pass. Brackets that belong to
 * the content stay (`[[8-K]]와 [[10-Q]]`).
 */
function unwrapDoubleBrackets(item: string): string {
    if (!item.startsWith(DOUBLE_OPEN) || !item.endsWith(DOUBLE_CLOSE))
        return item;
    const inner = item.slice(DOUBLE_OPEN.length, -DOUBLE_CLOSE.length);
    const plain = !inner.includes(DOUBLE_OPEN) && !inner.includes(DOUBLE_CLOSE);
    const wrappedAgain =
        inner.startsWith(DOUBLE_OPEN) && inner.endsWith(DOUBLE_CLOSE);
    return plain || wrappedAgain ? inner : item;
}

/** One pass of item cleaning: edge decoration, then marker leftovers, then a full wrap. */
function cleanItemOnce(item: string): string {
    return unwrapDoubleBrackets(
        dropUnmatchedClosing(
            dropUnclosedOpening(
                item.replace(EDGE_DECORATION, '').replace(TRAILING_MARKERS, '')
            )
        )
    );
}

/**
 * An item without edge decoration and marker leftovers. Balanced brackets
 * inside it are content and stay (`공시 [[8-K]]`). Passes repeat until nothing
 * changes, because removing one leftover can expose another; each pass only
 * shortens the item. A loop, not recursion: the model's text has no length limit.
 */
function cleanFollowUpItem(item: string): string {
    let current = item;
    let next = cleanItemOnce(current);
    // The loop ends by length, not by equality: a pass that fails to shorten the
    // item stops it, so a later helper that rewrites without shortening cannot
    // make it run forever.
    while (next.length < current.length) {
        current = next;
        next = cleanItemOnce(current);
    }
    return current;
}

function parseFollowUpItems(rest: string): string[] {
    const items = rest
        .split(FOLLOW_UP_SEPARATOR)
        .map(cleanFollowUpItem)
        .filter(item => item.length > 0)
        .map(item => Array.from(item).slice(0, MAX_FOLLOW_UP_CHARS).join(''));
    const keys = items.map(followUpKey);
    return items
        .filter((_, index) => keys.indexOf(keys[index]) === index)
        .slice(0, MAX_FOLLOW_UPS);
}

/** Whether `text` (from a `[` on) can still grow into a marker. */
function isMarkerOpening(text: string): boolean {
    const compact = text.toLowerCase().replace(MARKER_VARIANT_CHARS, '');
    return MARKER_SPELLINGS.some(spelling => spelling.startsWith(compact));
}

/**
 * Index of the earliest `[` near the end of `line` from which the rest of the
 * line can still grow into a marker, or `null`.
 */
function markerOpeningStart(line: string): number | null {
    const from = Math.max(0, line.length - MAX_MARKER_OPENING_CHARS);
    const start = Array.from(
        { length: line.length - from },
        (_, offset) => from + offset
    ).find(
        at =>
            line.charAt(at) === MARKER_FIRST_CHAR &&
            isMarkerOpening(line.slice(at))
    );
    return start ?? null;
}

/**
 * A finished line with its follow-up marker removed: the text before the
 * marker, or `null` when only decoration (`- `, `**`, spaces) comes before it.
 * A line without a marker is returned unchanged.
 *
 * Streaming consumers apply this to each finished line and
 * {@link visibleAgentAnswerLineLength} to the line still being written; the
 * text they show is then always a prefix of the answer with its markers
 * removed.
 *
 * @param line - One finished line of the answer, without its line break.
 * @returns The line to keep, or `null` to drop the whole line.
 */
export function stripAgentFollowUpMarker(line: string): string | null {
    const match = MARKER_PATTERN.exec(line);
    if (match === null) return line;
    const before = line.slice(0, match.index);
    return DECORATION_ONLY.test(before) ? null : before;
}

/**
 * How much of a line that is still being written can be shown now. The line
 * is cut before a marker (`앞 [[followups]] A` → 2) or before a `[` that can
 * still grow into one (`앞 [[foll` → 2). The whole line is held (`null`) while
 * only decoration comes before such a cut, and while the line is decoration
 * only — a marker that follows drops the whole line.
 *
 * Each call scans the given line, so calling it on every chunk of a long line
 * costs work proportional to the line's length per chunk.
 *
 * @param line - The unfinished last line of a streamed answer.
 * @returns The number of characters to show, or `null` to hold the whole line.
 */
export function visibleAgentAnswerLineLength(line: string): number | null {
    const match = MARKER_PATTERN.exec(line);
    const cut = match !== null ? match.index : markerOpeningStart(line);
    if (cut !== null) {
        return DECORATION_ONLY.test(line.slice(0, cut)) ? null : cut;
    }
    return line.length > 0 && DECORATION_ONLY.test(line) ? null : line.length;
}

/**
 * `lines` with the last non-empty line cut before a marker opening that is
 * still being written (`[`, `[[foll`, `- [[follow-u`), or `null` when that line
 * ends in none. The empty lines after it go with it.
 */
function cutTrailingMarkerOpening(lines: readonly string[]): string[] | null {
    const lastIndex = findLastIndex(lines, line => line.trim() !== '');
    if (lastIndex === -1) return null;
    const lastLine = lines[lastIndex].trimEnd();
    const start = markerOpeningStart(lastLine);
    if (start === null) return null;
    const before = lastLine.slice(0, start).trimEnd();
    const head = lines.slice(0, lastIndex);
    return DECORATION_ONLY.test(before) ? head : [...head, before];
}

/**
 * Split an assistant answer into its visible body and its follow-up
 * suggestions. Pure and total — never throws.
 *
 * Every line that holds a marker is removed from the body, wherever it is:
 * the model sometimes writes a line after the marker line, continues its last
 * sentence on the marker's line, or puts list or emphasis decoration in front
 * of it. The text before a marker stays; a line with only decoration before
 * the marker is dropped. The marker matches in any case and with `follow-ups`,
 * `follow_ups`, `follow ups`, `followup` and spaces inside the brackets.
 *
 * The follow-ups come from the last marker that has items: the rest of its
 * line is split on `|`, trimmed of spaces, emphasis and marker leftovers at the
 * end of an item (`A [[/followups]]`, `A]]`, `A [[foll`), a `[[ ]]` around a
 * whole item is removed while balanced brackets inside one stay, emptied
 * entries dropped, each item cut at 60 characters, repeats dropped (the first spelling stays; compared like
 * {@link dropRepeatedFollowUps}), capped at 3 items. A last non-empty line that ends
 * in what can still grow into a marker (streaming) is cut there, so it never
 * shows as raw text. An answer with neither is returned unchanged.
 *
 * **Streaming:** the body is safe to render on every chunk, but a complete
 * marker line may still be growing (`[[followups]] A | B` can become
 * `[[followups]] A | B | C`, and the last item may be cut mid-word). Render the
 * follow-up chips only after the stream has completed.
 *
 * @param text - The assistant answer (complete or still streaming).
 * @returns The visible `body` and up to three `followUps`; `followUps` is empty when no marker has items.
 */
export function splitAgentFollowUps(text: string): SplitAgentFollowUps {
    const lines = text.split('\n');
    const markers = lines.map(line => MARKER_PATTERN.exec(line));
    const followUps = markers.reduce<string[]>((last, match, index) => {
        if (match === null) return last;
        const items = parseFollowUpItems(
            lines[index].slice(match.index + match[0].length)
        );
        return items.length > 0 ? items : last;
    }, []);
    const hasMarker = markers.some(match => match !== null);
    const kept = lines.flatMap((line, index) => {
        if (markers[index] === null) return [line];
        const stripped = stripAgentFollowUpMarker(line);
        return stripped === null ? [] : [stripped.trimEnd()];
    });
    const cut = cutTrailingMarkerOpening(kept);
    if (cut === null && !hasMarker) return { body: text, followUps };
    return { body: (cut ?? kept).join('\n').trimEnd(), followUps };
}

/**
 * The follow-up line for `followUps`, in the shape {@link splitAgentFollowUps}
 * reads back: `[[followups]] A | B`. Items get the same limits as parsing —
 * the first 3 are taken before anything else (a long array is not walked),
 * then `|` and line breaks become spaces, runs of whitespace collapse, and
 * each item is cut at 60 characters. Items left empty are dropped; with none
 * left the result is `''`.
 *
 * Consumers use it to put the line back on an answer whose follow-ups were
 * split off, so a model reading the history still sees the marker line.
 *
 * @param followUps - Follow-up questions, possibly sent by a client.
 * @returns The marker line without line breaks around it, or `''`.
 */
export function formatAgentFollowUpLine(followUps: readonly string[]): string {
    const items = followUps
        .slice(0, MAX_FOLLOW_UPS)
        .map(item =>
            Array.from(
                item
                    .replace(ITEM_BREAKS, ' ')
                    .replace(WHITESPACE_RUN, ' ')
                    .trim()
            )
                .slice(0, MAX_FOLLOW_UP_CHARS)
                .join('')
                .trim()
        )
        .filter(item => item.length > 0);
    if (items.length === 0) return '';
    return `${AGENT_FOLLOW_UP_MARKER} ${items.join(` ${FOLLOW_UP_SEPARATOR} `)}`;
}

/**
 * `current` without the follow-ups that already appeared in `earlier`, in the
 * same order. Two items are the same when they differ only in letter case, runs
 * of whitespace or trailing sentence punctuation (`옵션은?` and `옵션은`); an item
 * that asks the same thing in other words is kept. Pure; neither array changes.
 * Repeats inside `current` are not looked at: {@link splitAgentFollowUps}
 * already removes them.
 *
 * The prompt asks the model not to offer an item twice in a conversation, but
 * it does; consumers apply this before they render the suggestions.
 *
 * @param current - Follow-ups of the answer being shown.
 * @param earlier - Follow-ups of the conversation's earlier answers, in any
 *   order (questions the user already sent may be included).
 * @returns The items of `current` that are new; empty when none is.
 */
export function dropRepeatedFollowUps(
    current: readonly string[],
    earlier: readonly string[]
): string[] {
    const seen = new Set(earlier.map(followUpKey));
    return current.filter(item => !seen.has(followUpKey(item)));
}
