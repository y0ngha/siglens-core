import { describe, expect, it } from 'vitest';
import {
    AGENT_FOLLOW_UP_MARKER,
    dropRepeatedFollowUps,
    formatAgentFollowUpLine,
    splitAgentFollowUps,
    stripAgentFollowUpMarker,
    visibleAgentAnswerLineLength,
} from '@/domain/agent/agentFollowUps';

const BODY = '결론입니다.\n\n- 근거 하나\n- 근거 둘';

describe('splitAgentFollowUps 함수는', () => {
    it('마커 상수는 [[followups]]이다', () => {
        expect(AGENT_FOLLOW_UP_MARKER).toBe('[[followups]]');
    });

    it('마지막 줄의 마커를 본문에서 떼고 항목을 돌려준다', () => {
        const result = splitAgentFollowUps(
            `${BODY}\n\n[[followups]] 지표별 근거 보여줘 | 옵션 가격대는? | 실적 숫자 자세히`
        );
        expect(result.body).toBe(BODY);
        expect(result.followUps).toEqual([
            '지표별 근거 보여줘',
            '옵션 가격대는?',
            '실적 숫자 자세히',
        ]);
    });

    it('항목 1개도 받는다', () => {
        expect(
            splitAgentFollowUps(`${BODY}\n[[followups]] 주봉으로도 볼까?`)
        ).toEqual({ body: BODY, followUps: ['주봉으로도 볼까?'] });
    });

    it('마커 뒤 공백 없이 붙어 있어도, 줄 앞뒤 공백이 있어도 받는다', () => {
        expect(
            splitAgentFollowUps(`${BODY}\n  [[followups]]A|B  \n`).followUps
        ).toEqual(['A', 'B']);
    });

    it('각 항목을 trim하고 빈 항목을 버린다', () => {
        expect(
            splitAgentFollowUps('본문\n[[followups]]  A  | | B ||').followUps
        ).toEqual(['A', 'B']);
    });

    it('항목은 3개까지만 남긴다', () => {
        expect(
            splitAgentFollowUps('본문\n[[followups]] 1 | 2 | 3 | 4 | 5')
                .followUps
        ).toEqual(['1', '2', '3']);
    });

    it('항목은 60자에서 자른다 (한글 포함, 코드 포인트 기준)', () => {
        const long = '가'.repeat(80);
        const [item] = splitAgentFollowUps(
            `본문\n[[followups]] ${long}`
        ).followUps;
        expect(Array.from(item)).toHaveLength(60);
        const exactly = '나'.repeat(60);
        expect(
            splitAgentFollowUps(`본문\n[[followups]] ${exactly}`).followUps
        ).toEqual([exactly]);
    });

    it.each([
        ['A | B]]', ['A', 'B']],
        ['A ]] | B', ['A', 'B']],
        ['A | **B**]]', ['A', 'B']],
        ['A | B [[/followups]]', ['A', 'B']],
        ['A | B [[followups]]', ['A', 'B']],
        ['A | B [[Follow-Ups]] [[/FOLLOWUPS]]', ['A', 'B']],
        ['A | B]]?', ['A', 'B?']],
        ['A | 공시 [[8-K]]]]', ['A', '공시 [[8-K]]']],
        ['A | B [[followups', ['A', 'B']],
        ['A | B [[다른 글', ['A', 'B']],
    ])('항목 끝에 남은 마커 찌꺼기를 지운다: %s', (rest, expected) => {
        expect(splitAgentFollowUps(`본문\n[[followups]] ${rest}`)).toEqual({
            body: '본문',
            followUps: expected,
        });
    });

    it('[[ ]]로 통째로 감싼 항목은 벗기고, 목록 전체를 감싼 괄호도 벗긴다', () => {
        expect(
            splitAgentFollowUps('본문\n[[followups]] [[옵션은?]] | [[실적은?]]')
                .followUps
        ).toEqual(['옵션은?', '실적은?']);
        expect(
            splitAgentFollowUps('본문\n[[followups]] [[옵션은? | 실적은?]]')
                .followUps
        ).toEqual(['옵션은?', '실적은?']);
    });

    it.each([
        ['[[[[옵션은?]]]] | 실적은?', ['옵션은?', '실적은?']],
        ['[[[[[[옵션은? | 실적은?]]]]]]', ['옵션은?', '실적은?']],
        ['[[옵션은? | 실적은?', ['옵션은?', '실적은?']],
        ['옵션은?]]]] | [[[[실적은?', ['옵션은?', '실적은?']],
    ])(
        '여러 겹으로 감쌌거나 닫지 않은 괄호도 질문을 잃지 않는다: %s',
        (line, expected) => {
            expect(
                splitAgentFollowUps(`본문\n[[followups]] ${line}`).followUps
            ).toEqual(expected);
        }
    );

    it('겹겹이 감싼 괄호도 한 겹씩 줄어들어 끝난다', () => {
        const nested = `${'[['.repeat(50)}옵션은?${']]'.repeat(50)}`;
        expect(
            splitAgentFollowUps(`본문\n[[followups]] ${nested} | 실적은?`)
                .followUps
        ).toEqual(['옵션은?', '실적은?']);
    });

    it.each(['공시 [[8-K]] 내용은?', '공시 [[8-K]]', '[[8-K]]와 [[10-Q]]'])(
        '항목 안의 짝 맞는 대괄호는 남긴다: %s',
        item => {
            expect(
                splitAgentFollowUps(`본문\n[[followups]] ${item}`).followUps
            ).toEqual([item]);
        }
    );

    it.each([']]', '[[followups]]', '[[/followups]]', '[[/follow', '[[]]'])(
        '찌꺼기뿐이라 비게 된 항목은 버린다: %s',
        residue => {
            expect(
                splitAgentFollowUps(`본문\n[[followups]] ${residue} | A`)
                    .followUps
            ).toEqual(['A']);
        }
    );

    it('닫는 괄호가 아주 길게 이어져도 던지지 않는다', () => {
        expect(
            splitAgentFollowUps(`본문\n[[followups]] A${']'.repeat(20_000)}`)
                .followUps
        ).toEqual(['A']);
    });

    it('마커 없는 답변은 본문에 ]] 나 | 가 있어도 그대로다', () => {
        const text = '| 종목 | 값 |\n배열 [[1, 2]] 끝]]';
        expect(splitAgentFollowUps(text)).toEqual({
            body: text,
            followUps: [],
        });
    });

    it('항목 끝의 대괄호 하나는 찌꺼기로 보지 않는다', () => {
        expect(
            splitAgentFollowUps('본문\n[[followups]] 공시 [8-K]').followUps
        ).toEqual(['공시 [8-K]']);
    });

    it('중복 항목은 처음 것만 남기고, 상한 3개는 중복을 뺀 뒤에 센다', () => {
        expect(
            splitAgentFollowUps(
                '본문\n[[followups]] RSI는? | rsi는 | B | C | D'
            ).followUps
        ).toEqual(['RSI는?', 'B', 'C']);
    });

    describe('마커가 마지막 줄이 아니거나 꾸밈과 함께 오면', () => {
        it('마커 줄 뒤에 다른 줄이 와도 마커 줄을 빼고 항목을 돌려준다', () => {
            expect(
                splitAgentFollowUps(
                    `${BODY}\n[[followups]] A | B\n출처: 회사 공시`
                )
            ).toEqual({
                body: `${BODY}\n출처: 회사 공시`,
                followUps: ['A', 'B'],
            });
        });

        it('마지막 문장과 같은 줄에 이어 쓴 마커는 마커부터 줄 끝까지 뺀다', () => {
            expect(
                splitAgentFollowUps('결론입니다. [[followups]] A | B')
            ).toEqual({ body: '결론입니다.', followUps: ['A', 'B'] });
        });

        it.each([
            '- [[followups]] A | B',
            '> [[followups]] A | B',
            '  * [[followups]] A | B',
            '**[[followups]]** A | B',
            '`[[followups]] A | B`',
            '**[[followups]] A | B**',
        ])(
            '%s 처럼 꾸밈만 앞에 있으면 줄째로 빼고 꾸밈 없는 항목을 돌려준다',
            line => {
                expect(splitAgentFollowUps(`${BODY}\n${line}`)).toEqual({
                    body: BODY,
                    followUps: ['A', 'B'],
                });
            }
        );

        it.each([
            '[[FOLLOWUPS]]',
            '[[follow-ups]]',
            '[[follow_ups]]',
            '[[follow ups]]',
            '[[followup]]',
            '[[ followups ]]',
        ])('%s 같은 변형도 마커로 읽는다', marker => {
            expect(splitAgentFollowUps(`${BODY}\n${marker} A | B`)).toEqual({
                body: BODY,
                followUps: ['A', 'B'],
            });
        });

        it('마커가 여럿이면 모두 빼고 항목이 있는 마지막 마커의 항목을 쓴다', () => {
            expect(
                splitAgentFollowUps(
                    `[[followups]] 옛 질문\n${BODY}\n[[followups]] A | B\n[[followups]] | |`
                )
            ).toEqual({ body: BODY, followUps: ['A', 'B'] });
        });

        it('항목이 하나도 남지 않는 마커 줄도 본문에서 빼고 followUps는 비운다', () => {
            expect(splitAgentFollowUps('본문\n[[followups]] | |')).toEqual({
                body: '본문',
                followUps: [],
            });
        });

        it('CRLF 줄바꿈에서도 마커 줄을 뺀다', () => {
            expect(
                splitAgentFollowUps('본문\r\n[[followups]] A | B\r\n')
            ).toEqual({ body: '본문', followUps: ['A', 'B'] });
        });
    });

    it('[ 한 글자만 있는 줄이 아니라 일반 대괄호 줄(각주 등)은 건드리지 않는다', () => {
        const text = '본문\n[1] 각주입니다.';
        expect(splitAgentFollowUps(text)).toEqual({
            body: text,
            followUps: [],
        });
    });

    it('마커가 아닌 [[ 줄은 건드리지 않는다', () => {
        const text = '본문\n[[1]] 각주입니다.';
        expect(splitAgentFollowUps(text)).toEqual({
            body: text,
            followUps: [],
        });
    });

    describe('스트리밍 중 아직 덜 쓰인 마지막 줄은', () => {
        it.each([
            '[',
            '[[',
            '[[f',
            '[[follow',
            '[[followups]',
            '[[followups]]',
            '[[followups]]  ',
            '[[FOLL',
            '[[ follow-u',
            '- [[follow',
            '**[[',
        ])('%s 이면 본문에서 감추고 followUps는 비운다', partial => {
            expect(splitAgentFollowUps(`${BODY}\n\n${partial}`)).toEqual({
                body: BODY,
                followUps: [],
            });
        });

        it('문장 끝에 이어 쓰는 중인 마커 앞부분은 그 앞에서 자른다', () => {
            expect(splitAgentFollowUps(`${BODY}\n끝 문장. [[foll`)).toEqual({
                body: `${BODY}\n끝 문장.`,
                followUps: [],
            });
        });

        it('마커가 될 수 없는 [ 로 끝나는 줄은 그대로 둔다', () => {
            const text = `${BODY}\n참고 [1]`;
            expect(splitAgentFollowUps(text)).toEqual({
                body: text,
                followUps: [],
            });
        });

        it('마커 줄이 다 닫히기 전의 줄 전체를 파싱한다 (완료 전엔 칩을 그리지 않는다는 전제)', () => {
            expect(
                splitAgentFollowUps(`${BODY}\n[[followups]] 지표별 근`)
            ).toEqual({ body: BODY, followUps: ['지표별 근'] });
        });
    });

    it('마커가 없으면 본문을 그대로 돌려준다', () => {
        expect(splitAgentFollowUps(BODY)).toEqual({
            body: BODY,
            followUps: [],
        });
    });

    it('빈 문자열·공백만 있는 입력도 그대로 돌려준다', () => {
        expect(splitAgentFollowUps('')).toEqual({ body: '', followUps: [] });
        expect(splitAgentFollowUps('  \n\n')).toEqual({
            body: '  \n\n',
            followUps: [],
        });
    });

    it('마커가 본문의 유일한 줄이면 본문은 빈 문자열이다', () => {
        expect(splitAgentFollowUps('[[followups]] A | B')).toEqual({
            body: '',
            followUps: ['A', 'B'],
        });
    });

    it('마커 줄 뒤에 빈 줄이 따라와도 마지막 비어 있지 않은 줄로 본다', () => {
        expect(
            splitAgentFollowUps(`${BODY}\n[[followups]] A | B\n\n\n`)
        ).toEqual({ body: BODY, followUps: ['A', 'B'] });
    });
});

describe('stripAgentFollowUpMarker 함수는', () => {
    it('마커가 없는 줄은 그대로 돌려준다', () => {
        expect(stripAgentFollowUpMarker('본문 [1] 출처')).toBe('본문 [1] 출처');
    });

    it('마커 앞의 글은 남기고 마커부터 줄 끝까지 뺀다', () => {
        expect(stripAgentFollowUpMarker('끝 문장. [[Follow-Ups]] A | B')).toBe(
            '끝 문장. '
        );
    });

    it.each([
        '[[followups]] A',
        '- [[followups]] A',
        '**[[followups]]** A',
        '  [[followups]]',
    ])('꾸밈만 앞에 있는 마커 줄(%s)은 null이다', line => {
        expect(stripAgentFollowUpMarker(line)).toBeNull();
    });
});

describe('visibleAgentAnswerLineLength 함수는', () => {
    describe('마커와 상관없는 줄은', () => {
        it('줄 전체 길이를 돌려준다', () => {
            expect(visibleAgentAnswerLineLength('평범한 줄')).toBe(5);
            expect(visibleAgentAnswerLineLength('')).toBe(0);
        });

        it('마커가 될 수 없는 [ 는 보여 준다', () => {
            expect(visibleAgentAnswerLineLength('참고 [1] 출처')).toBe(9);
            expect(visibleAgentAnswerLineLength('[[1]]')).toBe(5);
        });
    });

    describe('마커나 마커 앞부분이 있으면', () => {
        it('그 앞까지만 보여 준다', () => {
            expect(visibleAgentAnswerLineLength('끝 [[followups]] A')).toBe(2);
            expect(visibleAgentAnswerLineLength('끝 [[FOLL')).toBe(2);
            expect(visibleAgentAnswerLineLength('끝 [[ follow-u')).toBe(2);
            expect(visibleAgentAnswerLineLength('끝 [')).toBe(2);
        });

        it('앞의 공백이 아니라 [ 에서 자른다', () => {
            expect(visibleAgentAnswerLineLength('끝  [[f')).toBe(3);
        });

        it('꾸밈만 앞에 있으면 줄 전체를 보류한다', () => {
            expect(visibleAgentAnswerLineLength('[')).toBeNull();
            expect(visibleAgentAnswerLineLength('- [[foll')).toBeNull();
            expect(
                visibleAgentAnswerLineLength('**[[followups]]** A')
            ).toBeNull();
        });

        it('마커 앞부분으로 보는 [ 는 줄 끝에서 24자 안에 있는 것뿐이다', () => {
            // `[` 뒤에 공백만 오면 아직 마커가 될 수 있다. 24자를 넘기면 글로 보여 준다.
            const opening = `[${' '.repeat(23)}`;
            expect(visibleAgentAnswerLineLength(`끝 ${opening}`)).toBe(2);
            expect(visibleAgentAnswerLineLength(`끝 ${opening} `)).toBe(27);
        });
    });

    it('꾸밈뿐인 줄은 보류한다', () => {
        expect(visibleAgentAnswerLineLength('- ')).toBeNull();
        expect(visibleAgentAnswerLineLength('  ')).toBeNull();
    });
});

describe('formatAgentFollowUpLine 함수는', () => {
    it('항목을 마커 줄로 만들고 splitAgentFollowUps가 같은 항목으로 읽는다', () => {
        const line = formatAgentFollowUpLine(['A', 'B']);
        expect(line).toBe('[[followups]] A | B');
        expect(splitAgentFollowUps(`${BODY}\n\n${line}`)).toEqual({
            body: BODY,
            followUps: ['A', 'B'],
        });
    });

    it('구분자와 줄바꿈은 공백으로 바꾸고 공백을 하나로 줄인다', () => {
        expect(formatAgentFollowUpLine(['a|b', 'c\r\n  d'])).toBe(
            '[[followups]] a b | c d'
        );
    });

    it('먼저 3개를 고른 뒤 빈 항목을 버린다', () => {
        expect(formatAgentFollowUpLine([' ', 'A', 'B', 'C'])).toBe(
            '[[followups]] A | B'
        );
    });

    it('항목을 60자에서 자르고 splitAgentFollowUps의 상한과 같다', () => {
        const long = '가'.repeat(80);
        const items = [long, '나', '다', '라'];
        const line = formatAgentFollowUpLine(items);
        const parsed = splitAgentFollowUps(
            `[[followups]] ${items.join(' | ')}`
        );
        expect(splitAgentFollowUps(line).followUps).toEqual(parsed.followUps);
        expect(Array.from(parsed.followUps[0])).toHaveLength(60);
    });

    it('남는 항목이 없으면 빈 문자열이다', () => {
        expect(formatAgentFollowUpLine([])).toBe('');
        expect(formatAgentFollowUpLine(['|', '\n'])).toBe('');
    });
});

describe('dropRepeatedFollowUps 함수는', () => {
    it('이전에 낸 항목을 빼고 남은 항목의 순서와 표기를 지킨다', () => {
        expect(dropRepeatedFollowUps(['C?', 'A?', 'B?'], ['A?', 'Z?'])).toEqual(
            ['C?', 'B?']
        );
    });

    it.each([
        ['대소문자', 'rsi는 어때?', 'RSI는 어때?'],
        ['공백', ' 옵션  가격대는? ', '옵션 가격대는?'],
        ['끝 문장부호', '옵션 가격대는', '옵션 가격대는?'],
        ['전각 문장부호', '次の決算は？', '次の決算は'],
    ])('%s 차이는 같은 항목으로 본다', (_, current, earlier) => {
        expect(dropRepeatedFollowUps([current], [earlier])).toEqual([]);
    });

    it('가운데 문장부호나 낱말이 다르면 다른 항목이다', () => {
        const current = ['주봉으로 보면?', 'P/E는?'];
        expect(
            dropRepeatedFollowUps(current, ['월봉으로 보면?', 'PE는?'])
        ).toEqual(current);
    });

    it('이전 항목이 없으면 그대로, 지금 항목이 없으면 빈 배열이다', () => {
        expect(dropRepeatedFollowUps(['A', 'B'], [])).toEqual(['A', 'B']);
        expect(dropRepeatedFollowUps([], ['A'])).toEqual([]);
    });

    it('입력 배열을 바꾸지 않는다', () => {
        const current = ['A', 'B'];
        const earlier = ['a'];
        dropRepeatedFollowUps(current, earlier);
        expect(current).toEqual(['A', 'B']);
        expect(earlier).toEqual(['a']);
    });
});
