import { describe, expect, it } from 'vitest';
import {
    AGENT_THEME_IDS,
    AGENT_THEMES,
    findAgentTheme,
} from '@/domain/agent/themes';

describe('AGENT_THEMES', () => {
    it('id가 유일하고 테마마다 종목 3~8개, 종목은 중복 없이 시장에 맞는 모양이다', () => {
        expect(new Set(AGENT_THEME_IDS).size).toBe(AGENT_THEMES.length);
        for (const theme of AGENT_THEMES) {
            expect(theme.symbols.length).toBeGreaterThanOrEqual(3);
            expect(theme.symbols.length).toBeLessThanOrEqual(8);
            expect(new Set(theme.symbols).size).toBe(theme.symbols.length);
            for (const symbol of theme.symbols)
                expect(symbol).toMatch(
                    theme.market === 'kr' ? /^\d{6}\.(KS|KQ)$/ : /^[A-Z]{1,5}$/
                );
        }
    });

    // 소비자의 도구 스키마 enum이 이 목록이라 순서가 곧 계약이다: 새 테마는 뒤에만 붙인다.
    it('기존 id의 순서를 유지하고 새 테마를 뒤에 붙인다', () => {
        expect(AGENT_THEME_IDS).toEqual([
            'quantum',
            'neocloud',
            'ai_semis',
            'nuclear',
            'space',
            'crypto_stocks',
            'ev',
            'kr_semis',
            'kr_battery',
            'kr_defense',
            'kr_shipbuilding',
            'kr_robot',
            'kr_bio',
            'kr_auto',
            'kr_finance',
            'kr_power',
            'kr_entertainment',
            'kr_cosmetics',
            'kr_game',
            'cybersecurity',
            'big_tech',
        ]);
    });

    it('findAgentTheme은 id로 찾고 없으면 undefined', () => {
        expect(findAgentTheme('quantum')?.symbols).toContain('IONQ');
        expect(findAgentTheme('nope')).toBeUndefined();
    });
});
