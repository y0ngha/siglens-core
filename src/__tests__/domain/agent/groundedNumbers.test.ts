import { describe, expect, it } from 'vitest';
import { findUngroundedNumbers } from '@/domain/agent/groundedNumbers';

describe('findUngroundedNumbers', () => {
    it('툴 결과에 그대로 있는 숫자는 근거 있음으로 본다', () => {
        const answer = '현재가는 187.20달러입니다.';
        const results = ['{"price":187.20,"change":1.5}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('표시 소수 자릿수로 반올림한 값이 일치하면 근거 있음으로 본다', () => {
        const answer = 'AAPL은 $187.20 근처입니다.';
        const results = ['{"price":187.1953}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    /**
     * 정확히 반 단위(26333.035)는 이진 부동소수로 26333.03499…라 `toFixed(2)`가
     * `26333.03`을 낸다. 모델은 반올림해 `26,333.04`라고 쓰므로 문자열 비교는
     * 멀쩡한 지수 값을 근거 없음으로 찍었다(실제 지수 값에서 발생).
     */
    it('반 단위 경계값은 양쪽 반올림 표기 모두 근거 있음으로 본다', () => {
        const tool = [JSON.stringify({ price: 26333.035 })];
        expect(findUngroundedNumbers('나스닥 26,333.04', tool)).toEqual([]);
        expect(findUngroundedNumbers('나스닥 26,333.03', tool)).toEqual([]);
    });

    it('반 단위를 넘어서는 차이는 여전히 근거 없음으로 본다', () => {
        const tool = [JSON.stringify({ price: 26333.046 })];
        expect(findUngroundedNumbers('나스닥 26,333.04', tool)).toEqual([
            '26,333.04',
        ]);
    });

    /** 허용 오차는 부동소수 해상도만큼만 — 값 크기에 비례해 넓어지면 안 된다. */
    it('큰 정수 금액은 1 차이도 근거 없음으로 본다', () => {
        const tool = [JSON.stringify({ marketCap: 3_500_000_000_000 })];
        expect(
            findUngroundedNumbers('시가총액 3,500,000,000,002달러', tool)
        ).toEqual(['3,500,000,000,002']);
        expect(
            findUngroundedNumbers('시가총액 3,500,000,000,000달러', tool)
        ).toEqual([]);
    });

    it('단위 환산(억) 비교도 반 단위 경계를 허용한다', () => {
        const tool = [JSON.stringify({ volume: 150_000_000 })];
        expect(findUngroundedNumbers('거래량 1.5억', tool)).toEqual([]);
    });

    it('₩ 원화 인접 표기와 쉼표 구분자를 정규화해 비교한다', () => {
        const answer = '목표가는 ₩71,000 입니다.';
        const results = ['{"targetPrice":71000}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('퍼센트 토큰도 값만 일치하면 근거 있음으로 본다', () => {
        const answer = '성장률은 3.5%로 전망됩니다.';
        const results = ['{"growthRate":3.5}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('툴 결과 어디에도 없는 숫자는 근거 없음으로 보고한다', () => {
        const answer = '현재가는 $999.99입니다.';
        const results = ['{"price":187.20}'];
        expect(findUngroundedNumbers(answer, results)).toEqual(['999.99']);
    });

    it('3자리 미만 정수와 4자리 연도는 무의미한 숫자로 무시한다', () => {
        const answer = '3개의 패턴이 2026년에 감지되었습니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual([]);
    });

    it('연도가 아닌 4자리 정수는 근거 확인 대상이다', () => {
        const answer = '거래량은 1234주였습니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual(['1234']);
        expect(findUngroundedNumbers(answer, ['{"volume":1234}'])).toEqual([]);
    });

    it('ISO 날짜 조각은 연도 범위를 벗어나도 무시한다', () => {
        const answer = '기준일은 2231-05-01 입니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual([]);
    });

    it('시:분 형태의 숫자는 자릿수와 무관하게 무시한다', () => {
        const answer = '경과 시간은 100:30 이었습니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual([]);
    });

    it('목록 번호는 무시하지만 본문의 같은 숫자는 그대로 검사한다', () => {
        const answer = '125) 이번 분기 매출은 125달러 증가했습니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual(['125']);
    });

    it('중복 등장한 근거 없는 숫자는 최초 등장 순서로 한 번만 반환한다', () => {
        const answer = '$500이 두 번, $500 나옵니다. 그리고 $700도 있습니다.';
        expect(findUngroundedNumbers(answer, [])).toEqual(['500', '700']);
    });

    it('파생 계산값(합/차)은 알려진 한계로 근거 없음으로 보고될 수 있다', () => {
        const answer = '두 값의 차이는 12.34입니다.';
        const results = ['{"a":50.00,"b":37.66}'];
        expect(findUngroundedNumbers(answer, results)).toEqual(['12.34']);
    });

    it('"-" 범위 구분자는 단항 부호로 오인하지 않는다 (5-10%)', () => {
        const answer = '예상 변동폭은 5-10% 입니다.';
        expect(findUngroundedNumbers(answer, ['{"low":5,"high":10}'])).toEqual(
            []
        );
        // 10%만 없으면 10만 근거 없음으로 보고되고 -10%로 합쳐지지 않는다.
        expect(findUngroundedNumbers(answer, ['{"low":5}'])).not.toContain(
            '-10%'
        );
    });

    it('"~" 범위 구분자도 두 숫자로 분리한다 (5~10%)', () => {
        const answer = '예상 변동폭은 5~10% 입니다.';
        expect(findUngroundedNumbers(answer, ['{"low":5,"high":10}'])).toEqual(
            []
        );
    });

    it('진짜 음수는 부호를 유지해 검사한다', () => {
        const answer = '전일 대비 -5.2% 하락했습니다.';
        expect(findUngroundedNumbers(answer, ['{"change":-5.2}'])).toEqual([]);
        expect(findUngroundedNumbers(answer, ['{"change":5.2}'])).toEqual([
            '-5.2%',
        ]);
    });

    it('가짜 음수(범위 구분자에서 나온)가 실제 음수 툴 값에 잘못 근거되지 않는다', () => {
        const answer = '거래 범위는 3-5 사이입니다.';
        // 툴에 -5가 있어도 "3-5"의 "5"는 양수이므로 근거되면 안 된다.
        expect(findUngroundedNumbers(answer, ['{"delta":-5}'])).toEqual([]);
        // 5는 <3자리라 애초에 무시 대상 — 좀 더 큰 값으로 재검증.
        const answer2 = '거래 범위는 300-500 사이입니다.';
        expect(findUngroundedNumbers(answer2, ['{"delta":-500}'])).toEqual([
            '300',
            '500',
        ]);
    });

    it('과학적 표기법(JSON 숫자)은 하나의 값으로 파싱된다', () => {
        const answer = '오차율은 0.00001234 수준입니다.';
        const results = ['{"epsilon":1.234e-5}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('과학적 표기법(JSON 문자열 안)도 하나의 값으로 파싱된다', () => {
        const answer = '성장률은 3400입니다.';
        const results = ['{"note":"grew by 3.4E+3 percent"}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('과학적 표기법(비-JSON 텍스트 폴백)도 1.234와 -5로 쪼개지지 않는다', () => {
        const answer = '오차율은 0.00001234 수준입니다.';
        const results = ['epsilon value: 1.234e-5 measured this cycle'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('JSON 배열의 콤마가 숫자 그룹핑으로 오인되지 않는다', () => {
        const answer = '값은 2와 3입니다.';
        // 과거 정규식 방식이면 "[1,2,3]"이 "1,2,3"(=123)으로 합쳐 잘못 파싱될 수 있었다.
        const results = ['{"values":[1,2,3]}'];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
        expect(findUngroundedNumbers('값은 123입니다.', results)).toEqual([
            '123',
        ]);
    });

    it('단일 한국 단위(억/조/만)는 실수 값으로 환산해 근거를 확인한다', () => {
        const answer = '시가총액은 1.2억원입니다.';
        expect(
            findUngroundedNumbers(answer, ['{"marketCap":120000000}'])
        ).toEqual([]);
        // 반올림 허용: 1.2억의 1자리 소수 정밀도로 반올림해 일치.
        expect(
            findUngroundedNumbers(answer, ['{"marketCap":119800000}'])
        ).toEqual([]);
        expect(
            findUngroundedNumbers(answer, ['{"marketCap":300000000}'])
        ).toEqual(['1.2억']);

        const jo = '예상 매출은 3조 5천억원입니다.';
        // "3조"는 3e12로 근거되고, "5"(천억의 앞자리)는 자릿수 미만이라 무시된다 —
        // 복합 단위는 변환하지 않고 건드리지 않는 알려진 한계.
        expect(findUngroundedNumbers(jo, ['{"revenue":3e12}'])).toEqual([]);
    });

    it('도구 문장에 이미 한국 단위로 적힌 수치("1,132억")를 답이 그대로 옮기면 근거로 본다', () => {
        // 실제 사례: overall 분석 요약의 "매출 1,132억 달러"를 답이 옮겼는데
        // 도구 숫자가 1132로만 수집돼 단위 경로(1132÷1e8)와 어긋나 오탐이 났다.
        const results = ['{"summary":"10월 29일 실적 매출 1,132억 달러 예상"}'];
        expect(findUngroundedNumbers('매출 1,132억 달러', results)).toEqual([]);
        expect(
            findUngroundedNumbers('매출 1.2만 달러', ['{"summary":"1.2만"}'])
        ).toEqual([]);
        // 단위 없는 같은 숫자는 여전히 단위 수치를 근거하지 못한다.
        expect(
            findUngroundedNumbers('매출 1,132억 달러', ['{"count":1132}'])
        ).toEqual(['1,132억']);
    });
    it('JSON 파싱 시 Infinity가 되는 값(1e400)은 근거 집합에 넣지 않고, 나머지 값은 그대로 근거로 쓴다', () => {
        const results = ['{"huge":1e400,"price":187.25}'];
        expect(
            findUngroundedNumbers('가격은 187.25달러입니다.', results)
        ).toEqual([]);
        expect(
            findUngroundedNumbers('가격은 999.5달러입니다.', results)
        ).toEqual(['999.5']);
    });

    it('JSON의 null 리프는 건너뛰고 형제 값은 JSON 경로로 계속 수집한다', () => {
        const results = [
            '{"price":null,"nested":{"close":null,"open":71200},"values":[1,2,3]}',
        ];
        expect(
            findUngroundedNumbers('시가는 71,200원입니다.', results)
        ).toEqual([]);
        // null에서 던지고 정규식 폴백으로 떨어지면 "[1,2,3]"이 123으로 합쳐져
        // 근거로 잡힌다 — JSON 경로가 유지되어야 123은 근거 없음이다.
        expect(findUngroundedNumbers('값은 123입니다.', results)).toEqual([
            '123',
        ]);
    });

    it('숫자가 답변 문자열의 맨 끝에 와도(다음 문자 없음) 정상 판정한다', () => {
        expect(
            findUngroundedNumbers('종가 71200', ['{"close":71200}'])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('종가 71300', ['{"close":71200}'])
        ).toEqual(['71300']);
    });

    it('지수 이름 자체의 숫자(구성종목 수 등)만 근거 확인 대상에서 뺀다', () => {
        // "S&P 500"의 500은 이름이므로 스킵되지만, 뒤따르는 실제 지수값은
        // 그대로 검사 대상이다.
        expect(
            findUngroundedNumbers('S&P 500 지수는 7,656.98 (+0.86%)', [
                '{"price":7656.98,"changesPercentage":0.86}',
            ])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('S&P 500 지수는 7,656.98 입니다.', [])
        ).toEqual(['7,656.98']);
        expect(
            findUngroundedNumbers('나스닥100 지수가 상승했습니다.', [])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('코스피 200 지수가 상승했습니다.', [])
        ).toEqual([]);
    });

    it('러셀 지수 이름의 번호(1000·2000·3000)는 이름이라 스킵하고, 그 뒤의 실제 지수값은 검사한다', () => {
        expect(
            findUngroundedNumbers('러셀 1000과 러셀 3000이 올랐어요.', [])
        ).toEqual([]);
        expect(findUngroundedNumbers('러셀2000이 올랐어요.', [])).toEqual([]);
        expect(
            findUngroundedNumbers('러셀 2000은 2,350.12에 마감했어요.', [])
        ).toEqual(['2,350.12']);
        expect(
            findUngroundedNumbers('러셀 2000은 2,350.12에 마감했어요.', [
                '{"price":2350.12}',
            ])
        ).toEqual([]);
    });

    it('지수 이름 뒤에 오는 실제 지수값(구성종목 수가 아닌 숫자)은 이름과 무관하게 그대로 검사한다', () => {
        // 회귀 방지: 예전 구현은 이름 뒤에 오는 "아무 숫자"를 다 스킵해
        // 가장 중요한 주장 유형(지수 종가 자체)을 놓쳤다.
        expect(
            findUngroundedNumbers('나스닥 26,655.16에 마감했습니다.', [])
        ).toEqual(['26,655.16']);
        expect(
            findUngroundedNumbers('나스닥 26,655.16에 마감했습니다.', [
                '{"price":26655.16}',
            ])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('코스피 2,650선을 돌파했습니다.', [])
        ).toEqual(['2,650']);
        expect(
            findUngroundedNumbers('코스피 2,650선을 돌파했습니다.', [
                '{"price":2650}',
            ])
        ).toEqual([]);
    });

    it('알려진 한계: 이름 뒤 숫자가 이름의 구성종목 수와 정확히 같은 값이면 진짜 지수값이어도 스킵된다', () => {
        // "코스피 200"은 이름(코스피 200 지수)과 "지수가 정확히 200을 돌파"라는
        // 실제 주장을 정규식으로 구분할 수 없다 — 결과가 비차단 로그에만
        // 쓰이므로 받아들이는 한계다.
        expect(findUngroundedNumbers('코스피 200선 돌파했습니다.', [])).toEqual(
            []
        );
    });

    it('회귀 방지: 이름 번호 뒤에 쉼표로 이어지는 값은 이름 스팬이 값 전체를 삼키지 않는다', () => {
        // "다우 30,214.55"에서 "30"은 다우지수(Dow 30)의 이름이지만, 뒤에
        // 쉼표+숫자("214.55")가 바로 이어지므로 이는 이름이 아니라 실제
        // 값("30,214.55")의 천단위 구분자다 — 이름 스팬은 여기서 매치되면
        // 안 되고, NUMBER_RE가 뽑아낸 전체 토큰이 그대로 검사돼야 한다.
        expect(
            findUngroundedNumbers('다우 30,214.55에 마감했습니다.', [])
        ).toEqual(['30,214.55']);
        expect(
            findUngroundedNumbers('다우 30,214.55에 마감했습니다.', [
                '{"price":30214.55}',
            ])
        ).toEqual([]);
    });

    it('이름 번호 여러 개가 쉼표로 나열돼도 각각 이름으로 스킵된다', () => {
        expect(
            findUngroundedNumbers('S&P 500, 나스닥 100 모두 상승했습니다.', [])
        ).toEqual([]);
    });

    it('기간 라벨 뒤에 이어지는 별개의 실제 값은 라벨과 무관하게 그대로 검사한다', () => {
        expect(
            findUngroundedNumbers('20일선 12,345 부근에서 지지받았습니다.', [])
        ).toEqual(['12,345']);
    });

    it('지수 이름이 아닌 일반 숫자는 여전히 근거 확인 대상이다', () => {
        expect(findUngroundedNumbers('총 500명이 참여했습니다.', [])).toEqual([
            '500',
        ]);
    });

    it('이동평균/기간 라벨(200일선, MA200, EMA50, 50-day)은 값 주장이 아니므로 무시한다', () => {
        expect(
            findUngroundedNumbers('200일선을 상향 돌파했습니다.', [])
        ).toEqual([]);
        // MA200/EMA50은 숫자가 문자 "A" 바로 뒤에 붙어 있어 NUMBER_RE 자체가
        // 애초에 매치하지 않는다 — 별도 패턴 없이도 이미 무시 대상이다.
        expect(
            findUngroundedNumbers('MA200을 지지선으로 삼고 있습니다.', [])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('EMA50 아래에서 거래되고 있습니다.', [])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('50-day 이동평균선을 회복했습니다.', [])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('200일 이동평균선 위에 있습니다.', [])
        ).toEqual([]);
    });

    it('진짜 날짜 기준 주장("300일 기준 종가")은 기간 라벨과 달리 그대로 검사한다', () => {
        expect(
            findUngroundedNumbers('300일 기준 종가는 187달러입니다.', [])
        ).toEqual(['300', '187']);
    });

    it('소수점이 있는 기간 라벨("12.5-day")도 소수부까지 통째로 무시한다', () => {
        expect(
            findUngroundedNumbers('12.5-day 이동평균을 회복했습니다.', [])
        ).toEqual([]);
    });

    it('퍼센트 토큰은 툴이 비율(소수)로 반환해도 ×100 환산으로 근거를 확인한다', () => {
        const answer = '영업이익률 33.17%, 순이익률 27.62%, ROE 137.18%';
        const results = [
            '{"operatingMargin":0.3317,"netMargin":0.2762,"roe":1.3718}',
        ];
        expect(findUngroundedNumbers(answer, results)).toEqual([]);
    });

    it('퍼센트 ×100 환산은 대응하는 비율이 없으면 여전히 근거 없음으로 남긴다', () => {
        const answer = '영업이익률 33.17%입니다.';
        expect(
            findUngroundedNumbers(answer, ['{"operatingMargin":0.5}'])
        ).toEqual(['33.17%']);
    });

    it('정수 툴 값은 ×100 환산 대상에서 제외한다 — count:3이 300%를 근거해주면 안 된다', () => {
        expect(
            findUngroundedNumbers('참여율은 300%입니다.', ['{"count":3}'])
        ).toEqual(['300%']);
    });

    it('절댓값이 10을 넘는 큰 비율은 ×100 환산 대상에서 제외한다 — PE 37.93이 3793%를 근거해주면 안 된다', () => {
        expect(
            findUngroundedNumbers('상승률은 3793%입니다.', ['{"pe":37.93}'])
        ).toEqual(['3793%']);
    });

    it('절댓값 10 이하 소수 비율은 ×100 환산으로 근거를 확인한다 — ROE 1.3718 → 137.18%, margin 0.5 → 50%', () => {
        expect(
            findUngroundedNumbers('ROE는 137.18%입니다.', ['{"roe":1.3718}'])
        ).toEqual([]);
        expect(
            findUngroundedNumbers('마진은 50%입니다.', ['{"margin":0.5}'])
        ).toEqual([]);
    });

    it('알려진 한계: 툴 결과 JSON이 숫자 중간에서 잘리면 실제로 근거 있는 값도 근거 없음으로 보고된다', () => {
        // "26333.0391"가 "26333.0"에서 잘려 JSON.parse가 실패하고, 정규식
        // 폴백이 잘린 값을 그대로 읽어 "26,333.04"와 어긋난다 — 호출자의
        // 툴 실행기가 JSON-safe 경계에서 자르지 않는 한 이 함수로는 복구 불가능.
        const truncated = '{"price":26333.0';
        expect(findUngroundedNumbers('나스닥: 26,333.04', [truncated])).toEqual(
            ['26,333.04']
        );
    });

    /**
     * 도구 결과는 하락을 부호 있는 숫자로 주고({"changePct": -2.89}), 답변은 방향을
     * 말로 쓰며 숫자를 부호 없이 옮긴다("2.89% 내린"). 부호까지 비교하던 때는 이
     * 정당한 인용을 근거 없음으로 찍었다.
     */
    describe('지수 등락률(%)을 도구 결과에서 그대로 옮긴 경우', () => {
        it.each([
            ['2.89% 내린 채 마감했어요', '{"changePct":-2.89}'],
            ['3.13% 하락했어요', '{"changePercent": -3.13}'],
            ['2.89% 내렸어요', '{"changePct":-2.8912}'],
            ['2.89% 내렸어요', '{"changePct":-2.885}'],
            ['2.89%↓', '{"changePct":-2.89}'],
            ['2.89% 내렸어요', '{"change_pct":"-2.89 %"}'],
            ['2.89% 내렸어요', '{"item":{"quote":{"pct":"-2.89%"}}}'],
            ['2.89% 내렸어요', '{"pct":-0.0289}'],
            ['3.13% 올랐어요', '{"changesPercentage":3.1349}'],
            ['3.13% 올랐어요', '{"changePercent":"+3.13%"}'],
        ])('%s | %s', (answer, tool) => {
            expect(findUngroundedNumbers(answer, [tool])).toEqual([]);
        });

        it('부호를 직접 쓴 숫자는 도구 값의 부호와 같아야 한다', () => {
            expect(
                findUngroundedNumbers('코스피 -2.89%', ['{"changePct":-2.89}'])
            ).toEqual([]);
            expect(
                findUngroundedNumbers('코스피 -2.89%', ['{"changePct":2.89}'])
            ).toEqual(['-2.89%']);
            expect(
                findUngroundedNumbers('코스피 +2.89%', ['{"changePct":-2.89}'])
            ).toEqual(['+2.89%']);
        });

        it('표시 자릿수 반올림 범위를 벗어나는 값은 음수여도 근거 없음으로 본다', () => {
            expect(
                findUngroundedNumbers('2.89% 내렸어요', ['{"changePct":-2.9}'])
            ).toEqual(['2.89%']);
        });

        it('부호 없는 일반 숫자는 음수 도구 값의 크기로 근거되지 않는다', () => {
            expect(
                findUngroundedNumbers('거래 범위는 300-500 사이입니다.', [
                    '{"delta":-500}',
                ])
            ).toEqual(['300', '500']);
        });

        it('방향어가 도구 값의 부호와 어긋나면 크기만으로 근거되지 않는다', () => {
            for (const answer of [
                '2.89% 올랐어요',
                '2.89% 상승했어요',
                '2.89% 오른 채 마감했어요',
                '2.89% 뛰었어요',
            ]) {
                expect(
                    findUngroundedNumbers(answer, ['{"changePct":-2.89}'])
                ).toEqual(['2.89%']);
            }
        });

        it('하락어가 수준(level) 값 뒤에 와도 양수 도구 값은 근거로 본다', () => {
            expect(
                findUngroundedNumbers('영업이익률이 15%로 떨어졌어요', [
                    '{"operatingMargin":0.15}',
                ])
            ).toEqual([]);
            expect(
                findUngroundedNumbers('영업이익률이 15%로 떨어졌어요', [
                    '{"operatingMargin":15}',
                ])
            ).toEqual([]);
            expect(
                findUngroundedNumbers('점유율이 30%까지 내려갔어요', [
                    '{"share":30}',
                ])
            ).toEqual([]);
        });

        it('같은 크기의 음수·양수 도구 값이 함께 있으면 하락어가 있어도 근거로 본다', () => {
            expect(
                findUngroundedNumbers('영업이익률이 15%로 떨어졌어요', [
                    '{"change":-15,"margin":15}',
                ])
            ).toEqual([]);
        });

        it('방향어가 같은 절 밖이면 크기 근거를 막지 않는다', () => {
            expect(
                findUngroundedNumbers('2.89%, 지수는 올랐어요', [
                    '{"changePct":-2.89}',
                ])
            ).toEqual([]);
        });

        it('도구 어디에도 없는 숫자는 여전히 근거 없음으로 본다', () => {
            expect(
                findUngroundedNumbers('코스피는 7,000선을 넘었어요', [
                    '{"kospi":{"price":2650.12,"changePct":-2.89}}',
                ])
            ).toEqual(['7,000']);
            expect(
                findUngroundedNumbers('4.5% 내렸어요', ['{"changePct":-2.89}'])
            ).toEqual(['4.5%']);
        });
    });
});
