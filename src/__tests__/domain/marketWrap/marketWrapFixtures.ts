import type {
    MarketWrapInput,
    MarketWrapAnyNarrative,
    MarketWrapNarrative,
    MarketWrapPreopenTopic,
    MarketWrapPreopenInput,
} from '@/domain/marketWrap/types';

/** A session with every section filled. Numbers are display strings, as the consumer renders them. */
export const WRAP_INPUT: MarketWrapInput = {
    dateLabel: '12월 9일',
    earlyClose: false,
    indices: [
        {
            label: 'S&P 500',
            value: '6,021.63',
            changePct: '+0.02%',
            note: null,
        },
        {
            label: '나스닥',
            value: '19,812.40',
            changePct: '+0.16%',
            note: null,
        },
        { label: '다우', value: '44,310.52', changePct: '-0.31%', note: null },
        {
            label: '러셀 2000',
            value: '2,350.12',
            changePct: '+1.20%',
            note: null,
        },
    ],
    sectors: [
        { label: '기술', value: '231.40', changePct: '+0.85%', note: null },
        { label: '에너지', value: '88.12', changePct: '-1.10%', note: null },
    ],
    assets: [
        {
            label: '금',
            value: '2,712.30',
            changePct: '+0.40%',
            note: '12월 9일 기준',
        },
    ],
    treasury: [
        {
            label: '미국 10년 국채 금리',
            value: '4.12%',
            changePct: null,
            note: '12월 8일 기준',
        },
        {
            label: '미국 2년 국채 금리',
            value: '4.05%',
            changePct: null,
            note: '12월 8일 기준',
        },
    ],
    releasedEvents: [
        {
            name: '도매 재고',
            actual: '0.2%',
            estimate: '0.3%',
            previous: '0.4%',
            interpretation: '예상보다 조금 낮았어요',
        },
    ],
    nextSession: {
        dateLabel: '12월 10일',
        economic: [{ label: '소비자물가지수', detail: '밤 10시 30분' }],
        earnings: [{ label: '오라클', detail: '장 마감 후' }],
        exDividends: [{ label: '코카콜라', detail: '주당 0.51달러' }],
    },
    briefingSummary: '기술주가 시장을 끌어올렸어요.',
    newsDigest: {
        currentDriver: '반도체 업종이 강세였어요.',
        keyEvents: ['반도체 수출 규제 논의'],
    },
    articles: [
        {
            id: 'a1',
            publisher: '로이터',
            title: 'Chip stocks rally on strong demand outlook',
            summary:
                '로이터는 반도체 수요 전망이 좋아 칩 관련주가 올랐다고 전했어요.',
        },
        {
            id: 'a2',
            publisher: '블룸버그',
            title: 'Oil slips as supply concerns ease',
            summary: '블룸버그는 공급 우려가 줄며 유가가 내렸다고 보도했어요.',
        },
    ],
};

/** A narrative that passes the deterministic check against {@link WRAP_INPUT}. */
export const GOOD_NARRATIVE: MarketWrapNarrative = {
    summary:
        '12월 9일 미국 증시는 엇갈렸어요. 나스닥은 0.2% 올랐고, 다우는 내렸어요.',
    paragraphs: [
        {
            topic: 'drivers',
            body: '반도체 관련주가 올랐어요. 로이터는 반도체 수요 전망이 좋아졌기 때문이라고 전했어요.',
            sourceIds: ['a1'],
        },
        {
            topic: 'sectors_stocks',
            body: '기술 업종이 올랐고 에너지 업종은 내렸어요. 러셀 2000은 1.2% 올랐어요.',
            sourceIds: [],
        },
        {
            topic: 'next_session',
            body: '12월 10일에는 소비자물가지수 발표가 예정돼 있어요. 오라클은 장 마감 후에 실적을 발표해요.',
            sourceIds: [],
        },
    ],
};

/** The same article as the raw JSON string a model would return. */
export function narrativeReply(
    narrative: MarketWrapAnyNarrative = GOOD_NARRATIVE
): string {
    return JSON.stringify(narrative);
}

/** {@link WRAP_INPUT} with one futures and one prediction-market expectation. */
export const WRAP_INPUT_WITH_EXPECTATIONS: MarketWrapInput = {
    ...WRAP_INPUT,
    expectations: [
        {
            label: '1월 FOMC 기준금리',
            sourceKind: 'futures',
            outcomes: '동결 25%, 25bp 인상 75%',
            asOf: '12월 10일',
            reflection: '대부분 가격에 반영돼 있어요',
        },
        {
            label: '1월 FOMC 기준금리',
            sourceKind: 'prediction_market',
            outcomes: '동결 35%, 25bp 인상 65%',
            asOf: '12월 10일',
            reflection: null,
        },
    ],
};

/** A pre-open input with every section filled. */
export const PREOPEN_INPUT: MarketWrapPreopenInput = {
    session: 'preopen',
    dateLabel: '12월 10일',
    earlyClose: false,
    futures: [
        {
            label: 'S&P 500 선물',
            value: '6,030.25',
            changePct: '+0.18%',
            note: null,
        },
        {
            label: '나스닥 100 선물',
            value: '21,540.50',
            changePct: '+0.31%',
            note: null,
        },
        {
            label: '다우 선물',
            value: '44,402.00',
            changePct: '-0.05%',
            note: null,
        },
        {
            label: '러셀 2000 선물',
            value: '2,355.10',
            changePct: '+0.22%',
            note: null,
        },
    ],
    premarketMovers: [
        {
            label: '오라클',
            value: '171.20달러',
            changePct: '+4.10%',
            note: null,
        },
    ],
    today: {
        dateLabel: '12월 10일',
        economic: [
            { label: '소비자물가지수', detail: '밤 10시 30분 (한국 시간)' },
        ],
        earnings: [{ label: '어도비', detail: '장 시작 전' }],
        exDividends: [],
    },
    previousClose: {
        summary: '12월 9일 S&P 500은 0.02% 올랐고 나스닥은 0.16% 올랐어요.',
        url: 'https://example.com/market/daily/us/2026-12-09',
    },
    articles: [
        {
            id: 'a1',
            publisher: '로이터',
            title: 'Oracle jumps on cloud demand',
            summary:
                '로이터는 클라우드 수요가 늘어 오라클이 올랐다고 전했어요.',
        },
    ],
};

/** A pre-open narrative that passes the deterministic check against {@link PREOPEN_INPUT}. */
export const GOOD_PREOPEN_NARRATIVE: MarketWrapNarrative<MarketWrapPreopenTopic> =
    {
        summary:
            '장이 열리기 전 지수 선물은 대체로 전날 종가보다 높게 거래되고 있어요.\n오늘은 소비자물가지수 발표가 있어요.',
        paragraphs: [
            {
                topic: 'overnight_futures',
                body: 'S&P 500 선물은 전날 종가보다 0.18% 높게, 나스닥 100 선물은 0.31% 높게 거래되고 있어요.\n다우 선물은 0.05% 낮게 거래되고 있어요.',
                sourceIds: [],
            },
            {
                topic: 'premarket',
                body: '오라클은 프리마켓에서 4.10% 올랐어요. 로이터는 클라우드 수요가 늘었다고 전했어요.',
                sourceIds: ['a1'],
            },
            {
                topic: 'today_schedule',
                body: '밤 10시 30분에 소비자물가지수가 발표될 예정이에요.\n어도비는 장 시작 전에 실적을 발표해요.',
                sourceIds: [],
            },
        ],
    };

/** {@link PREOPEN_INPUT} with one futures and one prediction-market expectation. */
export const PREOPEN_INPUT_WITH_EXPECTATIONS: MarketWrapPreopenInput = {
    ...PREOPEN_INPUT,
    expectations: [
        {
            label: '1월 FOMC 기준금리',
            sourceKind: 'futures',
            outcomes: '동결 25%, 25bp 인상 75%',
            asOf: '12월 10일',
            reflection: '대부분 가격에 반영돼 있어요',
        },
        {
            label: '1월 FOMC 기준금리',
            sourceKind: 'prediction_market',
            outcomes: '동결 35%, 25bp 인상 65%',
            asOf: '12월 10일',
            reflection: null,
        },
    ],
};

/** Two ongoing issues, as the consumer tracks them. */
export const ACTIVE_ISSUES = [
    {
        title: '미국 정부 셧다운 우려',
        summary: '예산안 협상이 이어지고 있어요.',
        topic: 'fiscal',
        firstSeenAt: '12월 8일',
    },
    {
        title: '반도체 수출 규제',
        summary: '규제 범위를 두고 논의가 이어지고 있어요.',
        topic: 'tariff_sanction',
        firstSeenAt: '12월 7일',
    },
] as const;

/** A Korean (KRX) close input with every Korean section filled. */
export const KR_WRAP_INPUT: MarketWrapInput = {
    market: 'kr',
    dateLabel: '12월 11일',
    earlyClose: false,
    indices: [
        { label: '코스피', value: '2,712.45', changePct: '+0.62%', note: null },
        { label: '코스닥', value: '812.33', changePct: '-0.41%', note: null },
        {
            label: '코스피 200',
            value: '361.20',
            changePct: '+0.58%',
            note: null,
        },
    ],
    futures: [
        {
            label: '코스피 200 선물',
            value: '362.10',
            changePct: '+0.66%',
            note: null,
        },
    ],
    sectors: [
        { label: '반도체', value: '1,420.10', changePct: '+1.85%', note: null },
        { label: '바이오', value: '902.40', changePct: '-1.20%', note: null },
    ],
    investorFlows: [
        { label: '외국인', value: '+2,150억원', changePct: null, note: null },
        { label: '기관', value: '-980억원', changePct: null, note: null },
        { label: '개인', value: '-1,170억원', changePct: null, note: null },
    ],
    fx: [
        {
            label: '원/달러 환율',
            value: '1,462.50원',
            changePct: '+0.31%',
            note: null,
        },
    ],
    assets: [],
    treasury: [
        {
            label: '국고채 3년 금리',
            value: '2.85%',
            changePct: null,
            note: '12월 10일 기준',
        },
    ],
    releasedEvents: [
        {
            name: '실업률',
            actual: '2.7%',
            estimate: '2.8%',
            previous: '2.9%',
            interpretation: null,
        },
    ],
    nextSession: {
        dateLabel: '12월 12일',
        economic: [{ label: '수출입물가지수', detail: '오전 6시 (한국 시간)' }],
        earnings: [],
        exDividends: [],
    },
    briefingSummary: null,
    newsDigest: null,
    articles: [
        {
            id: 'k1',
            publisher: '연합뉴스',
            title: '반도체 대형주 강세',
            summary:
                '연합뉴스는 외국인 매수세가 반도체 대형주로 몰렸다고 전했어요.',
        },
    ],
    usOvernight: {
        summary: '미국 증시는 전날 나스닥이 0.16% 오른 채 마감했어요.',
        rows: [
            {
                label: '나스닥',
                value: '19,812.40',
                changePct: '+0.16%',
                note: null,
            },
        ],
    },
};

/** A narrative that passes the deterministic check against {@link KR_WRAP_INPUT}. */
export const GOOD_KR_NARRATIVE: MarketWrapNarrative = {
    summary:
        '12월 11일 코스피는 올랐고 코스닥은 내렸어요.\n반도체 업종이 크게 올랐어요.',
    paragraphs: [
        {
            topic: 'drivers',
            body: '코스피는 0.62% 올랐고 코스닥은 0.41% 내렸어요. 연합뉴스는 외국인 매수세가 반도체 대형주로 몰렸다고 전했어요.\n외국인은 2,150억원 순매수했고, 기관은 980억원 순매도했어요.',
            sourceIds: ['k1'],
        },
        {
            topic: 'sectors_stocks',
            body: '반도체 업종은 1.85% 올랐고, 바이오 업종은 1.20% 내렸어요.',
            sourceIds: [],
        },
        {
            topic: 'macro',
            body: '원/달러 환율은 0.31% 올랐어요. 미국 나스닥은 전날 0.16% 올랐어요.',
            sourceIds: [],
        },
    ],
};

/** A Korean pre-open input. */
export const KR_PREOPEN_INPUT: MarketWrapPreopenInput = {
    session: 'preopen',
    market: 'kr',
    dateLabel: '12월 11일',
    earlyClose: false,
    futures: [
        {
            label: '코스피 200 야간 선물',
            value: '361.80',
            changePct: '+0.17%',
            note: null,
        },
    ],
    today: {
        dateLabel: '12월 11일',
        economic: [{ label: '실업률', detail: '오전 8시 (한국 시간)' }],
        earnings: [],
        exDividends: [],
    },
    previousClose: {
        summary: '12월 10일 코스피는 0.62% 올랐고 코스닥은 0.41% 내렸어요.',
        url: 'https://example.com/market/daily/kr/2026-12-10',
    },
    usOvernight: {
        summary: null,
        rows: [
            {
                label: 'S&P 500',
                value: '6,021.63',
                changePct: '+0.02%',
                note: null,
            },
        ],
    },
    fx: [
        {
            label: '원/달러 환율',
            value: '1,462.50원',
            changePct: '-0.12%',
            note: null,
        },
    ],
    investorFlows: [
        { label: '외국인', value: '-410억원', changePct: null, note: null },
    ],
    articles: [],
};

/** A Korean pre-open narrative that passes the deterministic check against {@link KR_PREOPEN_INPUT}. */
export const GOOD_KR_PREOPEN_NARRATIVE: MarketWrapNarrative<MarketWrapPreopenTopic> =
    {
        summary:
            '장이 열리기 전 코스피 200 야간 선물은 전 거래일 종가보다 높게 거래되고 있어요.',
        paragraphs: [
            {
                topic: 'overnight_futures',
                body: '코스피 200 야간 선물은 전 거래일 종가보다 0.17% 높게 거래되고 있어요. 미국 S&P 500은 0.02% 올랐어요.',
                sourceIds: [],
            },
            {
                topic: 'today_schedule',
                body: '오전 8시에 실업률이 발표될 예정이에요. 원/달러 환율은 0.12% 내렸어요.',
                sourceIds: [],
            },
        ],
    };

/** One macro expectation line carrying a calendar consensus and a track record. */
export const EXPECTATION_WITH_FIGURES = {
    label: '12월 소비자물가지수',
    sourceKind: 'prediction_market',
    outcomes: '0.2% 이하 20%, 0.3% 55%, 0.4% 이상 25%',
    asOf: '12월 10일',
    reflection: null,
    estimate: '0.3%',
    trackRecord: '지난 6번 중 4번 가장 높은 구간이 맞았어요',
} as const;
