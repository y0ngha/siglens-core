/**
 * Types of the macro explainer: a short guide-style article about one term
 * (`kind: 'term'`, e.g. a central-bank rate or an indicator) or one major issue
 * (`kind: 'issue'`, e.g. a rule change at an exchange), written only from
 * official-source documents and checked sentence by sentence against them.
 */

/** What the article explains. */
export type MacroExplainerKind = 'term' | 'issue';

/** The subject of the article. */
export interface MacroExplainerTopic {
    /** Korean name of the term or the issue. */
    readonly titleKo: string;
    /** URL slug the caller wants, when it has one. Not used for writing. */
    readonly slug?: string;
}

/**
 * One official-source document the article may rely on. The caller has already
 * filtered to official publishers (exchanges, regulators, central banks,
 * statistics agencies); the library does not judge the publisher.
 */
export interface MacroExplainerSource {
    /** Id the writer returns in `sourceIds`. Unique within one input. */
    readonly id: string;
    /** Publisher name, as the article should name it. */
    readonly publisher: string;
    readonly url: string;
    readonly title: string;
    /** Publication date label (ISO date or display text), when known. */
    readonly publishedAt?: string;
    /** The document text. A very long text is cut when rendered. */
    readonly text: string;
}

/**
 * A value the caller made with code, such as a Korean-time conversion. The
 * model copies it and never computes one. `label` says what it is, `value` is
 * the finished display string.
 */
export interface MacroExplainerComputedValue {
    readonly label: string;
    readonly value: string;
}

/**
 * A market issue the article may point to. Context only: the writer may use it
 * to choose the angle, but it is not an official source, so no fact may be taken
 * from it.
 */
export interface MacroExplainerRelatedIssue {
    readonly title: string;
    readonly summary: string;
}

/** Input of `runMacroExplainer`. */
export interface MacroExplainerInput {
    readonly kind: MacroExplainerKind;
    readonly topic: MacroExplainerTopic;
    /** Official documents only. At least one. */
    readonly sources: readonly MacroExplainerSource[];
    /** Code-made values the article may print, e.g. Korean times of an event. */
    readonly computed?: readonly MacroExplainerComputedValue[];
    readonly relatedIssue?: MacroExplainerRelatedIssue;
}

/** One headed part of the article. */
export interface MacroExplainerSection {
    readonly heading: string;
    /** 해요체 text; a single newline marks a change of subject. */
    readonly body: string;
    /** Ids of the input sources this section relies on. At least one. */
    readonly sourceIds: readonly string[];
}

/** What the writer produces. */
export interface MacroExplainerDraft {
    readonly titleKo: string;
    /** The one-line lead (a definition for a term, what happened for an issue). */
    readonly summaryKo: string;
    readonly sections: readonly MacroExplainerSection[];
    /** Ids of the sources the article lists at its end. */
    readonly sourcesUsed: readonly string[];
}

/** Where in a draft a sentence or defect sits. */
export type MacroExplainerLocation =
    'title' | 'summary' | 'heading' | 'section' | 'input' | 'verifier';

/** Kinds of defect. Only `writing` is soft; every other kind blocks. */
export type MacroExplainerIssueKind =
    | 'input'
    | 'structure'
    | 'unsupported_sentence'
    | 'unverified'
    | 'ungrounded_number'
    | 'missing_source'
    | 'unknown_source'
    | 'advice_or_prediction'
    | 'tone'
    | 'other'
    | 'writing';

/** One defect found by the deterministic check or the verifier. */
export interface MacroExplainerIssue {
    readonly where: MacroExplainerLocation;
    /** Index into `sections` when `where` is `section` or `heading`, else `null`. */
    readonly sectionIndex: number | null;
    readonly kind: MacroExplainerIssueKind;
    /** The offending words. */
    readonly excerpt: string;
    /** What is wrong, in one sentence. */
    readonly reason: string;
}

/** Result of the deterministic check over a draft. */
export interface MacroExplainerCheck {
    /** `true` when no blocking issue exists (soft `writing` issues may remain). */
    readonly ok: boolean;
    readonly issues: readonly MacroExplainerIssue[];
}

/** One sentence of a draft, numbered for the verifier. */
export interface MacroExplainerSentence {
    /** Position in the flat list the verifier was shown, from 0. */
    readonly index: number;
    readonly where: 'title' | 'summary' | 'heading' | 'section';
    /** Index into `sections` for `heading` and `section`, else `null`. */
    readonly sectionIndex: number | null;
    readonly text: string;
}

/** The verifier's judgment of one sentence. */
export interface MacroExplainerSentenceVerdict extends MacroExplainerSentence {
    readonly verdict: 'supported' | 'unsupported';
    /**
     * Ids that support the sentence: input source ids, or `computed` for a value
     * the caller computed. Empty for `unsupported`.
     */
    readonly supportedBy: readonly string[];
    /** Why the sentence is unsupported, or an empty string. */
    readonly reason: string;
}

/** Normalized reply of the verifier: one verdict per sentence it was shown. */
export interface MacroExplainerVerification {
    /** `false` when the reply could not be read; every verdict is then `unsupported`. */
    readonly readable: boolean;
    readonly verdicts: readonly MacroExplainerSentenceVerdict[];
}

/** Reply of the caller's audit hook (a read audit by a different model). */
export interface MacroExplainerAuditResult {
    readonly ok: boolean;
    readonly notes: string;
}
