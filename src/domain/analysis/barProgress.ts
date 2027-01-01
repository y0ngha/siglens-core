/**
 * @internal The tag on the last row of `## Recent Bar Data` while that bar is still forming
 * (a weekly chart prints its own week-in-progress tag instead when the daily bars that count its
 * sessions are supplied).
 */
export const BAR_IN_PROGRESS_TAG =
    '(bar in progress: its close is the latest price, its volume is partial)';

/** @internal The note on a candle pattern, a newly lit signal or a newly entered cycle stage read from a bar that is still forming. */
export const NOT_FINAL_NOTE = '(bar in progress: not final until it closes)';

/** @internal Appended to `Timeframe interpretation:` when the last row carries {@link BAR_IN_PROGRESS_TAG}. */
export const BAR_IN_PROGRESS_CONTEXT =
    'The last bar is still forming: the last row of ## Recent Bar Data carries a bar-in-progress tag.';

/**
 * @internal The Analysis Request rule printed only when the last row carries
 * {@link BAR_IN_PROGRESS_TAG}. It sits in the request block next to the field rules it governs,
 * like the unfinished-week rule: a tag in the data is a fact the model reads, not an
 * instruction to write it (DOM-15).
 */
export const UNFINISHED_BAR_RULE = [
    '',
    '### Unfinished Bar',
    '- The last bar of ## Recent Bar Data carries a bar-in-progress tag: its high, low, close, volume and candle shape can still change before it closes. In summary, say once that the last bar is not finished yet. In every field, never describe its volume as high or low, and never present its candle shape, a candle pattern that includes it, a signal newly lit on it or a cycle stage entered on it as confirmed.',
].join('\n');
