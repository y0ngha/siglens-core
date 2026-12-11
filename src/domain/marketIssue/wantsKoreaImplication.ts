import type { MarketIssueBriefInput } from '@/domain/marketIssue/briefTypes';

/**
 * Whether a brief may carry a `koreaImplication`. The field exists only for a
 * change to the US market's own rules or structure that directly affects
 * Korean investors who trade US stocks (extended trading hours, settlement
 * cycle, fees, listing rules). War, oil, the dollar, macro data, megacaps,
 * crypto and every Korean-market issue never get one.
 *
 * A consumer that does not pass `market` is treated as `'us'`, so an older
 * caller keeps working: its `market_structure` issues are the US ones.
 *
 * @param input - The issue data of the brief.
 * @returns `true` only for a US-market `market_structure` issue.
 */
export function wantsKoreaImplication(
    input: Pick<MarketIssueBriefInput, 'topic' | 'market'>
): boolean {
    return input.market !== 'kr' && input.topic === 'market_structure';
}
