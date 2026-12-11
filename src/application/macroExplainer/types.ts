import type {
    MacroExplainerAuditResult,
    MacroExplainerCheck,
    MacroExplainerDraft,
    MacroExplainerIssue,
    MacroExplainerSentenceVerdict,
} from '@/domain/macroExplainer/types';
import type { ActiveModelId } from '@/domain/types';

/** Options of `runMacroExplainer`. */
export interface RunMacroExplainerOptions {
    /** Aborts the in-flight model call. */
    readonly signal?: AbortSignal;
    /**
     * Read audit by another model, supplied by the caller (the library calls no
     * second vendor itself). Called only for a draft that passed the check and
     * the verifier, with a deep-frozen copy of that draft (the hook cannot change
     * what is returned). Use a different model than `deepseek-v4.1-pro`: the
     * built-in verifier is the same model as the writer, so only this hook gives
     * an independent read. `ok: false`, any value but `ok: true`, and a nullish or
     * non-object reply all make the result `audit_failed`. A throw propagates:
     * the caller retries.
     */
    readonly audit?: (
        draft: MacroExplainerDraft
    ) => Promise<MacroExplainerAuditResult>;
}

/** What was checked, for the consumer to store as the article's verification record. */
export interface MacroExplainerVerificationRecord {
    /**
     * The normalized draft, or `null` when no write was attempted or the reply
     * held no usable article. Kept for `rejected` too, for debugging only: a
     * rejected `verification.draft` must never be published or indexed.
     */
    readonly draft: MacroExplainerDraft | null;
    /** Deterministic check, or `null` when there was no draft to check. */
    readonly check: MacroExplainerCheck | null;
    /** One verdict per sentence, or an empty list when the verifier did not run. */
    readonly sentences: readonly MacroExplainerSentenceVerdict[];
}

/** Prompt versions the article was produced with. */
export interface MacroExplainerPromptVersions {
    readonly write: string;
    readonly verify: string;
}

/** Result of `runMacroExplainer`. */
export interface RunMacroExplainerResult {
    /**
     * `verified`: every sentence is supported and the check is clean (and the
     * audit, when given, passed). `audit_failed`: verified, but the caller's
     * audit said no; the draft may be shown noindex, never indexed. `rejected`:
     * a sentence is unsupported, a blocking issue exists, or the input or a reply
     * was unusable; do not publish, retry later.
     */
    readonly status: 'verified' | 'rejected' | 'audit_failed';
    /** The article for `verified` and `audit_failed`; `null` for `rejected`. */
    readonly draft: MacroExplainerDraft | null;
    /**
     * Why it was rejected: blocking issues from the input check, the
     * deterministic check and the verifier. Empty unless `rejected`.
     */
    readonly reasons: readonly MacroExplainerIssue[];
    /** Soft (`writing`) issues of the deterministic check. They never block. */
    readonly softIssues: readonly MacroExplainerIssue[];
    readonly verification: MacroExplainerVerificationRecord;
    /**
     * The audit's answer, or `null` when it did not run. An audit that returned
     * nothing usable (nullish or not an object) is recorded as `ok: false`.
     */
    readonly audit: MacroExplainerAuditResult | null;
    /**
     * Ids of the documents whose text was cut at the length limit (at a sentence
     * or line boundary) before the writer and the verifier saw it. A sentence
     * resting on the cut part is `unsupported`; empty when nothing was cut. Pass
     * `truncateExplainerSources(input.sources)` to the audit to give it the same
     * cut text.
     */
    readonly truncatedSourceIds: readonly string[];
    /** Model that wrote and verified. */
    readonly model: ActiveModelId;
    readonly promptVersions: MacroExplainerPromptVersions;
}
