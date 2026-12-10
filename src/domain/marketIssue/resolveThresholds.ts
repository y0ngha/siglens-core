import { MARKET_ISSUE_THRESHOLDS } from '@/domain/marketIssue/constants';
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
 * @internal The thresholds with `overrides` laid over `MARKET_ISSUE_THRESHOLDS`;
 * `reaction` and `surprise` merge key by key. Without overrides it returns the
 * constant itself, so a caller that patches the constant keeps working.
 */
export function resolveMarketIssueThresholds(
    overrides?: MarketIssueThresholdOverrides
): MarketIssueThresholds {
    if (overrides === undefined) return MARKET_ISSUE_THRESHOLDS;
    const { reaction, surprise, ...scalars } = overrides;
    return {
        ...MARKET_ISSUE_THRESHOLDS,
        ...defined<MarketIssueThresholds>(scalars),
        reaction: {
            ...MARKET_ISSUE_THRESHOLDS.reaction,
            ...defined<MarketIssueThresholds['reaction']>(reaction),
        },
        surprise: {
            ...MARKET_ISSUE_THRESHOLDS.surprise,
            ...defined<MarketIssueThresholds['surprise']>(surprise),
        },
    };
}
