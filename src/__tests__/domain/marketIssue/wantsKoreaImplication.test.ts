import { describe, expect, it } from 'vitest';
import { wantsKoreaImplication } from '@/domain/marketIssue/wantsKoreaImplication';
import type { MarketIssueTopic } from '@/domain/marketIssue/types';

describe('wantsKoreaImplication', () => {
    it.each<[MarketIssueTopic, 'us' | 'kr' | undefined, boolean]>([
        ['market_structure', 'us', true],
        ['market_structure', undefined, true],
        ['market_structure', 'kr', false],
        ['war_conflict', 'us', false],
        ['war_conflict', undefined, false],
        ['macro_surprise', 'us', false],
        ['fiscal', undefined, false],
        ['war_conflict', 'kr', false],
    ])('%s / %s is %s', (topic, market, expected) => {
        expect(
            wantsKoreaImplication(
                market === undefined ? { topic } : { topic, market }
            )
        ).toBe(expected);
    });
});
