import {
    ARTICLE_REVIEWER_WRITING_RULES,
    ARTICLE_WRITER_WRITING_RULES,
} from '@/domain/articleWriting/writingRules';
import { describe, expect, it } from 'vitest';
import { expectNoDottedOrDashedKorean } from '@/__tests__/helpers/koreanProseGuard';
import {
    buildMarketWrapPrompt,
    MARKET_WRAP_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapPrompt';
import {
    buildMarketWrapReviewPrompt,
    MARKET_WRAP_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_WRAP_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import type { MarketWrapInput } from '@/domain/marketWrap/types';
import {
    ACTIVE_ISSUES,
    GOOD_NARRATIVE,
    WRAP_INPUT,
    WRAP_INPUT_WITH_EXPECTATIONS,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const EMPTY_INPUT: MarketWrapInput = {
    dateLabel: '12월 9일',
    earlyClose: true,
    indices: [],
    sectors: [],
    assets: [],
    treasury: [],
    releasedEvents: [],
    nextSession: {
        dateLabel: '12월 10일',
        economic: [],
        earnings: [],
        exDividends: [],
    },
    briefingSummary: null,
    newsDigest: null,
    articles: [],
};

describe('prompt versions', () => {
    it.each([
        ['writer', MARKET_WRAP_PROMPT_VERSION],
        ['review', MARKET_WRAP_REVIEW_PROMPT_VERSION],
    ])('%s version is a dated revision', (_name, version) => {
        expect(version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    });
});

describe('buildMarketWrapPrompt', () => {
    const { system, dynamic } = buildMarketWrapPrompt(WRAP_INPUT);

    it('puts every table, schedule and article of the input into dynamic', () => {
        for (const text of [
            '12월 9일',
            '- S&P 500: 6,021.63 (+0.02%)',
            '- 나스닥: 19,812.40 (+0.16%)',
            '- 러셀 2000: 2,350.12 (+1.20%)',
            '- 기술: 231.40 (+0.85%)',
            '- 금: 2,712.30 (+0.40%) [12월 9일 기준]',
            '- 미국 10년 국채 금리: 4.12% [12월 8일 기준]',
            '- 도매 재고: result 0.2%, forecast 0.3%, previous 0.4% | 예상보다 조금 낮았어요',
            '## Next trading day: 12월 10일',
            '- 소비자물가지수: 밤 10시 30분',
            '- 오라클: 장 마감 후',
            '- 코카콜라: 주당 0.51달러',
            'Market briefing: 기술주가 시장을 끌어올렸어요.',
            'News digest, main driver: 반도체 업종이 강세였어요.',
            '[id: a1] outlet: 로이터',
            'title: Oil slips as supply concerns ease',
        ]) {
            expect(dynamic).toContain(text);
        }
    });

    it('keeps no data in system, so the prefix is identical for every session', () => {
        for (const text of ['6,021.63', '로이터', '오라클', 'a1', '12월 9일']) {
            expect(system).not.toContain(text);
        }
        expect(buildMarketWrapPrompt(EMPTY_INPUT).system).toBe(system);
    });

    it('states each rule the article depends on', () => {
        for (const rule of [
            '해요체',
            '합니다체',
            'Never calculate',
            'Copy numbers exactly as the input prints them',
            'No quotation marks of any kind',
            'sourceIds',
            'only when an article in the input says so',
            'not sources',
            'Advice of any kind',
            'Predictions or promises',
            'no exclamation marks, no em dash, no middle dot',
            '3 to 6 paragraphs',
            '5 sentences at most',
            'Writing rules (Korean)',
            'drivers',
            'sectors_stocks',
            'macro',
            'next_session',
        ]) {
            expect(system).toContain(rule);
        }
    });

    it('states the sign convention and the middle-dot name rule', () => {
        expect(system).toContain('"-0.45%" becomes "0.45% 내렸어요"');
        expect(system).toContain(
            'a name containing a middle dot or an em dash is written with a space or a comma'
        );
    });

    it('ends dynamic with the data, last', () => {
        expect(
            dynamic
                .trimEnd()
                .endsWith(
                    'summary: 블룸버그는 공급 우려가 줄며 유가가 내렸다고 보도했어요.'
                )
        ).toBe(true);
        expect(dynamic.indexOf('# Session data')).toBeGreaterThan(-1);
        expect(dynamic.indexOf('Write the wrap-up')).toBeLessThan(
            dynamic.indexOf('# Session data')
        );
    });

    it('states an empty section and the early close instead of leaving them out', () => {
        const prompt = buildMarketWrapPrompt(EMPTY_INPUT).dynamic;
        expect(prompt).toContain('the regular session ended early');
        expect(prompt).toContain('## Indices\n- (none)');
        expect(prompt).toContain(
            '## Articles (the only sources for a cause)\n- (none)'
        );
    });

    it('renders previous issues before the data, with their location', () => {
        const { dynamic: rewrite } = buildMarketWrapPrompt(WRAP_INPUT, [
            {
                where: 2,
                kind: 'number',
                excerpt: '0.07%',
                reason: 'not printed',
            },
            {
                where: 'summary',
                kind: 'tone',
                excerpt: '올랐습니다',
                reason: 'use 해요체',
            },
        ]);
        expect(rewrite).toContain(
            '- paragraphs[2] (number): 0.07% | not printed'
        );
        expect(rewrite).toContain('- summary (tone): 올랐습니다 | use 해요체');
        expect(rewrite.indexOf('paragraphs[2]')).toBeLessThan(
            rewrite.indexOf('# Session data')
        );
    });

    it('adds no issue block for an empty issue list', () => {
        expect(buildMarketWrapPrompt(WRAP_INPUT, []).dynamic).toBe(dynamic);
    });

    it('teaches no middle dot or em dash next to Hangul', () => {
        expectNoDottedOrDashedKorean(system);
    });
});

describe('buildMarketWrapReviewPrompt', () => {
    const { system, dynamic } = buildMarketWrapReviewPrompt(
        WRAP_INPUT,
        GOOD_NARRATIVE
    );

    it('shows the reviewer the same data block, then the draft last', () => {
        expect(dynamic).toContain('- 나스닥: 19,812.40 (+0.16%)');
        expect(dynamic).toContain(`summary: ${GOOD_NARRATIVE.summary}`);
        expect(dynamic).toContain(
            `paragraphs[0] (topic: drivers, sourceIds: a1): ${GOOD_NARRATIVE.paragraphs[0].body}`
        );
        expect(dynamic).toContain(
            'paragraphs[1] (topic: sectors_stocks, sourceIds: none)'
        );
        expect(dynamic.indexOf('# Session data')).toBeLessThan(
            dynamic.indexOf('# Draft')
        );
        expect(
            dynamic.trimEnd().endsWith(GOOD_NARRATIVE.paragraphs[2].body)
        ).toBe(true);
    });

    it('asks for issues of every kind and forbids rewriting', () => {
        for (const kind of [
            'unsupported_fact',
            'unsourced_cause',
            'number',
            'advice_or_prediction',
            'tone',
            'writing',
            'other',
        ]) {
            expect(system).toContain(`- ${kind}:`);
        }
        expect(system).toContain('Never rewrite');
        expect(system).toContain('# Sign convention');
        expect(system).toContain('do not report an unsigned number');
        expect(system).toContain(
            '"pass" when no entry is left or every kind is none'
        );
    });

    it('keeps no data in system', () => {
        for (const text of ['6,021.63', '로이터', '오라클']) {
            expect(system).not.toContain(text);
        }
    });

    it('teaches no middle dot or em dash next to Hangul', () => {
        expectNoDottedOrDashedKorean(system);
    });
});

describe('market expectations', () => {
    const writer = buildMarketWrapPrompt(WRAP_INPUT_WITH_EXPECTATIONS);
    const reviewer = buildMarketWrapReviewPrompt(
        WRAP_INPUT_WITH_EXPECTATIONS,
        GOOD_NARRATIVE
    );

    it('prints each expectation with its source kind and as-of in the data block', () => {
        const line =
            '- 1월 FOMC 기준금리 (source kind: futures, as of 12월 10일): 동결 25%, 25bp 인상 75% | reflection: 대부분 가격에 반영돼 있어요';
        expect(writer.dynamic).toContain(line);
        expect(writer.dynamic).toContain(
            '- 1월 FOMC 기준금리 (source kind: prediction_market, as of 12월 10일): 동결 35%, 25bp 인상 65%\n'
        );
        expect(reviewer.dynamic).toContain(line);
    });

    it('prints no reflection on a non-futures line even when one is set', () => {
        const dynamic = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            expectations: [
                {
                    label: '1월 FOMC 기준금리',
                    sourceKind: 'prediction_market',
                    outcomes: '동결 35%, 25bp 인상 65%',
                    asOf: '12월 10일',
                    reflection: '대부분 가격에 반영돼 있어요',
                },
            ],
        }).dynamic;
        expect(dynamic).toContain(
            '(source kind: prediction_market, as of 12월 10일): 동결 35%, 25bp 인상 65%\n'
        );
        expect(dynamic).not.toContain('reflection:');
        expect(dynamic).not.toContain('대부분 가격에 반영돼 있어요');
    });

    it('renders an input without expectations exactly as before', () => {
        const plain = buildMarketWrapPrompt(WRAP_INPUT).dynamic;
        expect(plain).not.toContain('Market expectations');
        expect(
            buildMarketWrapPrompt({ ...WRAP_INPUT, expectations: [] }).dynamic
        ).toBe(plain);
        expect(plain).toContain(
            '## Economic releases of the session\nRule: these releases came out during the session'
        );
    });

    it('writer rules: only futures is priced in, prediction markets are participants views', () => {
        for (const rule of [
            'Only a line whose source kind is futures may be described as priced in',
            '예측시장 참가자들은 ~로 봐요',
            'Never call it priced in, and never use 반영 or 선반영 for it',
            'Copy the probabilities exactly as the line prints them',
            'Never add, subtract, average or merge probabilities',
            'expectations: what markets expect',
            'write no expectations paragraph',
            'never uses reported-speech words',
        ]) {
            expect(writer.system).toContain(rule);
        }
    });

    it('reviewer rules: priced-in wording on a non-futures line is an unsupported_fact', () => {
        expect(reviewer.system).toContain(
            'a line whose source kind is not futures described as priced in'
        );
        expect(reviewer.system).toContain(
            'a prediction_market line not written as what participants of that market expect'
        );
        expect(reviewer.system).toContain('is not an unsourced_cause');
        const unsupported = reviewer.system
            .split('\n')
            .find(line => line.startsWith('- unsupported_fact:'));
        expect(unsupported).toContain('not futures described as priced in');
    });

    it('tells the writer the summary is a gist and the sectors paragraph is selective', () => {
        expect(writer.system).toContain('It is a gist, not a copy');
        expect(writer.system).toContain(
            'Name at most 3 rising and 3 falling sectors'
        );
        expect(writer.system).toContain(
            'Do not restate every number of the tables'
        );
        expect(reviewer.system).toContain(
            'a summary sentence that repeats a paragraph sentence'
        );
        expect(reviewer.system).toContain(
            'instead of naming the 2 or 3 biggest gainers and losers'
        );
    });

    it('tells the writer each topic appears once', () => {
        expect(writer.system).toContain('Each topic appears once');
        expect(writer.system).not.toContain('a topic may take two paragraphs');
    });

    it('both prompts carry the shared writing rules', () => {
        expect(writer.system).toContain(ARTICLE_WRITER_WRITING_RULES);
        expect(reviewer.system).toContain(ARTICLE_REVIEWER_WRITING_RULES);
    });

    it('keeps the rules in system, not in dynamic, and bumps both versions together', () => {
        expect(writer.dynamic).not.toContain('Only a line whose source kind');
        expect(MARKET_WRAP_PROMPT_VERSION).toBe('2026-12-24.1');
        expect(MARKET_WRAP_REVIEW_PROMPT_VERSION).toBe('2026-12-24.1');
    });
});

describe('response schemas', () => {
    it('the writer schema requires summary and typed paragraphs, and nothing else', () => {
        expect(MARKET_WRAP_RESPONSE_SCHEMA.required).toEqual([
            'summary',
            'paragraphs',
        ]);
        const item = MARKET_WRAP_RESPONSE_SCHEMA.properties.paragraphs.items;
        expect(item.required).toEqual(['topic', 'body', 'sourceIds']);
        expect(item.additionalProperties).toBe(false);
        expect(item.properties.topic.enum).toEqual([
            'drivers',
            'sectors_stocks',
            'news',
            'macro',
            'expectations',
            'next_session',
        ]);
    });

    it('the review schema asks for the issues before the verdict and the reason before the kind', () => {
        const { properties, required } = MARKET_WRAP_REVIEW_RESPONSE_SCHEMA;
        const item = properties.issues.items;
        const entryOrder = ['where', 'excerpt', 'reason', 'kind'];

        expect(Object.keys(properties)).toEqual(['issues', 'verdict']);
        expect(required).toEqual(['issues', 'verdict']);
        expect(Object.keys(item.properties)).toEqual(entryOrder);
        expect(item.required).toEqual(entryOrder);
    });

    it('the review schema allows every issue kind, and none for an entry taken back', () => {
        const item = MARKET_WRAP_REVIEW_RESPONSE_SCHEMA.properties.issues.items;
        expect(item.properties.kind.enum).toEqual([
            'unsupported_fact',
            'unsourced_cause',
            'number',
            'advice_or_prediction',
            'tone',
            'writing',
            'other',
            'none',
        ]);
        expect(item.properties.where.enum).toEqual([
            'summary',
            '0',
            '1',
            '2',
            '3',
            '4',
            '5',
        ]);
    });
});

describe('missing data channel', () => {
    const plain = buildMarketWrapPrompt(WRAP_INPUT).dynamic;
    const withMissing = buildMarketWrapPrompt({
        ...WRAP_INPUT,
        missing: ['earnings', 'ex_dividend'],
    }).dynamic;

    it('renders an input without missing, or with an empty list, byte-identical to before', () => {
        expect(plain).not.toContain('Unavailable data');
        expect(
            buildMarketWrapPrompt({ ...WRAP_INPUT, missing: [] }).dynamic
        ).toBe(plain);
        expect(
            buildMarketWrapReviewPrompt(
                { ...WRAP_INPUT, missing: [] },
                GOOD_NARRATIVE
            ).dynamic
        ).toBe(buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).dynamic);
    });

    it('prints an Unavailable data line with the names, for writer and reviewer', () => {
        expect(withMissing).toContain(
            '## Unavailable data (could not be loaded: unknown, not none)\nearnings, ex_dividend\n'
        );
        expect(
            buildMarketWrapReviewPrompt(
                { ...WRAP_INPUT, missing: ['treasury'] },
                GOOD_NARRATIVE
            ).dynamic
        ).toContain('Unavailable data');
    });

    it('tells the writer never to claim nothing is scheduled for an unavailable source', () => {
        const { system } = buildMarketWrapPrompt(WRAP_INPUT);
        expect(system).toContain('"Unavailable data" section');
        expect(system).toContain('unknown, not none');
        expect(system).toContain('Never write that something is not scheduled');
    });

    it('tells the reviewer to flag a none-scheduled claim as unsupported_fact', () => {
        const { system } = buildMarketWrapReviewPrompt(
            WRAP_INPUT,
            GOOD_NARRATIVE
        );
        const unsupported = system
            .split('\n')
            .find(line => line.startsWith('- unsupported_fact:'));
        expect(unsupported).toContain('Unavailable data');
        expect(unsupported).toContain('"none scheduled"');
        expect(unsupported).toContain(
            'a source that is not listed there (for example no economic release when only earnings is unavailable) is not this issue'
        );
    });
});

describe('pipeline, active-issue and outlet rules', () => {
    it('the writer never mentions unloaded data and the old allowance is gone', () => {
        const { system } = buildMarketWrapPrompt(WRAP_INPUT);
        expect(system).toContain('# Never expose the data pipeline');
        expect(system).toContain(
            'never mention that anything could not be loaded'
        );
        expect(system).not.toContain('only when it matters to the reader');
    });

    it('the writer rules cover active issues and aggregator outlets', () => {
        const { system } = buildMarketWrapPrompt(WRAP_INPUT);
        expect(system).toContain('# Active issues');
        expect(system).toContain('contradicts');
        expect(system).toContain('Never restate it verbatim');
        expect(system).toContain('# Naming an outlet');
        expect(system).toContain('Naver News');
    });

    it('the reviewer checks pipeline wording, issue consistency and outlets', () => {
        const { system } = buildMarketWrapReviewPrompt(
            WRAP_INPUT,
            GOOD_NARRATIVE
        );
        expect(system).toContain(
            '# Pipeline wording, active issues and outlets'
        );
        expect(system).toContain('exposes the data pipeline');
        expect(system).toContain('actual figure equal to the estimate');
        expect(system).toContain('aggregator or portal');
    });

    it('the active-issues data rule tells the writer not to contradict a table', () => {
        const { dynamic } = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            activeIssues: ACTIVE_ISSUES,
        });
        expect(dynamic).toContain('never against a table');
        expect(dynamic).toContain('never restate its summary verbatim');
    });
});

describe('rewrite instruction', () => {
    const issues = [
        {
            where: 1 as const,
            kind: 'writing' as const,
            excerpt: '가',
            reason: 'r',
        },
    ];

    it('tells the writer to fix only the flagged spots and keep every other fact', () => {
        const { system, dynamic } = buildMarketWrapPrompt(
            WRAP_INPUT,
            issues,
            GOOD_NARRATIVE
        );
        expect(system).toContain('change only the flagged spots');
        expect(system).toContain(
            'Keep every other fact, figure and source of the previous draft'
        );
        expect(dynamic).toContain('Previous draft:');
        expect(dynamic).toContain(`summary: ${GOOD_NARRATIVE.summary}`);
        expect(dynamic.indexOf('Previous draft:')).toBeLessThan(
            dynamic.indexOf('Problems found')
        );
    });

    it('states the contrast rule in the writer system prompt', () => {
        expect(buildMarketWrapPrompt(WRAP_INPUT).system).toContain(
            'Up versus down is not a kind'
        );
    });
});
