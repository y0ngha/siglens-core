import { describe, expect, it } from 'vitest';
import {
    applyNewsCitations,
    citationMarker,
    resolveCitationMarkers,
    stripCitationMarkers,
    type CitationContext,
} from '@/domain/analysis/newsCitations';

// 20:30 UTC: 뉴욕은 같은 날(16:30 EDT), 서울은 다음 날 05:30 — 시장 달력 선택을 가른다.
const ARTICLES = [
    { source: 'Reuters', publishedAt: '2026-10-15T20:30:00Z' },
    { source: 'GlobeNewswire', publishedAt: '2026-10-20T13:00:00Z' },
    { source: '', publishedAt: '2026-10-21T13:00:00Z' },
    { source: 'CNBC', publishedAt: 'not a date' },
];

const ctx = (over: Partial<CitationContext> = {}): CitationContext => ({
    articles: ARTICLES,
    locale: 'ko',
    currency: 'USD',
    ...over,
});

describe('resolveCitationMarkers', () => {
    it('표식을 기사 게시일, 출처로 바꾸고 마침표 앞에 둔다 (ko·en 구분자는 쉼표)', () => {
        expect(
            resolveCitationMarkers(
                '9개월 매출이 65% 늘었다 [#1].',
                'event',
                ctx()
            )
        ).toBe('9개월 매출이 65% 늘었다 (10월 15일, Reuters).');
    });

    it('게시일은 시장 달력으로 읽는다: KRW 종목은 서울 날짜', () => {
        expect(
            resolveCitationMarkers(
                '실적 발표 [#1]',
                'event',
                ctx({ currency: 'KRW' })
            )
        ).toBe('실적 발표 (10월 16일, Reuters)');
    });

    it.each([
        ['en', 'Revenue rose (Oct 15, Reuters).'],
        ['ja', '売上が増えた（10月15日・Reuters）。'],
        ['zh', '营收增长（10月15日，Reuters）。'],
    ] as const)(
        '%s 로케일 표기 (en은 쉼표, ja는 ・, zh는 ，)',
        (locale, expected) => {
            const text =
                locale === 'en'
                    ? 'Revenue rose [#1].'
                    : locale === 'ja'
                      ? '売上が増えた[#1]。'
                      : '营收增长[#1]。';
            expect(resolveCitationMarkers(text, 'event', ctx({ locale }))).toBe(
                expected
            );
        }
    );

    it('예정 이벤트는 보도 형식으로 적어 이벤트 날짜로 읽히지 않게 한다', () => {
        expect(
            resolveCitationMarkers(
                '인수 본계약 전환, 날짜 미정 [#2]',
                'upcoming',
                ctx()
            )
        ).toBe('인수 본계약 전환, 날짜 미정 (GlobeNewswire 10월 20일 보도)');
        expect(
            resolveCitationMarkers(
                'Deal closing [#2]',
                'upcoming',
                ctx({ locale: 'en' })
            )
        ).toBe('Deal closing (reported by GlobeNewswire, Oct 20)');
    });

    it('표식이 여럿이면 첫 유효 기사 하나만 인용하고 나머지는 지운다', () => {
        expect(
            resolveCitationMarkers('A [#9] 그리고 B [#2, #1].', 'event', ctx())
        ).toBe('A 그리고 B (10월 20일, GlobeNewswire).');
    });

    it('범위 밖·출처 없는 기사 번호는 인용 없이 지운다', () => {
        expect(resolveCitationMarkers('A [#9]', 'event', ctx())).toBe('A');
        expect(resolveCitationMarkers('A [#3]', 'event', ctx())).toBe('A');
    });

    it('게시일을 읽을 수 없으면 출처만 붙인다', () => {
        expect(resolveCitationMarkers('A [#4]', 'event', ctx())).toBe(
            'A (CNBC)'
        );
    });

    it('표식이 없으면 그대로 돌려준다(캐시된 결과에 다시 적용해도 무변화)', () => {
        const once = resolveCitationMarkers('A [#1].', 'event', ctx());
        expect(resolveCitationMarkers(once, 'event', ctx())).toBe(once);
        expect(resolveCitationMarkers('[1] 같은 대괄호', 'event', ctx())).toBe(
            '[1] 같은 대괄호'
        );
    });
});

describe('resolveCitationMarkers — 모델이 실제로 쓰는 변형', () => {
    it('문장 끝 표식(마지막 그룹)을 인용한다. 앞쪽 곁가지 표식은 지운다', () => {
        expect(
            resolveCitationMarkers(
                '앞선 보도 [#2]와 달리 가이던스를 올렸다 [#1].',
                'event',
                ctx()
            )
        ).toBe('앞선 보도와 달리 가이던스를 올렸다 (10월 15일, Reuters).');
    });

    it.each([
        ['전각 대괄호', '売上が増えた［#1］。'],
        ['겹낫표 괄호', '売上が増えた【#1】。'],
        ['범위', '売上が増えた[#1-2]。'],
        ['물결 범위', '売上が増えた[#1–#2]。'],
    ])('%s', (_label, text) => {
        expect(
            resolveCitationMarkers(text, 'event', ctx({ locale: 'ja' }))
        ).toBe('売上が増えた（10月15日・Reuters）。');
    });

    // 2026-11-08 운영 PEPEUSD 스냅샷: 모델이 `#` 앞에 단어를 붙여 표식이 화면에 그대로 남았다.
    it.each([
        ['단어 + 공백', '매수세가 유입됐다 [페이퍼 #1].'],
        ['단어 붙여쓰기', '매수세가 유입됐다 [기사#1].'],
        [
            '영문 여러 단어(20자 이내)',
            '매수세가 유입됐다 [Reuters article #1].',
        ],
        ['번호마다 단어', '매수세가 유입됐다 [기사 #1, 기사 #2].'],
        ['글자+#번호 대괄호는 의도적으로 표식', '매수세가 유입됐다 [Top #1].'],
        // 2026-11-12 운영 035420.KS·WBD·MSFT 스냅샷
        ['괄호 안 공백', '매수세가 유입됐다 [ #1 ].'],
        ['따옴표로 감싼 번호', '매수세가 유입됐다 ["#1"].'],
        ['번호마다 따옴표', '매수세가 유입됐다 ["#1", "#2"].'],
        ['뒤 번호만 따옴표', '매수세가 유입됐다 [#1, "#2"].'],
    ])('#앞에 단어가 붙은 표식(%s)도 인용한다', (_label, text) => {
        expect(resolveCitationMarkers(text, 'event', ctx())).toBe(
            '매수세가 유입됐다 (10월 15일, Reuters).'
        );
    });

    it.each([
        ['전각 대괄호', '売上が増えた［記事 #1］。'],
        ['겹낫표 괄호', '売上が増えた【報道#1】。'],
    ])('ja: 단어가 붙은 %s 표식', (_label, text) => {
        expect(
            resolveCitationMarkers(text, 'event', ctx({ locale: 'ja' }))
        ).toBe('売上が増えた（10月15日・Reuters）。');
    });

    // 2026-11-25 운영 STLA 스냅샷: 핵심 이벤트 5개 전부 `[동향: #4]`처럼 `라벨: #번호`로 끝나 표식이 그대로 남았다.
    it.each([
        ['콜론', '매수세가 유입됐다 [동향: #1].'],
        ['콜론 앞 공백 없음·뒤 공백 없음', '매수세가 유입됐다 [동향:#1].'],
        ['전각 콜론', '매수세가 유입됐다 [동향：#1].'],
        ['가운뎃점이 든 라벨', '매수세가 유입됐다 [생산·품질: #1].'],
        ['가운뎃점(ㆍ)이 든 라벨', '매수세가 유입됐다 [생산ㆍ품질: #1].'],
        ['가운뎃점(・)이 든 라벨', '매수세가 유입됐다 [생산・품질: #1].'],
        ['콜론 앞 공백', '매수세가 유입됐다 [동향 : #1].'],
        ['슬래시·앰퍼샌드 라벨', '매수세가 유입됐다 [R&D/투자: #1].'],
        ['영문 라벨', '매수세가 유입됐다 [Valuation: #1].'],
        ['번호마다 라벨', '매수세가 유입됐다 [실적: #1, 구조조정: #1].'],
    ])('콜론으로 끝나는 라벨 표식(%s)도 인용한다', (_label, text) => {
        expect(resolveCitationMarkers(text, 'event', ctx())).toBe(
            '매수세가 유입됐다 (10월 15일, Reuters).'
        );
    });

    it('운영 STLA 스냅샷의 불릿 5개(2026-11-25) — 라벨 형태별로 전부 인용으로 바뀐다', () => {
        const articles = Array.from({ length: 12 }, (_v, i) => ({
            source: `Outlet${i + 1}`,
            publishedAt: `2026-11-${String(i + 1).padStart(2, '0')}T15:00:00Z`,
        }));
        const bullets = [
            [
                '2,000명 규모 근로자 보호를 위한 수단 동원 의사를 밝혔습니다. [동향: #4]',
                '(11월 4일, Outlet4)',
            ],
            ['핵심 변수로 남았습니다. [실적: #12]', '(11월 12일, Outlet12)'],
            ['실행 속도가 관건입니다. [구조조정: #1]', '(11월 1일, Outlet1)'],
            ['부담이 부각됐습니다. [생산·품질: #10]', '(11월 10일, Outlet10)'],
            [
                '핵심 논점으로 제시됐습니다. [밸류에이션: #3]',
                '(11월 3일, Outlet3)',
            ],
        ] as const;
        for (const [text, citation] of bullets) {
            const out = resolveCitationMarkers(
                text,
                'event',
                ctx({ articles })
            );
            expect(out).toContain(citation);
            expect(out).not.toMatch(/#\d/);
        }
    });

    it('콜론 라벨 표식: ja 전각 대괄호', () => {
        expect(
            resolveCitationMarkers(
                '売上が増えた［実績：#1］。',
                'event',
                ctx({ locale: 'ja' })
            )
        ).toBe('売上が増えた（10月15日・Reuters）。');
    });

    it('콜론 라벨 표식도 stripCitationMarkers가 지운다', () => {
        expect(stripCitationMarkers('수급이 개선됐다 [생산·품질: #10].')).toBe(
            '수급이 개선됐다.'
        );
    });

    it('단어가 붙은 표식이 여럿이면 마지막 그룹을 인용한다', () => {
        expect(
            resolveCitationMarkers(
                '앞선 보도 [기사 #1]와 달리 가이던스를 올렸다 [기사 #2].',
                'event',
                ctx()
            )
        ).toBe(
            '앞선 보도와 달리 가이던스를 올렸다 (10월 20일, GlobeNewswire).'
        );
    });

    it.each([
        ['단어에 숫자(번호 오인 방지)', '실적 [Q3 #1] 발표'],
        ['단어에 구두점', '순위 [No. #1] 유지'],
        ['단어가 20자 초과', '실적 [an unusually long label text #1] 발표'],
        ['콜론 라벨에 숫자', '실적 [Q3: #1] 발표'],
        ['표식 뒤에 글이 이어지는 대괄호', '실적 [Note: #1 priority] 발표'],
        ['콜론 라벨에 마침표', '순위 [No.: #1] 유지'],
        ['콜론 없는 라벨에 가운뎃점', '실적 [생산·품질 #1] 발표'],
        [
            '콜론 라벨이 20자 초과',
            '실적 [an unusually long label text: #1] 발표',
        ],
    ])('표식으로 보지 않는다: %s', (_label, text) => {
        expect(resolveCitationMarkers(text, 'event', ctx())).toBe(text);
    });

    it('stripCitationMarkers도 단어가 붙은 표식만 지우고 일반 대괄호는 둔다', () => {
        expect(
            stripCitationMarkers(
                '순위 [No. #1] 유지, 수급이 개선됐다 [페이퍼 #23].'
            )
        ).toBe('순위 [No. #1] 유지, 수급이 개선됐다.');
    });

    it('목록 번호를 그대로 베낀 끝자리 [3]도 표식으로 본다(문장 중간 [3]은 본문)', () => {
        expect(resolveCitationMarkers('실적 발표 [2].', 'event', ctx())).toBe(
            '실적 발표 (10월 20일, GlobeNewswire).'
        );
        expect(resolveCitationMarkers('규정 [2]조 개정', 'event', ctx())).toBe(
            '규정 [2]조 개정'
        );
    });

    it('물음표·닫는 따옴표·약어 마침표 뒤에 붙인다', () => {
        expect(resolveCitationMarkers('반등할까? [#1]', 'event', ctx())).toBe(
            '반등할까? (10월 15일, Reuters)'
        );
        expect(
            resolveCitationMarkers(
                'Shares of Apple Inc. [#1]',
                'event',
                ctx({ locale: 'en' })
            )
        ).toBe('Shares of Apple Inc. (Oct 15, Reuters)');
    });

    it('프롬프트가 요구하는 표식 문법(citationMarker)을 그대로 해석한다', () => {
        expect(
            resolveCitationMarkers(`A ${citationMarker(2)}`, 'event', ctx())
        ).toBe('A (10월 20일, GlobeNewswire)');
    });
});

describe('stripCitationMarkers', () => {
    it('인용 없이 표식만 지운다', () => {
        expect(stripCitationMarkers('흐름을 이끈다 [#1] 계속.')).toBe(
            '흐름을 이끈다 계속.'
        );
        expect(stripCitationMarkers('표식 없음')).toBe('표식 없음');
    });
});

describe('applyNewsCitations', () => {
    it('표식만 남은 불릿은 버리고 나머지 필드는 보존한다', () => {
        expect(
            applyNewsCitations(
                {
                    currentDriverKo: '동인 [#1]',
                    keyEventsKo: ['[#9]', '사건 [#1]'],
                    upcomingEventsKo: ['11월 20일 실적 발표'],
                    overallSentiment: 'neutral',
                },
                ctx()
            )
        ).toEqual({
            currentDriverKo: '동인',
            keyEventsKo: ['사건 (10월 15일, Reuters)'],
            upcomingEventsKo: ['11월 20일 실적 발표'],
            overallSentiment: 'neutral',
        });
    });

    // 2026-11-13 운영 NET 스냅샷: 표식 자리에 문구를 쓰고 번호를 다음 불릿으로 뗐다.
    it('번호만 있는 불릿은 앞 불릿의 표식으로 합치고, 그 자리의 대괄호 문구를 지운다', () => {
        expect(
            applyNewsCitations(
                {
                    currentDriverKo: '동인',
                    keyEventsKo: [
                        '매출이 39% 늘었습니다. [보도에 따르면]',
                        '#1',
                        '가이던스를 올렸습니다. [보도에 따르면]',
                        '[#2]',
                    ],
                    upcomingEventsKo: ['주주총회 [일정 미정]', '#2'],
                    overallSentiment: 'bullish',
                },
                ctx()
            )
        ).toEqual({
            currentDriverKo: '동인',
            keyEventsKo: [
                '매출이 39% 늘었습니다 (10월 15일, Reuters).',
                '가이던스를 올렸습니다 (10월 20일, GlobeNewswire).',
            ],
            // 다가오는 일정은 '[일정 미정]' 같은 필수 문구일 수 있어 지우지 않는다.
            upcomingEventsKo: [
                '주주총회 [일정 미정] (GlobeNewswire 10월 20일 보도)',
            ],
            overallSentiment: 'bullish',
        });
    });

    const keyEvents = (keyEventsKo: string[]) =>
        applyNewsCitations(
            {
                currentDriverKo: '동인',
                keyEventsKo,
                upcomingEventsKo: [],
                overallSentiment: 'neutral',
            },
            ctx()
        ).keyEventsKo;

    it('합칠 앞 불릿이 없는 번호 불릿(맨 앞·연속)은 버린다', () => {
        expect(keyEvents(['#1', '#2', '사건 [보도에 따르면]', '#1'])).toEqual([
            '사건 (10월 15일, Reuters)',
        ]);
    });

    it('이미 표식이 있는 불릿 뒤의 번호 불릿은 합치지 않고 버린다(원래 인용 유지)', () => {
        expect(keyEvents(['사건 A [#1]', '#2', '사건 B [#2]'])).toEqual([
            '사건 A (10월 15일, Reuters)',
            '사건 B (10월 20일, GlobeNewswire)',
        ]);
    });

    it.each([
        [
            '마침표 뒤 문구',
            '매출이 늘었다. [보도에 따르면].',
            '#1',
            '매출이 늘었다 (10월 15일, Reuters).',
        ],
        [
            '전각 괄호 번호',
            '매출이 늘었다 [보도에 따르면]',
            '［#1］',
            '매출이 늘었다 (10월 15일, Reuters)',
        ],
        [
            '번호 목록',
            '매출이 늘었다 [보도에 따르면]',
            '#1, #2',
            '매출이 늘었다 (10월 15일, Reuters)',
        ],
        // 범위 밖 번호: 문구는 지워지고 인용은 붙지 않는다(문구가 노출되는 것보다 낫다).
        [
            '범위 밖 번호',
            '매출이 늘었다 [보도에 따르면]',
            '#99',
            '매출이 늘었다',
        ],
    ])('합치기 변형: %s', (_label, prev, lone, expected) => {
        expect(keyEvents([prev, lone])).toEqual([expected]);
    });

    it('문구가 없으면 끝 문장부호를 건드리지 않는다(말줄임표)', () => {
        expect(keyEvents(['논의가 이어졌다..', '#1'])).toEqual([
            '논의가 이어졌다. (10월 15일, Reuters).',
        ]);
    });

    it('#가 없는 숫자 불릿은 표식으로 보지 않는다', () => {
        expect(keyEvents(['주주총회 [일정 미정]', '2026'])).toEqual([
            '주주총회 [일정 미정]',
            '2026',
        ]);
    });

    it('앞 불릿 끝 공백·느낌표 뒤의 대괄호 문구도 지운다', () => {
        expect(keyEvents(['매출이 늘었다 [보도에 따르면] ', '#1'])).toEqual([
            '매출이 늘었다 (10월 15일, Reuters)',
        ]);
        expect(keyEvents(['사상 최대 매출 [보도에 따르면]!', '#1'])).toEqual([
            '사상 최대 매출! (10월 15일, Reuters)',
        ]);
    });

    it('뒤에 번호 불릿이 없으면 끝의 대괄호 문구는 본문으로 남긴다', () => {
        const result = applyNewsCitations(
            {
                currentDriverKo: '동인',
                keyEventsKo: ['신제품을 공개했습니다 [속보]', '사건 [#1]'],
                upcomingEventsKo: [],
                overallSentiment: 'neutral',
            },
            ctx()
        );
        expect(result.keyEventsKo[0]).toBe('신제품을 공개했습니다 [속보]');
    });
});
