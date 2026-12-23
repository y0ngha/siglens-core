import type {
    SubmitCongressTrendFetchError,
    SubmitCongressTrendNoTrades,
} from '@/application/congress/types';
import { buildCongressTrendPrompt } from '@/domain/analysis/congressTrendPrompt';
import { normalizeCongressTrades } from '@/domain/analysis/normalizeCongressTrades';
import { normalizeCongressTrendResponse } from '@/domain/analysis/normalizeCongressTrend';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import { gatedSkillCapForTier } from '@/domain/analysis/skillTierCap';
import { summarizeCongressTrades } from '@/domain/analysis/summarizeCongressTrades';
import { congressSystemPrompt } from '@/domain/analysis/systemPrompt';
import type { CongressTradesProvider } from '@/domain/ports/congressTradesProvider';
import type {
    CongressTrade,
    CongressTrendResponse,
    Skill,
    Tier,
} from '@/domain/types';

/** @internal Default number of trade records fetched per chamber when `limit` is omitted. */
export const DEFAULT_CONGRESS_LIMIT = 50;

/** @internal Inputs of {@link assembleCongressRun}. */
export interface AssembleCongressRunInput {
    readonly symbol: string;
    readonly dataProvider: CongressTradesProvider;
    readonly limit: number;
    readonly skills: readonly Skill[];
    readonly tier: Tier;
    readonly locale: AnalysisLocale | undefined;
}

/** @internal A congress run up to the model call. */
export interface AssembledCongressRun {
    readonly status: 'ready';
    readonly system: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
}

type ProviderFetchResult =
    { status: 'ok'; trades: CongressTrade[] } | SubmitCongressTrendFetchError;

/**
 * Fetch senate + house trades in parallel and merge them.
 *
 * An empty `trades` array is NOT an error (0건 = 정상); the caller's
 * `no_trades` guard handles that case. The skill catalog is loaded once
 * by the caller and passed in to avoid a redundant fetch.
 */
async function fetchProviderData(
    dataProvider: CongressTradesProvider,
    symbol: string,
    limit: number
): Promise<ProviderFetchResult> {
    try {
        const [senate, house] = await Promise.all([
            dataProvider.getTrades(symbol, 'senate', limit),
            dataProvider.getTrades(symbol, 'house', limit),
        ]);
        return { status: 'ok', trades: normalizeCongressTrades(senate, house) };
    } catch (error) {
        console.error('[RunCongressTrend] Provider fetch failed:', error);
        return { status: 'error', code: 'fetch_failed', error: String(error) };
    }
}

/**
 * @internal Fetches the trades and builds the prompt of a congress trend analysis. Makes no
 * model call and touches no cache.
 */
export async function assembleCongressRun(
    input: AssembleCongressRunInput
): Promise<
    | AssembledCongressRun
    | SubmitCongressTrendNoTrades
    | SubmitCongressTrendFetchError
> {
    const { symbol } = input;
    const providerData = await fetchProviderData(
        input.dataProvider,
        symbol,
        input.limit
    );
    if (providerData.status === 'error') return providerData;
    const { trades } = providerData;

    // Cost guard: a symbol with zero disclosures is normal, not an error. Skip
    // the LLM entirely so we never pay to "analyze nothing".
    if (trades.length === 0) {
        return { status: 'no_trades' };
    }

    const stats = summarizeCongressTrades(trades);
    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const { stable, dynamic } = buildCongressTrendPrompt(
        symbol,
        trades,
        stats,
        input.skills,
        locale,
        gatedSkillCapForTier(input.tier)
    );
    // Design C: fold the always-on skill digest (`stable`) into SYSTEM so
    // providers with a stable-system cache hit amortise the cost.
    const system = stable
        ? `${congressSystemPrompt(locale)}\n\n${stable}`
        : congressSystemPrompt(locale);
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale)}`;

    return { status: 'ready', system, prompt };
}

/**
 * @internal The finished analysis from the model's reply. The normalizer strips code fences
 * and reads non-JSON as empty, so a run passes the reply as text. A handoff passes the object
 * it already parsed.
 */
export function completeCongressRun(reply: unknown): CongressTrendResponse {
    return normalizeCongressTrendResponse(reply);
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyCongressAnalysis(
    result: CongressTrendResponse
): boolean {
    return result.summaryKo === '' && result.notableMembersKo.length === 0;
}
