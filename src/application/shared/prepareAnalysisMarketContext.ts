import { renderAnalysisMarketContext } from '@/domain/expectations/analysisMarketContext';
import type {
    AnalysisMarketContext,
    AnalysisMarketContextKind,
} from '@/domain/expectations/types';
import type { AssetClass, Timeframe } from '@/domain/types';
import { hashAnalysisInput } from '@/infrastructure/hash/analysisInput';

/** The market-context block of one run and the digest its cache key carries. */
export interface PreparedAnalysisMarketContext {
    /** The block to place in the prompt, or `''` when there is nothing to print. */
    readonly block: string;
    /** Digest of `block` for the cache key; `undefined` when `block` is empty. */
    readonly fingerprint: string | undefined;
}

/**
 * Renders the market-context block once and derives the cache-key digest from
 * that same text, so the key and the prompt cannot disagree: two runs share an
 * entry exactly when they print the same block. A context that prints nothing
 * (absent, no event inside the window, no usable figure) has no digest, which
 * leaves the cache key and the prompt as they were without the option.
 *
 * Call it once per run, with the run's single clock read, before the cache key
 * is built.
 *
 * @internal
 */
export function prepareAnalysisMarketContext(
    context: AnalysisMarketContext | undefined,
    options: {
        readonly kind: AnalysisMarketContextKind;
        readonly now: Date;
        readonly timeframe?: Timeframe;
        readonly assetClass?: AssetClass;
    }
): PreparedAnalysisMarketContext {
    const block = renderAnalysisMarketContext(context, options);
    return {
        block,
        fingerprint: block === '' ? undefined : hashAnalysisInput(block),
    };
}
