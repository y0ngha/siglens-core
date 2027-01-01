import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');
vi.mock('@/infrastructure/skills/loader');

import {
    emptyReply,
    expectRejectedReplies,
    expectStaleStates,
    parseStored,
} from '../../helpers/handoff';
import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { completeAnalysisHandoff } from '@/application/market/analysisHandoff';
import { prepareNewsHandoff } from '@/application/news/newsHandoff';
import { runNewsAnalysis } from '@/application/news/runNewsAnalysis';
import type { NewsHandoffOptions } from '@/application/news/types';
import { NEWS_RESPONSE_SCHEMA } from '@/domain/analysis/responseSchemas';
import type { EnrichedNewsItem, Skill } from '@/domain/types';
import { NEWS_PROMPT_TEMPLATE_VERSION } from '@/infrastructure/cache/config';
import { loadSkillsCached } from '@/infrastructure/skills/loader';

const mockCallAnalysisAi = callAnalysisAi as Mock;
const mockLoadSkillsCached = loadSkillsCached as Mock;

const item = (
    id: string,
    source: string,
    publishedAt: string
): EnrichedNewsItem => ({
    id,
    symbol: 'AAPL',
    source,
    url: `https://example.test/${id}`,
    publishedAt,
    titleEn: `Apple news ${id}`,
    bodyEn: `Body of ${id}.`,
    card: {
        titleKo: `애플 뉴스 ${id}`,
        bodyKo: `본문 ${id}`,
        summaryKo: `요약 ${id}`,
        sentiment: 'bullish',
        category: 'product',
        priceImpact: 'high',
    },
});

const newsSkill: Skill = {
    name: 'News Guide',
    description: 'How to read news',
    category: 'news',
    indicators: [],
    confidenceWeight: 0.8,
    content: 'Weigh the source.',
    gating: { tier: 'always_on' },
};

/** Every article labelled, so the same options also drive `runNewsAnalysis`. */
type LabelledOptions = NewsHandoffOptions & { news: EnrichedNewsItem[] };

const OPTIONS: LabelledOptions = {
    symbol: 'AAPL',
    companyName: 'Apple Inc.',
    tier: 'member',
    news: [
        item('a', 'Reuters', '2026-12-20T10:00:00Z'),
        item('b', 'Bloomberg', '2026-12-21T10:00:00Z'),
    ],
    upcomingCalendar: [],
};

// No `overallSentiment`: the fallback derived from the articles fills it.
const REPLY = {
    currentDriverKo: '신제품 기대가 이어져요. [#1]',
    keyEventsKo: ['발표가 있었어요. [#2]', '주문이 늘었어요. [#1]'],
    upcomingEventsKo: ['행사가 예정돼 있어요. [#2]'],
};
const REPLY_TEXT = JSON.stringify(REPLY);

async function prepare(options: NewsHandoffOptions = OPTIONS) {
    const handoff = await prepareNewsHandoff(options);
    if (handoff.status !== 'ready') throw new Error('expected a handoff');
    return handoff;
}

describe('news handoff', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: false,
        });
        mockCallAnalysisAi.mockResolvedValue(REPLY_TEXT);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ['no skill', []],
        ['an always-on skill', [newsSkill]],
    ])(
        'ja, %s: exempts amounts in Japanese units from the $1.2B rule',
        async (_name, skills) => {
            mockLoadSkillsCached.mockResolvedValue({
                skills,
                skillsDegraded: false,
            });
            const handoff = await prepare({ ...OPTIONS, locale: 'ja' });
            expect(handoff.system.includes(newsSkill.content)).toBe(
                skills.length > 0
            );
            // The reminder and the system contract would otherwise ask for $1.2B.
            const exempt =
                'with one of the units 兆, 億, 万, or with a currency name (ドル, ';
            expect(handoff.system).toContain(exempt);
            expect(handoff.prompt).toContain(exempt);
        }
    );

    it.each(['ko', 'en'] as const)(
        '%s: hands out the messages runNewsAnalysis sends and finishes the reply the same way',
        async locale => {
            const options = { ...OPTIONS, locale };
            const run = await runNewsAnalysis({
                ...options,
                modelId: 'gemini-3.5-flash-lite',
                cache: null,
            });
            const handoff = await prepare(options);

            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.prompt);
            expect(handoff.responseSchema).toBe(sent.responseSchema);
            expect(handoff.promptVersion).toBe(NEWS_PROMPT_TEMPLATE_VERSION);
            const completed = completeAnalysisHandoff(
                handoff.state,
                REPLY_TEXT
            );
            if (run.status !== 'done') throw new Error('expected done');
            expect(completed).toEqual({
                status: 'done',
                kind: 'news',
                result: run.result,
            });
            expect(JSON.stringify(completed)).toContain(
                JSON.stringify(run.result)
            );
            expect(run.result.overallSentiment).toBe('bullish');
            expect(run.result.keyEventsKo[0]).toContain('Bloomberg');
        }
    );

    it('says so when the skill catalog failed to load, and calls no model', async () => {
        mockLoadSkillsCached.mockResolvedValue({
            skills: [],
            skillsDegraded: true,
        });
        await expect(prepare()).resolves.toMatchObject({
            skillsDegraded: true,
        });
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('takes fresh articles no model has labelled and cites them by their number', async () => {
        const { card: _card, ...fresh } = item(
            'c',
            'Yonhap',
            '2026-12-22T10:00:00Z'
        );
        const handoff = await prepare({
            ...OPTIONS,
            news: [fresh, ...OPTIONS.news],
        });
        expect(handoff.prompt).toContain(
            '[1] Apple news c\n    Source: Yonhap | Published: 2026-12-22T10:00:00Z (5h ago)\n    NOT LABELLED\n    Text: Body of c.'
        );
        const completed = completeAnalysisHandoff(handoff.state, REPLY_TEXT);
        if (completed.status !== 'done' || completed.kind !== 'news')
            throw new Error('expected done');
        // `[#1]` now names the fresh article, `[#2]` the first labelled one.
        expect(completed.result.keyEventsKo[0]).toContain('Reuters');
        expect(completed.result.keyEventsKo[1]).toContain('Yonhap');
        // The sentiment the reply left out comes from the labelled articles.
        expect(completed.result.overallSentiment).toBe('bullish');
    });

    it('falls back to a neutral sentiment when no article is labelled', async () => {
        const { card: _card, ...fresh } = OPTIONS.news[0];
        const { state } = await prepare({ ...OPTIONS, news: [fresh] });
        expect(completeAnalysisHandoff(state, REPLY_TEXT)).toMatchObject({
            result: { overallSentiment: 'neutral' },
        });
    });

    it('returns no_news without loading anything', async () => {
        await expect(
            prepareNewsHandoff({ ...OPTIONS, news: [] })
        ).resolves.toEqual({
            status: 'error',
            code: 'no_news',
            error: 'No news to analyze',
        });
        expect(mockLoadSkillsCached).not.toHaveBeenCalled();
        expect(mockCallAnalysisAi).not.toHaveBeenCalled();
    });

    it('stores only what finishing needs: a change needs a new HANDOFF_STATE_VERSION', async () => {
        const stored = parseStored((await prepare()).state);
        expect(stored).toMatchObject({ stateVersion: 3, kind: 'news' });
        expect(stored.completion).toEqual({
            citations: {
                articles: [
                    {
                        source: 'Reuters',
                        publishedAt: '2026-12-20T10:00:00Z',
                    },
                    {
                        source: 'Bloomberg',
                        publishedAt: '2026-12-21T10:00:00Z',
                    },
                ],
                locale: 'ko',
                currency: 'USD',
            },
            fallbackSentiment: 'bullish',
        });
    });

    it('refuses a reply it cannot use', async () => {
        const { state } = await prepare();
        expect(emptyReply(NEWS_RESPONSE_SCHEMA)).toHaveProperty(
            'currentDriverKo',
            ''
        );
        expectRejectedReplies(
            state,
            NEWS_RESPONSE_SCHEMA,
            REPLY,
            'currentDriverKo'
        );
    });

    it('refuses a state it cannot finish', async () => {
        const { state } = await prepare();
        expectStaleStates(state, REPLY_TEXT, {
            kind: 'options',
            completion: {},
        });
        const stored = parseStored(state);
        // Each case is refused by one check only.
        for (const completion of [
            { ...stored.completion, citations: {} },
            { ...stored.completion, fallbackSentiment: undefined },
        ]) {
            expect(
                completeAnalysisHandoff(
                    JSON.stringify({ ...stored, completion }),
                    REPLY_TEXT
                )
            ).toEqual({ status: 'stale_state' });
        }
    });

    it('names the symbol when there is no company name, as runNewsAnalysis does', async () => {
        const { companyName: _omitted, ...options } = OPTIONS;
        await runNewsAnalysis({
            ...options,
            modelId: 'gemini-3.5-flash-lite',
            cache: null,
        });
        const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
        expect((await prepare(options)).prompt).toBe(sent.prompt);
    });

    it('keeps backticks inside a string field', async () => {
        const { state } = await prepare();
        const text = '앞 ``` x ``` 뒤';
        const completed = completeAnalysisHandoff(
            state,
            JSON.stringify({ ...REPLY, currentDriverKo: text })
        );
        expect(completed).toMatchObject({
            status: 'done',
            result: { currentDriverKo: text },
        });
    });

    it.each([
        ['only empty entries', { currentDriverKo: '', keyEventsKo: [{}] }],
        ['only blank texts', { currentDriverKo: ' ', keyEventsKo: ['  '] }],
        [
            'only article markers',
            { currentDriverKo: '', keyEventsKo: ['[#1]'] },
        ],
    ])('refuses a reply with %s', async (_name, override) => {
        const { state } = await prepare();
        expect(
            completeAnalysisHandoff(
                state,
                JSON.stringify({ ...REPLY, ...override })
            )
        ).toEqual({
            status: 'invalid_answer',
            reason: expect.stringContaining('holds no analysis'),
        });
    });

    const EVERY_OPTION: LabelledOptions = {
        ...OPTIONS,
        upcomingCalendar: [
            {
                symbol: 'AAPL',
                earningsDate: '2027-01-28',
                epsActual: null,
                epsEstimated: 2.4,
                revenueActual: null,
                revenueEstimated: 120_000_000_000,
                lastUpdated: '2026-12-20',
            },
        ],
        macroCalendar: [
            {
                date: '2026-12-29 13:30:00',
                event: 'US CPI',
                impact: 'High',
                estimate: 2.9,
                previous: 2.8,
                actual: null,
                unit: '%',
            },
        ],
        now: new Date('2026-12-23T01:00:00Z'),
        marketContext: {
            events: [
                {
                    label: 'FOMC 금리 결정',
                    at: '2026-12-24T19:00:00Z',
                    sourceKind: 'futures',
                    outcomes: [
                        { name: '동결', prob: 0.25 },
                        { name: '25bp 인하', prob: 0.75 },
                    ],
                },
            ],
        },
        currency: 'KRW',
        locale: 'en',
    };

    it.each([
        ['a fund', { instrumentKind: 'fund' as const }],
        [
            'a crypto asset, which ignores the fund framing',
            {
                assetClass: 'crypto' as const,
                instrumentKind: 'fund' as const,
            },
        ],
    ])(
        'forwards every option that shapes the prompt of %s',
        async (_name, override) => {
            const options = { ...EVERY_OPTION, ...override };
            mockLoadSkillsCached.mockResolvedValue({
                skills: [newsSkill],
                skillsDegraded: false,
            });
            const run = await runNewsAnalysis({
                ...options,
                modelId: 'gemini-3.5-flash-lite',
                cache: null,
            });
            const handoff = await prepare(options);

            const [sent] = mockCallAnalysisAi.mock.calls.at(-1) ?? [];
            expect(handoff.system).toBe(sent.system);
            expect(handoff.prompt).toBe(sent.prompt);
            if (run.status !== 'done') throw new Error('expected done');
            expect(completeAnalysisHandoff(handoff.state, REPLY_TEXT)).toEqual({
                status: 'done',
                kind: 'news',
                result: run.result,
            });
        }
    );
});
