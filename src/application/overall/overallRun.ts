import { fetchBarsWithIndicators } from '@/application/market/barsApi';
import type {
    FundamentalSkip,
    RunOverallAnalysisOptions,
} from '@/application/overall/types';
import { prepareAnalysisMarketContext } from '@/application/shared/prepareAnalysisMarketContext';
import { aggregateBarsToWeekly } from '@/domain/analysis/aggregateBarsToWeekly';
import { normalizeOverallAnalysisResponse } from '@/domain/analysis/normalizeOverall';
import {
    DEFAULT_ANALYSIS_LOCALE,
    outputLanguageReminder,
    type AnalysisLocale,
} from '@/domain/analysis/outputLocale';
import type { KrxTickTable } from '@/domain/analysis/krxTick';
import { buildOverallAnalysisPrompt } from '@/domain/analysis/overallPrompt';
import {
    OVERALL_RESPONSE_SCHEMA,
    OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA,
} from '@/domain/analysis/responseSchemas';
import { overallSystemPrompt } from '@/domain/analysis/systemPrompt';
import type { AnalysisMarketContext } from '@/domain/expectations/types';
import {
    computeFearGreedIndex,
    fearGreedInputs,
} from '@/domain/indicators/fearGreed';
import type { MarketDataProvider } from '@/domain/ports/marketDataProvider';
import type {
    AnalysisResponse,
    AssetClass,
    Bar,
    CurrencyCode,
    FinancialsScorecard,
    FundamentalAnalysisResponse,
    InvestorFlowsScorecard,
    MarketSessionSpec,
    NewsAnalysisResponse,
    OptionsAnalysisResponse,
    OverallAnalysisResponse,
    PriorAnalysis,
    ResponseJsonSchema,
    Timeframe,
} from '@/domain/types';
import {
    narrowPriorAnalysesForCacheKey,
    OVERALL_CACHE_TTL_SECONDS,
} from '@/infrastructure/cache/config';

/** @internal Inputs of {@link narrowOverallInputs}. */
export interface NarrowOverallInputsInput {
    readonly priorAnalyses: readonly PriorAnalysis[] | undefined;
    readonly marketContext: AnalysisMarketContext | undefined;
    readonly timeframe: Timeframe;
    readonly assetClass: AssetClass | undefined;
    readonly session: MarketSessionSpec | undefined;
    /** The run's reference instant. */
    readonly now: Date;
}

/**
 * @internal The caller's history and market context, cut down once for a run: what the
 * prompt reads and the fingerprints the cache key carries.
 */
export interface NarrowedOverallInputs {
    readonly priorAnalysisCandidates: readonly PriorAnalysis[];
    readonly historyFingerprint: string | undefined;
    readonly marketContextBlock: string;
    readonly marketContextFingerprint: string | undefined;
}

/** @internal Inputs of {@link assembleOverallRun}. */
export interface AssembleOverallRunInput {
    readonly symbol: string;
    readonly companyName: string;
    readonly technical: AnalysisResponse;
    readonly fundamental: FundamentalAnalysisResponse | null;
    readonly news: NewsAnalysisResponse | null;
    readonly options: OptionsAnalysisResponse | null;
    readonly timeframe: Timeframe;
    readonly marketDataProvider: MarketDataProvider;
    readonly fmpSymbol: string | undefined;
    readonly priorAnalysisCandidates: readonly PriorAnalysis[];
    readonly marketContextBlock: string;
    readonly optionsOiStale: boolean;
    readonly financialsScorecard: FinancialsScorecard | undefined;
    readonly investorFlowsScorecard: InvestorFlowsScorecard | null | undefined;
    readonly assetClass: AssetClass | undefined;
    readonly skipFundamental: boolean | undefined;
    readonly locale: AnalysisLocale | undefined;
    readonly currency: CurrencyCode | undefined;
    readonly krxTickTable: KrxTickTable | undefined;
}

/** @internal An overall run up to the model call. */
export interface AssembledOverallRun {
    readonly system: string;
    readonly stable: string;
    /** The user message actually sent, output-language reminder included. */
    readonly prompt: string;
    readonly responseSchema: ResponseJsonSchema;
}

/**
 * @internal The response schema of an overall run: the investor flows field is asked for only
 * when a scorecard (or its absence, `null`) was injected.
 */
export function overallResponseSchema(
    hasInvestorFlows: boolean
): ResponseJsonSchema {
    return hasInvestorFlows
        ? OVERALL_WITH_INVESTOR_FLOWS_RESPONSE_SCHEMA
        : OVERALL_RESPONSE_SCHEMA;
}

/**
 * @internal The skipped result of the fundamental axis, or `null` when the axis runs. Crypto is
 * decided first, so a crypto run reads the same with and without `skipFundamental`.
 */
export function resolveFundamentalSkip({
    assetClass,
    skipFundamental,
}: Pick<
    RunOverallAnalysisOptions,
    'assetClass' | 'skipFundamental'
>): FundamentalSkip | null {
    if (assetClass === 'crypto') {
        return {
            status: 'no_fundamental_crypto',
            code: 'no_fundamental_crypto',
            error: 'Crypto asset: fundamental axis skipped',
        };
    }
    if (skipFundamental === true) {
        return {
            status: 'no_fundamental_not_applicable',
            code: 'no_fundamental_not_applicable',
            error: 'The fundamental axis does not apply to this instrument',
        };
    }
    return null;
}

/** @internal Whether the option, and not the asset class, skips the fundamental axis. */
export function isFundamentalNotApplicable(
    options: Pick<RunOverallAnalysisOptions, 'assetClass' | 'skipFundamental'>
): boolean {
    return (
        resolveFundamentalSkip(options)?.code ===
        'no_fundamental_not_applicable'
    );
}

/** @internal Narrows the caller's history and market context for one run. */
export function narrowOverallInputs(
    input: NarrowOverallInputsInput
): NarrowedOverallInputs {
    // Stage 1 of the two-stage prior-analysis narrowing (see
    // `narrowPriorAnalysesForCacheKey`'s doc). Unlike the technical axis
    // (`runAnalysis.ts`), the overall axis has no dedicated
    // `historyFingerprint` parameter on its cache-key builder —
    // `buildOverallCacheKey` already takes a caller-computed `inputHash`, so
    // the fingerprint folds into the SAME object literal in
    // `runOverallAnalysis` (`ph` key) instead of a new key-builder parameter.
    // One `narrowPriorAnalysesForCacheKey` call feeds both the key and the
    // prompt, so they cannot disagree about which entries are "in the window".
    const {
        candidates: priorAnalysisCandidates,
        fingerprint: historyFingerprint,
    } = narrowPriorAnalysesForCacheKey(
        input.priorAnalyses ?? [],
        OVERALL_CACHE_TTL_SECONDS,
        input.now,
        // The overall window is a day, so with a session it starts at the last
        // session boundary — the same spec the technical axis expires on.
        input.session
    );
    // Rendered once from the same reference instant as the prior-analysis window: the digest of
    // this block joins the input hash, and the same text goes into the prompt. `undefined`
    // (no context, nothing inside the window) drops out of `JSON.stringify`, so the hash is the
    // one a run without the option computes.
    const { block: marketContextBlock, fingerprint: marketContextFingerprint } =
        prepareAnalysisMarketContext(input.marketContext, {
            kind: 'overall',
            now: input.now,
            timeframe: input.timeframe,
            assetClass: input.assetClass,
        });
    return {
        priorAnalysisCandidates,
        historyFingerprint,
        marketContextBlock,
        marketContextFingerprint,
    };
}

/**
 * @internal Fetches the daily Fear & Greed data (and the bars of the prior-analysis section)
 * and builds the overall prompt from the finished axis results. Makes no model call and
 * touches no cache.
 */
export async function assembleOverallRun(
    input: AssembleOverallRunInput
): Promise<AssembledOverallRun> {
    const {
        symbol,
        timeframe,
        marketDataProvider,
        fmpSymbol,
        priorAnalysisCandidates,
    } = input;

    // Bars for the prior-analysis section (`buildOverallAnalysisPrompt`'s
    // `bars` param). This function does not otherwise hold the subject
    // symbol's bars at the OVERALL timeframe.
    //
    // Gated on there being candidates to render. `fetchBarsWithIndicators` is
    // a pass-through to `provider.getBars()` with NO caching inside core —
    // whether it is a cheap repeat call is a property of the injected
    // `MarketDataProvider`, which core cannot assume. Without this gate every
    // overall cache miss would pay a bar fetch plus a full
    // `calculateIndicators` pass whose indicators are then discarded, even
    // though no consumer supplies `priorAnalyses` yet.
    //
    // The Fear & Greed snapshot always needs the DAILY series, whatever the
    // overall request's own timeframe is. Held as one promise so the
    // prior-analysis path can share it: on a '1Day' overall request the two
    // fetches would otherwise carry byte-identical arguments and, since
    // `fetchBarsWithIndicators` does not cache, pay for the same upstream call
    // and the same `calculateIndicators` pass twice.
    //
    // Failure is logged HERE, once, rather than in each derived promise's own
    // catch. When the two share this promise a single upstream failure would
    // otherwise print two console lines for one cause, which reads like two
    // independent incidents. Both derived paths still degrade independently
    // below — Fear & Greed to `null`, prior-analysis bars to `undefined` —
    // so neither can fail the overall analysis.
    const dailyBarsPromise = fetchBarsWithIndicators(
        marketDataProvider,
        symbol,
        '1Day',
        fmpSymbol
    ).catch(error => {
        console.error(
            '[RunOverallAnalysis] Daily bars fetch failed; proceeding without sentiment, and without prior-analysis context when the request timeframe is 1Day:',
            error
        );
        return null;
    });

    const fearGreedPromise = dailyBarsPromise
        .then(d => {
            if (d === null) return null;
            const input = fearGreedInputs(d);
            return computeFearGreedIndex(input.bars, input.buySellVolume);
        })
        // Guards the COMPUTE step, not the fetch — that already logged above.
        // Before the two paths shared one promise, fetch and compute sat in a
        // single chain under one `catch`; splitting them left the compute step
        // unprotected, so a throw inside `computeFearGreedIndex` would reject
        // `Promise.all` and fail the whole overall analysis. Nothing in that
        // call throws today, but the comment above promises Fear & Greed
        // degrades to `null` no matter what, and the code has to actually
        // honour that rather than rely on a callee never changing.
        .catch(error => {
            console.error(
                '[RunOverallAnalysis] FearGreed computation failed; proceeding without sentiment:',
                error
            );
            return null;
        });

    const loadPriorAnalysisBars = (): Promise<Bar[] | undefined> => {
        if (priorAnalysisCandidates.length === 0)
            return Promise.resolve(undefined);
        if (timeframe === '1Day') return dailyBarsPromise.then(d => d?.bars);
        if (timeframe === '1Week') {
            // The weekly series is built from the daily history this run already
            // holds, so a weekly overall request needs no second fetch either.
            // Without `fearGreedBars` the standard daily window yields fewer weeks.
            return dailyBarsPromise.then(d =>
                d === null
                    ? undefined
                    : aggregateBarsToWeekly(d.fearGreedBars ?? d.bars)
            );
        }
        return fetchBarsWithIndicators(
            marketDataProvider,
            symbol,
            timeframe,
            fmpSymbol
        )
            .then(d => d.bars)
            .catch(error => {
                console.error(
                    '[RunOverallAnalysis] Prior-analysis bars fetch failed; proceeding without prior-analysis context:',
                    error
                );
                return undefined;
            });
    };
    const priorAnalysisBarsPromise = loadPriorAnalysisBars();

    const [fearGreed, priorAnalysisBars] = await Promise.all([
        fearGreedPromise,
        priorAnalysisBarsPromise,
    ]);

    const locale = input.locale ?? DEFAULT_ANALYSIS_LOCALE;
    const withoutFundamental = isFundamentalNotApplicable(input);
    const { stable, dynamic } = buildOverallAnalysisPrompt(
        symbol,
        input.companyName,
        input.technical,
        input.fundamental,
        input.news,
        timeframe,
        fearGreed ?? undefined,
        input.options,
        input.optionsOiStale,
        input.financialsScorecard,
        input.assetClass ?? 'equity',
        locale,
        priorAnalysisBars,
        priorAnalysisCandidates,
        input.currency,
        input.investorFlowsScorecard,
        input.krxTickTable,
        input.marketContextBlock,
        withoutFundamental
    );
    // Design C: `stable` is always '' for the overall builder (no skills catalog),
    // so system stays the base persona unchanged.
    const systemPrompt = overallSystemPrompt(locale, withoutFundamental);
    const system = stable ? `${systemPrompt}\n\n${stable}` : systemPrompt;
    // 출력 언어를 **마지막 지시**로 한 번 더 못 박는다 — 유저 프롬프트의 필드
    // 설명은 언어를 `Korean`으로 적어 둔 곳이 많아 그것만으로는 뒤집히지 않는다.
    // 기본 로케일(ko)에서는 빈 문자열이라 프롬프트 바이트가 예전과 같다.
    const prompt = `${dynamic}${outputLanguageReminder(locale, 'localized')}`;

    return {
        system,
        stable,
        prompt,
        responseSchema: overallResponseSchema(
            input.investorFlowsScorecard !== undefined
        ),
    };
}

/**
 * @internal The finished analysis from the model's parsed reply. `analyzedAt` marks when THIS
 * result was produced, so a peek/cache hit can report its age — mirrors `runAnalysis.ts`'s
 * `analyzedAt` on the technical axis. A fresh clock read here (not the request-start
 * instant) because the LLM call can take up to the poll timeout.
 */
export function completeOverallRun(
    rawResult: unknown,
    {
        optionsOiStale,
        fundamentalSkipped,
    }: {
        readonly optionsOiStale: boolean;
        readonly fundamentalSkipped: boolean;
    }
): OverallAnalysisResponse {
    const normalized = normalizeOverallAnalysisResponse(rawResult, {
        optionsOiStale,
        fundamentalSkipped,
    });
    return { ...normalized, analyzedAt: new Date().toISOString() };
}

/** @internal Whether a finished analysis holds no content. */
export function isEmptyOverallAnalysis(
    result: OverallAnalysisResponse
): boolean {
    return result.headlineKo === '' && result.scenarios.length === 0;
}
