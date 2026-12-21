import { describe, expect, it } from 'vitest';
import { dropUnavailableNoneClaims } from '@/domain/marketWrap/dropUnavailableNoneClaims';
import type { MarketWrapAnyNarrative } from '@/domain/marketWrap/types';

function narrative(
    summary: string,
    ...bodies: string[]
): MarketWrapAnyNarrative {
    return {
        summary,
        paragraphs: bodies.map(body => ({
            topic: 'next_session',
            body,
            sourceIds: [],
        })),
    };
}

describe('dropUnavailableNoneClaims', () => {
    it('removes a none claim about missing earnings and keeps the rest of the line', () => {
        const draft = narrative(
            '코스피가 1.2% 올랐어요.',
            '12월 22일에는 소비자물가지수 발표가 예정돼 있어요. 실적 발표 일정은 없어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toEqual(
            narrative(
                '코스피가 1.2% 올랐어요.',
                '12월 22일에는 소비자물가지수 발표가 예정돼 있어요.'
            )
        );
    });

    it('removes a none claim about a missing ex-dividend schedule in the summary', () => {
        const draft = narrative(
            '코스피가 1.2% 올랐어요. 오늘은 배당락 일정이 없어요.',
            '자동차가 많이 올랐어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['ex_dividend'])).toEqual(
            narrative('코스피가 1.2% 올랐어요.', '자동차가 많이 올랐어요.')
        );
    });

    it('drops a line left empty and keeps the other line breaks', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '환율은 내렸어요.\n실적 발표와 배당락 일정이 없습니다.\n금은 올랐어요.\n\n유가는 내렸어요.'
        );

        const missing = ['earnings', 'ex_dividend'];

        expect(dropUnavailableNoneClaims(draft, missing)).toEqual(
            narrative(
                '코스피가 올랐어요.',
                '환율은 내렸어요.\n금은 올랐어요.\n\n유가는 내렸어요.'
            )
        );
    });

    it('collapses the blank lines left around a removed line into one', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '환율은 내렸어요.\n\n배당락 일정이 없어요.\n\n금은 올랐어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['ex_dividend'])).toEqual(
            narrative(
                '코스피가 올랐어요.',
                '환율은 내렸어요.\n\n금은 올랐어요.'
            )
        );
    });

    it('drops a middle paragraph left empty and keeps the order of the rest', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '자동차가 많이 올랐어요.',
            '실적 발표 일정이 없어요.',
            '환율은 내렸어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toEqual(
            narrative(
                '코스피가 올랐어요.',
                '자동차가 많이 올랐어요.',
                '환율은 내렸어요.'
            )
        );
    });

    it('drops a paragraph left empty', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '자동차가 많이 올랐어요.',
            '오늘은 눈에 띄는 경제지표 발표나 실적 일정이 없어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toEqual(
            narrative('코스피가 올랐어요.', '자동차가 많이 올랐어요.')
        );
    });

    it('leaves a draft whose summary would be empty unchanged', () => {
        const draft = narrative(
            '오늘은 실적 발표 일정이 없어요.',
            '자동차가 많이 올랐어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toBe(draft);
    });

    it('leaves a draft with no paragraph left unchanged', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '실적 발표 일정이 없어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toBe(draft);
    });

    it('returns the same draft when no source with schedule words is missing', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '실적 발표 일정이 없어요.'
        );

        expect(dropUnavailableNoneClaims(draft, undefined)).toBe(draft);
        expect(dropUnavailableNoneClaims(draft, [])).toBe(draft);
        expect(dropUnavailableNoneClaims(draft, ['treasury'])).toBe(draft);
    });

    it('keeps a none claim about a source that loaded', () => {
        const draft = narrative('코스피가 올랐어요.', '배당락 일정이 없어요.');

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toBe(draft);
    });

    it('keeps a past fact, a no-change phrase and a sentence without a schedule word', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '실적 발표 뒤에도 큰 변동 없이 마감했어요. 예정된 실적 발표는 없었어요. 실적이 없는 회사는 드물어요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toBe(draft);
    });

    it('keeps a sentence that states another fact after a none form', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '배당락 일정이 없는 대신 코스피는 1.2% 올랐어요. 실적 발표 일정은 없고 환율은 내렸어요.'
        );

        const missing = ['earnings', 'ex_dividend'];

        expect(dropUnavailableNoneClaims(draft, missing)).toBe(draft);
    });

    it('keeps a sentence about the missing source that is not a none claim', () => {
        const draft = narrative(
            '코스피가 올랐어요.',
            '오라클은 장 마감 후에 실적을 발표해요.'
        );

        expect(dropUnavailableNoneClaims(draft, ['earnings'])).toBe(draft);
    });
});
