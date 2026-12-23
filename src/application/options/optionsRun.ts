import type { SubmitOptionsAnalysisNoChainsError } from '@/application/options/types';
import { normalizeOptionsAnalysisResponse } from '@/domain/analysis/normalizeOptions';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { optionsSystemPrompt } from '@/domain/analysis/systemPrompt';
import { buildOptionsAnalysisPrompt } from '@/domain/options/optionsPrompt';
import { sanitizeOptionsChain } from '@/domain/options/sanitizeOptionsChain';
import type {
    OptionsAnalysisResponse,
    OptionsChain,
    OptionsExpirationFilter,
    OptionsSnapshot,
} from '@/domain/types';

/** @internal Inputs of {@link assembleOptionsRun}. */
export interface AssembleOptionsRunInput {
    readonly companyName: string;
    readonly expirationDate: OptionsExpirationFilter;
    readonly snapshot: OptionsSnapshot;
    /** The sanitised chains of {@link resolveUsableChains}. */
    readonly usableChains: OptionsChain[];
    readonly locale: AnalysisLocale | undefined;
}

/** @internal An options run up to the model call. */
export interface AssembledOptionsRun {
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
}

/**
 * @internal The sanitised chains of a snapshot, or the `no_chains_error` result when none is
 * usable or the requested expiration is not among them.
 */
export function resolveUsableChains(
    snapshot: OptionsSnapshot,
    expirationDate: OptionsExpirationFilter
):
    | { status: 'ok'; usableChains: OptionsChain[] }
    | SubmitOptionsAnalysisNoChainsError {
    const usableChains = snapshot.chains
        .map(c => sanitizeOptionsChain(c))
        .filter((c): c is NonNullable<typeof c> => c !== null);

    if (usableChains.length === 0) {
        return {
            status: 'no_chains_error',
            code: 'no_options_chains',
            error: 'snapshot has no usable options chains',
        };
    }

    if (
        expirationDate !== 'all' &&
        !usableChains.some(c => c.expirationDate === expirationDate)
    ) {
        return {
            status: 'no_chains_error',
            code: 'no_options_chains',
            error: `expiration ${expirationDate} not present in snapshot`,
        };
    }

    return { status: 'ok', usableChains };
}

/**
 * @internal Builds the prompt of an options analysis. Makes no model call and touches no
 * cache.
 */
export function assembleOptionsRun(
    input: AssembleOptionsRunInput
): AssembledOptionsRun {
    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const { stable, dynamic } = buildOptionsAnalysisPrompt({
        expirationDate: input.expirationDate,
        companyName: input.companyName,
        snapshot: { ...input.snapshot, chains: input.usableChains },
        locale,
    });
    // Design C: the always-on skill digest (`stable`) folds into SYSTEM.
    // This builder has no skills catalog, so `stable` is always '' and
    // `system` stays the base persona unchanged.
    const system = stable
        ? `${optionsSystemPrompt(locale)}\n\n${stable}`
        : optionsSystemPrompt(locale);
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale)}`;

    return { system, prompt };
}

/**
 * @internal The finished analysis. `normalizeOptionsAnalysisResponse` never throws: every
 * field has a fallback.
 */
export function completeOptionsRun(
    rawResult: unknown,
    now: Date
): OptionsAnalysisResponse {
    return normalizeOptionsAnalysisResponse(rawResult, now);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyOptionsAnalysis(
    result: OptionsAnalysisResponse
): boolean {
    return (
        result.summary === '' &&
        result.perExpiration.length === 0 &&
        result.signals.length === 0
    );
}
