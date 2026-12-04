import { describe, expect, it } from 'vitest';
import { expectNoDottedOrDashedKorean } from '@/__tests__/helpers/koreanProseGuard';
import {
    FREE_TIER_GATED_SKILLS_PER_GROUP,
    gatedSkillCapForTier,
} from '@/domain/analysis/skillTierCap';
import {
    ALWAYS_ON_COUNT,
    GATED_COUNT,
    tierCapCatalog,
} from '@/__tests__/helpers/tierCapSkills';
import { buildCongressTrendPrompt as buildCongressTrendPromptRaw } from '@/domain/analysis/congressTrendPrompt';
import type { CongressTrade, CongressTradeStats, Skill } from '@/domain/types';

// `buildCongressTrendPrompt` now returns `{ stable, dynamic }` (assembly
// split) — this file's call sites predate the split and assert
// against the single legacy combined string (`stable + '\n\n' + dynamic`,
// exactly the string dispatch still sends as the `prompt` fallback field).
const buildCongressTrendPrompt = (
    ...args: Parameters<typeof buildCongressTrendPromptRaw>
): string => {
    const { stable, dynamic } = buildCongressTrendPromptRaw(...args);
    return `${stable}\n\n${dynamic}`;
};

const stats: CongressTradeStats = {
    buyCount: 3,
    sellCount: 1,
    unknownCount: 0,
    direction: 'net_buying',
    uniqueMembers: 2,
    senateCount: 2,
    houseCount: 2,
};
const trades: CongressTrade[] = [
    {
        chamber: 'senate',
        firstName: 'Shelley',
        lastName: 'Capito',
        office: 'Shelley Capito',
        district: 'WV',
        owner: 'spouse',
        side: 'buy',
        rawType: 'Purchase',
        amount: { min: 1001, max: 15000, label: '$1,001 - $15,000' },
        assetType: 'Stock',
        assetDescription: 'Apple Inc',
        transactionDate: '2026-04-17',
        disclosureDate: '2026-05-07',
        link: '',
        capitalGainsOver200USD: false,
    },
];

describe('buildCongressTrendPrompt', () => {
    it('심볼과 건수 통계를 프롬프트에 주입한다', () => {
        const p = buildCongressTrendPrompt('AAPL', trades, stats, []);
        expect(p).toContain('AAPL');
        expect(p).toContain('3');
        expect(p).toContain('net_buying');
    });
    it('공시 지연(약 45일) 주의를 프롬프트에 포함한다', () => {
        const p = buildCongressTrendPrompt('AAPL', trades, stats, []);
        expect(p.toLowerCase()).toContain('disclos');
    });
    it('JSON 응답 필드(summaryKo 등)를 지시한다', () => {
        const p = buildCongressTrendPrompt('AAPL', trades, stats, []);
        expect(p).toContain('summaryKo');
        expect(p).toContain('overallSentiment');
    });
    it('trades가 빈 배열이면 프롬프트에 No-trades 플레이스홀더를 포함한다', () => {
        const p = buildCongressTrendPrompt('AAPL', [], stats, []);
        expect(p).toContain('No trades available');
    });
    it('congress 카테고리 스킬만 주입하고 비-congress는 제외한다', () => {
        const skills = [
            {
                name: 'CongressInsiderGuide',
                description: '',
                indicators: [],
                confidenceWeight: 1,
                content: 'CONGRESS_SKILL_CONTENT',
                category: 'congress',
                gating: { tier: 'always_on' },
            },
            {
                name: 'TechSkill',
                description: '',
                indicators: [],
                confidenceWeight: 1,
                content: 'TECH_SKILL_CONTENT',
                category: 'reversal_bullish',
                gating: { tier: 'always_on' },
            },
        ] as unknown as Skill[];
        const p = buildCongressTrendPrompt('AAPL', trades, stats, skills);
        expect(p).toContain('CongressInsiderGuide');
        expect(p).toContain('CONGRESS_SKILL_CONTENT');
        expect(p).not.toContain('TECH_SKILL_CONTENT');
    });
});

describe('buildCongressTrendPrompt — 게이팅', () => {
    it('gating이 없는 congress 스킬은 조용히 넣지 않고 throw한다 (fail-closed)', () => {
        const untagged = {
            name: 'UntaggedCongressSkill',
            description: '',
            indicators: [],
            confidenceWeight: 1,
            content: 'UNTAGGED_CONTENT',
            category: 'congress',
        } as unknown as Skill;

        expect(() =>
            buildCongressTrendPrompt('AAPL', trades, stats, [untagged])
        ).toThrow(/no gating metadata/);
    });
});

describe('buildCongressTrendPrompt — 출력 로케일', () => {
    /**
     * 이 축은 프롬프트 **본문**에 필드 언어 지시를 하드코딩하고 있었다.
     * 말미 리마인더는 필드 설명을 덮으려고 만든 것이라 과업 규칙으로 적힌
     * 지시까지 뒤집는다고 볼 수 없다 — 소스에서 갈라야 한다.
     */
    it('로케일을 생략하면 ko와 바이트가 같다', () => {
        expect(buildCongressTrendPrompt('AAPL', trades, stats, [])).toBe(
            buildCongressTrendPrompt('AAPL', trades, stats, [], 'ko')
        );
    });

    it.each(['en', 'ja', 'zh'] as const)(
        '%s: 한국어로 쓰라는 지시가 본문에 남지 않는다',
        locale => {
            const prompt = buildCongressTrendPrompt(
                'AAPL',
                trades,
                stats,
                [],
                locale
            );
            expect(prompt).not.toContain('must be written in Korean');
            expect(prompt).not.toContain('in Korean (해요체)');

            // 스키마 예시는 모델이 그대로 흉내 내는 자리라 지시문보다 힘이 셀
            // 수 있다 — `(한국어)` 표기가 남으면 리마인더가 무력해진다.
            expect(prompt).not.toContain('한국어');
        }
    );

    it('ko: 예전 지시문이 그대로다', () => {
        expect(
            buildCongressTrendPrompt('AAPL', trades, stats, [], 'ko')
        ).toContain('Korean (해요체)');
    });
});

describe('buildCongressTrendPrompt — 티어 상한', () => {
    const { catalog, alwaysOnNames, gatedNames } = tierCapCatalog(
        'congress',
        'Cng'
    );
    const render = (tier: 'free' | 'member' | 'pro'): string =>
        buildCongressTrendPrompt(
            'AAPL',
            trades,
            stats,
            catalog,
            'ko',
            gatedSkillCapForTier(tier)
        );
    const present = (text: string, names: readonly string[]) =>
        names.filter(name => text.includes(name));

    it.each(['free', 'member', 'pro'] as const)(
        '%s: always-on은 모두 남고, 게이트가 발화하지 않는 gated 스킬은 상한과 무관하게 들어가지 않는다',
        tier => {
            const text = render(tier);

            expect(alwaysOnNames).toHaveLength(ALWAYS_ON_COUNT);
            expect(present(text, alwaysOnNames)).toEqual(alwaysOnNames);
            expect(GATED_COUNT).toBeGreaterThan(
                FREE_TIER_GATED_SKILLS_PER_GROUP
            );
            // The prompt has no chart, so no gate fires (the same selection
            // the single technical analysis runs through `selectSkills`).
            expect(present(text, gatedNames)).toEqual([]);
        }
    );

    it('상한을 생략하면 예전과 같은 프롬프트다', () => {
        expect(buildCongressTrendPrompt('AAPL', trades, stats, catalog)).toBe(
            render('member')
        );
    });
});

describe('Korean prose punctuation (KOREAN_PROSE_STYLE)', () => {
    it('the ko prompt has no dotted or dashed Korean outside verbatim values', () => {
        expectNoDottedOrDashedKorean(
            buildCongressTrendPrompt('AAPL', trades, stats, [], 'ko')
        );
    });
});
