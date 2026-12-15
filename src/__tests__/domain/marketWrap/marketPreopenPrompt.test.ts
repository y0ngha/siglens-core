import { describe, expect, it } from 'vitest';
import { expectNoDottedOrDashedKorean } from '@/__tests__/helpers/koreanProseGuard';
import {
    ARTICLE_REVIEWER_WRITING_RULES,
    ARTICLE_WRITER_WRITING_RULES,
} from '@/domain/articleWriting/writingRules';
import {
    buildMarketPreopenPrompt,
    MARKET_PREOPEN_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenPrompt';
import {
    buildMarketPreopenReviewPrompt,
    MARKET_PREOPEN_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenReviewPrompt';
import { MARKET_WRAP_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapPrompt';
import { MARKET_WRAP_REVIEW_PROMPT_VERSION } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_PREOPEN_RESPONSE_SCHEMA,
    MARKET_WRAP_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import type { MarketWrapPreopenInput } from '@/domain/marketWrap/types';
import {
    GOOD_PREOPEN_NARRATIVE,
    PREOPEN_INPUT,
    PREOPEN_INPUT_WITH_EXPECTATIONS,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const EMPTY_PREOPEN: MarketWrapPreopenInput = {
    session: 'preopen',
    dateLabel: '12월 10일',
    earlyClose: true,
    futures: [],
    today: {
        dateLabel: '12월 10일',
        economic: [],
        earnings: [],
        exDividends: [],
    },
};

describe('pre-open prompt versions', () => {
    it.each([
        ['writer', MARKET_PREOPEN_PROMPT_VERSION],
        ['review', MARKET_PREOPEN_REVIEW_PROMPT_VERSION],
    ])('%s version is a dated revision of its own', (_name, version) => {
        expect(version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    });

    it('is a separate constant from the close versions', () => {
        expect(MARKET_WRAP_PROMPT_VERSION).toBe('2026-12-15.1');
        expect(MARKET_WRAP_REVIEW_PROMPT_VERSION).toBe('2026-12-15.1');
    });
});

describe('buildMarketPreopenPrompt', () => {
    const { system, dynamic } = buildMarketPreopenPrompt(PREOPEN_INPUT);

    it('shares the article writing rules with the close prompt', () => {
        expect(system).toContain(ARTICLE_WRITER_WRITING_RULES);
    });

    it('states the pre-open structure and topics', () => {
        for (const rule of [
            'pre-open note',
            '2 to 5 short paragraphs',
            'overnight_futures',
            'news',
            'premarket',
            'today_schedule',
            'expectations',
            '5 sentences at most',
        ]) {
            expect(system).toContain(rule);
        }
        for (const closeOnly of ['sectors_stocks', 'next_session', 'drivers']) {
            expect(system).not.toContain(closeOnly);
        }
    });

    it('states the futures, pre-market, schedule and expectations rules', () => {
        for (const rule of [
            'where the market is indicated to open',
            'Never say futures show, signal or predict how the day will end',
            'Say why only when an article in the input gives the reason',
            'Schedule times are in Korean time as the input prints them',
            'never convert a time',
            'Only a line whose source kind is futures may be described as priced in',
            '예측시장 참가자들은 ~로 봐요',
            'Never name a place to bet or trade',
            'never write 가능성이 높아요',
            '해요체',
            'Never calculate',
            'Advice of any kind',
        ]) {
            expect(system).toContain(rule);
        }
    });

    it('keeps no data in system, so the prefix is identical for every session', () => {
        for (const text of [
            '6,030.25',
            '로이터',
            '오라클',
            'a1',
            '12월 10일',
        ]) {
            expect(system).not.toContain(text);
        }
        expect(buildMarketPreopenPrompt(EMPTY_PREOPEN).system).toBe(system);
    });

    it('puts every section of the input into dynamic and ends with the data', () => {
        for (const text of [
            '## Previous session (one-line recap)',
            '12월 9일 S&P 500은 0.02% 올랐고 나스닥은 0.16% 올랐어요.',
            '- S&P 500 선물: 6,030.25 (+0.18%)',
            '- 다우 선물: 44,402.00 (-0.05%)',
            '- 오라클: 171.20달러 (+4.10%)',
            '## Today: 12월 10일',
            'Economic releases (Korean time):',
            '- 소비자물가지수: 밤 10시 30분 (한국 시간)',
            'Earnings (before the open):',
            '- 어도비: 장 시작 전',
            '[id: a1] outlet: 로이터',
        ]) {
            expect(dynamic).toContain(text);
        }
        expect(
            dynamic
                .trimEnd()
                .endsWith(
                    'summary: 로이터는 클라우드 수요가 늘어 오라클이 올랐다고 전했어요.'
                )
        ).toBe(true);
        expect(dynamic.indexOf('Write the pre-open note')).toBeLessThan(
            dynamic.indexOf('# Pre-open data')
        );
    });

    it('never prints the recap link', () => {
        expect(dynamic).not.toContain('example.com');
    });

    it('states an empty section and the early close', () => {
        const prompt = buildMarketPreopenPrompt(EMPTY_PREOPEN).dynamic;
        expect(prompt).toContain('will end early today');
        expect(prompt).toContain(
            '## Index futures, change against the previous close\n- (none)'
        );
        expect(prompt).toContain('## Pre-market movers\n- (none)');
        expect(prompt).toContain(
            '## Articles (the only sources for a cause)\n- (none)'
        );
        expect(prompt).not.toContain('Market expectations');
        expect(prompt).not.toContain('Unavailable data');
    });

    it('renders the expectations and the unavailable sources when present', () => {
        const prompt = buildMarketPreopenPrompt({
            ...PREOPEN_INPUT_WITH_EXPECTATIONS,
            missing: ['earnings'],
        }).dynamic;
        expect(prompt).toContain('## Market expectations');
        expect(prompt).toContain(
            '1월 FOMC 기준금리 (source kind: futures, as of 12월 10일): 동결 25%, 25bp 인상 75% | reflection: 대부분 가격에 반영돼 있어요'
        );
        expect(prompt).toContain('## Unavailable data');
        expect(prompt).toContain('earnings');
    });

    it('renders previous issues and the previous draft before the data', () => {
        const rewrite = buildMarketPreopenPrompt(
            PREOPEN_INPUT,
            [
                {
                    where: 1,
                    kind: 'number',
                    excerpt: '4.2%',
                    reason: 'not printed',
                },
            ],
            GOOD_PREOPEN_NARRATIVE
        ).dynamic;
        expect(rewrite).toContain('Previous draft:');
        expect(rewrite).toContain(
            '- paragraphs[1] (number): 4.2% | not printed'
        );
        expect(rewrite.indexOf('paragraphs[1]')).toBeLessThan(
            rewrite.indexOf('# Pre-open data')
        );
    });

    it('adds no issue block for an empty issue list', () => {
        expect(buildMarketPreopenPrompt(PREOPEN_INPUT, []).dynamic).toBe(
            dynamic
        );
    });

    it('teaches no middle dot or em dash next to Hangul', () => {
        expectNoDottedOrDashedKorean(system);
    });
});

describe('buildMarketPreopenReviewPrompt', () => {
    const { system, dynamic } = buildMarketPreopenReviewPrompt(
        PREOPEN_INPUT,
        GOOD_PREOPEN_NARRATIVE
    );

    it('shows the data block first and the draft last', () => {
        expect(dynamic).toContain('- 나스닥 100 선물: 21,540.50 (+0.31%)');
        expect(dynamic).toContain(`summary: ${GOOD_PREOPEN_NARRATIVE.summary}`);
        expect(dynamic).toContain(
            'paragraphs[1] (topic: premarket, sourceIds: a1)'
        );
        expect(dynamic.indexOf('# Pre-open data')).toBeLessThan(
            dynamic.indexOf('# Draft')
        );
        expect(
            dynamic
                .trimEnd()
                .endsWith(GOOD_PREOPEN_NARRATIVE.paragraphs[2].body)
        ).toBe(true);
    });

    it('states the pre-open checks and shares the reviewer writing rules', () => {
        expect(system).toContain(ARTICLE_REVIEWER_WRITING_RULES);
        for (const text of [
            'a schedule time that differs from the Korean time the data prints',
            'futures described as a forecast of how the session will go',
            'for a futures move or a pre-market mover',
            'overnight_futures, news, premarket, today_schedule, expectations',
            'Never rewrite, improve or shorten the draft',
        ]) {
            expect(system).toContain(text);
        }
    });

    it('keeps no data in system and teaches no dotted Korean', () => {
        expect(system).not.toContain('6,030.25');
        expectNoDottedOrDashedKorean(system);
    });
});

describe('MARKET_PREOPEN_RESPONSE_SCHEMA', () => {
    const topicEnum = (schema: typeof MARKET_PREOPEN_RESPONSE_SCHEMA) =>
        schema.properties.paragraphs.items.properties.topic.enum;

    it('allows exactly the pre-open topics', () => {
        expect(topicEnum(MARKET_PREOPEN_RESPONSE_SCHEMA)).toEqual([
            'overnight_futures',
            'news',
            'premarket',
            'today_schedule',
            'expectations',
        ]);
    });

    it('differs from the close schema only in the topic enum', () => {
        expect(
            MARKET_WRAP_RESPONSE_SCHEMA.properties.paragraphs.items.properties
                .topic.enum
        ).not.toEqual(topicEnum(MARKET_PREOPEN_RESPONSE_SCHEMA));
        expect(MARKET_PREOPEN_RESPONSE_SCHEMA.required).toEqual(
            MARKET_WRAP_RESPONSE_SCHEMA.required
        );
    });
});
