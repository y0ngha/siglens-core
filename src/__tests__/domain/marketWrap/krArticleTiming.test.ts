import { describe, expect, it } from 'vitest';
import { buildMarketPreopenKrPrompt } from '@/domain/marketWrap/marketPreopenKrPrompt';
import { buildMarketPreopenKrReviewPrompt } from '@/domain/marketWrap/marketPreopenKrReviewPrompt';
import {
    KR_REVIEW_BEFORE_CLOSE,
    KR_WRITER_BEFORE_CLOSE,
} from '@/domain/marketWrap/marketWrapKrRules';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapKrReviewPrompt } from '@/domain/marketWrap/marketWrapKrReviewPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    BEFORE_CLOSE_NOTE,
    renderArticles,
} from '@/domain/marketWrap/renderMarketWrapInput';
import {
    GOOD_KR_NARRATIVE,
    GOOD_KR_PREOPEN_NARRATIVE,
    GOOD_NARRATIVE,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const ARTICLE = {
    id: 'news-1',
    publisher: 'SBS Biz',
    title: '코스피 장중 5,300선',
    summary: '요약',
};

describe('renderArticles and the before-the-close mark', () => {
    it('prints the note after the published time of an article published before the close', () => {
        expect(
            renderArticles([
                {
                    ...ARTICLE,
                    publishedLabel: '12월 23일(화) 13:19',
                    beforeClose: true,
                },
            ])[0]
        ).toBe(
            `[id: news-1] outlet: SBS Biz, published: 12월 23일(화) 13:19${BEFORE_CLOSE_NOTE}`
        );
    });

    it('prints the note without a published time too', () => {
        expect(renderArticles([{ ...ARTICLE, beforeClose: true }])[0]).toBe(
            `[id: news-1] outlet: SBS Biz${BEFORE_CLOSE_NOTE}`
        );
    });

    it('prints nothing for an article published after the close, or with no mark', () => {
        expect(
            renderArticles([
                {
                    ...ARTICLE,
                    publishedLabel: '12월 23일(화) 15:50',
                    beforeClose: false,
                },
            ])[0]
        ).toBe('[id: news-1] outlet: SBS Biz, published: 12월 23일(화) 15:50');
        expect(renderArticles([ARTICLE])[0]).toBe(
            '[id: news-1] outlet: SBS Biz'
        );
    });

    it('shows the note in the close data block both prompts read', () => {
        const input = {
            ...KR_WRAP_INPUT,
            articles: [{ ...ARTICLE, beforeClose: true }],
        };
        expect(buildMarketWrapKrPrompt(input).dynamic).toContain(
            BEFORE_CLOSE_NOTE
        );
        expect(
            buildMarketWrapKrReviewPrompt(input, GOOD_KR_NARRATIVE).dynamic
        ).toContain(BEFORE_CLOSE_NOTE);
    });
});

describe('the Korean close prompts on articles published before the close', () => {
    it('the writer keeps intraday figures out of the close and cites the article for what it reports', () => {
        const system = buildMarketWrapKrPrompt(KR_WRAP_INPUT).system;
        expect(system).toContain(KR_WRITER_BEFORE_CLOSE);
        expect(system).toContain('the tables print the close');
    });

    it('the reviewer reports an intraday figure written as the close and accepts the table figure', () => {
        const system = buildMarketWrapKrReviewPrompt(
            KR_WRAP_INPUT,
            GOOD_KR_NARRATIVE
        ).system;
        expect(system).toContain(KR_REVIEW_BEFORE_CLOSE);
        expect(system).toContain('is not a contradiction');
    });

    it('the pre-open prompts carry no before-the-close block', () => {
        expect(
            buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system
        ).not.toContain('# Articles published before the close');
        expect(
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system
        ).not.toContain('# Articles published before the close');
    });

    it('the U.S. close prompts carry no before-the-close block', () => {
        expect(buildMarketWrapPrompt(WRAP_INPUT).system).not.toContain(
            '# Articles published before the close'
        );
        expect(
            buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).system
        ).not.toContain('# Articles published before the close');
    });
});

describe('investor flows are not a cause', () => {
    it('the close writer takes reasons only from the articles in the drivers paragraph', () => {
        const system = buildMarketWrapKrPrompt(KR_WRAP_INPUT).system;
        expect(system).toContain('the reasons only from the articles');
        expect(system).not.toContain(
            'from the index table, the investor net-buying table (when present) and the articles'
        );
    });

    it('both Korean writers forbid a flow as what moved an index and name the market of each group', () => {
        for (const system of [
            buildMarketWrapKrPrompt(KR_WRAP_INPUT).system,
            buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system,
        ]) {
            expect(system).toContain(
                'Investor net buying is what each group did, not what moved an index.'
            );
            expect(system).toContain('코스피에서 기관은 ~');
            expect(system).toContain(
                "write the table's figure and leave the article's out"
            );
        }
    });

    it('both Korean reviewers report a flow given as a cause and accept the table over an article figure', () => {
        for (const system of [
            buildMarketWrapKrReviewPrompt(KR_WRAP_INPUT, GOOD_KR_NARRATIVE)
                .system,
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system,
        ]) {
            expect(system).toContain(
                'lifted, supported, pulled down or led an index (힘입어, 끌어올렸어요, 받쳤어요, 끌어내렸어요, 이끌었어요) is an unsourced_cause'
            );
            expect(system).toContain(
                "A draft that writes the table's figure where an article prints another is correct"
            );
        }
    });
});

describe('the Korean pre-open prompts agree on what the writer is asked to write', () => {
    it('tells the writer not to write the previous close of futures as a price trading now', () => {
        expect(buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system).toContain(
            "A row whose note says it is the previous session's close is that session's closing price, not a price trading now."
        );
    });

    it('puts that rule above the lead rule, and tells the reviewer what the writer was asked', () => {
        expect(buildMarketPreopenKrPrompt(KR_PREOPEN_INPUT).system).toContain(
            'this outranks every other rule of this prompt about futures, the lead of the summary included'
        );
        expect(
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system
        ).toContain(
            'A draft that leaves the row out, or says how futures ended that session, is correct.'
        );
    });

    it('tells the reviewer that the MSCI Korea ETF is how Korean stocks traded in New York', () => {
        expect(
            buildMarketPreopenKrReviewPrompt(
                KR_PREOPEN_INPUT,
                GOOD_KR_PREOPEN_NARRATIVE
            ).system
        ).toContain('is a fund of Korean stocks that trades in New York');
    });
});
