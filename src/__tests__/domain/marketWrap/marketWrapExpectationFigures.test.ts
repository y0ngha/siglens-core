import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketWrapKrPrompt } from '@/domain/marketWrap/marketWrapKrPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import { renderMarketWrapInput } from '@/domain/marketWrap/renderMarketWrapInput';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import type { MarketWrapNarrative } from '@/domain/marketWrap/types';
import {
    EXPECTATION_WITH_FIGURES,
    GOOD_NARRATIVE,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
    WRAP_INPUT_WITH_EXPECTATIONS,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const WITH_FIGURES = {
    ...WRAP_INPUT,
    expectations: [EXPECTATION_WITH_FIGURES],
};

describe('expectation estimate and trackRecord rendering', () => {
    it('prints 시장 예상치 and the track record on the line that carries them', () => {
        const data = renderMarketWrapInput(WITH_FIGURES);
        expect(data).toContain(
            '- 12월 소비자물가지수 (source kind: prediction_market, as of 12월 10일): 0.2% 이하 20%, 0.3% 55%, 0.4% 이상 25% | 시장 예상치 0.3% | 적중 기록: 지난 6번 중 4번 가장 높은 구간이 맞았어요'
        );
    });

    it('prints the rule for each figure only when a line carries it', () => {
        const both = renderMarketWrapInput(WITH_FIGURES);
        expect(both).toContain('Rule: 시장 예상치 is the calendar consensus');
        expect(both).toContain('Rule: 적중 기록 is a past count');
        expect(both).toContain('Never compute a rate, percentage or streak');
        expect(both).toContain(
            'never say the record will repeat or applies this time'
        );

        const estimateOnly = renderMarketWrapInput({
            ...WRAP_INPUT,
            expectations: [{ ...EXPECTATION_WITH_FIGURES, trackRecord: null }],
        });
        expect(estimateOnly).toContain('Rule: 시장 예상치');
        expect(estimateOnly).not.toContain('적중 기록');

        const trackOnly = renderMarketWrapInput({
            ...WRAP_INPUT,
            expectations: [{ ...EXPECTATION_WITH_FIGURES, estimate: null }],
        });
        expect(trackOnly).toContain('Rule: 적중 기록');
        expect(trackOnly).not.toContain('시장 예상치');
    });

    it('treats a blank string like an absent figure', () => {
        const data = renderMarketWrapInput({
            ...WRAP_INPUT,
            expectations: [
                {
                    ...EXPECTATION_WITH_FIGURES,
                    estimate: '  ',
                    trackRecord: '',
                },
            ],
        });
        expect(data).not.toContain('시장 예상치');
        expect(data).not.toContain('적중 기록');
    });

    it('leaves an input without the figures exactly as before', () => {
        const data = renderMarketWrapInput(WRAP_INPUT_WITH_EXPECTATIONS);
        expect(data).not.toContain('Rule: 시장 예상치');
        expect(data).not.toContain('Rule: 적중 기록');
        expect(data).toContain(
            '1월 FOMC 기준금리 (source kind: futures, as of 12월 10일): 동결 25%, 25bp 인상 75% | reflection: 대부분 가격에 반영돼 있어요\n'
        );
    });

    it('works in the pre-open data block too', () => {
        const data = renderMarketWrapPreopenInput({
            ...PREOPEN_INPUT,
            expectations: [EXPECTATION_WITH_FIGURES],
        });
        expect(data).toContain(
            '| 시장 예상치 0.3% | 적중 기록: 지난 6번 중 4번'
        );
        expect(data).toContain('Rule: 적중 기록');
    });

    it('is the same data block for the writer and the reviewer, U.S. and Korean', () => {
        const data = renderMarketWrapInput(WITH_FIGURES);
        expect(buildMarketWrapPrompt(WITH_FIGURES).dynamic).toContain(data);
        expect(
            buildMarketWrapReviewPrompt(WITH_FIGURES, GOOD_NARRATIVE).dynamic
        ).toContain(data);
        const kr = {
            ...KR_WRAP_INPUT,
            expectations: [EXPECTATION_WITH_FIGURES],
        };
        expect(buildMarketWrapKrPrompt(kr).dynamic).toContain(
            'Rule: 적중 기록'
        );
        expect(
            buildMarketPreopenPrompt({
                ...PREOPEN_INPUT,
                expectations: [EXPECTATION_WITH_FIGURES],
            }).dynamic
        ).toContain('Rule: 시장 예상치');
    });
});

describe('writing the figures', () => {
    const narrative = (body: string): MarketWrapNarrative => ({
        ...GOOD_NARRATIVE,
        paragraphs: [
            ...GOOD_NARRATIVE.paragraphs,
            { topic: 'expectations', body, sourceIds: [] },
        ],
    });

    it('grounds the printed estimate and record numbers', () => {
        const check = checkMarketWrapDraft(
            narrative(
                '시장 예상치는 0.3%예요. 예측시장 참가자들은 0.3%를 55%로 봐요.\n지난 6번 중 4번 가장 높은 구간이 맞았어요.'
            ),
            WITH_FIGURES
        );
        expect(check.issues).toEqual([]);
    });

    it('flags a rate computed from the record as an ungrounded number', () => {
        const check = checkMarketWrapDraft(
            narrative('지난 6번 중 4번 맞아서 적중률은 67%예요.'),
            WITH_FIGURES
        );
        expect(check.issues.map(i => [i.kind, i.excerpt])).toEqual([
            ['number', '67%'],
        ]);
    });

    it('flags a forecast built on the record', () => {
        const check = checkMarketWrapDraft(
            narrative('이번에도 오를 거예요.'),
            WITH_FIGURES
        );
        expect(check.issues.map(i => i.kind)).toContain('advice_or_prediction');
    });
});
