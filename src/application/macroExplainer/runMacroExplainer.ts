import { asObject, asString } from '@/domain/analysis/normalizePrimitives';
import { DEEPSEEK_V4_1_PRO_MODEL } from '@/application/chat/constants';
import {
    callAndNormalize,
    MACRO_EXPLAINER_MODEL,
} from '@/application/marketWrap/callWrapModel';
import type {
    MacroExplainerPromptVersions,
    MacroExplainerVerificationRecord,
    RunMacroExplainerOptions,
    RunMacroExplainerResult,
} from '@/application/macroExplainer/types';
import { checkMacroExplainerDraft } from '@/domain/macroExplainer/checkMacroExplainerDraft';
import {
    buildMacroExplainerPrompt,
    MACRO_EXPLAINER_PROMPT_VERSION,
} from '@/domain/macroExplainer/macroExplainerPrompt';
import {
    MACRO_EXPLAINER_RESPONSE_SCHEMA,
    MACRO_EXPLAINER_VERIFY_RESPONSE_SCHEMA,
} from '@/domain/macroExplainer/macroExplainerSchemas';
import {
    buildMacroExplainerVerifyPrompt,
    MACRO_EXPLAINER_VERIFY_PROMPT_VERSION,
} from '@/domain/macroExplainer/macroExplainerVerifyPrompt';
import { normalizeMacroExplainerDraft } from '@/domain/macroExplainer/normalizeMacroExplainerDraft';
import {
    normalizeMacroExplainerVerification,
    requireCitedSources,
} from '@/domain/macroExplainer/normalizeMacroExplainerVerification';
import { truncatedSourceIds } from '@/domain/macroExplainer/renderMacroExplainerInput';
import { splitDraftSentences } from '@/domain/macroExplainer/splitDraftSentences';
import type {
    MacroExplainerAuditResult,
    MacroExplainerDraft,
    MacroExplainerInput,
    MacroExplainerIssue,
    MacroExplainerVerification,
} from '@/domain/macroExplainer/types';

const LOG_TAG = '[RunMacroExplainer]' as const;
const WRITE_CORRELATION_ID = 'macro:explainer';
const VERIFY_CORRELATION_ID = 'macro:explainer-verify';

const PROMPT_VERSIONS: MacroExplainerPromptVersions = {
    write: MACRO_EXPLAINER_PROMPT_VERSION,
    verify: MACRO_EXPLAINER_VERIFY_PROMPT_VERSION,
};

const EMPTY_RECORD: MacroExplainerVerificationRecord = {
    draft: null,
    check: null,
    sentences: [],
};

function inputIssue(reason: string, excerpt = ''): MacroExplainerIssue {
    return {
        where: 'input',
        sectionIndex: null,
        kind: 'input',
        excerpt,
        reason,
    };
}

/** Problems with the input that make a write pointless: no evidence to ground on. */
function inputIssues(input: MacroExplainerInput): MacroExplainerIssue[] {
    if (input.sources.length === 0)
        return [inputIssue('No official document was given.')];
    const seen = new Set<string>();
    const issues: MacroExplainerIssue[] = [];
    for (const source of input.sources) {
        if (source.id.trim() === '' || seen.has(source.id)) {
            issues.push(
                inputIssue('A source id is empty or repeated.', source.id)
            );
        }
        seen.add(source.id);
        if (source.text.trim() === '') {
            issues.push(inputIssue('A document has no text.', source.id));
        }
    }
    return issues;
}

function rejected(
    reasons: readonly MacroExplainerIssue[],
    softIssues: readonly MacroExplainerIssue[],
    verification: MacroExplainerVerificationRecord,
    truncated: readonly string[]
): RunMacroExplainerResult {
    return {
        status: 'rejected',
        draft: null,
        reasons,
        softIssues,
        verification,
        audit: null,
        truncatedSourceIds: truncated,
        model: DEEPSEEK_V4_1_PRO_MODEL,
        promptVersions: PROMPT_VERSIONS,
    };
}

function verifierIssues(
    verification: MacroExplainerVerification
): MacroExplainerIssue[] {
    if (!verification.readable) {
        return [
            {
                where: 'verifier',
                sectionIndex: null,
                kind: 'unverified',
                excerpt: '',
                reason: 'The verifier reply could not be read, so nothing is verified.',
            },
        ];
    }
    return verification.verdicts
        .filter(verdict => verdict.verdict === 'unsupported')
        .map(verdict => ({
            where: verdict.where,
            sectionIndex: verdict.sectionIndex,
            kind: 'unsupported_sentence' as const,
            excerpt: verdict.text.slice(0, 80),
            reason: verdict.reason,
        }));
}

/** Sources the article lists: every id a section relies on, in input order. */
function withSourcesFromSections(
    draft: MacroExplainerDraft,
    input: MacroExplainerInput
): MacroExplainerDraft {
    const used = new Set(draft.sections.flatMap(section => section.sourceIds));
    return {
        ...draft,
        sourcesUsed: input.sources
            .map(source => source.id)
            .filter(id => used.has(id)),
    };
}

function deepFrozenCopy<T>(value: T): T {
    const copy = structuredClone(value);
    const freeze = (node: unknown): void => {
        if (typeof node !== 'object' || node === null) return;
        Object.values(node).forEach(freeze);
        Object.freeze(node);
    };
    freeze(copy);
    return copy;
}

/**
 * An audit answer that is nullish or not an object (a hook that forgot to
 * return, or returned a string) is a failed audit, never a pass.
 */
function readAudit(answer: unknown): MacroExplainerAuditResult {
    const fields = asObject(answer);
    if (fields === null) {
        return { ok: false, notes: 'The audit returned no usable result.' };
    }
    return { ok: fields.ok === true, notes: asString(fields.notes) };
}

/**
 * Writes one macro explainer article, a guide-style piece about a market term
 * or a market issue, only from official-source documents, and fails closed.
 *
 * Flow: input check, writer call, deterministic check
 * (`checkMacroExplainerDraft`), then a separate verifier call that judges every
 * unit (title, summary sentences, every section heading and every body
 * sentence, each numbered on its own) against the documents, then the
 * caller's optional `audit` hook. There is no rewrite: one unsupported sentence
 * rejects the article, and the caller tries again on a later run, with the same
 * or a newer document set. The verifier call is skipped when the deterministic
 * check already blocks.
 *
 * Both model calls use `deepseek-v4.1-pro` with reasoning on, the server key and
 * no provider fallback (the call shape of `runMarketWrap`, which uses Flash with
 * reasoning off). The verifier is the same model with a different prompt, so a
 * different-model read audit belongs in
 * `options.audit`. `sourcesUsed` of the returned draft is computed by code from
 * the sections' `sourceIds`, in input order; the writer's own list is only
 * checked for unknown ids. Numbers must appear in the documents or the computed
 * values; the caller makes every value that needs calculation (Korean times).
 * `relatedIssue` is context only and grounds nothing. There is no cache.
 *
 * Limits the caller must know:
 * - Number grounding is a ceiling, not proof. A number is grounded when the
 *   documents or computed values print it, so small integers (1 to 9 and the
 *   like) usually match something by accident, Korean number words ("여덟 번",
 *   "삼 개월") are not read as numbers, compound magnitudes ("2조 5천억") are
 *   not combined, and the unit next to a number is not matched ("8회" can pass
 *   on a document that says "8일"). The verifier is the only guard for these.
 * - The verifier is the same model as the writer with a different prompt, so it
 *   shares the writer's blind spots. For an independent read pass `options.audit`
 *   backed by a different model.
 * - A document longer than the length limit is cut at a sentence or line
 *   boundary; `truncatedSourceIds` lists those ids and a sentence that rests
 *   only on the cut part is `unsupported`.
 * - A `supported` verdict counts only when it names a source the sentence's
 *   section cites (or `computed`).
 * - `verification.draft` of a `rejected` result is for debugging; never publish
 *   or index it.
 *
 * @param input - Topic, official documents and code-made values. The caller
 * filters the documents to official publishers.
 * @param options - `signal` aborts the in-flight call; `audit` is the second-model
 * read audit and receives a deep-frozen copy of the draft. A nullish or
 * non-object answer counts as a failed audit.
 * @returns `verified`, `audit_failed` (verified, but the audit said no; show
 * noindex at most) or `rejected` (`draft: null`, `reasons` say why).
 * @throws If the AI provider call fails (network, 5xx, abort, missing server
 * key) or the audit hook throws.
 */
export async function runMacroExplainer(
    input: MacroExplainerInput,
    options: RunMacroExplainerOptions = {}
): Promise<RunMacroExplainerResult> {
    const badInput = inputIssues(input);
    if (badInput.length > 0) return rejected(badInput, [], EMPTY_RECORD, []);
    const truncated = truncatedSourceIds(input);

    const written = await callAndNormalize(
        MACRO_EXPLAINER_MODEL,
        buildMacroExplainerPrompt(input),
        MACRO_EXPLAINER_RESPONSE_SCHEMA,
        WRITE_CORRELATION_ID,
        options.signal,
        normalizeMacroExplainerDraft,
        LOG_TAG
    );
    if (written === null) {
        return rejected(
            [
                {
                    where: 'section',
                    sectionIndex: null,
                    kind: 'structure',
                    excerpt: '',
                    reason: 'The reply had no usable article.',
                },
            ],
            [],
            EMPTY_RECORD,
            truncated
        );
    }
    const draft = withSourcesFromSections(written, input);
    const check = checkMacroExplainerDraft(written, input);
    const blocking = check.issues.filter(issue => issue.kind !== 'writing');
    const softIssues = check.issues.filter(issue => issue.kind === 'writing');
    if (blocking.length > 0) {
        return rejected(
            blocking,
            softIssues,
            { draft, check, sentences: [] },
            truncated
        );
    }

    const sentences = splitDraftSentences(draft);
    const verified = await callAndNormalize(
        MACRO_EXPLAINER_MODEL,
        buildMacroExplainerVerifyPrompt(input, sentences),
        MACRO_EXPLAINER_VERIFY_RESPONSE_SCHEMA,
        VERIFY_CORRELATION_ID,
        options.signal,
        raw =>
            normalizeMacroExplainerVerification(
                raw,
                sentences,
                input.sources.map(source => source.id),
                (input.computed ?? []).length > 0
            ),
        LOG_TAG
    );
    const verification = requireCitedSources(verified, draft);
    const record: MacroExplainerVerificationRecord = {
        draft,
        check,
        sentences: verification.verdicts,
    };
    const unsupported = verifierIssues(verification);
    if (unsupported.length > 0) {
        return rejected(unsupported, softIssues, record, truncated);
    }

    const audit =
        options.audit === undefined
            ? null
            : readAudit(await options.audit(deepFrozenCopy(draft)));
    return {
        status:
            audit !== null && audit.ok !== true ? 'audit_failed' : 'verified',
        draft,
        reasons: [],
        softIssues,
        verification: record,
        audit,
        truncatedSourceIds: truncated,
        model: DEEPSEEK_V4_1_PRO_MODEL,
        promptVersions: PROMPT_VERSIONS,
    };
}
