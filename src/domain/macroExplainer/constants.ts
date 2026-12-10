/** Pseudo source id the verifier uses for a caller-computed value. */
export const MACRO_EXPLAINER_COMPUTED_SOURCE_ID = 'computed';

/** Longest title, in characters. */
export const MACRO_EXPLAINER_MAX_TITLE_LENGTH = 40;

/** Longest section heading, in characters. */
export const MACRO_EXPLAINER_MAX_HEADING_LENGTH = 24;

/** Fewest and most sections an article may have. */
export const MACRO_EXPLAINER_MIN_SECTIONS = 2;
export const MACRO_EXPLAINER_MAX_SECTIONS = 5;

/**
 * Longest source text, in characters, that is shown to the writer and the
 * verifier, cut at the last sentence or line boundary within the limit. Both see
 * the same cut text, so a sentence resting on the cut part is
 * judged unsupported (fail closed) rather than silently trusted.
 */
export const MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH = 20000;

/** Longest text of one reported issue or verdict reason, in characters. */
export const MACRO_EXPLAINER_MAX_REASON_LENGTH = 300;
