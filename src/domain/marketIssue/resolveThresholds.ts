import {
    MARKET_ISSUE_KR_REACTION_THRESHOLDS,
    MARKET_ISSUE_THRESHOLDS,
} from '@/domain/marketIssue/constants';
import type { MarketWrapMarket } from '@/domain/marketWrap/types';
import type {
    MarketIssueThresholdOverrides,
    MarketIssueThresholds,
} from '@/domain/marketIssue/types';

/** The entries of a patch that carry a value (an explicit `undefined` keeps the default). */
function defined<T extends object>(patch: Partial<T> | undefined): Partial<T> {
    // `Object.entries` loses the key types; the result only holds keys of `T`.
    return Object.fromEntries(
        Object.entries(patch ?? {}).filter(([, value]) => value !== undefined)
    ) as Partial<T>;
}

/**
 * @internal The thresholds of `market` (default `'us'`) with `overrides` laid over
 * them; `reaction` and `surprise` merge key by key. The Korean base is
 * `MARKET_ISSUE_THRESHOLDS` with `MARKET_ISSUE_KR_REACTION_THRESHOLDS` over its
 * `reaction`. Without overrides a U.S. call returns the constant itself, so a
 * caller that patches the constant keeps working.
 */
export function resolveMarketIssueThresholds(
    overrides?: MarketIssueThresholdOverrides,
    market: MarketWrapMarket = 'us'
): MarketIssueThresholds {
    const base: MarketIssueThresholds =
        market === 'kr'
            ? {
                  ...MARKET_ISSUE_THRESHOLDS,
                  reaction: {
                      ...MARKET_ISSUE_THRESHOLDS.reaction,
                      ...MARKET_ISSUE_KR_REACTION_THRESHOLDS,
                  },
              }
            : MARKET_ISSUE_THRESHOLDS;
    if (overrides === undefined) return base;
    const { reaction, surprise, ...scalars } = overrides;
    return {
        ...base,
        ...defined<MarketIssueThresholds>(scalars),
        reaction: {
            ...base.reaction,
            ...defined<MarketIssueThresholds['reaction']>(reaction),
        },
        surprise: {
            ...base.surprise,
            ...defined<MarketIssueThresholds['surprise']>(surprise),
        },
    };
}
