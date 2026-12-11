import type {
    MarketIssueBrief,
    MarketIssueBriefInput,
} from '@/domain/marketIssue/briefTypes';

/** An issue with three articles and two measured reactions, as the consumer renders them. */
export const BRIEF_INPUT: MarketIssueBriefInput = {
    topic: 'fiscal',
    stage: 'start',
    titleKo: '미국 정부 셧다운 돌입',
    eventKey: 'us-government-shutdown-2026',
    firstSeenLabel: '12월 10일 오전 9시',
    reactions: [
        'S&P 500 선물 -0.9% (보도 1시간 뒤)',
        'VIX +12% (보도 1시간 뒤)',
    ],
    articles: [
        {
            id: 'a1',
            publisher: '로이터',
            title: '미국 연방정부 셧다운 돌입',
            summary: '예산안 처리가 불발돼 연방정부 일부 기능이 멈췄어요.',
        },
        {
            id: 'a2',
            publisher: '블룸버그',
            title: '상원, 임시 예산안 표결 일정 확정',
            summary: '상원이 임시 예산안 표결 일정을 잡았어요.',
        },
        {
            id: 'a3',
            publisher: 'CNBC',
            title: '셧다운에 변동성 확대',
            summary: '셧다운 소식에 시장 변동성이 커졌어요.',
        },
    ],
};

/** The same issue as a US market structure change, the only topic that may carry a koreaImplication. */
export const STRUCTURE_INPUT: MarketIssueBriefInput = {
    ...BRIEF_INPUT,
    topic: 'market_structure',
};

/** A brief that passes the deterministic check against {@link BRIEF_INPUT}. */
export const GOOD_BRIEF: MarketIssueBrief = {
    title: '미국 연방정부 셧다운',
    summary:
        '미국 연방정부가 예산안 처리가 불발돼 일부 기능을 멈췄어요.\n로이터는 상원이 임시 예산안 표결 일정을 잡았다고 전했어요.\nS&P 500 선물은 0.9% 내렸고 VIX는 12% 올랐어요.',
    sourceIds: ['a1', 'a2'],
};

export function briefReply(brief: MarketIssueBrief = GOOD_BRIEF): string {
    return JSON.stringify(brief);
}
