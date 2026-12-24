import { describe, expect, it } from 'vitest';
import {
    checkMarketWrapDraft,
    negativeMagnitudes,
} from '@/domain/marketWrap/checkMarketWrapDraft';
import {
    buildMarketPreopenKrPrompt,
    MARKET_PREOPEN_KR_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenKrPrompt';
import {
    buildMarketPreopenKrReviewPrompt,
    MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import {
    buildMarketPreopenPrompt,
    MARKET_PREOPEN_PROMPT_VERSION,
} from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenReviewPrompt } from '@/domain/marketWrap/marketPreopenReviewPrompt';
import {
    buildMarketWrapKrPrompt,
    MARKET_WRAP_KR_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapKrPrompt';
import {
    buildMarketWrapKrReviewPrompt,
    MARKET_WRAP_KR_REVIEW_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import {
    buildMarketWrapPrompt,
    MARKET_WRAP_PROMPT_VERSION,
} from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    KR_REVIEW_SCHEDULE,
    KR_WRITER_SCHEDULE,
    REVIEW_TONE_WRITING_KINDS,
} from '@/domain/marketWrap/marketWrapSharedRules';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import {
    GOOD_KR_NARRATIVE,
    GOOD_KR_PREOPEN_NARRATIVE,
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

describe('Korean prompt versions', () => {
    it('are their own constants, apart from the U.S. ones', () => {
        expect(MARKET_WRAP_KR_PROMPT_VERSION).toBe('2026-12-24.1');
        expect(MARKET_WRAP_KR_REVIEW_PROMPT_VERSION).toBe('2026-12-24.1');
        expect(MARKET_PREOPEN_KR_PROMPT_VERSION).toBe('2026-12-24.2');
        expect(MARKET_PREOPEN_KR_REVIEW_PROMPT_VERSION).toBe('2026-12-24.2');
        expect(MARKET_WRAP_PROMPT_VERSION).toBe('2026-12-24.1');
        expect(MARKET_PREOPEN_PROMPT_VERSION).toBe('2026-12-24.2');
    });
});

describe('the Korean close writer prompt', () => {
    const prompt = buildMarketWrapKrPrompt(KR_WRAP_INPUT);

    it('is the one buildMarketWrapPrompt returns for market kr', () => {
        expect(buildMarketWrapPrompt(KR_WRAP_INPUT)).toEqual(prompt);
    });

    it('names the Korean market, the 해요체 register and the topic order', () => {
        expect(prompt.system).toContain('Korean stock market (KRX');
        expect(prompt.system).toContain('해요체');
        expect(prompt.system).toContain('No quotation marks of any kind');
        expect(prompt.system).toContain('no middle dot (·)');
        expect(prompt.system).toContain('sectors_stocks');
        expect(prompt.system).toContain('the next KRX trading day');
        expect(prompt.system).not.toContain('Treasury yields and other assets');
    });

    it('pins the investor-flow, exchange-rate and U.S. overnight rules', () => {
        expect(prompt.system).toContain('순매수');
        expect(prompt.system).toContain(
            '"-3,200억원" becomes "3,200억원 순매도"'
        );
        expect(prompt.system).toContain(
            'rate that rose means the won is weaker'
        );
        expect(prompt.system).toContain(
            'It is never a reason for a Korean move'
        );
    });

    it('keeps the grounded-number, cause and expectation rules', () => {
        expect(prompt.system).toContain('Never calculate.');
        expect(prompt.system).toContain('# Causes');
        expect(prompt.system).toContain(
            'Only a line whose source kind is futures'
        );
        expect(prompt.system).toContain('Never name a place to bet or trade');
    });

    it('prints the Korean sections and the venue in the data block', () => {
        const data = renderMarketWrapInput(KR_WRAP_INPUT);
        expect(prompt.dynamic).toContain(data);
        expect(data).toContain(
            'Session: 12월 11일 (KRX), a regular full session.'
        );
        expect(data).toContain(
            '## KOSPI 200 futures, change against the previous close'
        );
        expect(data).toContain(
            '## Net buying by investor group (negative: net selling)'
        );
        expect(data).toContain('- 외국인: +2,150억원');
        expect(data).toContain('## Exchange rates');
        expect(data).toContain(
            '## U.S. session overnight (context only; not a source for a cause)'
        );
    });

    it('feeds a rewrite the previous draft and its problems', () => {
        const rewrite = buildMarketWrapKrPrompt(
            KR_WRAP_INPUT,
            [{ where: 0, kind: 'number', excerpt: 'x', reason: 'y' }],
            GOOD_KR_NARRATIVE
        );
        expect(rewrite.system).toBe(prompt.system);
        expect(rewrite.dynamic).toContain('Previous draft:');
        expect(rewrite.dynamic).toContain(
            'Problems found in the previous draft'
        );
    });
});

describe('the Korean pre-open writer prompt', () => {
    const prompt = buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT);

    it('is the one buildMarketPreopenPrompt returns for market kr', () => {
        expect(buildMarketPreopenPrompt(KR_PREOPEN_INPUT)).toEqual(prompt);
    });

    it('heads the futures table as KOSPI 200 futures, and keeps the U.S. heading', () => {
        expect(renderMarketWrapPreopenInput(KR_PREOPEN_INPUT)).toContain(
            '## KOSPI 200 futures, change against the previous close'
        );
        expect(renderMarketWrapPreopenInput(KR_PREOPEN_INPUT)).not.toContain(
            'Index futures'
        );
    });

    it('is about the 09:00 open, KOSPI 200 futures and Korean time', () => {
        expect(prompt.system).toContain('opens at 09:00 Korean time');
        expect(prompt.system).toContain('KOSPI 200 futures');
        expect(prompt.system).toContain('never convert a time');
        expect(prompt.system).toContain('overnight_futures');
        expect(prompt.system).toContain('# Futures');
        expect(prompt.system).toContain('순매도');
    });

    it('prints the pre-open Korean sections and never the recap url', () => {
        const data = renderMarketWrapPreopenInput(KR_PREOPEN_INPUT);
        expect(data).toContain(
            'Session: 12월 11일 (KRX), the regular session has not opened yet.'
        );
        expect(data).toContain('## U.S. session overnight');
        expect(data).toContain('## Exchange rates');
        expect(data).toContain(
            '## Net buying of the previous session by investor group'
        );
        expect(data).not.toContain('example.com');
    });
});

describe('rules shared by all eight market-wrap prompts', () => {
    const writers = [
        buildMarketWrapPrompt(WRAP_INPUT),
        buildMarketPreopenPrompt(PREOPEN_INPUT),
        buildMarketWrapKrPrompt(KR_WRAP_INPUT),
        buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT),
    ];
    const reviewers = [
        buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE),
        buildMarketPreopenReviewPrompt(PREOPEN_INPUT, GOOD_PREOPEN_NARRATIVE),
        buildMarketWrapKrReviewPrompt(KR_WRAP_INPUT, GOOD_KR_NARRATIVE),
        buildMarketPreopenKrReviewPrompt(
            KR_PREOPEN_INPUT,
            GOOD_KR_PREOPEN_NARRATIVE
        ),
    ];

    it.each(writers.map((prompt, i) => [i, prompt] as const))(
        'writer %i hides the pipeline, guards active issues and outlets',
        (_i, prompt) => {
            expect(prompt.system).toContain('# Never expose the data pipeline');
            expect(prompt.system).toContain('# Active issues');
            expect(prompt.system).toContain('# Naming an outlet');
            expect(prompt.system).not.toContain(
                'only when it matters to the reader'
            );
        }
    );

    it.each(reviewers.map((prompt, i) => [i, prompt] as const))(
        'reviewer %i checks pipeline wording, issue consistency and outlets',
        (_i, prompt) => {
            expect(prompt.system).toContain(
                '# Pipeline wording, active issues and outlets'
            );
        }
    );

    it.each(reviewers.map((prompt, i) => [i, prompt] as const))(
        'reviewer %i blocks only register, hype and exclamation marks as tone',
        (_i, prompt) => {
            expect(prompt.system).toContain(REVIEW_TONE_WRITING_KINDS);
            expect(prompt.system).not.toContain('an em dash, a middle dot');
            expect(prompt.system).not.toContain(
                'also inflated, filler or hedging wording'
            );
        }
    );

    it.each(reviewers.map((prompt, i) => [i, prompt] as const))(
        'reviewer %i does not report a none claim about a loaded source',
        (_i, prompt) => {
            const unsupported = prompt.system
                .split('\n')
                .find(line => line.startsWith('- unsupported_fact:'));
            expect(unsupported).toContain(
                'a source that is not listed there (for example no economic release when only earnings is unavailable) is not this issue'
            );
        }
    );

    it.each(reviewers.map((prompt, i) => [i, prompt] as const))(
        'reviewer %i lets standout rows and attributed news items stand',
        (_i, prompt) => {
            expect(prompt.system).toContain(
                'Naming the rows that stood out with their figures'
            );
            expect(prompt.system).toContain(
                'items on different subjects need no connective'
            );
        }
    );

    it.each(reviewers.map((prompt, i) => [i, prompt] as const))(
        'reviewer %i takes a printed table figure as supported whatever the sourceIds',
        (_i, prompt) => {
            expect(prompt.system).toContain(
                "is supported by that table, whatever the paragraph's sourceIds"
            );
            expect(prompt.system).toContain(
                'Never report a printed table figure because the cited article does not print it'
            );
        }
    );

    it('only the Korean prompts carry the schedule-paragraph rule', () => {
        for (const prompt of [
            writers[2],
            writers[3],
            reviewers[2],
            reviewers[3],
        ]) {
            expect(prompt.system).toContain('# Schedule paragraphs');
        }
        for (const prompt of [
            writers[0],
            writers[1],
            reviewers[0],
            reviewers[1],
        ]) {
            expect(prompt.system).not.toContain('# Schedule paragraphs');
        }
        expect(writers[2].system).toContain(
            'consist only of the exchange rate'
        );
        expect(reviewers[3].system).toContain('holds only the exchange rate');
    });
});

describe('the Korean reviewer prompts', () => {
    it('close: judges flows, exchange rate direction and the overnight context', () => {
        const prompt = buildMarketWrapReviewPrompt(
            KR_WRAP_INPUT,
            GOOD_KR_NARRATIVE
        );
        expect(prompt).toEqual(
            buildMarketWrapKrReviewPrompt(KR_WRAP_INPUT, GOOD_KR_NARRATIVE)
        );
        expect(prompt.system).toContain('Korean market (KRX) session data');
        expect(prompt.system).toContain('Report 순매수 for a printed minus');
        expect(prompt.system).toContain(
            'check only its direction, amount and market against the rows'
        );
        expect(prompt.system).toContain('a rate that rose means a weaker won');
        expect(prompt.system).toContain('이번에도');
        expect(prompt.dynamic).toContain('# Draft');
        expect(prompt.dynamic).toContain(
            'paragraphs[0] (topic: drivers, sourceIds: k1)'
        );
    });

    it('pre-open: judges times and the overnight context', () => {
        const prompt = buildMarketPreopenReviewPrompt(
            KR_PREOPEN_INPUT,
            GOOD_KR_PREOPEN_NARRATIVE
        );
        expect(prompt).toEqual(
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            )
        );
        expect(prompt.system).toContain('Korean market (KRX) pre-open data');
        expect(prompt.system).toContain(
            'a schedule time that differs from the Korean time'
        );
        expect(prompt.dynamic).toContain('# Pre-open data');
    });
});

describe('the U.S. prompts do not change for a market-less or us input', () => {
    it('close: market us renders the same prompts as no market', () => {
        const us = { ...WRAP_INPUT, market: 'us' as const };
        expect(buildMarketWrapPrompt(us).system).toBe(
            buildMarketWrapPrompt(WRAP_INPUT).system
        );
        expect(buildMarketWrapPrompt(us).dynamic.replace('', '')).toBe(
            buildMarketWrapPrompt(WRAP_INPUT).dynamic
        );
        expect(buildMarketWrapReviewPrompt(us, GOOD_NARRATIVE)).toEqual(
            buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE)
        );
    });

    it('pre-open: market us renders the same prompts as no market', () => {
        const us = { ...PREOPEN_INPUT, market: 'us' as const };
        expect(buildMarketPreopenPrompt(us)).toEqual(
            buildMarketPreopenPrompt(PREOPEN_INPUT)
        );
        expect(
            buildMarketPreopenReviewPrompt(us, GOOD_PREOPEN_NARRATIVE)
        ).toEqual(
            buildMarketPreopenReviewPrompt(
                PREOPEN_INPUT,
                GOOD_PREOPEN_NARRATIVE
            )
        );
    });
});

describe('checkMarketWrapDraft on Korean input', () => {
    it('accepts a draft whose numbers the Korean input prints', () => {
        expect(checkMarketWrapDraft(GOOD_KR_NARRATIVE, KR_WRAP_INPUT)).toEqual({
            ok: true,
            issues: [],
        });
        expect(
            checkMarketWrapDraft(GOOD_KR_PREOPEN_NARRATIVE, KR_PREOPEN_INPUT)
        ).toEqual({ ok: true, issues: [] });
    });

    it('grounds a flow amount and an exchange-rate move, and flags a number the input lacks', () => {
        const narrative = {
            ...GOOD_KR_NARRATIVE,
            paragraphs: GOOD_KR_NARRATIVE.paragraphs.map((paragraph, index) =>
                index === 2
                    ? { ...paragraph, body: '원/달러 환율은 0.77% 올랐어요.' }
                    : paragraph
            ),
        };
        const issues = checkMarketWrapDraft(narrative, KR_WRAP_INPUT).issues;
        expect(issues.map(issue => [issue.kind, issue.excerpt])).toEqual([
            ['number', '0.77%'],
        ]);
    });
});

describe('the investor-flow direction check', () => {
    const withBody = (body: string) => ({
        ...GOOD_KR_NARRATIVE,
        paragraphs: GOOD_KR_NARRATIVE.paragraphs.map((paragraph, index) =>
            index === 0 ? { ...paragraph, body } : paragraph
        ),
    });
    const flowIssues = (body: string) =>
        checkMarketWrapDraft(withBody(body), KR_WRAP_INPUT).issues.filter(
            issue => issue.kind === 'unsupported_fact'
        );

    it('flags 순매수 beside an amount the input prints negative', () => {
        const issues = flowIssues(
            '코스피는 0.62% 올랐어요. 기관은 980억원 순매수했어요.'
        );
        expect(issues).toHaveLength(1);
        expect(issues[0].reason).toContain('negative');
        expect(issues[0].where).toBe(0);
    });

    it('flags 순매도 beside an amount the input prints positive', () => {
        const issues = flowIssues(
            '코스피는 0.62% 올랐어요. 외국인은 순매도 2,150억원을 기록했어요.'
        );
        expect(issues).toHaveLength(1);
        expect(issues[0].reason).toContain('positive');
    });

    it('accepts the matching word, across clauses of one sentence', () => {
        expect(
            flowIssues(
                '외국인은 2,150억원 순매수했고, 기관은 980억원 순매도했어요, 개인은 1,170억원 순매도했어요.'
            )
        ).toEqual([]);
    });

    it('gives an amount between two words to the nearer one', () => {
        expect(
            flowIssues('외국인은 순매수했고 기관은 980억원 순매도했어요.')
        ).toEqual([]);

        const issues = flowIssues(
            '외국인은 순매도했고 기관은 980억원 순매수했어요.'
        );
        expect(issues).toHaveLength(1);
        expect(issues[0].reason).toContain('not 순매수');
    });

    it('leaves an amount no row prints, and a row printed with both signs, to other checks', () => {
        expect(flowIssues('외국인은 777억원 순매도했어요.')).toEqual([]);
        const both = {
            ...KR_WRAP_INPUT,
            investorFlows: [
                {
                    label: '외국인',
                    value: '+500억원',
                    changePct: null,
                    note: null,
                },
                {
                    label: '기관',
                    value: '-500억원',
                    changePct: null,
                    note: null,
                },
            ],
        };
        const narrative = withBody('외국인은 500억원 순매도했어요.');
        expect(
            checkMarketWrapDraft(narrative, both).issues.filter(
                issue => issue.kind === 'unsupported_fact'
            )
        ).toEqual([]);
    });

    it('does nothing without investor flows in the input', () => {
        const narrative = withBody('기관은 980억원 순매수했어요.');
        expect(
            checkMarketWrapDraft(narrative, {
                ...KR_WRAP_INPUT,
                investorFlows: undefined,
            }).issues.filter(issue => issue.kind === 'unsupported_fact')
        ).toEqual([]);
    });
});

describe('negativeMagnitudes with a Korean unit', () => {
    it('adds the unit-scaled value of a negative amount next to the plain magnitude', () => {
        expect(
            JSON.parse(negativeMagnitudes('{"v":"-980억원","w":"-0.45%"}'))
        ).toEqual([980, 98_000_000_000, 0.45]);
    });

    it('keeps a unit-less negative number as the plain magnitude only', () => {
        expect(negativeMagnitudes('{"v":"-1,234.5"}')).toBe('[1234.5]');
    });
});

describe('the pre-open lead, news and schedule rules', () => {
    const us = buildMarketPreopenPrompt(PREOPEN_INPUT).system;
    const kr = buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system;

    it.each([
        ['U.S.', us],
        ['Korean', kr],
    ])(
        'the %s pre-open writer leads with the biggest move, dates the previous session and uses the articles',
        (_name, system) => {
            expect(system).toContain('# Lead and previous session');
            expect(system).toContain(
                'A move of a fraction of a percent never goes ahead of a futures move of several percent'
            );
            expect(system).toContain('Neither repeats a sentence of the other');
            expect(system).toContain('N일 정규장');
            expect(system).toContain('Never write a bare 정규장');
            expect(system).toContain('# Using the articles');
            expect(system).toContain('use the relevant ones');
            expect(system).toContain('"sourceIds"');
        }
    );

    it.each([
        ['U.S. close', buildMarketWrapPrompt(WRAP_INPUT).system],
        ['Korean close', buildMarketWrapKrPrompt(KR_WRAP_INPUT).system],
        ['U.S. pre-open', us],
        ['Korean pre-open', kr],
    ])('the %s writer forbids raw K, M, B unit letters', (_name, system) => {
        expect(system).toContain('# Unit abbreviations');
        expect(system).toContain('<number>K or <number>B');
    });

    it('the Korean pre-open schedule paragraph never holds the exchange rate and says briefly when nothing is scheduled', () => {
        expect(kr).not.toContain('and the exchange rate when the input has it');
        expect(kr).toContain('The exchange rate is not a schedule item');
        expect(kr).toContain(
            'one short sentence saying that no notable economic release is scheduled'
        );
        expect(KR_WRITER_SCHEDULE).toContain(
            'one short sentence that says no notable economic release is scheduled'
        );
        expect(KR_WRITER_SCHEDULE).not.toContain('write no schedule paragraph');
    });

    it.each([
        ['close', buildMarketWrapKrPrompt(KR_WRAP_INPUT).system],
        ['pre-open', kr],
    ])(
        'the Korean %s writer names earnings and ex-dividend dates only when the data lists them',
        (_name, system) => {
            expect(system).toContain(
                'earnings or ex-dividend dates only when the section lists them'
            );
            expect(system).toContain(
                'never name earnings or ex-dividend dates in it'
            );
            expect(system).not.toContain(
                'no notable release, earnings or ex-dividend date is scheduled'
            );
        }
    );

    it('the Korean writers say no release is scheduled only when the calendar was loaded', () => {
        const loaded = 'economic releases are not under "Unavailable data"';

        expect(kr).toContain(loaded);
        expect(KR_WRITER_SCHEDULE).toContain(loaded);
    });

    it('the Korean reviewers accept the one-sentence form and report unrelated content', () => {
        expect(KR_REVIEW_SCHEDULE).toContain('other unrelated content');
        expect(KR_REVIEW_SCHEDULE).toContain(
            'one short sentence saying nothing notable is scheduled is correct'
        );
    });
});
