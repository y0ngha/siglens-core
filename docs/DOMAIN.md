# Domain

## 개요

`domain/`은 외부 의존성이 없는 순수 TypeScript 함수만 포함한다.
외부 라이브러리(technicalindicators 포함) import 금지.
모든 계산 로직은 직접 구현한다.

---

## 공통 타입

```typescript
// domain/types.ts

export type Timeframe = '5Min' | '15Min' | '30Min' | '1Hour' | '4Hour' | '1Day' | '1Week';
// provider가 서빙하는 타임프레임 — `1Week` 이전의 여섯 멤버. 주봉은 core가 일봉에서 만든다.
export type ProviderTimeframe = Exclude<Timeframe, '1Week'>;

export interface TickerBase {
    symbol: string;
    name: string;
    exchange: string;
    exchangeFullName: string;
}

export interface KoreanTickerEntry extends TickerBase {
    koreanName: string;
}

export interface TickerSearchResult extends TickerBase {
    koreanName?: string;
}

export interface Bar {
    time: number;   // Unix timestamp (초)
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    vwap?: number;  // Alpaca 제공
}

export interface VolumeProfileRow {
    price: number;    // bucket 중심가
    volume: number;   // 해당 구간 누적 거래량
}

export interface VolumeProfileResult {
    poc: number;                 // Point of Control 가격
    vah: number;                 // Value Area High
    val: number;                 // Value Area Low
    profile: VolumeProfileRow[]; // 가격대별 거래량 분포 (price 오름차순)
}

export interface IndicatorResult {
    macd: MACDResult[];
    bollinger: BollingerResult[];
    dmi: DMIResult[];
    stochastic: StochasticResult[];
    stochRsi: StochRSIResult[];
    rsi: (number | null)[];
    cci: (number | null)[];
    vwap: (number | null)[];
    ma: Record<number, (number | null)[]>;
    ema: Record<number, (number | null)[]>;
    volumeProfile: VolumeProfileResult | null;
    ichimoku: IchimokuResult[];
    atr: (number | null)[];
    obv: (number | null)[];
    parabolicSar: ParabolicSARResult[];
    williamsR: (number | null)[];
    supertrend: SupertrendResult[];
    mfi: (number | null)[];
    keltnerChannel: KeltnerChannelResult[];
    cmf: (number | null)[];
    donchianChannel: DonchianChannelResult[];
    buySellVolume: BuySellVolumeResult[];
    smc: SMCResult;
    squeezeMomentum: SqueezeMomentumResult[];
}

export interface MACDResult {
    macd: number | null;
    signal: number | null;
    histogram: number | null;
}

export interface BollingerResult {
    upper: number | null;
    middle: number | null;
    lower: number | null;
}

export interface DMIResult {
    diPlus: number | null;
    diMinus: number | null;
    adx: number | null;
}

export interface StochasticResult {
    percentK: number | null;
    percentD: number | null;
}

export interface StochRSIResult {
    k: number | null;
    d: number | null;
}
```

---

## 마켓 상수

```typescript
// domain/constants/market.ts

export const DEFAULT_TIMEFRAME: Timeframe = '1Day';

// provider가 서빙하는 타임프레임(옛 TIMEFRAMES, 같은 순서). 에이전트 도구 enum이 이 값을 쓴다.
export const PROVIDER_TIMEFRAMES: readonly ProviderTimeframe[] = ['5Min', '15Min', '30Min', '1Hour', '4Hour', '1Day'];

// 유효한 타임프레임 전체 목록 — URL 파라미터 검증 등 모든 검증은 이 상수를 기준으로 한다.
export const TIMEFRAMES: readonly Timeframe[] = [...PROVIDER_TIMEFRAMES, '1Week'];

// `'1Day'` 또는 `'1Week'`. `=== '1Day'`가 "분·시간봉이 아님"을 뜻하던 자리에 쓴다.
// 일봉에서만 측정한 규칙(base rate, 눌림 블록, 신뢰도 문장)은 `=== '1Day'`를 그대로 둔다.
export function isDailyOrLonger(timeframe: Timeframe): boolean;
export function isIntraday(timeframe: Timeframe): boolean;

// URL 쿼리 파라미터 등 외부 입력에서 Timeframe을 검증할 때 사용한다.
export function isValidTimeframe(value: string | undefined | null): value is Timeframe;
```

`isValidTimeframe`은 `TIMEFRAMES` 배열을 유일한 진실 공급원으로 삼는다.
호출 측에서 유효 타임프레임을 하드코딩하지 않는다.

---

## 티어 제한 설정

```typescript
// domain/tier.ts

export type Tier = 'free' | 'member' | 'pro';

export const TIER_CONFIG = {
  limits: {
    analysisPerDay: { free: Infinity, member: Infinity, pro: Infinity },
    chatbotPerDay: { free: Infinity, member: Infinity, pro: Infinity },
  },
  timeframes: {
    free: ['1Day'],
    member: ['1Day', '1Hour', '4Hour', '5Min', '15Min', '30Min', '1Week'],
    pro: ['1Day', '1Hour', '4Hour', '5Min', '15Min', '30Min', '1Week'],
  },
  infoDepth: {
    free: ['direction', 'summary'],
    member: ['direction', 'summary', 'partial_detail', 'full_detail', 'entry', 'stoploss', 'target', 'confidence'],
    pro: ['direction', 'summary', 'partial_detail', 'full_detail', 'entry', 'stoploss', 'target', 'confidence'],
  },
  // 실제 목록은 모델이 추가될 때마다 바뀐다 — 여기 인라인하면 반드시 드리프트하므로
  // `src/domain/tier.ts`의 FREE_MODELS / MEMBER_MODELS / BYOK_MODELS를 참조할 것.
  // 구조: free ⊂ member ⊂ pro (member/pro는 각각 하위 목록을 spread한다).
  // free = siglens가 서버 키로 요금을 대납하는 모델. 그 밖은 전부 프리미엄이며
  // pro가 아닌 등급은 BYOK 키가 있어야 호출된다(`isPremiumModel`/`requiresByokKey`).
  models: { free: [/* ... */], member: [/* ... */], pro: [/* ... */] },
  featureFlags: {
    enableTierRestrictions: false,
    enableTimeframeRestrictions: true,
    enableInfoDepthRestrictions: true,
  },
};
```

free-tier analysis gating부터 `timeframes`/`infoDepth`는 `member`와 `pro`가 **동일**하다.
둘 다 전체 타임프레임(`1Day`/`1Hour`/`4Hour`/`5Min`/`15Min`/`30Min`/`1Week`)과 전체 8단계
정보 깊이(`direction`~`confidence`)에 접근한다. 오직 `free`만 `1Day` 단일 타임프레임과
`direction`/`summary` 두 정보 깊이로 제한된다. member/pro의 차등은 이제 `models`
(사용 가능 AI 모델 목록)에서만 존재하며, timeframes/infoDepth 두 축에서는 구분되지 않는다.

타임프레임/정보-깊이 게이팅은 각각 전용 플래그 `enableTimeframeRestrictions`/
`enableInfoDepthRestrictions`로 제어되며 **기본값이 `true`**다(free 티어의 `1Day`
전용·`direction`/`summary` 전용 제한은 이번 기능의 제품 기본 동작이며 우발적
잔재가 아님을 의미한다). 레거시 `enableTierRestrictions` 플래그는 모델 게이팅(`isModelAllowed`)과
사용량 제한(`isAllowed`)에만 관여하고 기본값은 `false`(이번 출시에서 모델/사용량
제한은 의도적으로 OFF)다. 개별 플래그가 `undefined`이면 `resolveRestrictionFlag`가
`enableTierRestrictions`로 폴백한다(`domain/tier.ts`). 플래그가 꺼진 축은 `isAllowed`,
`isTimeframeAllowed`, `isInfoDepthAllowed`, `isModelAllowed`가 항상 허용 결과를
반환하고 `getAllowedTimeframes(tier)`는 전체 `Timeframe[]`을, `getAllowedModels`는
모든 tier에 설정된 모델의 합집합을 반환한다. 켜진 축은 `TIER_CONFIG`의 각 tier별
값만 허용하며, `runAnalysis`는 요청자의 tier가 잠긴 타임프레임에 접근할 때
`status: 'error'`와 `code: 'timeframe_not_allowed'`를 반환한다. `limits`(일일
사용량 상한)는 모두 `Infinity`라서 usage 제한은 fully open이다.

일일 사용량 제한은 `application/usage`의 `checkAnalysisLimit`와
`checkChatbotLimit`에서 `UsageRepository.getUsageToday()` 결과와
`TIER_CONFIG.limits`를 비교한다. 플래그가 꺼져 있어도 `runAnalysis`와
`requestChatCompletion`에 usage 옵션/저장소를 주입하면 성공한 요청은
`usage_logs`에 사용량 집계 목적 로그로 기록된다.

퇴역한 모델 id와 후속 id는 다음과 같다. 로스터에서 빠진 id는 `callAnalysisAi`가
`Unknown model` 오류로 거절하며 core는 매핑을 제공하지 않으므로, 저장된 id는 소비자가
옮긴다.

| 퇴역 id | 후속 id |
|---|---|
| `claude-fable-5-1` | `claude-fable-5-2` |
| `gpt-6.1-sol` | `gpt-6.2-sol` |
| `gpt-6-astra` | `gpt-6.2-astra` |
| `gemini-3.6-flash` | `gemini-3.5-flash-lite` |
| `claude-opus-4-8` | `claude-opus-5-5` |
| `claude-opus-5` | `claude-opus-5-5` |
| `gpt-5.6-sol` | `gpt-6.2-sol` |
| `gpt-6-sol` | `gpt-6.2-sol` |
| `gemini-3.1-pro-preview` | `gemini-4-hydrogen` |

현재 로스터는 15개이며 등급별 배치는 다음과 같다(출력 단가 기준, 구간은 `domain/tier.ts` 주석).

- free: `gpt-6-luna`, `gemini-3.5-flash-lite`, `deepseek-v4.1-flash`, `claude-haiku-5-5`
- member: `gemini-3.8-flash`, `deepseek-v4.1-pro`, `claude-sonnet-5-5`, `gpt-6.2-sol`, `gemini-4-hydrogen`
- byok: `claude-opus-5-5`, `claude-fable-5-2`, `gpt-6.2-astra`, `gemini-4-argon`, `gemini-4-carbon`, `gemini-4-neon`

`gpt-6.2-sol`과 `gemini-4-hydrogen`은 member 행이며, 다른 서버 대납 행처럼 `reasoning.default`가 `'off'`다. 둘 다 `hardOff`가 `false`라서 `off`여도 최저 강도(`low`)로 사고 토큰을 쓴다.

후속 id 여섯 행(`claude-fable-5-2`, `gpt-6.2-sol`, `gpt-6.2-astra`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`)의 실측 범위는 벤더별로 다음과 같다.

- Gemini 4 세 모델: `models.generateContent`(v1beta)에서 2026-11-21 02:55 KST에 `thinkingConfig.thinkingLevel` LOW·HIGH, `responseJsonSchema`, `seed`를 실측했다.
- GPT-6.2 두 모델: Responses API(`/v1/responses`)에서 2026-11-21 02:57 KST에 `reasoning.effort` `low`·`high`, strict `json_schema`, `developer` 메시지 배치를 실측했고, `gpt-6.2-sol`에서는 같은 접두사 반복 호출의 캐시 적중도 관찰했다.
- Claude Fable 5.2: Messages API(`/v1/messages`, 스트리밍)에서 2026-11-21 02:57 KST에 adaptive thinking `low`·`high`와 `tool_choice: auto`를 실측했다.

Gemini `minimal`, GPT `effort: 'none'`, Claude의 `disabled` thinking과 forced `tool_choice`는 보내 보지 않았고, 거부된다는 서술은 벤더 문서 기준이다.

---

## 인디케이터 상수

```typescript
// domain/indicators/constants.ts

export const RSI_DEFAULT_PERIOD = 14;
export const RSI_OVERBOUGHT_LEVEL = 70;
export const RSI_OVERSOLD_LEVEL = 30;

export const MACD_FAST_PERIOD = 12;
export const MACD_SLOW_PERIOD = 26;
export const MACD_SIGNAL_PERIOD = 9;

export const BOLLINGER_DEFAULT_PERIOD = 20;
export const BOLLINGER_DEFAULT_STD_DEV = 2;

export const DMI_DEFAULT_PERIOD = 14;

export const STOCHASTIC_K_PERIOD = 14;
export const STOCHASTIC_D_PERIOD = 3;
export const STOCHASTIC_SMOOTHING = 3;
export const STOCHASTIC_OVERBOUGHT_LEVEL = 80;
export const STOCHASTIC_OVERSOLD_LEVEL = 20;

export const STOCH_RSI_RSI_PERIOD = 14;
export const STOCH_RSI_STOCH_PERIOD = 14;
export const STOCH_RSI_K_PERIOD = 3;
export const STOCH_RSI_D_PERIOD = 3;
export const STOCH_RSI_OVERBOUGHT_LEVEL = 0.8;
export const STOCH_RSI_OVERSOLD_LEVEL = 0.2;

export const CCI_DEFAULT_PERIOD = 20;
export const CCI_NORMALIZATION_CONSTANT = 0.015;
export const CCI_OVERBOUGHT_LEVEL = 100;
export const CCI_OVERSOLD_LEVEL = -100;
export const CCI_ZERO_LEVEL = 0;

export const MA_DEFAULT_PERIODS = [5, 20, 60, 120, 200] as const;
export const EMA_DEFAULT_PERIODS = [9, 20, 21, 60] as const;

export const EMA_SUPPORT_RESISTANCE_SHORT_INDEX = 1; // 20기간 EMA
export const EMA_SUPPORT_RESISTANCE_LONG_INDEX = 3;  // 60기간 EMA

export const VP_DEFAULT_ROW_SIZE = 24;
export const VP_VALUE_AREA_PERCENTAGE = 0.7;
export const VP_MIN_BARS = 30;

export const SQUEEZE_MOMENTUM_BB_LENGTH = 20;
export const SQUEEZE_MOMENTUM_KC_LENGTH = 20;
export const SQUEEZE_MOMENTUM_KC_MULT = 1.5;

export const SMC_SWING_PERIOD = 5;
export const SMC_EQUAL_LEVEL_ATR_MULTIPLIER = 0.5;
export const SMC_ATR_PERIOD = 14;
export const SMC_PREMIUM_RATIO = 0.75;
export const SMC_DISCOUNT_RATIO = 0.25;
```

---

## 인디케이터 계산 명세

### RSI (Relative Strength Index)

```
기본 기간: 14
계산 방식: Wilder's Smoothing Method (EMA 방식)

알고리즘:
1. 전일 대비 변화량 계산 (diff = close[i] - close[i-1])
2. 상승분(gain)과 하락분(loss) 분리
3. 초기 avgGain, avgLoss = 첫 period개의 단순 평균
4. 이후: avgGain = (avgGain * (period - 1) + gain) / period (Wilder)
5. RS = avgGain / avgLoss
6. RSI = 100 - (100 / (1 + RS))

경계값:
- avgLoss === 0 이면 RSI = 100 (avgGain도 0이면 null: 첫 봉부터 그 봉까지 가격이 한 번도 변하지 않은 경우)
- 초기 period개 미만 구간 = null
```

### MACD (Moving Average Convergence Divergence)

```
기본 설정: fastPeriod=12, slowPeriod=26, signalPeriod=9
계산 방식: EMA

알고리즘:
1. fastEMA = EMA(close, 12)
2. slowEMA = EMA(close, 26)
3. macdLine = fastEMA - slowEMA
4. signalLine = EMA(macdLine, 9)
5. histogram = macdLine - signalLine

초기 slowPeriod + signalPeriod - 2개 구간 = null
```

### Bollinger Bands

```
기본 설정: period=20, stdDev=2

알고리즘:
1. middle = SMA(close, 20)
2. std = 표준편차(close, 20)
3. upper = middle + (stdDev * std)
4. lower = middle - (stdDev * std)

초기 period - 1개 구간 = null
```

### DMI (Directional Movement Index)

```
기본 설정: period=14

알고리즘:
1. TR = max(high - low, |high - prevClose|, |low - prevClose|)
2. +DM = high - prevHigh (if > 0 and > prevLow - low, else 0)
3. -DM = prevLow - low (if > 0 and > high - prevHigh, else 0)
4. Wilder Smoothing 적용 (period=14)
5. +DI = 100 * (+DM14 / ATR14)
6. -DI = 100 * (-DM14 / ATR14)
7. DX = 100 * |+DI - -DI| / (+DI + -DI)
8. ADX = Wilder Smoothing(DX, period=14)

초기 period * 2 - 1개 구간 = null
```

### Stochastic Oscillator

```
기본 설정: kPeriod=14, dPeriod=3, smoothing=3

알고리즘 (Slow Stochastic):
1. Fast %K = (close - lowest_low_N) / (highest_high_N - lowest_low_N) * 100
   (N = kPeriod = 14)
2. Slow %K = SMA(Fast %K, smoothing=3)
3. %D = SMA(Slow %K, dPeriod=3)

범위: 0 ~ 100
과매수: 80 이상, 과매도: 20 이하
초기 kPeriod + smoothing - 2개 구간의 %K = null
초기 kPeriod + smoothing + dPeriod - 3개 구간의 %D = null
```

### Stochastic RSI

```
기본 설정: rsiPeriod=14, stochPeriod=14, kSmoothing=3, dPeriod=3

알고리즘:
1. RSI = calculateRSI(closes, rsiPeriod=14)
2. Stochastic RSI = (현재 RSI - stochPeriod 기간 RSI 최저값) / (RSI 최고값 - RSI 최저값)
3. %K = SMA(Stochastic RSI, kSmoothing=3)
4. %D = SMA(%K, dPeriod=3)

범위: 0.0 ~ 1.0 (100을 곱하지 않음)
과매수: 0.8 이상, 과매도: 0.2 이하
RSI range가 0이면 Stochastic RSI = 0
초기 rsiPeriod + stochPeriod - 1 + kSmoothing - 1개 구간의 K = null
초기 위 + dPeriod - 1개 구간의 D = null

StochRSIResult: { k: number | null; d: number | null }
```

### CCI (Commodity Channel Index)

```
기본 설정: period=20
표준화 상수: 0.015

알고리즘:
1. TP (Typical Price) = (고가 + 저가 + 종가) / 3
2. SMA(TP, period) = period개 TP의 단순이동평균
3. Mean Deviation = 평균(|TP - SMA(TP)|)
4. CCI = (TP - SMA(TP, period)) / (0.015 × Mean Deviation)

경계값:
- Mean Deviation === 0 이면 CCI = 0
- 초기 period - 1개 구간 = null
- 비한정형 오실레이터 (범위 제한 없음, 일반적으로 ±300 이내)

시그널:
- +100 이상: 과매수 / 강한 상승 추세
- -100 이하: 과매도 / 강한 하락 추세
- 0선 돌파: 추세 전환 초기 신호

반환 타입: (number | null)[]
```

### Ichimoku Cloud (일목균형표)

```
기본 설정: conversionPeriod=9, basePeriod=26, spanBPeriod=52, displacement=26

구성 요소:
- 전환선 (Tenkan-sen): N기간(9) 최고가+최저가 / 2
- 기준선 (Kijun-sen): N기간(26) 최고가+최저가 / 2
- 선행스팬A (Senkou Span A): (전환선 + 기준선) / 2, 26봉 선행 표시
- 선행스팬B (Senkou Span B): 52기간 최고가+최저가 / 2, 26봉 선행 표시
- 후행스팬 (Chikou Span): 현재 종가, 26봉 후행 표시

알고리즘:
- periodMidpoint(bars, endIndex, period) = 해당 기간 (최고가+최저가) / 2
- tenkan[i] = periodMidpoint(bars, i, 9)
- kijun[i] = periodMidpoint(bars, i, 26)
- senkouA[i] = (tenkan[i-26] + kijun[i-26]) / 2  (소스 인덱스 i-26)
- senkouB[i] = periodMidpoint(bars, i-26, 52)  (소스 인덱스 i-26)
- chikou[i] = bars[i+26].close

null 조건:
- tenkan: i < 8 (conversionPeriod - 1)
- kijun: i < 25 (basePeriod - 1)
- senkouA: i < 51 (displacement + basePeriod - 1)
- senkouB: i < 77 (displacement + spanBPeriod - 1)
- chikou: i > bars.length - displacement - 1

배열 크기: bars.length (기존 지표와 동일)

반환 타입: IchimokuResult[]

IchimokuResult: {
  tenkan: number | null;
  kijun: number | null;
  senkouA: number | null;
  senkouB: number | null;
  chikou: number | null;
}

calculateIchimokuFutureCloud 함수:
  목적: 현재 시점 이후 displacement개 미래 포인트의 선행스팬A/B 값을 계산
        (차트에서 구름대를 displacement봉 앞에 투영하기 위해 사용)
  시그니처: calculateIchimokuFutureCloud(
    bars: Bar[],
    conversionPeriod = 9,
    basePeriod = 26,
    spanBPeriod = 52,
    displacement = 26
  ): IchimokuFuturePoint[]

  반환 타입: IchimokuFuturePoint[]
  IchimokuFuturePoint: {
    senkouA: number | null;
    senkouB: number | null;
  }

  배열 크기: bars가 빈 배열인 경우 빈 배열을 반환. 그 외에는 항상 displacement (기본값 26) 길이의 배열
  계산 방식: bars의 마지막 displacement 구간(bars.length - displacement ~ bars.length - 1)에서
             각 sourceIndex에 대해 senkouA / senkouB 계산

렌더링 규칙:
- SenkouA/B는 반드시 displacement(26)봉 미래로 투영하여 표시
- 구름대(SenkouA~SenkouB 사이)는 bullish(SenkouA > SenkouB)와 bearish(SenkouA < SenkouB)를 구분하여 색상 표시
```

### Volume Profile

```
기본 설정: rowSize=24, valueAreaPercentage=0.7, minBars=30

반환 타입: VolumeProfileResult | null
- bars 수가 VP_MIN_BARS(30) 미만이면 null 반환

알고리즘:
1. bars 전체에서 high 최댓값, low 최솟값으로 가격 범위 산출
2. 가격 범위를 rowSize(기본 24)개 bucket으로 균등 분할
3. 각 bar에 대해: bar의 high~low 범위에 걸치는 bucket들에 volume을 비례 배분
4. POC = 거래량 최대 bucket의 중심가
5. Value Area = POC bucket부터 좌우로 확장하며 전체 거래량의 70% 도달 시 VAH/VAL 결정
6. profile은 price 오름차순 정렬로 반환

주의사항:
- 변수명 window 사용 금지 → priceRange 등으로 대체 (브라우저 글로벌 쉐도잉)
- priceRange === 0이면 null 반환
```

### VWAP (Volume Weighted Average Price)

```
계산 방식: 일 단위 누적 (장 시작부터 현재까지)

알고리즘:
1. typicalPrice = (high + low + close) / 3
2. cumulativeTPV += typicalPrice * volume
3. cumulativeVolume += volume
4. vwap = cumulativeTPV / cumulativeVolume

주의: 봉 데이터에 날짜 변경 시 누적값 초기화
```

### EMA (Exponential Moving Average)

```
기본 기간: [9, 20, 21, 60]  ← EMA_DEFAULT_PERIODS (전체 상수)

타임프레임별 실제 사용 기간:
- 5Min~1Day  → [20, 60]  (EMA_DEFAULT_PERIODS에서 20, 60만 선택)

EMA_DEFAULT_PERIODS는 모든 타임프레임에서 사용 가능한 기간의 합집합이다.
구현체는 EMA_DEFAULT_PERIODS 전체를 계산하지 않고,
타임프레임별 인디케이터 설정표에 따라 해당 기간만 필터링하여 계산한다.

알고리즘:
1. 첫 번째 값 = 초기 period개의 SMA
2. multiplier = 2 / (period + 1)
3. EMA = close * multiplier + prevEMA * (1 - multiplier)

초기 period - 1개 구간 = null
```

### MA (Simple Moving Average)

```
기본 기간: [5, 20, 60, 120, 200]

알고리즘:
1. MA = 최근 period개 close의 단순 평균

초기 period - 1개 구간 = null
```

### ATR (Average True Range)

```
기본 기간: 14

알고리즘:
1. TR(i) = max(High - Low, |High - PrevClose|, |Low - PrevClose|)
2. 초기 ATR = 첫 period개 TR의 SMA
3. 이후 Wilder 평활: ATR(i) = (ATR(i-1) × (period-1) + TR(i)) / period

초기 period개 구간 = null
```

### OBV (On-Balance Volume)

```
기간: 없음 (누적 지표)

알고리즘:
1. OBV(0) = 0  (TradingView 등 표준 관례 — 첫 봉은 이전 종가가 없어 방향 판정 불가)
2. Close > PrevClose: OBV += Volume
3. Close < PrevClose: OBV -= Volume
4. Close = PrevClose: OBV 유지

null 없음 (첫 봉부터 값 존재 — 첫 봉은 0)
```

### Parabolic SAR (Stop and Reverse)

```
기본 파라미터: afStart=0.02, afIncrement=0.02, afMax=0.20

알고리즘 (상태 기반):
1. 초기: bars[1].close >= bars[0].close이면 상승 추세, 그렇지 않으면 하락 추세로 시작. 상승 추세: SAR = bars[0].low, EP = bars[1].high. 하락 추세: SAR = bars[0].high, EP = bars[1].low
2. SAR(i+1) = SAR(i) + AF × (EP - SAR(i))
3. 반전 조건: 상승 추세에서 Low < SAR → 하락 전환, 하락 추세에서 High > SAR → 상승 전환
4. 새 EP 갱신 시 AF += afIncrement (최대 afMax)

반환 타입: ParabolicSARResult { sar, trend: 'up' | 'down' | null }
첫 번째 봉 = null
```

### Williams %R

```
기본 기간: 14

알고리즘:
1. %R = (HH - Close) / (HH - LL) × (-100)
2. HH = period 구간 최고 High, LL = period 구간 최저 Low
3. HH = LL이면 -50 반환

범위: 0 ~ -100
초기 period - 1개 구간 = null
```

### Supertrend

```
기본 파라미터: atrPeriod=10, multiplier=3.0

알고리즘:
1. HL2 = (High + Low) / 2
2. BasicUpperBand = HL2 + multiplier × ATR
3. BasicLowerBand = HL2 - multiplier × ATR
4. FinalUpperBand/FinalLowerBand: 이전 밴드와 비교하여 조정
5. trend = 'up'이면 supertrend = FinalLowerBand, 'down'이면 FinalUpperBand

의존성: calculateATR
반환 타입: SupertrendResult { supertrend, trend: 'up' | 'down' | null }
초기 atrPeriod개 구간 = null
```

### MFI (Money Flow Index)

```
기본 기간: 14

알고리즘:
1. TP = (High + Low + Close) / 3
2. RawMF = TP × Volume
3. TP > 이전 TP: Positive MF, TP < 이전 TP: Negative MF
4. MFR = Σ PositiveMF(period) / Σ NegativeMF(period)
5. MFI = 100 - 100 / (1 + MFR)

범위: 0 ~ 100
초기 period개 구간 = null
```

### Keltner Channel

```
기본 파라미터: emaPeriod=20, atrPeriod=10, multiplier=2.0

알고리즘:
1. Middle = EMA(Close, emaPeriod)
2. Upper = Middle + multiplier × ATR(atrPeriod)
3. Lower = Middle - multiplier × ATR(atrPeriod)

의존성: computeEMAValues, calculateATR
반환 타입: KeltnerChannelResult { upper, middle, lower }
초기 max(emaPeriod, atrPeriod) - 1개 구간 = null
```

### CMF (Chaikin Money Flow)

```
기본 기간: 21

알고리즘:
1. CLV = ((Close - Low) - (High - Close)) / (High - Low)
2. High = Low이면 CLV = 0
3. CMF = Σ(CLV × Volume, period) / Σ(Volume, period)

범위: -1 ~ +1
초기 period - 1개 구간 = null
```

### Donchian Channel

```
기본 기간: 20

알고리즘:
1. Upper = max(High, period)
2. Lower = min(Low, period)
3. Middle = (Upper + Lower) / 2

반환 타입: DonchianChannelResult { upper, middle, lower }
초기 period - 1개 구간 = null
```

### Buy/Sell Volume

```
출처: TradingView PineScript "BS" 인디케이터 기반

알고리즘:
1. range = high - low
2. if range === 0: { buyVolume: 0, sellVolume: 0 }
3. else: { buyVolume: volume × (close - low) / range, sellVolume: volume × (high - close) / range }

반환 타입: BuySellVolumeResult { buyVolume, sellVolume }
초기 null 없음 (모든 봉에 값 반환)
```

### SMC (Smart Money Concepts)

```
참고: ICT (Inner Circle Trader) / Smart Money Concepts 방법론
원본 TradingView 인디케이터: "Smart Money Concepts [LuxAlgo]" by LuxAlgo
독립적인 TypeScript 재구현 — PineScript 소스 코드의 직접 포팅 아님

파라미터: swingPeriod=5, atrPeriod=14, equalLevelAtrMult=0.5,
          premiumRatio=0.75, discountRatio=0.25

반환 타입: SMCResult (단일 객체, 배열 아님)

구성 요소 및 알고리즘:

1. Swing Points (스윙 고점/저점)
   - 인덱스 i가 스윙 고점: bars[i-period..i+period] 범위에서 high 최댓값
   - 인덱스 i가 스윙 저점: bars[i-period..i+period] 범위에서 low 최솟값
   - 양 끝에서 period개 봉은 미확정 → 제외
   - 결과: swingHighs[], swingLows[] (각각 { index, price, type })

2. Fair Value Gap (공정가치 갭, FVG)
   - 상승 FVG (bar i): bars[i].low > bars[i-2].high
     → 갭 구간: [bars[i-2].high, bars[i].low]
   - 하락 FVG (bar i): bars[i].high < bars[i-2].low
     → 갭 구간: [bars[i].high, bars[i-2].low]
   - 완화(mitigation): 이후 봉이 갭 구간을 재진입하면 isMitigated=true
   - 결과: fairValueGaps[] (각각 { index, high, low, type, isMitigated })

3. Structure Breaks (구조 이탈: BOS / CHoCH)
   상태머신 방식으로 스윙 레벨 돌파를 추적:
   - BOS (Break of Structure): 현재 추세 방향의 스윙 레벨 돌파 (추세 지속)
   - CHoCH (Change of Character): 현재 추세 반대 방향 스윙 레벨 돌파 (추세 전환 가능)
   - 판단 기준: close 가격이 활성 스윙 레벨을 돌파하면 기록
   - 결과: structureBreaks[] (각각 { index, price, type, breakType })

4. Order Blocks (주문 블록)
   - 각 구조 이탈(structureBreak)에 대해:
     - 상승 이탈: 이탈 직전 마지막 하락 봉 (close < open)
     - 하락 이탈: 이탈 직전 마지막 상승 봉 (close > open)
   - 완화(mitigation):
     - 상승 OB: 이후 봉의 low가 OB.low 하회
     - 하락 OB: 이후 봉의 high가 OB.high 상회
   - 결과: orderBlocks[] (각각 { startIndex, high, low, type, isMitigated })

5. Equal Highs / Equal Lows (EQH / EQL)
   - 스윙 고/저점을 가격으로 클러스터링 (all-pairs 나열이 아님):
     - 미사용 스윙을 앵커로, |스윙 가격 − 앵커 가격| ≤ ATR × equalLevelAtrMult(0.5)
       인 이후 스윙들을 한 클러스터로 흡수
     - 멤버십 판정은 앵커 가격 기준(centroid 아님) — greedy 단일 패스
     - 터치 ≥ 2인 클러스터만 레벨로 emit
   - 가격: 클러스터 구성 스윙들의 평균값
   - firstIndex/secondIndex: 최초 터치 / 최근 터치 인덱스 (firstIndex < secondIndex)
   - 출력 상한: ⌊n/2⌋ 로 bounded + 최근 SMC_MAX_EQUAL_LEVELS_RETAINED(50)개로 hard-cap
     (평탄·페니스톡 등 degenerate 시리즈에서 O(n²) 폭발 방지 → 캐시 비대 차단)
   - 결과: equalHighs[], equalLows[] (각각 { price, firstIndex, secondIndex })

6. Premium / Equilibrium / Discount Zones
   - 최근 구조 이탈(BOS/CHoCH)을 앵커로 range 를 산출 (resolveZoneRange)
     a. Bullish break 이후:
        - top    = max(이탈 가격, 이탈 시점 이후 형성된 swing high 가격들)
        - bottom = min(이탈 시점 이후 형성된 swing low 가격들)
                   (post-break low 가 없으면 이탈 이전 swing low 로 fallback)
     b. Bearish break 이후:
        - top    = max(이탈 시점 이후 형성된 swing high 가격들)
                   (post-break high 가 없으면 이탈 이전 swing high 로 fallback)
        - bottom = min(이탈 가격, 이탈 시점 이후 형성된 swing low 가격들)
     c. 구조 이탈 미발생:
        - top    = max(전체 swingHighs 가격)
        - bottom = min(전체 swingLows 가격)
   - range = top − bottom
   - Premium zone:     [top, bottom + 0.75 × range]               (상단 25%)
   - Equilibrium zone: [bottom + 0.75 × range, bottom + 0.25 × range]  (중간 50%)
   - Discount zone:    [bottom + 0.25 × range, bottom]            (하단 25%)
   - range ≤ 0 이거나 앵커 해석 실패 시 세 zone 모두 null
   - 결과: premiumZone, equilibriumZone, discountZone (각각 { high, low, type } | null)

의존성: calculateATR (swingPeriod × 2 + 1 미만 봉은 빈 결과 반환)
```

### Squeeze Momentum Indicator

```
원작자: LazyBear (PineScript "Squeeze Momentum Indicator [LazyBear]")
출처: https://kr.tradingview.com/script/nqQ1DT5a-Squeeze-Momentum-Indicator-LazyBear/
독립적인 TypeScript 재구현 — PineScript 소스 코드의 직접 포팅 아님

파라미터: bbLength=20, kcLength=20, kcMult=1.5
          (주의: BB 표준편차에도 kcMult=1.5 적용 — 원본 스크립트 동일)

반환 타입: SqueezeMomentumResult[]

알고리즘:

1. Bollinger Bands
   basis = SMA(close, bbLength=20)
   dev   = kcMult(1.5) × stdDev(close, bbLength)
   upperBB = basis + dev
   lowerBB = basis - dev

2. Keltner Channel
   ma      = SMA(close, kcLength=20)
   rangema = SMA(trueRange, kcLength)
   upperKC = ma + rangema × kcMult(1.5)
   lowerKC = ma - rangema × kcMult(1.5)

3. Squeeze 상태 (세 상태는 상호 배타적)
   sqzOn  = lowerBB > lowerKC AND upperBB < upperKC  (BB가 KC 안에 압축)
   sqzOff = lowerBB < lowerKC AND upperBB > upperKC  (BB가 KC 밖으로 팽창)
   noSqz  = NOT sqzOn AND NOT sqzOff                 (전환 중간 상태)

4. 모멘텀 값 (momentum)
   delta[i] = close[i] - avg(avg(highest(high, kcLength), lowest(low, kcLength)), SMA(close, kcLength))
   momentum = linreg(delta_window[i-kcLength+1 .. i], kcLength)

   momentum > 0: 상승 모멘텀, momentum < 0: 하락 모멘텀
   momentum 부호 전환: 모멘텀 방향 반전 신호

5. increasing
   momentum > prevMomentum: true (모멘텀 강화)
   momentum < prevMomentum: false (모멘텀 약화)
   첫 번째 유효 momentum: null

초기 2·kcLength - 1개 구간 = null
   (각 momentum 값은 delta를 만들기 위해 kcLength개 봉이 필요하고,
    linreg는 다시 kcLength개 delta가 필요하므로 warm-up = 2·kcLength - 1.
    기본 kc=20 기준 선행 null 39개, 첫 유효 인덱스 38)
```

### calculateIndicators 통합 함수

```typescript
// domain/indicators/index.ts

function calculateIndicators(bars: Bar[]): IndicatorResult {
    // MA_DEFAULT_PERIODS, EMA_DEFAULT_PERIODS 상수를 사용해
    // 각 기간별로 계산 후 Record<number, (number | null)[]> 형태로 반환
    // volumeProfile: calculateVolumeProfile(bars) — bars < VP_MIN_BARS면 null
    // smc: calculateSmc(bars) — 단일 SMCResult 객체 (배열 아님)
    // squeezeMomentum: calculateSqueezeMomentum(bars) — SqueezeMomentumResult[]
}
```

---

## 핵심 레벨 검증 명세

### 위치

`domain/analysis/keyLevels.ts` — 순수 함수로 구현, 외부 의존성 없음.

```typescript
validateKeyLevels(keyLevels: KeyLevels): KeyLevels
```

- `price <= 0` 이거나 `reason`이 빈 문자열인 지지/저항 항목을 제거
- `poc`가 유효하지 않으면 `undefined`로 변환
- 순수 함수 — 사이드 이펙트 없음

---

## 캔들 패턴 감지 명세

### 위치

`domain/analysis/candle.ts`(모양·기하·맥락 규칙), `candle-context.ts`(직전 움직임), `candle-detection.ts`(창 스캔) — 순수 함수로 구현, 외부 의존성 없음.

### 단봉 패턴 (CandlePattern)

```typescript
type CandlePattern =
    // Doji 계열
    | 'flat'              // 시고저종 동일
    | 'gravestone_doji'   // 위꼬리만 긴 도지 (상승 뒤에만, 아니면 doji)
    | 'dragonfly_doji'    // 아래꼬리만 긴 도지 (하락 뒤에만, 아니면 doji)
    | 'doji'              // 일반 도지
    // Marubozu 계열
    | 'bullish_marubozu'  // 상승 마루보주 (몸통 90% 이상)
    | 'bearish_marubozu'  // 하락 마루보주
    // 반전 패턴
    | 'shooting_star'     // 유성형 (상승 뒤 위꼬리 긴 봉)
    | 'inverted_hammer'   // 역망치 (하락 뒤 위꼬리 긴 봉)
    | 'hammer'            // 망치형 (하락 뒤 아래꼬리 긴 봉)
    | 'hanging_man'       // 교수형 (상승 뒤 아래꼬리 긴 봉)
    | 'bullish_belt_hold' // 상승 벨트홀드 (하락 뒤에만)
    | 'bearish_belt_hold' // 하락 벨트홀드 (상승 뒤에만)
    // 기본 형태
    | 'spinning_top'      // 팽이형 (몸통 작고 꼬리 양쪽)
    | 'bullish'           // 일반 양봉
    | 'bearish';          // 일반 음봉
```

### 다봉 패턴 (MultiCandlePattern)

```typescript
type MultiCandlePattern =
    // 상승 반전 (16종)
    | 'bullish_engulfing'        // 상승 장악형
    | 'bullish_harami'           // 상승 잉태형
    | 'bullish_harami_cross'     // 상승 십자 잉태형
    | 'piercing_line'            // 관통형
    | 'bullish_counterattack_line' // 상승 반격선
    | 'morning_star'             // 샛별형
    | 'morning_doji_star'        // 도지 샛별형
    | 'bullish_abandoned_baby'   // 상승 버려진 아기
    | 'three_white_soldiers'     // 적삼병
    | 'three_inside_up'          // 상승 삼내형
    | 'three_outside_up'         // 상승 삼외형
    | 'bullish_triple_star'      // 상승 삼성형
    | 'ladder_bottom'            // 사다리바닥
    | 'tweezers_bottom'          // 족집게 바닥
    | 'downside_gap_two_rabbits' // 하락갭 투래빗
    | 'above_the_stomach'        // 어보브 더 스토막 (장대 음봉 중간값 이상에서 시작하는 양봉)
    // 하락 반전 (16종)
    | 'bearish_engulfing'        // 하락 장악형
    | 'bearish_harami'           // 하락 잉태형
    | 'bearish_harami_cross'     // 하락 십자 잉태형
    | 'dark_cloud_cover'         // 먹구름형
    | 'bearish_counterattack_line' // 하락 반격선
    | 'evening_star'             // 석별형
    | 'evening_doji_star'        // 도지 석별형
    | 'bearish_abandoned_baby'   // 하락 버려진 아기
    | 'three_black_crows'        // 흑삼병
    | 'three_inside_down'        // 하락 삼내형
    | 'three_outside_down'       // 하락 삼외형
    | 'bearish_triple_star'      // 하락 삼성형
    | 'advance_block'            // 전진 저지형
    | 'tweezers_top'             // 족집게 천장
    | 'upside_gap_two_crows'     // 상승갭 까마귀 2마리
    | 'below_the_stomach'        // 빌로우 더 스토막 (장대 양봉 중간값 이하에서 시작하는 음봉)
    // 지속 패턴 (6종)
    | 'upside_gap_tasuki'        // 상승갭 타스키
    | 'downside_gap_tasuki'      // 하락갭 타스키
    | 'on_neck'                  // 온넥
    | 'in_neck'                  // 인넥
    | 'rising_three_methods'     // 상승 삼법형 (5봉)
    | 'falling_three_methods'    // 하락 삼법형 (5봉)
    // 3선 타격 (2종, 4봉) — 이름은 전통 명칭, 추세는 측정 방향
    | 'bullish_three_line_strike' // 상승 삼선 타격형 → trend: bearish (Bulkowski: 하락 반전 65%)
    | 'bearish_three_line_strike'; // 하락 삼선 타격형 → trend: bullish (Bulkowski: 상승 반전 84%)
```

### 감지 함수

```typescript
// 단봉: 봉 1개 + 그 봉 앞의 움직임(prior)으로 판별 (내부 함수)
detectCandlePattern(bar: Bar, prior: 'decline' | 'advance' | 'none'): CandlePattern

// 다봉: 마지막 봉에서 끝나는 2~5봉으로 판별 (감지 안 되면 null, 내부 함수)
// bars는 패턴의 마지막 봉에서 끝나고, atr은 bars와 정렬된 ATR(14) 시리즈다.
// 5봉 → 4봉 → 3봉 → 2봉 순으로 첫 매치를 반환한다. stomach는 기존 2봉 패턴 뒤의 폴백이다.
detectMultiCandlePattern(bars: readonly Bar[], atr: readonly (number | null)[]): MultiCandlePattern | null

// 공개(Tier 2): 최근 15봉 창의 모든 엔트리. atr은 bars와 길이가 같을 때만 쓰고, 아니면 bars에서 계산한다.
detectCandlePatternEntries(bars: Bar[], options?: { atr?: readonly (number | null)[] }): CandlePatternEntry[]
```

### 직전 움직임 (candle-context)

`domain/analysis/candle-context.ts`의 `candlePriorMove(bars, s, atr)`. `s`는 패턴의 **첫 봉** 인덱스이고,
움직임은 그 앞 봉(`s − 1`)의 종가와 `CANDLE_PRIOR_TREND_BARS`(10)봉 더 앞의 종가 차를 `atr[s − 1]`로
나눈 값(ATR 단위)이다. 패턴 자신의 봉은 읽지 않는다.

- `≤ −CANDLE_PRIOR_TREND_MIN_ATR`(1.0) → `decline`, `≥ +1.0` → `advance`, 그 사이 → `none` (경계 포함).
- `s − 11 < 0`이거나 `atr[s − 1]`이 null·비유한·0 이하이면 잴 수 없어 `none`(`moveAtr: null`).
  ATR(14)의 첫 값이 인덱스 14이므로 패턴 첫 봉 앞에 봉이 15개 이상 있어야 맥락이 필요한 패턴이 나온다.
- 차트 패턴 `priorTrend`(20봉·2 ATR)와 같은 형태이고, 캔들 패턴이 설명하는 1~5봉 지평에 맞춰 줄였다.
  문턱은 사전 등록값이며 평가 데이터로 조정하지 않는다.

### 단봉의 이름은 직전 움직임이 정한다

모양 판정 비율과 검사 순서는 그대로이고, 맥락이 필요한 네 모양의 이름만 바뀐다. 몸통 색은 이름을
정하지 않는다. "떨어진다"는 남은 검사(벨트홀드, 팽이형, 색)를 기존 순서대로 이어서 한다.

| 모양 | decline | advance | none |
|---|---|---|---|
| 긴 아래꼬리 | `hammer` | `hanging_man` | 떨어진다 |
| 긴 위꼬리 | `inverted_hammer` | `shooting_star` | 떨어진다 |
| 잠자리형 도지 | `dragonfly_doji` | `doji` | `doji` |
| 비석형 도지 | `doji` | `gravestone_doji` | `doji` |
| 상승 벨트홀드 | `bullish_belt_hold` | 떨어진다 | 떨어진다 |
| 하락 벨트홀드 | 떨어진다 | `bearish_belt_hold` | 떨어진다 |
| 마루보주, 도지, 팽이형, flat, 색 | 모양만으로 결정 | | |

`getSinglePatternTrend`는 정적 표 그대로이며, 이제 구성상 맞다(`hammer`는 늘 하락 뒤).

### 다봉 > 기하 조건 (정의가 헷갈리기 쉬운 패턴)

- **적삼병·흑삼병**: 장대 양봉(음봉) 세 개가 각각 직전 봉 몸통 안에서 시작하고, 종가가 직전 봉 종가보다
  엄격히 높다(낮다). 종가가 한 번이라도 같거나 되돌아가면 아니다.
- **`upside_gap_two_crows`**: 장대 양봉 뒤 첫 음봉의 몸통이 갭 상승하고, 둘째 음봉이 첫 음봉의 시가보다
  위에서 시작해 종가보다 아래로 마감한다(몸통이 첫째를 엄격히 감싼다). 둘째 종가는 양봉 종가보다 위다.
  `downside_gap_two_rabbits`는 대칭이다(둘째 양봉이 첫 양봉을 감싸고 음봉 종가보다 아래로 마감).
  첫 양봉은 몸통이 있어야 한다(시가와 종가가 같으면 아니다).
- **족집게·반격선·온넥 허용 오차**: 족집게는 두 저가(고가)의 차이가, 반격선은 두 종가의 차이가, `on_neck`은 둘째 종가와 첫 봉 저가의 차이가 `min(가격의 0.2%, 0.1 × ATR)` 이하여야 한다. ATR은 패턴 첫 봉
  앞 봉의 값(`atr[s − 1]`)이고, 없거나 비유한·0 이하이면 0.2%만 본다. 다만 그때는 직전 움직임도 잴 수 없어
  아래 맥락 규칙이 패턴을 거부한다.
- **`in_neck`**: 온넥이 아니면서 종가가 첫 봉 저가보다 높고, 첫 봉 종가에서 몸통의 25% 이내로만 올라와야 한다
  (`prev.close + 0.25 × |prev.open − prev.close|`, 경계 포함, 전일 종가 5% 상한도 유지). 25%는 "몸통 안으로
  살짝"이라는 교과서 모양을 옮긴 값이고 측정값이 아니다. 둘 다 아니면 넥 패턴이 아니며 뒤의 stomach 판정으로 간다.
- **`advance_block`**: 세 양봉의 종가가 엄격히 오르면서 몸통은 줄고 위꼬리는 길어진다. 종가가 같거나 내리면 아니다.
- **버려진 아기**: 샛별·석별형보다 먼저 판정한다. 도지의 고가·저가까지 양쪽으로 갭이 있으면 셋째 봉이 첫 봉
  중간값을 넘어 마감해도 `*_abandoned_baby`다. 꼬리가 겹치면 버려진 아기가 아니며, 별형 조건(도지 몸통의
  갭, 셋째 종가의 첫 봉 중간값 돌파)을 만족할 때만 `*_doji_star`다.

### 다봉 > 맥락 규칙

다봉 패턴은 기하 조건에 더해 아래 규칙을 모두 통과해야 감지된다. 규칙은 패턴 이름 전부를 덮는
하나의 `satisfies Record<MultiCandlePattern, CandleContextRule>` 상수다.

| 직전 움직임 | 패턴 |
|---|---|
| `decline` | 상승 반전 16종 전부, 지속형 `falling_three_methods` · `downside_gap_tasuki` · `on_neck` · `in_neck`, 3선 타격 `bearish_three_line_strike`(하락 3봉 뒤) |
| `advance` | 하락 반전 16종 전부, 지속형 `rising_three_methods` · `upside_gap_tasuki`, 3선 타격 `bullish_three_line_strike` |

- 적삼병과 흑삼병도 직전 움직임이 필요하다(교과서상 반전형).
- **첫 봉 몸통 하한**: 2·3봉 반전(장악형, 잉태형·잉태 십자형, 관통형·먹구름형, 반격선, on/in neck,
  stomach, 족집게, 삼내형·삼외형, 샛별·석별형, 버려진 아기)은 첫 봉의
  `|close − open| ≥ CANDLE_MIN_SETUP_BODY_ATR(0.25) × atr[s − 1]`이어야 한다. 장악형, 삼외형,
  족집게는 장대봉 검사가 없으므로 첫 봉이 도지(`몸통/range ≤ DOJI_BODY_RATIO`)가 아니어야 한다는
  조건도 더한다.
- **족집게 확인 종가**: `tweezers_bottom`은 `curr.close > prev.close`, `tweezers_top`은
  `curr.close < prev.close`(엄격). 같은 종가는 거부한다.
- **규칙에 실패하면 그 길이는 아무것도 내지 않는다**: 5 → 4 → 3 → 2봉 순으로 기하 감지기의 첫
  매치가 규칙을 통과해야 채택되고, 실패하면 다음으로 짧은 길이를 시도한다. 같은 길이의 낮은
  우선순위 라벨로 내려가지 않는다(라벨이 안정적이고 길이마다 규칙 하나를 테스트할 수 있다).
- `getMultiPatternTrend`(3선 타격 방향 반전 포함)는 그대로다.

### 엔트리와 프롬프트

- `detectCandlePatternEntries`는 최근 15봉만 훑지만 각 패턴의 직전 움직임을 읽으려고 그 앞 봉도
  쓴다. 규칙에 실패한 다봉은 감지가 아니므로 그 봉들의 단봉 라벨을 억제하지 않는다.
- 프롬프트 `## Recent Bar Data` 행의 라벨은 행마다 같은 맥락 판정을 쓴다(꼭대기에서 `[망치형]`이 찍히지
  않는다). `## Detected Candle Patterns (computed)`의 줄은 맥락으로 이름 붙은 패턴에 근거를 덧붙인다:
  `... [trend: bullish] (after a decline of 2.4 ATR over the 10 bars before it)`. 모양만으로 정해지는
  패턴(마루보주 등)에는 붙이지 않는다. 머리말은 정의(문턱 상수에서 만든다)를 말하고, 측정한 범위(일봉 주식·ETF, `1Day` + `equity`)에서만
  "Descriptive only: on daily bars, candle labels showed no forward edge over matched random dates in
  SIGLENS's own measurement."를 덧붙인다. 분봉·시간봉과 암호화폐는 측정하지 않았으므로 정의만 나간다.
  `collectDetectedCandleNames`(스킬 게이팅)는 그대로이고, 감지가 줄면 주입되는 캔들 가이드도 준다.

### 다봉 > 단봉 우선순위

동일 봉에서 다봉 패턴과 단봉 패턴이 동시에 감지될 경우, 다봉 패턴이 우선한다.
다봉 패턴에 관여한 봉들의 단봉 패턴은 억제한다. 맥락 규칙을 통과하지 못한 다봉은 감지가 아니므로
억제도 일어나지 않는다.

```
예: 봉 A, B, C에서 morning_star(다봉) 감지
  → 봉 A, B, C의 단봉 패턴(doji, hammer 등)은 표시하지 않음
```

### 감지 기준 상수

```
DOJI_BODY_RATIO = 0.1       — 몸통이 전체의 10% 이하이면 도지
DOJI_TAIL_RATIO = 0.1       — 꼬리 최소 비율
LONG_SHADOW_RATIO = 2       — 긴 꼬리 판정 배율
SHORT_SHADOW_RATIO = 1      — 짧은 꼬리 판정 배율
MARUBOZU_BODY_RATIO = 0.9   — 몸통이 90% 이상이면 마루보주
SPINNING_TOP_BODY_RATIO = 0.4 — 몸통 40% 이하이면 팽이
LONG_DAY_BODY_RATIO = 0.6   — 몸통 60% 이상이면 장대봉
BELT_HOLD_TAIL_RATIO = 0.1  — 벨트홀드 꼬리 허용 비율
NEAR_PRICE_TOLERANCE = 0.002 — 가격 근접 판정 허용오차 (0.2%)
PRICE_LEVEL_MATCH_ATR = 0.1 — 족집게·반격선·온넥 허용오차의 ATR 상한 (0.2%와 비교해 작은 쪽)
IN_NECK_RATIO = 0.05        — 인넥 허용 비율
IN_NECK_MAX_BODY_SHARE = 0.25 — 인넥 종가가 첫 봉 몸통 안으로 올라올 수 있는 비율
CANDLE_PRIOR_TREND_BARS = 10      — 직전 움직임을 재는 봉 수 (candle-context.ts)
CANDLE_PRIOR_TREND_MIN_ATR = 1.0  — 직전 움직임 문턱 (ATR 단위, 경계 포함)
CANDLE_MIN_SETUP_BODY_ATR = 0.25  — 2·3봉 반전 첫 봉의 몸통 하한 (ATR 단위)
```

---

## 대규모 패턴 감지 (Skills 기반)

헤드앤숄더, 이중천장 등 대규모 차트 패턴은 알고리즘이 아닌 **AI + Skills 파일** 기반으로 수행한다.
`type: pattern`인 skill 파일이 활성화되면 AI가 해당 패턴 기준에 따라 직접 감지한다.
별도의 도메인 감지 함수는 존재하지 않는다.

**게이팅 (WP-16)**: 패턴 skill의 event 트리거는 프롬프트가 `## Chart Pattern Candidates (computed)`에
인쇄한 엄격 후보(`qualifyPatterns`의 `qualified`)의 id와만 대조한다. 느슨한 프리스크리너가 낸 형태
힌트(`shapeHints`)와 중첩 중재에서 진 패턴은 skill을 고르지 않는다. 그래서 `patternSummaries`는
프롬프트가 나열한 패턴만 담는다(프롬프트가 "나열한 패턴만"이라 말하고, `enrichAnalysisWithConfidence`가
`allowedPatternSkills` 밖 항목을 버린다). 목록 밖 모양은 `summary`에서만 서술한다. 캔들 skill도 같은
방식으로 `## Detected Candle Patterns (computed)`에 인쇄된 캔들(가장 최근 멀티봉 1개와 단일봉 1개)과만
대조한다.

### 현재 등록된 패턴 Skills

| skill 파일 | 패턴 | 신뢰도 |
|---|---|---|
| `patterns/head-and-shoulders.md` | head_and_shoulders (하락 반전) | 0.8 |
| `patterns/inverse-head-and-shoulders.md` | inverse_head_and_shoulders (상승 반전) | 0.8 |
| `patterns/double-top.md` | double_top (하락 반전) | 0.75 |
| `patterns/double-bottom.md` | double_bottom (상승 반전) | 0.75 |
| `patterns/ascending-wedge.md` | ascending_wedge (하락 반전) | 0.7 |
| `patterns/descending-wedge.md` | descending_wedge (상승 반전) | 0.7 |

---

## 인디케이터 신호 가이드 (Skills 기반)

인디케이터의 신호 해석 기준은 **AI + Skills 파일** 기반으로 수행한다.
`type: indicator_guide`인 skill 파일이 활성화되면 AI가 해당 가이드에 따라 인디케이터 수치를 해석한다.

> **참고**: `indicators` 필드에 명시된 인디케이터가 `IndicatorResult`에서 계산되어 전달되는 경우, AI는 정확한 수치를 기반으로 해석한다.
> 계산되지 않는 인디케이터의 경우, AI는 raw bar 데이터(OHLCV)에서 근사 분석을 수행할 수 있다.

### 지표 카드는 코드가 만든다

`indicatorResults`는 모델이 쓰지 않는다(응답 스키마에 없고, 프롬프트는 카드를 쓰라고 하지 않는다. 모델이 쓴 `indicatorResults`는 후처리에서 버린다). 모델의 일은 가이드로 수치를 해석해 `summary`·계획에 쓰는 것이다. 코어는 프롬프트에 주입된 `indicator_guide` 스킬 가운데 frontmatter에 `computed_card: <kind>` 태그가 있는 것마다 카드 하나를 `buildIndicatorCards`로 만든다(순서는 프롬프트의 스킬 순서: 상시 스킬 이름순, 이어서 발화한 스킬 관련도순, 관련도가 같으면 `confidence_weight`가 높은 순, 그다음 이름순). 태그가 없는 가이드(`smart-money-concepts.md`, 참조 문서 `_core/*`)는 카드가 없다.

- **종류**: `IndicatorCardKind` 36종 — 상시(`ma`, `ema`, `adx`, `atr`, `obv`, `volume_profile`), 이벤트(`rsi`, `macd`, `cci`, `cmf`, `dmi`, `ichimoku`, `mfi`, `parabolic_sar`, `squeeze_momentum`, `supertrend`, `bollinger_percent_b`), 상태(그 외 19종). 한 카드는 `signals[0]` 하나에 `reading`(`kind`, `basis`, `state`, `values`, `signals`), 영어 정본 `description`, 규칙 `trend`, RSI·Stochastic·CCI에만 `strength`를 담는다.
- **값은 프롬프트가 찍은 값이다(DOM-8)**: 카드의 숫자는 같은 포매터·같은 소수 자리로 찍은 뒤 다시 읽은 값이다(가격축 `priceQuoting`, `fmt` 2자리, 차이값 `differenceDecimalPlaces`, 거래량 정수). 상시 종류의 상태는 찍힌 값에 엔진 임계값을 적용해 정한다(ADX는 찍힌 ADX로 25/20, 거래량 프로파일은 찍힌 종가를 찍힌 VAH/VAL과). 상태 종류의 상태는 스킬을 주입한 게이트(`readIndicatorState`)가 읽은 상태 그대로이고(`isStateNotable`은 그 결과가 `null`이 아닌지일 뿐이라 게이트와 카드는 어긋날 수 없다), 밴드·VWAP·볼린저 게이트는 찍힌 가격·ATR 자리로 반올림한 값으로 판정해 프롬프트 글에서 다시 계산해도 같은 상태가 나온다. 소스 줄이 `N/A`인 상시 가이드는 카드가 없다(측정 불가는 상태가 아니다). 발화한 이벤트·상태 가이드는 항상 읽기가 있다(그 값에서 발화했기 때문이다).
- **trend**: 이벤트 종류는 발화한 신호의 방향(서로 반대면 `neutral`), `ma`/`ema`는 정렬 방향(`mixed`는 `neutral`), `adx`는 `weak`이면 `neutral` 아니면 DI 쪽, `obv`·`volume_profile`·`elder_impulse`·`vwap`·`keltner`·`donchian`·`buy_sell_volume`·`force_index`·`regression`은 상태가 가리키는 쪽, 변동성·레짐 종류(`atr`, `yang_zhang`, `ewma`, `hurst`, `variance_ratio`)는 `neutral`, `connors_rsi`는 과매수 약세·과매도 강세. 저장된 카드 중 규칙이 모델의 trend와 반대인 비율이 5%를 넘은 종류(표본 30 이상)는 `neutral`로 둔다(`stochastic`, `stoch_rsi`, `williams_r`, `bollinger`, `macd_v`, `elder_ray`, `chandelier`). `strength`는 RSI(80/20 강, 70/30 중, 그 외 약), Stochastic(90/10, 80/20), CCI(±200, ±100)만 갖고 나머지 카드에는 없다.
- **무료 티어**: 카드는 주입된 스킬을 따른다(상시 가이드 6개와 발화한 gated 가이드 최대 3개). 필터링은 `partial_detail`(`indicatorResults`)이다.
- **빈 폴백 응답에는 카드를 붙이지 않는다**: 모델 응답이 `isFallbackAnalysis`인 결과에 카드가 붙으면 폴백으로 인식되지 않아 캐시에 남는다. 후처리(`postProcessRawAnalysis`)는 모델 응답이 폴백이면 카드를 붙이지 않는다.
- **캐시**: 카드(`reading`·`cycle`)는 캐시 읽기 경로에서만 정규화한다(`normalizeIndicatorReading`, `normalizeCycleReading`: 잘못된 읽기는 통째로 버리고 카드의 나머지는 남긴다). 모델 응답 경로는 읽기를 받지 않는다. `computed_card`와 `confidence_weight`는 카탈로그 지문(`hashSkillCatalog`)에 들어가 값을 고치면 캐시 키가 움직인다.

### 현재 등록된 인디케이터 신호 가이드 Skills

| skill 파일 | 인디케이터 | 용도 | 신뢰도 |
|---|---|---|---|
| `indicators/rsi.md` | RSI(14) | 과매수/과매도, 다이버전스 | 0.9 |
| `indicators/macd.md` | MACD(12,26,9) | 크로스오버, 히스토그램, 다이버전스 | 0.9 |
| `indicators/bollinger-bands.md` | Bollinger Bands(20,2) | 스퀴즈, 밴드워크, 평균회귀 | 0.85 |
| `indicators/adx.md` | ADX(14) | 추세 강도 측정, 시장 국면 | 0.85 |
| `indicators/dmi.md` | DMI(14) | +DI/-DI 크로스, 추세 방향 | 0.85 |
| `indicators/stochastic.md` | Stochastic(14,3,3) | 과매수/과매도, 크로스오버 | 0.85 |
| `indicators/stochastic-rsi.md` | StochRSI(14,14,3,3) | RSI 기반 모멘텀 극값 | 0.8 |
| `indicators/cci.md` | CCI(20) | 과매수/과매도, 추세 | 0.8 |
| `indicators/ema.md` | EMA | 추세 방향, 동적 지지/저항 | 0.85 |
| `indicators/ma.md` | MA | 추세 방향, 골든/데드 크로스 | 0.85 |
| `indicators/vwap.md` | VWAP | 기관 공정가치, 장중 편향 | 0.85 |
| `indicators/volume-profile.md` | Volume Profile | POC, VAH/VAL, 거래량 분포 | 0.85 |
| `indicators/ichimoku-cloud.md` | Ichimoku Cloud | 구름, 전환선/기준선 | 0.85 |
| `indicators/atr.md` | ATR(14) | 변동성 측정, 손절 설정 | 0.85 |
| `indicators/obv.md` | OBV | 거래량 누적, 다이버전스 | 0.8 |
| `indicators/parabolic-sar.md` | Parabolic SAR(0.02, 0.20) | 추세 방향, 트레일링 스톱 | 0.8 |
| `indicators/williams-r.md` | Williams %R(14) | 과매수/과매도, 모멘텀 | 0.8 |
| `indicators/supertrend.md` | Supertrend(10, 3.0) | ATR 기반 추세 추종 | 0.8 |
| `indicators/mfi.md` | MFI(14) | 거래량 가중 과매수/과매도 | 0.8 |
| `indicators/keltner-channel.md` | Keltner Channel(20, 10, 2.0) | ATR 채널, 스퀴즈 | 0.8 |
| `indicators/cmf.md` | CMF(21) | 자금 흐름 방향/강도 | 0.75 |
| `indicators/donchian-channel.md` | Donchian Channel(20) | 브레이크아웃, Turtle Trading | 0.8 |
| `indicators/buy-sell-volume.md` | Buy/Sell Volume | 캔들 내 매수/매도 압력 분해 | 0.75 |
| `indicators/squeeze-momentum.md` | Squeeze Momentum(BB:20,KC:20,mult:1.5) | BB/KC 스퀴즈 감지, 모멘텀 방향 | 0.8 |
| `indicators/smart-money-concepts.md` | 스마트 머니 컨셉 (SMC) | BOS/CHoCH 구조, 오더 블록, FVG, 프리미엄·디스카운트 존 해석 | 0.85 |

> **SMC**는 `smc` 필드(`IndicatorResult.smc`)를 참조한다.
> `indicators: ['atr', 'smc']`로 선언되어 있으며, AI는 Swing Points, Order Blocks, FVG,
> Structure Breaks, Premium/Discount Zone 데이터를 직접 해석한다.

---

### 봉 주기 제한 (`gating.timeframes`)

스킬은 `gating.timeframes: [1Day, 1Week]` 같은 허용 목록으로 적용할 봉 주기를 제한할 수 있다. `selectSkills`가 목록에 없는 봉 주기에서 그 스킬을 `always_on`·`gated` 구분 없이 뺀다. 필드가 없으면 모든 봉 주기에 적용된다. 차트가 없는 프롬프트(뉴스·펀더멘털·의회)는 이 필드를 무시한다. 빈 목록이나 없는 봉 주기 이름이면 로더가 이 필드만 버리므로(모든 봉 주기에 적용), 오타는 소비자의 스킬 검증기가 빌드 때 잡는다. 카탈로그 지문(`hashSkillCatalog`)이 `gating` 전체를 담으므로 필드를 고치면 분석 캐시 키가 바뀐다.

---

## 전략 Skills (Strategy Skills)

투자 전략 분석은 **AI + Skills 파일** 기반으로 수행한다.
`type: strategy`인 skill 파일이 활성화되면 AI가 해당 전략 기준에 따라 차트를 해석한다.

### 현재 등록된 전략 Skills

| skill 파일 | 전략 | 신뢰도 |
|---|---|---|
| `strategies/ma-cycle.md` | 이동평균선 대순환 분석 | 0.8 |
| `strategies/macd-cycle.md` | MACD 대순환 분석 | 0.75 |
| `strategies/multi-timeframe.md` | 다중 시간대 분석 | 0.75 |
| `strategies/breakout.md` | 브레이크아웃 전략 | 0.7 |
| `strategies/divergence.md` | 다이버전스 전략 | 0.7 |
| `strategies/mean-reversion.md` | 평균 회귀 전략 | 0.7 |
| `strategies/elliott-wave.md` | 엘리어트 파동 | 0.7 |
| `strategies/fibonacci.md` | 피보나치 전략 | 0.65 |

### 대순환 전략 카드는 코드가 만든다

`strategies/ma-cycle.md`(`computed_card: ma_cycle`)와 `strategies/macd-cycle.md`(`computed_card: macd_cycle`)가 선택되면 모델이 아니라 `buildCycleCards`가 `StrategyResult` 하나를 만든다. 두 스킬의 요약(digest)은 프롬프트에 싣지 않고 `Strategy skill list to analyze:`에서도 뺀다(그 `AI instructions`가 코드가 만드는 카드를 쓰라고 시키기 때문이다). 선택된 대순환만 전략 블록의 한 줄(`The MA cycle card is built by code from the \`- MA cycle\` line of ## Indicator State; do not add a strategyResults entry for it.`)로 이름이 올라온다. 모델이 쓴 같은 이름의 `strategyResults` 항목은 버린다. 카드는 모델의 전략 항목 뒤에 붙고, `id`는 패턴·전략이 함께 쓰는 번호(`<이름>_<n>`), `confidenceWeight`는 스킬의 값이다.

- `cycle`(`CycleReading`): `stage`는 프롬프트의 `- MA cycle (MA5/MA20/MA60)` / `- MACD cycle (EMA9/21/60)` 줄이 찍은 단계(두 줄과 카드가 같은 표를 쓴다), 이력은 같은 봉별 단계 계열에서 읽는다. 창은 마지막 120봉(`CYCLE_LOOKBACK_BARS`, 현재 봉 포함), 단계가 없는 봉(전환)은 어디서도 무시한다(런을 끊지도 변화로 세지도 않는다). `previousStage`는 현재 런 이전 런의 단계, `barsInStage`는 현재 런의 단계가 있는 봉 수로 런이 창(또는 시계열)의 첫 봉에 닿으면 `null`, `barsSinceStageChange`는 지금 단계가 시작된 봉부터 마지막 봉까지의 봉 수(단계가 없는 봉도 센다, 마지막 봉에서 시작했으면 0)로 창 안에 이전 단계가 없으면 `null`(이 필드가 생기기 전 캐시에는 없다), `progression`은 이전 → 현재가 1→2→…→6→1의 다음 걸음이면 `forward`, 이전 걸음이면 `reverse`, `stageChanges`는 연속한 두 단계 사이 변화 횟수다. `values`는 `ma_cycle`의 MA5/20/60(가격축 소수), `macd_cycle`의 상(EMA9−EMA21)·중(EMA9−EMA60)·하(EMA21−EMA60)(차이값 소수), `slopes`는 프롬프트의 추세 표본(`trendSampleCount`)으로 본 각 선의 방향이다. 그랜빌 신호와 "횡보" 판정은 계산하지 않는다.
- 두 줄의 끝(`formatCycleTiming`)과 카드는 한 번 계산한 이력(`readCycles`)을 함께 쓴다. `; stage N` 뒤에 `, entered on this bar from stage M`, `, entered K bars ago from stage M`, `, no stage change in the last 120 bars`, `, no stage change in the K bars that have a stage`(창의 첫 봉에 아직 단계가 없어 120봉을 다 보지 못한 경우) 중 하나가 붙고, 마지막 봉이 진행 중일 때 그 봉에서 들어선 단계에는 미확정 표기가 붙는다. `N/A` 줄에는 아무것도 붙지 않는다. 규칙은 단계의 시작 시점과 이어진 기간을 이 부분으로만 말하게 한다.
- `trend`는 단계로 정한다(1·6 강세, 3·4 약세, 2·5 중립). `summary`는 영어 정본 한 줄이고 표시는 `cycle`에서 렌더링한다. 단계 줄이 `N/A`면 카드가 없다. 무료 티어에서도 카드는 선택된 스킬을 따른다. 필터링은 `strategyResults`와 같다.

---

## AI 프롬프트 구성 명세

### 입력 데이터

```typescript
// buildAnalysisPrompt 파라미터 — 옵션 객체 하나(BuildAnalysisPromptOptions).
// symbol·companyName·bars·indicators만 필수이고 나머지(skills, timeframe …)는 생략하면 기본값이 적용된다.
function buildAnalysisPrompt(options: BuildAnalysisPromptOptions): TechnicalAssembledPrompt
// timeframe 은 PromptConfig (trendSampleCount / recentBarsCount /
// squeezeZeroCrossLookback) 를 해석하는 데 사용된다. 자세한 맵은
// prompt.ts 의 resolvePromptConfig 참조.
```

### 프롬프트 구조

```
1. 종목명
2. 현재 시장 상황 요약 (현재가, 변화율, 거래량)
3. 최근 봉 데이터 (최근 30봉) — 각 봉에 캔들 패턴 태깅 + 다봉 패턴 감지
4. 거래량 분석 (평균 대비 비율)
5. 인디케이터 수치 (RSI, MACD, 볼린저, DMI, Stochastic, StochRSI, CCI, Volume Profile POC/VAH/VAL, Ichimoku 전환선/기준선/SpanA/SpanB/후행스팬)
6. 마켓 레퍼런스 (결정론적·어드바이저리, `## Market Reference (deterministic · advisory)`) — `computeMarketReference(bars, indicators, timeframe)`가 시장 참여자들이 흔히 주시하는 **레퍼런스 레벨 + 추세 구조**를 결정론적으로 산출. 자세한 정의는 아래 **마켓 레퍼런스 레이어** 절 참조. **예측이 아니라 어드바이저리** — 백테스트 결과 정밀한 레벨/추세 예측은 distance-matched random 대비 forward edge가 ~0이라(fib 되돌림/확장만 유효), 프롬프트는 명시적으로 "NOT validated forward predictors … 다른 증거와 함께 가늠하는 컨텍스트"로 프레이밍한다. AI는 레벨을 직접 계산하지 않고(arithmetic hallucination 제거) keyLevels에 정확한 레퍼런스 가격을 **재사용해도 되고** 패턴·SMC·볼륨에서 직접 도출해도 된다 — 둘 다 강제는 아니며, **사전계산되었다는 이유만으로 더 높은 컨빅션을 부여하지 않는다.**
7. 인디케이터 신호 가이드 (type='indicator_guide' skills, confidence 라벨 포함)
8. 패턴 분석 (type='pattern' skills, confidence 라벨 포함)
9. 전략 분석 (type='strategy' skills, confidence 라벨 포함)
10. 활성화된 Skills (type 없는 skills, confidence 라벨 포함)
11. 분석 가이드라인 (지지/저항 판단 기준, 가격 목표 산출 기준)
12. 분석 요청 및 JSON 응답 형식 지시
```

### 국면 줄 (`- Regime:`)

`## Market Regime & Risk Context`의 `- Regime:` 줄은 Variance Ratio(q=2, 60개 수익률)가 잡음 여유를 넘고 Hurst(100개 수익률의 R/S)가 무작위 보행 중심(0.55)의 같은 쪽일 때만 `trending`/`mean-reverting`과 `{regime lens: …}` 지시를 찍는다(`readRegimeAgreement`). 그 밖에는 지시 없이 이유를 적는다: `no clear regime (variance ratio within noise)`, `no clear regime (the two estimates disagree)`(Variance Ratio는 여유를 넘었지만 Hurst가 반대쪽이거나 정확히 중심), `no clear regime (only one estimate available)`. 두 추정치가 모두 없으면 `insufficient data`다.

- Variance Ratio 기준은 스킬 게이트와 같다(중심 1·여유 0.2). Hurst는 이 줄에서 쪽만 확인하고, Hurst 스킬 게이트는 여유 0.25(0.80 이상 또는 0.30 이하)를 따로 요구한다. 그래서 게이트가 켜져도 줄은 국면을 말하지 않을 수 있고, 두 지표의 카드 문구는 `this estimate alone leans …`로 그 추정치 하나만 서술한다. 보정 없는 R/S 추정은 무작위 보행에서 평균 0.549(표준편차 0.161)라 중심이 0.5가 아니다.
- 시드 고정 무작위 보행 20,000개(seed 20261231)에서 Hurst 게이트 12.3%, Variance Ratio 게이트 12.2%, R² 게이트 15.7%, 국면이 이름 붙는 줄 6.5%다. 같은 조건에서 AR(1) 0.5 수익률은 68.6%가 `trending`, OU 0.5 로그가격은 66.8%가 `mean-reverting`으로 읽힌다. `regimeNullCalibration.test.ts`가 지킨다.
- R²(최근 20봉 종가)는 유의성이 아니라 적합 서술이다: 0.80 이상이면 "the last 20 closes sit close to a straight line, slope up/down", 아니면 "do not sit close to …". 무작위 보행의 평균 R²가 0.44라 높은 값도 추세의 증거가 아니다.

### 마켓 레퍼런스 레이어

`computeMarketReference(bars, indicators, timeframe)` (`domain/analysis/marketReference.ts`)는 차트 프롬프트에 주입되는 **결정론적·다호라이즌 어드바이저리 레퍼런스**를 산출한다. 레거시 `computeLevelCandidates`(S/R 후보)·`computePivotFibLevels`(피벗/피보)·`computeTrendlineCandidates`(추세선) 사전계산을 대체한다.

- **어드바이저리, 예측 아님.** 백테스트 결과 정밀한 지지/저항·추세·피벗 예측은 distance-matched random 대비 forward edge가 사실상 0이다(되돌림/확장 fib만 의미 있는 신호). 따라서 레벨은 "참여자들이 흔히 주시하는 컨텍스트"로만 노출하며, 프롬프트 프레이밍은 명시적으로 검증된 예측자가 아님(NOT validated forward predictors)을 적시한다. **사전계산되었다는 이유만으로 더 높은 컨빅션을 부여하지 않는다.**
- **다호라이즌.** short/medium/long 세 lookback 윈도우(타임프레임별 크기, `bars.length`로 캡)에서 각각 레벨·추세 구조를 자체 윈도우 기준으로 재계산한다(`MarketReference = { short, medium, long }`, 각 `HorizonReference = { window, levels, structure }`).
- **세 버킷.**
  1. 검증된 레벨 (validated) — fib 되돌림/확장, Volume Profile(POC/VAH/VAL), 스윙 고/저, MA/EMA, 라운드 넘버.
  2. 널리 주시되는 지표 레벨 (widely-watched) — Supertrend, Ichimoku, Donchian, Bollinger, Keltner, VWAP, 표준 피벗, Camarilla 피벗, Anchored VWAP. Anchored VWAP(`kind: 'avwap'`)는 호라이즌 윈도우의 극단 스윙(최고가 스윙 고·최저가 스윙 저)을 앵커로 잡아 그 bar부터 마지막 bar까지 typical price(`(high+low+close)/3`)를 거래량 가중 평균한 레벨로, 호라이즌별 최대 2개(swing high·swing low 앵커)를 산출한다. 앵커 계산 헬퍼는 `anchoredVwap`(`domain/analysis/anchoredVwap.ts`, `@internal`).
  3. 서술적 추세 구조 (descriptive) — 가격 vs MA60/MA200, EMA 정렬, 스윙 구조(HH_HL/LH_LL/mixed), ADX, 효율비, 레짐(trending/ranging). **방향 예측이 아니라 사실 기술이다.**
- **side 분리.** 레벨은 현재가 기준 support(아래)/resistance(위)로 나눠 nearest-first로 노출하며, AI는 정확한 레퍼런스 가격을 keyLevels에 **재사용**(arithmetic hallucination 제거)하거나 패턴·SMC·볼륨에서 직접 도출한다 — 둘 다 강제가 아니다.
- **0 이하 가격은 레벨이 아니다.** 깊은 하락 레그의 fib/ABC 확장(`high − ratio·range`)처럼 0 이하로 떨어진 값은 `buildHorizon`이 `splitBySide` 전에 걸러낸다. 호라이즌 레벨 목록·`printedLevelsOnSide`(손절 후보 포함)·fib 오버레이 선 어디에도 나오지 않고, `Fib table:`은 같은 값을 `N/A`로 계속 출력한다.
- **넓은 구조 (`### Wider Structure`, 1Hour·4Hour·1Day·1Week만).** 호라이즌 목록은 쪽당 가까운 6개라 긴 타임프레임에서는 실린 가장 먼 레벨도 가격에 가깝다. `selectWideStructureLevels`(`domain/analysis/wideStructureLevels.ts`, `@internal`)가 장기 호라이즌 창의 스윙 고/저, 그 창의 주된 피보 되돌림·확장(ABC 제외), 최신 MA120·MA200에서 종가로부터 ATR(14) 2배 이상(포함) 떨어진 레벨을 찍히는 가격으로 고르고, 가까운 순으로 같은 쪽의 `printedLevelsOnSide` 레벨이나 이미 남긴 레벨과 0.25 ATR 안(포함)이면 건너뛰며 쪽당 최대 3개를 둔다. ATR(14)을 잴 수 없거나 종가가 유한한 양수가 아니면 목록이 없고(`null`), 빈 쪽은 프롬프트가 "none"으로 적는다. 이 목록은 `MarketReference`에 들어가지 않아 `printedLevelsOnSide`·`### Stop & Target Spacing`·손절 보정·플랜 점검·레벨 사다리와 분리된다. 이 레벨들은 커밋된 실측 표가 없어 지켜지는 비율을 주장하지 않는다. 프롬프트는 요약과 keyLevels의 넓은 참고 레벨로만 쓰고 entryPrices·stopLoss·takeProfitPrices에는 쓰지 않게 한다. 5Min·15Min·30Min 프롬프트는 바이트가 그대로다.
- **`classifyTrend`는 별개.** 시그널/대시보드용 `classifyTrend`(`domain/signals/`)는 이 레이어와 무관한 독립 관심사로 변경 없이 유지된다.

### 응답 형식 (JSON)

```typescript
type Trend = 'bullish' | 'bearish' | 'neutral';
type RiskLevel = 'low' | 'medium' | 'high';
type SignalStrength = 'strong' | 'moderate' | 'weak';
type SignalType = 'skill';

interface Signal {
    type: SignalType;
    description: string;       // 코어가 만든 카드는 영어 정본 한 줄 (표시는 reading에서)
    strength?: SignalStrength; // RSI·Stochastic·CCI 카드만
    trend: Trend;
    reading?: IndicatorReading; // 코어가 만든 카드의 구조화된 읽기 (이전 캐시·모델이 쓴 신호에는 없음)
}

interface IndicatorGuideResult {
    indicatorName: string;     // indicator_guide skill 표시 이름 (예: 'RSI Signal Guide')
    signals: Signal[];         // 코어가 만든 카드는 신호 하나
}

interface KeyPrice {
    label: string;          // 가격대 레이블 (예: 'neckline', 'breakout point')
    price: number;          // 해당 가격
}

interface KeyLevel {
    price: number;
    reason: string;         // 해당 가격이 지지/저항인 근거
}

interface KeyLevels {
    support: KeyLevel[];
    resistance: KeyLevel[];
    poc?: KeyLevel;         // Point of Control (거래 집중 가격대, 선택적)
}

interface PriceTarget {
    price: number;
    basis: string;          // 목표가 산출 근거
}

interface PriceScenario {
    targets: PriceTarget[];
    condition: string;      // 해당 시나리오의 전제 조건 (예: '110 돌파 시')
}

interface PriceTargets {
    bullish: PriceScenario;
    bearish: PriceScenario;
}

// 감지된 패턴별 개별 요약 (type='pattern' skill 결과)
interface PatternSummary {
    id: string;                          // 고유 ID (patternName_index 형식, 중복 식별 및 가시성 제어용)
    patternName: string;                 // skill의 pattern 식별자 (예: 'double_top')
    skillName: string;                   // skill 표시 이름 (예: '이중고점')
    detected: boolean;                   // 현재 차트에서 감지 여부
    trend: Trend;                        // 해당 패턴이 시사하는 방향
    summary: string;                     // AI가 작성한 패턴별 요약
    keyPrices?: KeyPrice[];              // 패턴의 주요 가격대 목록 (선택적)
    timeRange?: { start: number; end: number }; // 패턴이 감지된 시간 범위 (Unix timestamp, 선택적)
    confidenceWeight: number;            // skill의 confidence_weight 값 (0~1). 카탈로그 표시용 문헌 값이며 차트 패턴은 baseRate가 대신한다
    baseRate?: MeasuredBaseRate | null;  // 코드가 붙이는 측정 기준율(일봉만, 일봉이 아니면 null, 저장 전 결과는 없음). 모델이 쓴 값은 버린다
}

// 캔들 패턴별 감지 결과
interface CandlePatternSummary {
    id: string;            // 고유 ID (patternName_index 형식, 중복 식별용)
    patternName: string;   // 캔들 패턴 식별자
    detected: boolean;     // 현재 차트에서 감지 여부
    trend: Trend;          // 해당 패턴이 시사하는 방향
    summary: string;       // AI가 작성한 패턴별 요약
    baseRate?: MeasuredBaseRate | null; // 다음 5봉이 라벨 방향으로 움직인 비율과 가짜 기준 비교(일봉만). 코드가 붙인다
}

// 전략 skill별 분석 결과 (type='strategy' skill)
interface StrategyResult {
    id: string;                 // 고유 ID (strategyName_index 형식, 중복 식별용)
    strategyName: string;       // 전략 skill 표시 이름 (예: '엘리어트 파동')
    trend: Trend;               // 해당 전략 분석이 시사하는 방향
    summary: string;            // AI가 작성한 전략 요약 (markdown **label**: value 형식). 대순환 카드는 영어 정본 한 줄
    confidenceWeight: number;   // skill의 신뢰도 가중치 (0~1)
    cycle?: CycleReading;       // MA·MACD 대순환 카드(코어가 만든다)의 사실 — 다른 전략 카드에는 없음
}

interface ActionRecommendation {
    positionAnalysis: string;  // 현재 가격의 지지/저항 대비 위치
    entry: string;             // 구체적 가격대를 포함한 진입 전략
    exit: string;              // 익절/손절 가격대를 포함한 청산 전략
    riskReward: string;        // 손익비 계산 (예: "1:3")
}

interface AnalysisResponse {
    summary: string;
    trend: Trend;                   // 계산값: EMA20의 20봉 변화(ATR 단위)와 종가 위치로 결정. 측정 불가일 때만 모델 값 유지
    trendBasis?: TrendBasis;        // trend를 결정한 근거 { slopeAtr, lookbackBars, emaPeriod }. 측정 불가·이전 캐시에는 없음
    higherTimeframe?: HigherTimeframeReading; // 한 단계 위 시간대의 계산된 추세·정렬(분봉→일봉, 일봉→주봉, 주봉→월봉). 30분봉 이하는 `hourly`(1시간봉 추세·RSI)도 싣는다. 코드가 모델 응답 뒤에 붙이며 모델에게 요청하지 않음. 빈 폴백·이전 캐시·위 시계열을 못 만든 경우에는 없음
    marketBackdrop?: MarketBackdropReading;   // 지수(벤치마크)의 일봉 추세와 종목의 20·60거래일 상대 변화. `benchmark` 옵션이 있고 지수 봉을 읽었을 때만
    indicatorResults: IndicatorGuideResult[]; // 코어가 프롬프트의 줄에서 만든 지표 카드 (indicatorName별, 모델이 쓰지 않음) — "보조지표" 섹션에 렌더링
    riskLevel: RiskLevel;           // 변동성 등급(필드명은 그대로): 가격이 보통 얼마나 움직이는가이며 방향·하방 위험이 아니다
    keyLevels: KeyLevels;
    priceTargets: PriceTargets;     // 강세/약세 시나리오별 가격 목표
    patternSummaries: PatternSummary[];         // 차트 패턴 결과 (type='pattern' skill) — "차트 패턴" 섹션에 렌더링
    strategyResults: StrategyResult[];          // 전략 skill 분석 결과 (type='strategy' skill) — "전략" 섹션에 렌더링
    candlePatterns: CandlePatternSummary[];     // 캔들 패턴 감지 결과
    trendlines: Trendline[];                    // AI가 감지한 추세선 목록 (0~3개)
    actionRecommendation?: ActionRecommendation; // 매매 전략 추천 (optional)
}
```

### 티어별 분석 결과 필터링

`filterAnalysisResult(result, tier)`는 `TIER_CONFIG.infoDepth[tier]`를 기준으로
`AnalysisResponse`의 공개 가능한 조각만 남기는 순수 함수다. 적용 여부는
`enableInfoDepthRestrictions`(레거시 `enableTierRestrictions`로 폴백)로 결정되며,
기본값은 `true`라서 free 티어는 기본 설정에서도 필터링된다. 이 플래그가 `false`인
경우에만 `{ result, lockedInfoDepth: [] }`를 반환하며 원본 `result` 객체를 그대로
보존한다.

제한이 켜진 경우 허용되지 않은 필드는 `null`로 대체한다. 예외적으로
`confidenceWeight`는 기존 숫자 타입을 유지하기 위해 `0`으로 대체한다. 등급이 읽을 수 있는
산문(`summary`, 패턴·전략 `summary`)은 문장을 남기되, 가려진 가격을 말하는 숫자만 `•••`로
바꾼다(`lockedPriceProse.ts`). 종가와 패턴 카드의 가격은 등급이 이미 보므로 그대로다. consumer는
`lockedInfoDepth`를 보고 잠금 표시를 렌더링할 수 있다. 기본 매핑은 다음과 같다.

```
direction       → trend, trendBasis, higherTimeframe, marketBackdrop
summary         → summary
partial_detail  → indicatorResults, riskLevel, keyLevels, candlePatterns
full_detail     → patternSummaries, strategyResults, trendlines,
                  actionRecommendation.positionAnalysis
entry           → actionRecommendation.entry, entryRecommendation, planState, entryPrices
stoploss        → actionRecommendation.stopLoss
target          → priceTargets, actionRecommendation.takeProfitPrices
confidence      → patternSummaries[].confidenceWeight,
                  strategyResults[].confidenceWeight
```

`actionRecommendation.exit`, `riskReward`, `reconciledLevels`는 손절과 목표가를
함께 설명하는 필드이므로 `stoploss`와 `target`이 모두 허용될 때만 공개한다.

### 필드별 의미

```
patternSummaries[].baseRate / candlePatterns[].baseRate
                    코드가 `measuredBaseRateFor`로 붙이는 측정 기준율(WP-18). 패턴: 목표가가 무효화보다 먼저 닿은
                    비율(60봉)과 같은 거리의 다른 날 가격 비율, 캔들: 다음 5봉이 라벨 방향으로 움직인 비율.
                    `verdict`가 `beats_placebo`가 아니면 그 카드의 목표가는 "측정된 거리"다(오늘은 전부 해당).
                    일봉만 측정했다: 일봉이 아니면 null, 이 필드가 생기기 전에 저장된 결과는 필드 없음.
                    `skill_detection` 깊이를 따른다(`confidence`가 아님)

indicatorResults[]  indicator_guide skill의 카드. 모델이 쓰지 않고 `buildIndicatorCards`가 만든다
                    (주입된 `computed_card` 태그 스킬당 하나, 소스 줄이 N/A인 상시 가이드는 없음)
                    indicatorName으로 그룹핑 (예: "RSI Signal Guide"), signals[0].reading이 표시의 원천
                    (description은 영어 정본). 이 필드가 생기기 전 캐시의 행은 한국어 description만 있다
                    → consumer가 "보조지표" 섹션으로 렌더링하도록 의도됨

trend               계산값(모델의 선택이 아님). `computeAnalysisTrend`: EMA20이 최근 20봉 동안 ATR(14)의
                    1배 이상 오르고 종가가 EMA20 위면 bullish, 1배 이상 내리고 종가가 EMA20 아래면
                    bearish, 그 외 neutral. 기울기(ATR 단위)는 소수 둘째 자리로 반올림한 값으로 판정하고
                    프롬프트에도 그 값을 싣는다. 경계는 기울기에 포함, 종가에는 불포함. 정의는 대시보드의
                    `classifyTrend`(EMA20 20봉 기울기 3%)와 같은 EMA·같은 기간이고 기울기만 퍼센트 대신 ATR이다
                    (리플레이 세트 일봉 300번째 봉부터 전 일자에서 92.9% 같은 라벨). `classifyTrend`는 그대로 둔다.
                    봉이 40개(EMA20 기간 + 룩백) 미만이거나 ATR이 없거나 0 이하·비유한이거나 종가가 양수가 아니거나 지표 배열이 봉과 맞지 않으면 측정 불가라 모델의 값이 남고 `trendBasis`는 없다.

riskLevel           변동성 등급(low/medium/high, 필드명은 API-5 때문에 그대로). `computeRiskLevel`: ATR%, MA200 위치,
                    뉴스 이벤트, 최근 고점 대비 낙폭으로 점수를 매긴다. 상승·하락 양방향의 움직임 폭을 매기며
                    방향이나 손실 위험이 아니다. 리플레이 세트 B(65종목 일봉, 838건)에서 10세션 고저 범위 평균이
                    low 9.0% / medium 15.0% / high 21.9%였다. 소비자는 "변동성"으로 표기한다. 프롬프트의 이전 분석
                    줄은 `<trend>, <riskLevel> volatility`, 종합 프롬프트는 `- Volatility grade:`(`p12`)로 쓴다.

entryRecommendation 계산값(모델의 선택이 아님). `actionRecommendation.planState.position`에서 결정:
                    in_zone→enter, above_zone·below_zone→wait, no_setup→avoid. 모델의 값은 덮어쓴다(종가가 없어
                    상태를 못 만들 때만 모델 값이 남는다).

planState           종가가 플랜 진입 구간 어디에 있는가(`buildPlanState`). 첫 일치 우선: 구간 없음/유효 손절 없음/
                    종가가 손절 이하/구간 상단보다 1 ATR 이상 위의 목표가 없음은 `no_setup`(사유 `no_zone`,
                    `no_stop`, `stopped`, `no_room_above`), 종가가 구간 상단보다 높으면 `above_zone`, 하단보다
                    낮으면 `below_zone`, 아니면 `in_zone`(`zoneLow ≤ 종가 ≤ zoneTop`, 경계 포함, 허용 오차 없음 —
                    `planCheck.exceedsEntryZone`과 결과 라벨러의 접근 방향(`inside`/`from_above`/`from_below`)이 같은 비교). 값은 사실만 말한다("구간 위"이지 "눌림을 기다려라"가
                    아님). `atr`, `stopDistanceAtr`(구간 하단−손절, ATR 단위 2자리), `distanceAtr`(종가가 가까운
                    구간 경계 밖으로 벗어난 거리, 구간 안 0), `stopBasis`(`model`/`level`/`atr`)를 함께 싣는다.
                    손익비 하한은 상태 조건이 아니다(손절 하한 적용 뒤 가장 가까운 목표가 기준 손익비가 1 미만인
                    플랜이 세트 B의 88%이고 감사에서 손익비는 예측력이 없었다). `entry` 깊이로 필터링되고, 손절을 말하는 `stopDistanceAtr`·`stopBasis`는
                    `stoploss` 깊이가 없으면 `null`이다.
                    모델이 보낸 `planState`·`reconciledLevels`는 버린다. 캐시 읽기는 유효한 값만 유지하고 멤버가
                    하나라도 잘못이면 통째로 버린다.

가격대 알림 판정      `priceLevelAlert.ts`. 알림이 보는 레벨은 플랜 카드와 같은 규칙으로 읽는다(`alertablePlanLevels`): 구간은
                    유한 양수 `entryPrices`의 최소·최대, 무효화 기준은 플랜이 읽는 유효 손절(`effectiveStopLoss`)이 구간
                    하단 미만일 때만. 조건 판정은 `planState`·`planCheck`와 같은 경계 포함 비교(허용 오차 없음)다:
                    구간 `from_above`는 `종가 ≤ 상단`, `from_below`는 `종가 ≥ 하단`(구간의 가까운 경계에 닿았거나 지나친 종가도 충족),
                    `close_below`는 `종가 ≤ 레벨`, `close_above`는 `종가 ≥ 레벨`. `priceLevelStart`는 제안 시점
                    종가로 조건을 정하고 이미 구간 안·레벨 통과면 알림을 만들지 않는다. `findPriceLevelTrigger`는 오래된
                    봉부터 처음 채운 봉을 돌려준다(구간이면 종가의 구간 위치 `position`도). 유한하지 않거나 양수가 아닌 종가는
                    건너뛴다. 시세·저장·날짜 창과 분할 감지는 호출자 몫이고 봉과 레벨은 같은 가격 기준이어야 한다.

달라진 점 판정      `technicalChanges.ts`. 두 일봉 종가 사이(`bars[fromIndex]` → 마지막 봉)에서 달라진 것만 센다: 계산된 추세
                    라벨(`computeAnalysisTrend`, 양 끝 모두 잴 수 있을 때), 새로 확정된 신호(`detectNewConfirmedSignals`와 같은
                    에피소드 시작 규칙, 봉마다), 기준 분석의 지지·저항을 처음 건넌 종가(`planCheck`의 경계: 지지 이하는 아래, 저항
                    이상은 위, 건넜다 되돌아와도 처음 한 번), 플랜 위치(`buildPlanState`)의 변화. 모델 출력끼리 비교하지 않는다
                    (재실행 잡음). `changeReferenceOf`는 저장된 분석을 열람 등급의 깊이로 읽는다(핵심 레벨 `partial_detail`, 플랜
                    `entry`+`stoploss`). "신호가 끝났다"는 항목은 없다: 코어에 상태형/이벤트형 신호 구분이 없고 교차 신호는 룩백이
                    지나 사라질 뿐 소식이 아니다. 기준봉이 250세션보다 앞이면 `too_old`.

손절 하한            `reconciledLevels.stopLoss`: 모델 손절이 구간 하단−1 ATR 이하이고 구간 중앙−5 ATR 이상이면
                    유지(`model`), 아니면 그 구간의 가장 높은 인쇄된 지지선(`level`, 프롬프트가 찍은 가격
                    그대로), 없으면 하단−1.5 ATR(중앙−5 ATR보다 낮아지지 않게 제한, `atr`, KRX는 호가 단위 반올림이고
                    제한선에 걸리면 구역 쪽(위)으로 올림, 호가 가격이 범위 안에 없으면 손절 없음). 구간 중앙이 하단보다 4 ATR 넘게 높으면 그 범위가 비어 손절 없음
                    (`stopLossRejected`, `no_setup/no_stop`). 하단에서 1 ATR보다 가까운 손절은 한 봉의 보통 움직임에
                    맞는다(10개 미국 대형주 2년 일봉 백테스트, 첫 청산이 손절이던 278건 중 87%가 2세션 안에
                    손절). ATR이 없으면 구간 아래 양수 손절만 유효하고, 무효면 `stopLossRejected`.
                    손절을 옮기면 `exit`·`riskReward` 본문에서 모델 손절 숫자를 보정 손절로 바꾸고 바로 뒤
                    괄호 라벨(옛 레벨 이름)은 지운다(`rewriteStopInProse`). 단위 단어도 앞의
                    통화 기호(`$84.04가`)도 없는 숫자 뒤 조사(이/가, 은/는, 을/를, 과/와, 으로/로)는 새 숫자에 맞춘다. 그다음 보정 여부와 관계없이
                    손절이 구간 아래에 있으면, `exit`의 어떤 숫자도 실효 손절이 아닐 때(호가·표시 정밀도·천 단위 쉼표
                    무관, 숫자 자신의 소수 자릿수로 반올림한 손절과 같으면 인정하되 유효숫자 두 자리 이상: 10 이상은
                    정수, 1~10은 소수 한 자리, 1 미만은 둘째 유효숫자까지) 출력 언어의 손절 문장(ko: "이 계획은 {가격}에 손절가를 둬요.", ATR 기준이면 "이 계획은 변동성(ATR)을 기준으로 {가격}에 손절가를 둬요.")을 새 문단으로 덧붙이고 `changes`에 남긴다
                    (`appendStopSentence`). 기존 본문은 고치지 않고 `riskReward`는 건드리지 않으며, 빈 `exit`은 그대로다.
                    숫자 필드와 다른 본문은 그대로다.

strategyResults[]   strategy skill의 분석 결과
                    strategyName으로 식별 (예: "엘리어트 파동")
                    대순환 카드(MA·MACD)는 모델이 쓰지 않고 `buildCycleCards`가 만들며 `cycle`을 가진다
                    → consumer가 "전략" 섹션으로 렌더링하도록 의도됨

patternSummaries[]  pattern skill의 차트 패턴 감지 결과
                    skillName으로 식별 (예: "Head and Shoulders")
                    → consumer가 "차트 패턴" 섹션으로 렌더링하도록 의도됨
```

라이브러리는 각 필드를 평평한 데이터 구조로 반환할 뿐이며, 섹션 분리·순서 등 UI 배치는
consumer가 결정한다.

---

## 타임프레임별 인디케이터 설정

분석 주기마다 MA/EMA 설정이 달라진다.

| 타임프레임 | RSI | MACD | 볼린저 | EMA |
|------------|-----|------|--------|-----|
| 5Min       | 14  | 12/26/9 | 20/2 | 20/60 |
| 15Min      | 14  | 12/26/9 | 20/2 | 20/60 |
| 30Min      | 14  | 12/26/9 | 20/2 | 20/60 |
| 1Hour      | 14  | 12/26/9 | 20/2 | 20/60 |
| 4Hour      | 14  | 12/26/9 | 20/2 | 20/60 |
| 1Day       | 14  | 12/26/9 | 20/2 | 20/60 |
| 1Week      | 14  | 12/26/9 | 20/2 | 20/60 |

---

## 봉 개수 기준

분석에 필요한 최소 봉 개수는 타임프레임에 따라 다르다. consumer가 시세 프로바이더에서
bars를 가져올 때 아래 값을 참고로 사용한다.

```
타임프레임별 권장 최초 로딩 봉 개수

5Min   → 288봉 (약 1일)
15Min  → 200봉 (약 2.5일)
30Min  → 200봉 (약 4일)
1Hour  → 200봉 (약 1.2개월)
4Hour  → 200봉 (약 5개월)
1Day   → 500봉 (약 2년)
1Week  → 260봉 (약 5년, 일봉 5년치를 묶은 수 — provider의 `limit`은 무시된다)

추가 로딩이 필요한 consumer(예: 무한 스크롤 UI)는 매 요청마다 200봉씩 prepend하는
방식을 사용할 수 있다. 라이브러리는 추가 로딩 전략을 강제하지 않는다.
```

---

## 주봉 (`1Week`)

주봉은 provider가 아니라 **core가 일봉에서 만든다**. 분석 경로(`fetchBarsWithIndicators`)는
provider에 `'1Day'`를 `FEAR_GREED_LOOKBACK_DAYS`(약 5년) 구간으로 요청하고(`1Day`와 같은 호출이라 소비자의
일봉 이력 캐시를 공유한다), `hasUsablePrices`로 걸러 낸 일봉을 `aggregateBarsToWeekly`로 묶는다. `bars`·`indicators`가
주봉이고 `fearGreedBars`는 일봉 원본이라 공포·탐욕과 일봉 계열 읽기는 일봉 분석과 같은 시계열을 본다.

- **주 경계**: ISO 주, 월요일 00:00 UTC, 모든 시장. 크립토 주는 월~일 UTC다. 일봉은 UTC 자정에 찍혀 있어야 하며
  아니면 호출당 한 번 경고한다. 주봉의 `time`은 그 주 월요일이고 프롬프트 행은 `YYYY-MM-DD 00:00`로 읽힌다.
- **마지막 주는 미완성일 수 있다**: 마지막 봉을 그대로 두고 코드가 표시한다. `isLastPeriodBarFinished(bar, period, clock)`은
  거래 시간이 아니고 다음 정규 개장이 더 늦은 주에 있으면 완성으로 본다(공휴일로 줄어든 주는 세션 스펙에서 나온다).
  시계가 없으면 `false`(마지막 봉은 형성 중). 미완성이면 `## Recent Bar Data` 마지막 행에
  `(week in progress: 3 of 5 sessions so far; its close is the latest price)`가 붙는다: "so far"는 관측한 일봉 수, 총합은 거래소
  캘린더가 그 주에 잡은 세션 수다(DOM-12). 세션 스펙에 휴장 데이터(`closeMinuteFor`)가 없는 상장(현재 KRX)은 총합을 증명할 수 없어 `(week in progress: 3 sessions so far; …)`처럼 총합 없이 낸다.
- **분석 TTL**: 일봉과 같은 세션 경계(`ANALYSIS_CACHE_TTL['1Week'] = SECONDS_PER_DAY`).
- **티어**: member·pro만. free는 `1Day` 그대로.
- **일봉 분기 결정표**(`=== '1Day'`가 "일봉 전용"인지 "가장 긴 타임프레임"인지 사이트마다 정했다):

| 사이트 | `1Week` |
|---|---|
| `isSessionVwapMeaningful`, VWAP 거리 카드 | 없음(`isIntraday`) |
| `TIMEFRAME_LABEL`, 막대 날짜(`formatBarDate`) | `Weekly`, 날짜만 |
| `PROMPT_CONFIG_BY_TIMEFRAME` | 추세 샘플 7, 최근 행 26, 스퀴즈 10 |
| `TIMEFRAME_CONTEXT` | 신뢰도 주장 없는 한 문장(DOM-12) |
| 호라이즌 | 20/52/156봉, `~5 months` / `~1 year` / `~3 years` |
| 피벗(`pivotSourceBar`) | 마지막 주가 끝났으면 그 주, 아니면 그 앞 주 |
| `marketEventHorizonMs` | `isDailyOrLonger`(일봉과 같은 마지막 거래일 상한) |
| `riskLevel` | **일봉 시계열**(표준 730일 구간)에 `1Day` 척도로 계산: 차트와 무관하게 종목당 하나 |
| ATR 극단 문구 | `ATR_EXTREME_PERCENT_WEEKLY = 13`(6 × √5, 미측정) |
| 손절·목표 간격 측정 문장, 캔들 신뢰도, 눌림 블록 | 일봉 전용 — 주봉에는 출력하지 않음 |
| 합류 파라미터 / 신뢰도 문장 | 일봉 파라미터, `Weekly, not measured: descriptive only.` |
| `PATTERN_MIN_HEIGHT_PRICE_PCT` | 0.06(미측정) |
| 측정 base rate, 수준 유지 문장 | `null` / `Not measured on weekly bars`(분·시간봉은 `intraday` 그대로) |
| 종합(overall) 라벨·가중치 | `Weekly`, `1Day` 가중치 |

---

## 진행 중인 봉, 세션 블록, 창 길이 (기술적 분석 프롬프트)

봉 주기가 바뀌면 뜻이 달라지는 자리를 코드가 말한다. 아래 두 항목은 `marketClock`(세션 스펙과 분석 시각)이 있을 때만 나온다.

- **진행 중인 마지막 봉**: `isLastBarFinished`가 판정한다(24시간 시장의 일봉은 그 UTC 날짜 동안만 진행 중. 확장 시간 봉이 섞인 분봉은 정규장 마감과 무관하게 제 길이를 채워야 끝난다). 미완성이면 `## Recent Bar Data` 마지막 행에
  `(bar in progress: its close is the latest price, its volume is partial)`가 붙고(주봉은 일봉 원본이 있으면 기존 week-in-progress 꼬리표),
  `Timeframe interpretation`이 그 꼬리표를 가리키며, 거래량 줄들은 partial로만 적는다. `## Indicator State`의 `Volume` 배수는
  `computeRelativeVolume`이 읽는 마지막 **완성** 봉(뒤에서부터 찾은 첫 완성 봉)의 값이고 그 봉의 시각을 함께 찍는다. 그 봉에서 잡힌 캔들 패턴, `Newly lit on this bar`
  신호와 그 봉에서 들어선 대순환 단계에는 `(bar in progress: not final until it closes)`가 붙는다. 스킬 선택은 바뀌지 않는다. 꼬리표가 있을 때만 Analysis Request에
  `### Unfinished Bar` 규칙이 들어간다(DOM-15).
- **`### Session (computed)`**(5Min·15Min·30Min·1Hour, 정규장이 있는 시장): 로드된 분봉만으로 최근 세션의 시가·고가·저가와 시각, 봉 수,
  직전 세션의 고가·저가·종가, 시가 갭(%와 ATR 배수: 일봉 ATR, 없으면 차트 자신의 ATR임을 밝힌다), 시초 범위(첫 30분, 1시간봉은 첫 봉),
  같은 지점까지의 누적 거래량 비율을 낸다. 서술용이며 추세·계획·진입 구간·손절을 바꾸지 않는다.
  - 세션 전체 봉 수는 스펙에 거래소 캘린더(`closeMinuteFor`)가 있을 때만 찍는다.
  - 캘린더상 두 세션 사이에 봉이 없는 거래일이 있으면 그 사실을 적고 갭은 내지 않는다.
  - 누적 거래량은 개장부터 마지막 완성 봉의 끝(마감에서 잘린다)까지 **같은 분 수**만 비교한다. 이전 세션은 자기 봉이 정확히 그 분에 끝나고
    (반일장의 30분짜리 마지막 1시간봉은 60분 봉과 비교하지 않는다) 개장부터 거기까지 빠진 봉이 없을 때만 분모에 든다. 남은 세션이
    3개 미만이거나 현재 세션에 빠진 봉이 있으면 줄을 내지 않는다.
  - 개장 봉이 없으면 첫 가격을 first loaded price로 적고 갭·시초 범위·누적 거래량을 내지 않는다.
  - 시초 범위가 형성 중인지는 시계로 정한다. 구간이 지났는데 봉이 빠져 있으면 데이터가 빠졌다고 적는다.
  - 마감 시각에 찍힌 봉(종가 단일가)은 그 세션의 고저·종가·전체 거래량에 들어가고 봉 수에는 세지 않는다. 봉 간격 안에 찍힌 실시간 점도
    봉 수에 세지 않는다.
  - 봉이 늘 마감 전에 끝나면(`detectEarlySessionEnd`: 마지막 정규장 봉이 자기 마감보다 이른 같은 현지 분에 끝나는 세션이 3개 이상이고
    끝난 세션의 5분의 4 이상일 때. 봉의 끝은 시작에 봉 길이를 더한 분이고, 마감 시각에 거래량이 있는
    봉이 있는 세션은 마감에 닿은 것이다) 한 줄을 더한다: 그런 세션의 수(전부가 아니면 `N of the M`이고,
    최근 세션이 끝났으면 거기에 드는지도), 봉이 끝나는 시각과 마감 시각(마감이 서로 다르면 가장 이른 마감에 `or later`), 그 사이에 거래된
    것은 봉에 보이지 않아 거래량은 빠져 있고 고가·저가는 빠졌을 수 있다는 것. 왜 빠졌는지는 말하지 않는다(거래가 드문 종목은 실제로 거래가 없었을 수 있다).
    답은 그 구간을 거래가 없었다거나 거래량이 말랐다고 쓰지 않는다. 마감까지 로드된 세션이 대부분이면 데이터 공백이라 줄이 없다.
  - 그때 직전 세션 자신의 봉도 일찍 끝나고(다른 세션과 다른 분이어도 된다) 마감 시각의 점이 없으면, 그 종가가 공식 종가가 아니라고 덧붙이고 시가 갭을 그 날짜의 일봉 종가로
    재며 그 값을 찍는다. 일봉에 현재 세션 날짜 이후의 봉이 있을 때만 그렇게 한다(그런 일봉은 직전 세션이 끝난 뒤에 읽었다고 가정한다). 아니면 기준이
    몇 시에 끝난 봉인지 밝힌다. 마감까지 로드된 직전 세션은 평소 문구 그대로다.
  - 정규장 봉을 전제로 한다. `includesExtendedHours`가 켜져 있거나 24시간 시장이면 블록이 없다.
- **`## Loaded Window (N bars, ≈ <기간>)`**(시계와 무관): 분봉은 거래일 수(24시간 시장은 일수), 일봉·주봉은 첫 봉부터 마지막 봉까지의
  일·개월·년이다. 고점·저점은 window high/low라고 부른다. 52주 줄(`- 52-week high … / low …`)은 일봉이면 자기 봉(52주 신호와 같은
  365일 창·358일 최소 이력에 마지막 봉을 더한다), 분봉이면 상위 시간대용 일봉(마지막 일봉 날짜를 밝힌다), 주봉이면 마지막 52개 주봉에서
  나오고, 이력이 모자라면 없다. 바로 다음 줄 `- 52-week position: …`은 찍힌 가격으로 낸 범위 안의 위치다(`fiftyTwoWeekPosition`:
  저점에서 고점까지의 정수 퍼센트와 가까운 쪽, 50은 어느 쪽도 아님). 고점·저점 그 자체면 `at the 52-week high/low`, 범위 밖이면 퍼센트 없이
  `above the 52-week high` / `below the 52-week low`이고 분봉은 `of the daily bars through <날짜>`가 붙는다. 종가를 쓸 수 없거나 범위의 폭이
  없으면 이 줄만 빠진다. 규칙은 어느 쪽에 가까운지를 이 줄로만 말하게 하고, 52주 고점 줄의 두 퍼센트(기준이 서로 다르다)를 견주지 못하게 한다.

---

## 뉴스·일정 맥락과 상품 특성 (기술적 분석 프롬프트)

재료는 전부 소비자가 넘긴다. 아래는 모두 서술용 맥락이고 추세, 레벨, 진입 구간, 손절을 바꾸지 않는다(가이드라인 `### Events & Schedule`).
예외는 회사 뉴스가 급락 판정을 보류시킨 경우뿐이다: 그때는 Step 1이 이벤트와 차트를 보고 구간을 잡게 한다.

- **봉의 끝**(`barEndMs`): 장 시간이 있는 시장에서는 스탬프 + 봉 길이와 그 봉이 속한 세션(주봉은 그 주의 마지막 세션)의 마감 중 이른 쪽이다.
  24시간 시장의 일봉은 스탬프의 UTC 날짜가 끝날 때, 주봉은 다음 UTC 월요일에, 분봉은 스탬프 + 봉 길이에 끝난다. 세션 스펙이 없는 호출은
  모두 스탬프 + 봉 길이다. 진행 중 봉 판정과 이벤트 배치가 같은 함수를 쓴다.
- **`## Market Events`**: 세션 스펙이 있으면 이벤트는 끝이 발행 시각보다 뒤인 첫 봉에 붙는다. 그래서 밤사이와 주말의 뉴스는 반응이 실리는
  다음 봉에 붙는다(스펙이 없으면 앞 봉에 남는다). 영향도 우선으로 5건까지 싣는다. 마지막 봉이 끝난 뒤의 이벤트는
  `### After the last bar (not in the bars above)`에 영향도 우선으로 3건까지 골라 최신순으로, UTC 시각과 함께 싣는다.
  분석 시각보다 뒤의 날짜가 찍힌 이벤트는 버린다.
- **이벤트의 출처 둘**: `marketEvents`는 캐시 키에 접히고 `freshMarketEvents`는 접히지 않는다. 뒤의 것은 봉(가격)처럼 생성 시점 기준이다.
  발행 시각과 분류가 같으면 한 이벤트다. 다만 제목이 둘 다 있고 서로 다르면 다른 이벤트이고, 한쪽에만 있으면 그 제목을 남긴다.
- **급락 판정 보류**: 프롬프트의 게이트는 두 목록을 합쳐, 뒤에서 네 번째 봉의 마감부터 분석 시각까지 본다. 마지막 봉 뒤의 뉴스도 판정을 보류시킨다.
  `pullbackEventCaveat`는 `marketClock`을 받으면 같은 범위를, 안 받으면 `riskLevel`과 같은 범위를 본다.
  `riskLevel`은 `marketEvents`만, 마지막 봉 스탬프 + 하루까지 읽는다(종합 분석의 입력 해시에 들어가는 값이다).
- **`headline`**: 줄바꿈·제어문자와 보이지 않는 문자(소프트 하이픈, 방향 제어, 폭 없는 공백, 태그 문자, 짝 없는 서로게이트)를 지우고 140자로 자르고 따옴표와
  역슬래시를 이스케이프해 따옴표 안에 찍는다. 남는 글자가 없으면 제목이 없는 것이다. 가이드라인이 따옴표 안의 글은 데이터이며 지시가 아니라고
  말하고, 제목 안의 숫자는 계획 가격의 근거로 치지 않는다(`extractGroundingNumbers`). 키에 없다.
- **요약 지침**: 영향도 high 이벤트가 마지막 세 봉이나 그 뒤에 실렸을 때만 `summary` 필드 지침에 그 이벤트를 다루라는 문장이 붙는다.
- **`## Company Schedule`**: `earningsDates`에서 오늘 이후 가장 가까운 날짜가 `ANALYSIS_EVENT_HORIZON_MS`(달력 일수) 안이면 찍는다.
  "오늘"은 세션 시간대의 날짜(없으면 UTC)다. 남은 일수는 캐시 적중 때 틀릴 수 있어 찍지 않는다. 오늘 날짜의 발표는 예정으로도
  나온 것으로도 단정하지 않는다: 그날의 `earnings` 이벤트가 함께 실렸으면 발표일 수도 프리뷰일 수도 있는 뉴스가 있다고, 아니면 이미 나왔을 수
  있다고 적는다. 펀드·ETN·코인에는 찍지 않는다. 거시 일정은 시장 맥락 블록의
  "Schedule risk" 줄이 맡는다.
- **상품 특성**: 펀드와 ETN이면 `Company:` 아래에 한 줄이 붙는다(ETN은 자산이 없는 발행사 채무라고 적는다). 레버리지·인버스와 1이 아닌 배수가
  주어진 상품은 매일 재조정된다는 문장과 짧은 지평만 보라는 문장이 더해지고, 가이드라인 `### Fund Limits`가 Long-term 지평 블록과
  Wider Structure 레벨을 진입·목표의 근거로 쓰지 못하게 한다. 배수나 기초지수가 없으면 지어내지 않고 이름 없이 적는다.
- **급락 점검을 잴 수 없을 때**: 일봉 블록은 `Reading:` 줄 대신 `Not measurable: …`을 찍는다. 봉이 200개 미만이면 받은 봉 수를, 봉이 충분하면
  무엇이 필요한지만 적고 원인을 단정하지 않는다(DOM-12). 규칙은 판정이 `none`일 때와 똑같이 본문에서 점검을 말하지 않게 하고, 자기 형식이
  그 판정을 묻는 전략 항목만 이 차트에서 판정할 수 없다고 적는다.
- **그 밖의 `Not measurable` 문장**도 같은 기준이다. 손절·목표 간격 블록은 봉이 14개 이하일 때만 받은 봉 수를 말하고, 봉이 충분하면 양수인 ATR(14)과
  쓸 수 있는 마지막 종가가 필요하다고 적는다. 지표 합의 블록은 봉이 120개 이하면 받은 봉 수를, 아니면 마지막 종가를 쓸 수 없다고 적는다.
  시장 배경의 지수 추세는 봉 수를 들고 있지 않아 규칙에 필요한 것만 적는다.
- **급락 매수 기준율의 범위**(`SellOffRateScope`): 측정 문구는 미국 대형주 일봉에서 잰 값이다. 원화 종목과 배수 없는 ETF·ETN에는 그 사실을
  덧붙이고, 코인과 매일 재조정되는 상품에는 값과 읽기만 찍는다. 진입 판정도 같은 측정에 기대므로 함께 뺀다.

---

## 상위 시간대 블록과 시장 배경 (`### Higher Timeframe`, `### Market Backdrop`)

`## Deterministic Metrics`의 `### Trend (computed)` 바로 뒤에 두 블록이 붙는다. 둘 다 서술용이다(DOM-12): 최상위
`trend`, `planState`, 계획을 바꾸지 않고, 합류 게이트(`evaluateConfluence`의 상위 시간대 인자)에도 들어가지 않는다.
측정 결과 일봉·주봉 추세의 일치는 이후 10거래일 수익률에 우위가 없었다(WP-19 M1, 리플레이 세트 65종목).

| 분석 시간대 | 한 단계 위 | 원천(추가 조회 없음) |
|---|---|---|
| 5Min…4Hour | 일봉 | 이미 받는 일봉(공포·탐욕용), 표준 730일 `bars`·`indicators` |
| 1Day | 주봉 | `fearGreedBars`(5년)를 `aggregateBarsToWeekly`로 묶고 그 위에서 지표 계산 |
| 1Week | 월봉 | 같은 `fearGreedBars`를 `aggregateBarsToMonthly`로 묶고 지표 계산 |

- **추세**: `computeAnalysisTrend`(WP-15의 규칙, 모든 시간대에서 하나)를 상위 봉에 그대로 적용한다. 문장은
  `### Trend (computed)`의 포매터와 같은 말투다(`Weekly trend: bullish. EMA20 moved +1.62 ATR(14) over the last 20 weekly bars …`).
  **일봉 분석이 인쇄하는 `### Trend (computed)`와 분봉 분석의 일봉 블록은 같은 봉·같은 규칙이라 같은 값**이다(게이트 H3).
  측정 불가는 `Weekly trend: Not measurable: … received N bars.`로 말하고 "추세 없음"으로 읽히지 않는다(DOM-1).
- **1시간 줄**(5Min·15Min·30Min, 시계가 있을 때): 차트의 봉을 `aggregateBarsToHourly`로 묶어 일봉 줄 앞에
  `Hourly (built from this chart's bars): trend …, RSI(14) …`를 찍는다. 시간은 그날 개장부터 세므로 한 봉이 두 세션에 걸치지
  않는다(24시간 시장은 UTC 정시). 40봉 미만이면 `trend Not measurable`이다. 일봉 조회가 실패해도
  이 줄은 나오고 일봉 줄은 `received 0 bars`의 측정 불가로 적힌다. 결과의 `higherTimeframe.hourly`에 같은 값이 실린다.
- **그 밖의 수치**: 상위 봉 RSI(14), 종가와 50봉 평균의 거리(소수 1자리), 정렬(`aligned`/`opposed`/`mixed`: 이 차트 추세와 상위 추세가
  둘 다 상승 또는 둘 다 하락이면 aligned, 상승 대 하락이면 opposed, 한쪽이 neutral이면 mixed, 어느 쪽이든 측정 불가면 줄 없음).
  가격 수준(상위 봉의 고저)은 싣지 않는다: 두 번째 수준 출처가 되어 모델이 핵심 가격대로 인용한다.
- **형성 중인 마지막 봉**(DOM-12): 시계가 있을 때만 말한다. 주·월은 `The last weekly bar is the current week (3 of 5 sessions so far).`
  ("so far"는 관측한 일봉 수, 총합은 거래소 캘린더의 세션 수이며 휴장 데이터가 없는 상장은 총합 없이 `(3 sessions so far)`),
  일봉은 `The last daily bar is the current session, still open.`(스케줄 세션은 마감 전, 24/7은 UTC 당일). 시계가 없으면 아무 말도 하지 않고
  `lastBarInProgress`는 `false`다(`false`는 끝났거나 모름).
- **"측정된 우위 없음" 문장**은 측정한 범위에서만 인쇄한다: 일봉·주봉 짝, `assetClass === 'equity'`인 차트, 이후 10거래일 수익률 기준. 측정 세트는 미국 55·한국 10 종목·ETF(크립토 없음)를 **합쳐서** 본 것이고 시장별로 나누지 않았으며, 두 일치 칸(상승·상승, 하락·하락)만 게이트했다. 문장도 `a pooled SIGLENS sample of U.S. and Korean stocks and ETFs`, `next 10 sessions' return`로 그 범위만 말하고 시장별 주장은 하지 않는다. 범위 밖(크립토, 분봉→일봉, 주봉→월봉)은 `was not measured`로 쓴다.
- **시장 배경**: `options.benchmark`(소비자가 시장 프로필에서 고른다: 미국 SPY, `.KS` KOSPI, `.KQ` KOSDAQ, 크립토는 없음)의 일봉을
  같은 provider로 읽고(캐시 미스일 때, 일봉 조회와 병렬, 실패하면 블록만 빠진다), 지수 자체의 추세(같은 규칙)와 200일 평균 대비 거리,
  종목의 최근 20·60거래일 종가 변화를 지수와 나란히 인쇄한다. 두 시계열은 **둘 다 가진 마지막 날짜**에서 끝나고(그 날짜를 `(both to YYYY-MM-DD)`로 밝힌다, DOM-13)
  각 시계열의 자기 세션을 센다. 지수 가격은 인쇄하지 않는다(퍼센트만): 가격이 들어가면 계획 가격의 근거로 오인된다. 분석 심볼이 벤치마크면 읽지 않는다.
- **결과 필드**: `AnalysisResponse.higherTimeframe` / `.marketBackdrop`은 프롬프트가 인쇄한 값과 같은 계산에서 나오며(한 번 계산) 모델 응답 뒤에 코드가 붙인다.
  빈 폴백에는 붙이지 않고, 캐시 읽기에서 검증해 깨진 값은 통째로 버린다(보정하지 않는다). `direction` 깊이로 필터링된다(free도 본다: 코드가 낸 사실).
  종합(overall) 분석은 읽지 않는다.
- **캐시 키**: `benchmark.symbol`이 분석 키와 peek 키의 마지막 세그먼트(`:bm=<symbol>`, 벤치마크 없으면 접미 없음)다. 벤치마크가 프롬프트에 블록이 있는지를 정하므로 없음·SPY·KS11은 서로 다른 항목이다. peek 호출자는 `peekAnalysisCache`의 `benchmarkSymbol`로, 종합 분석 호출자는 `runOverallAnalysis`의 `technical.benchmark`로 쓰기 쪽과 같은 값을 넘겨야 한다. 지수 봉 조회가 일시 실패하면 그 항목은 `marketBackdrop` 없이 TTL 동안 캐시된다(블록은 선택적 맥락이라 재시도하지 않는다: 장애 때 재시도 폭주 방지).

---

## IndicatorResult 타입 규칙

### IndicatorResult 필드 추가 규칙

IndicatorResult에 새 인디케이터 필드를 추가하는 시점은
해당 인디케이터의 계산 함수 구현이 완료된 이후다.

❌ 금지
- 계산 함수 없이 타입 필드만 먼저 추가
- 빈 배열(`[]`) 또는 빈 객체(`{}`)로 하드코딩
- TODO 주석으로 대체

✅ 올바른 순서
1. 계산 함수 구현 (예: calculateRSI)
2. 테스트 작성 및 통과 확인
3. IndicatorResult에 필드 추가
4. 호출부에서 실제 계산 결과 연결

### MA/EMA 기간별 결과 구조

MA/EMA 기간을 `ma20`, `ema60` 등 고정 필드로 정의하지 않는다.
기간별 데이터는 `Record<number, (number | null)[]>` 구조로 관리한다.

```typescript
// ❌ 금지
ema20: (number | null)[];
ema60: (number | null)[];

// ✅ 올바른 구조
ma: Record<number, (number | null)[]>;
ema: Record<number, (number | null)[]>;
```

---

## 시간 상수

```typescript
// domain/constants/time.ts
export const SECONDS_PER_DAY = 86400;
```

차트 컬러 및 오버레이 렌더링 규칙은 `siglens-core`의 범위가 아니다. consumer가
자신의 UI 코드에서 해당 설정을 정의한다.

---

## Skills 시스템

### 개요

`skills/` 디렉토리(및 하위 폴더)에 `.md` 파일을 추가하는 것만으로 새로운 분석 기법을 정의할 수 있다.
코드 수정 없이 자연어로 작성된 파일만으로 AI가 해당 기법에 맞춰 기술적 분석을 수행한다.

**디렉토리 위치**: 소비자 프로젝트의 `process.cwd()/skills/`. 스킬 파일은 이 레포에 없고, 패키지를 쓰는 프로젝트가 직접 둔다.
**파일 읽기 책임**: `infrastructure/skills/loader.ts` (`FileSkillsLoader`). `domain/`은 파일 I/O를 하지 않는다.

### 권장 폴더 구조 (소비자 프로젝트)

```
skills/
├── patterns/
├── indicators/
├── strategies/
├── candlesticks/
└── support-resistance/
```

### Skill 타입

`type` 필드는 `'pattern'`, `'indicator_guide'`, `'strategy'`, `'candlestick'`, `'support_resistance'` 중 하나다.
`type`이 없는 경우 `undefined`로 처리된다.

| type | 설명 | 프롬프트 섹션 |
|---|---|---|
| `pattern` | 차트 패턴 감지 (헤드앤숄더, 이중천장 등) | "Pattern Analysis" |
| `indicator_guide` | 인디케이터 신호 가이드 | "Indicator Signal Guides" |
| `strategy` | 투자 전략 분석 (엘리어트 파동, 이동평균선 대순환 등) | "Strategy Analysis" |
| `candlestick` | 캔들스틱 패턴 해석 가이드 | "Candlestick Pattern Guides" |
| `support_resistance` | 지지/저항 분석 도구 (피봇 포인트, 피보나치 등) | "Support/Resistance Tool Guides" |
| (없음) | 기타 | "Active Skills" |

### 파일 형식

```markdown
---
name: string                  # skill 표시 이름 (indicatorResults[].indicatorName, strategyResults[].strategyName, patternSummaries[].skillName 등 해당 카테고리별 식별자로 사용)
description: string           # skill 설명
type: pattern | indicator_guide | strategy | candlestick | support_resistance  # 선택
category: string              # 선택. reversal_bullish | reversal_bearish | continuation_bullish | continuation_bearish | neutral
pattern: string               # type: pattern일 때 패턴 식별자
indicators: string[]          # 이 skill이 필요로 하는 인디케이터 목록
confidence_weight: number     # 0.0 ~ 1.0. 표시 가중치 — Low/Medium/High 라벨로 매핑. 하한 필터는 없고, 관련도가 같은 gated 스킬의 순서를 정한다
usage_roles: string[]         # type=indicator_guide 필수. 허용 값: signal | confirmation | regime | measurement | risk (canonical 순서)
computed_card: string         # 선택. 코어가 이 스킬의 카드를 코드로 만든다. 허용 값: COMPUTED_CARD_KINDS (지표 36종 + ma_cycle | macd_cycle). 알 수 없는 값은 버려 카드가 없다
display:                      # 선택. 차트 표시 설정
  chart:
    show: boolean             # 기본 show/hide 여부 (기본값: false)
    type: line | marker | region  # 차트 표시 형태
    color: string             # 표시 색상 (CSS 색상값)
    label: string             # 차트에 표시할 라벨
---

## 분석 기준

(AI가 적용할 분석 기준을 자연어로 서술)

## AI 분석 지시

(AI에게 이 skill 적용 시 응답에 포함해야 할 내용 지시)
```

### Skill markdown 유효성 규칙

```
type 필드: 'pattern' | 'indicator_guide' | 'strategy' | 'candlestick' | 'support_resistance' 중 하나만 유효
  → 해당하지 않으면 type 필드를 생략 (undefined 처리)

필수 필드: name, description, indicators, confidence_weight
  → 누락 시 파싱 에러. 모든 필수 필드가 frontmatter와 body에 존재해야 함

type=indicator_guide 추가 필수 필드: usage_roles
  → 허용 값: signal | confirmation | regime | measurement | risk (canonical 순서)
  → 누락 또는 빈 배열이면 파싱 경고, 해당 스킬은 역할 컨텍스트 없이 포함됨
```

### confidence_weight 적용 규칙

`confidence_weight`(0.0–1.0)는 **표시 가중치**로, 해당 스킬의 해석을 얼마나 신뢰할지를 나타낸다.
가중치는 Low/Medium/High 라벨로 매핑되어 프롬프트에 표시된다. 가중치가 낮다고 빠지는 스킬은 없으며(하한 필터 없음), 라벨이 AI에게 신뢰 수준 맥락을 제공한다.
관련도(켜진 트리거 수)가 같은 gated 스킬은 가중치가 높은 것이 먼저 오고, 가중치도 같으면 이름순이다. 그래서 free 티어의 그룹별 상한에서는 가중치가 높은 스킬이 남는다.

| 범위 | 프롬프트 처리 |
|---|---|
| `< 0.5` | 프롬프트에 포함, `[낮은 신뢰도]` 라벨 |
| `0.5 ~ 0.8` | 프롬프트에 포함, `[중간 신뢰도]` 라벨 |
| `>= 0.8` | 프롬프트에 포함, `[높은 신뢰도]` 라벨로 강조 |

### Skill 타입 (domain)

infrastructure 레이어가 파싱한 skill 파일을 domain에 전달할 때 사용하는 타입.
domain은 이 타입만 받고 파일 경로나 원본 Markdown은 알지 못한다.

```typescript
// domain/types.ts

type ChartDisplayType = 'line' | 'marker' | 'region';

// skill frontmatter의 display.chart 설정을 담는 타입
interface SkillChartDisplay {
    show: boolean;
    type: ChartDisplayType;
    color: string;
    label: string;
}

// skill의 차트 표시 설정 (display 필드가 없는 경우 undefined)
interface SkillDisplay {
    chart: SkillChartDisplay;
}

type SkillType = 'pattern' | 'indicator_guide' | 'strategy' | 'candlestick' | 'support_resistance';

type SkillCategory =
    | 'reversal_bullish'
    | 'reversal_bearish'
    | 'continuation_bullish'
    | 'continuation_bearish'
    | 'neutral';

type SkillUsageRole = 'signal' | 'confirmation' | 'regime' | 'measurement' | 'risk';

interface Skill {
    name: string;
    description: string;
    type?: SkillType;           // 'pattern' | 'indicator_guide' | 'strategy'
    category?: SkillCategory;   // skill 분류 (선택)
    pattern?: string;           // type='pattern'일 때 패턴 식별자 (예: 'double_top')
    indicators: string[];
    confidenceWeight: number;   // 표시 가중치 (0.0–1.0); 하한 필터 없음, 관련도가 같은 gated 스킬의 순서를 정함
    usageRoles?: SkillUsageRole[]; // type='indicator_guide'일 때 필수 — 역할 컨텍스트 (signal/confirmation/regime/measurement/risk)
    overlayKind?: StrategyOverlayKind; // type='strategy' 전용 — 카드가 그릴 수 있는 오버레이 종류('divergence' | 'fibonacci' | 'elliott'). 없으면 그리지 않음. 다른 종류 id는 그 종류의 카드(없으면 `STRATEGY_KIND_SOURCE_REF[kind]`) 밑으로 옮겨 그린다(근거: resolveChartOverlays `homeStrategyRefs` JSDoc)
    content: string;            // frontmatter 제거 후 순수 Markdown 본문
    display?: SkillDisplay;     // 차트 표시 설정 (선택)
}

// PatternResult: AI 분석 응답에서 패턴 감지 결과와 렌더링 설정을 함께 담는 타입
// skill의 display 설정이 renderConfig에 반영된다
// PatternSummary를 extends하여 중복 필드 선언 방지
interface PatternResult extends PatternSummary {
    renderConfig?: SkillChartDisplay;  // skill의 display.chart 설정이 그대로 복사됨
}
```

### Skills 적용 흐름

```
infrastructure/skills/loader.ts (FileSkillsLoader)
  → skills/ 디렉토리를 재귀적으로 탐색하여 모든 .md 파일 수집
  → 각 파일 파싱: YAML frontmatter → Skill 객체
  → Skill[] 반환

consumer (web app / worker / CLI)
  → FileSkillsLoader.loadSkills() 호출
  → Skill[]를 buildAnalysisPrompt()에 전달

domain/analysis/prompt.ts
  → buildAnalysisPrompt({ symbol, companyName, bars, indicators, skills })
  → 모든 스킬 포함 (confidenceWeight 하한 필터 없음)
  → 선택은 selectSkills: always_on 스킬은 항상 포함, gated 스킬은 게이트가 발화한 것만 관련도 순(같으면 confidenceWeight 높은 순, 그다음 이름순)으로 포함
  → free 티어는 발화한 gated 스킬을 주입 그룹(type ?? category)마다 `FREE_TIER_GATED_SKILLS_PER_GROUP`개까지만
    관련도 순서의 앞에서 남긴다 (domain/analysis/skillTierCap.ts의 gatedSkillCapForTier). always_on은 상한이 없고,
    member·pro는 상한이 없다. 차트 없는 프롬프트(펀더멘털·재무·뉴스·뉴스 다이제스트)와 의회 거래 프롬프트도 같은 선택(`selectSkills`, 게이트 포함)과 상한을
    gated 스킬에 적용한다. 이들의 현재 카탈로그는 전부 always_on이고 그룹당 3개 이하이며 차트 없는
    컨텍스트에서는 gated 스킬이 발화하지 않으므로 지금은 프롬프트 바이트가 그대로다. 해시 샘플링은 하지 않는다 — 캐시 키는 `${티어 키 부분}:${카탈로그 전체 지문}`이고, free의 티어 키 부분은 상한을 넣은 `free-c<상한>`이다
  → type='indicator_guide' skills → "Indicator Signal Guides" 섹션
  → type='pattern' skills → "Pattern Analysis" 섹션
  → type='candlestick' skills → "Candlestick Pattern Guides" 섹션
  → type='support_resistance' skills → "Support/Resistance Tool Guides" 섹션
  → type='strategy' skills → "Strategy Analysis" 섹션
  → 나머지 skills (type 없음) → "Active Skills" 섹션
  → confidenceWeight에 따라 "[Low Confidence]" / "[Medium Confidence]" / "[High Confidence]" 라벨 추가 (type='pattern'·'candlestick'은 예외: 문헌 가중치 대신 측정 라벨 "[Measured: no edge over placebo, n=612]", 일봉이 아니면 "[Not measured on intraday bars]", `measuredBaseRates.ts`의 같은 행)
  → 순수 함수 — 파일 접근 없음

infrastructure/ai/claude.ts
  → 완성된 프롬프트로 Claude API 호출
  → AnalysisResponse 파싱 후 반환
```

### indicators 필드와 계산 흐름의 관계

skill의 `indicators` 필드는 **해당 skill이 분석에 필요로 하는 인디케이터 목록**이다.
현재 이 필드는 파싱 후 `Skill.indicators: string[]`에 저장되지만,
프롬프트 빌드 로직(`buildAnalysisPrompt`)에서 직접 소비되지는 않는다.
인디케이터 값은 `IndicatorResult` 전체가 프롬프트에 포함되어 AI가 참조한다.

```typescript
// 예시 (향후 최적화 용도)
// confidenceWeight에는 하한 필터가 없다 (표시 라벨, 관련도가 같은 gated 스킬의 순서)
const requiredIndicators = new Set(allSkills.flatMap(s => s.indicators));

// requiredIndicators에 없는 인디케이터는 계산 생략 가능
// (현재는 전체 계산 후 전달하는 단순 구현)
```

### 패턴 skill 예시

```markdown
---
name: 이중고점
description: 비슷한 가격대에서 두 번의 고점이 형성되는 하락 반전 패턴
type: pattern
pattern: double_top
indicators: []
confidence_weight: 0.75
display:
  chart:
    show: false
    type: marker
    color: '#ef4444'
    label: 이중고점
---

## 분석 기준

- 비슷한 가격대에서 두 번의 고점이 형성된다 (3% 이내)
- 두 고점 사이에 뚜렷한 저점(넥라인)이 있어야 한다
- 두 번째 고점에서 거래량 감소 여부 (신뢰도 보강 요소)

## AI 분석 지시

패턴 감지 시 다음을 포함해 분석한다:
- 두 고점 가격 수준과 차이 비율
- 넥라인 위치와 현재 가격 대비 이탈 여부
- 목표 하락폭
```

### 신뢰도 개선 계획

```
1단계: 분석 결과 수집
   → 분석 시점의 bars, indicators, 분석 결과를 저장

2단계: 정확도 측정
   → 분석 이후 실제 가격 움직임과 예측 방향 비교
   → skill별 적중률 산출

3단계: 피드백 반영
   → 적중률 낮은 skill의 confidence_weight 조정 제안
   → 커뮤니티 리뷰를 통한 skill 업데이트
```

---

## AI Prompt Design Principles

`domain/analysis/prompt.ts`와 `infrastructure/ai/*`를 수정할 때는 다음 원칙을 준수한다.

### 1. Determinism (결정성)

- sampling 파라미터는 그것을 받는 provider에만 보낸다. 값은 `MODEL_SPECS`의 `temperature`
  (`0`)가 유일한 출처이고 환경변수 override는 없다.
  - Claude: 보내지 않는다. API 버전 2026-10-21(`@anthropic-ai/sdk` 1.x)은 `temperature`·`top_p`·`top_k`를
    기본값이라도 400으로 거부한다. budget 스펙의 `temperature`는 타입 호환용으로만 남아 있다(`@deprecated`).
  - Gemini: 보내지 않는다. 3.6 Flash부터 Google 기본값으로 고정됐다.
  - ChatGPT: 보내지 않는다(reasoning 모델). system 프롬프트는 `instructions`로 보내고, `systemPlacement: 'developer_message'`인 행(GPT-6.2)은 `input` 맨 앞의 `developer` 메시지로 보낸다. 어느 쪽이든 system 텍스트의 바이트는 같다. `gpt-6.2-sol`·`gpt-6.2-astra`의 `low`/`high` effort와 `developer` 메시지 경로, `gpt-6.2-sol`의 같은 접두사 반복 호출 캐시 적중(입력 3,672토큰 중 3,669 읽음)은 `/v1/responses`에서 2026-11-21 02:57 KST에 실측했다. `effort: 'none'` 거부는 벤더 문서 기준이며 보내 보지 않았다.
  - DeepSeek: 추론 OFF일 때만 `temperature`를 보낸다(추론 ON이면 API가 무시한다). `/chat/completions`와
    스키마 호출의 `/responses` 두 경로 모두 해당한다(`/responses`는 이전에 보내지 않아 제공자 기본값 1로
    샘플링했다). 제공자 문서상 `/responses`는 `temperature`(0~2)를 지원하고 지원하지 않는 파라미터는 조용히
    무시한다. `seed`는 문서에 없고 SDK의 Responses 파라미터에도 없어 보내지 않는다.
  - DeepSeek 재시도: 클라이언트는 `maxRetries: 0`이라 재시도 층은 `withRetry` 하나다. 요청 수는 attempt당
    1회이고, `withRetry`의 `maxAttempts`와 누적 delay 상한이 정한다(분석 30초 상한이면 5xx·연결 오류는 3회,
    429는 최대 5회). `withRetry`는 429/5xx와 SDK가 재시도하던 408/409·연결 오류·타임아웃을 받는다.
    동작 변화: 연결 오류·타임아웃은 SDK 재시도(약 1.5초) 뒤 원 오류 그대로 폴백(당시 Gemini)으로 갔지만, 이제
    5초/10초 backoff로 재시도하고 소진되면 `AI_SERVER_UNSTABLE`로 올라와 폴백 대상이 된다(408/409도 새로
    폴백 대상). 폴백 시작 전 최악 지연은 약 31초에서 약 45초(연결 타임아웃 10초 기준)로 늘고, 429의
    `retry-after` 헤더는 더 이상 따르지 않으며(SDK가 따랐다), 5xx는 요청 9회에서 3회로 줄어든다.
    ChatGPT·Claude 클라이언트는 아직 SDK 재시도를 유지한다(기본 분류기가 연결 오류를 받지 못해서이며,
    맞추는 것은 별도 변경이다).
- 동일 입력 → 동일 프롬프트 문자열을 보장한다.
  `buildAnalysisPrompt`는 입력 `skills` 배열의 순서와 무관하게 byte-identical 결과를 반환해야 한다.
  → active skills를 `skill.name` 기준 `localeCompare` 정렬한 뒤 type별 그룹화.
- `Object.entries`, `Set`, `Map`을 사용할 때 삽입 순서가 안정적인지 확인한다.

### 2. Grounding & Anti-fabrication (근거 기반)

- 프롬프트에 raw 수치(지표값, 패턴 검출 결과, 최근 봉)를 사전 계산하여 주입한다. AI에게 계산을 맡기지 않는다.
- 스키마 예시 값(150.00 등)은 "예시일 뿐 복사 금지"임을 프롬프트 내 `SCHEMA_PREFACE`로 명시한다.
- "데이터 부족 시 추측 금지" 규칙은 system prompt와 `## Analysis Intent` 블록 양쪽에 둔다.

### 3. Structured Output (구조화 출력)

- **Gemini**: 반드시 `generationConfig.responseMimeType: "application/json"`을 전달한다.
  향후 `responseSchema`를 추가할 수 있도록 `AnalysisResponse` 타입 변경 시 호환성을 고려한다.
- **Claude**: 향후 `tools` + `tool_choice` 기반 structured output으로 확장 가능.
- `stripMarkdownCodeBlock` 후처리는 방어 차원으로 유지하되, 1차가 아닌 2차 방어선이다.

### 4. System Prompt vs User Prompt 분리

| 위치 | 역할 |
|---|---|
| `AI_SYSTEM_PROMPT` (`infrastructure/ai/utils.ts`) | 페르소나, 결정성, anti-fabrication, 출력 형식, 한국어 문체(해요체, `KOREAN_PROSE_STYLE`) 규칙 — 모든 호출에 공통인 행동 규약 |
| `## Analysis Intent` 블록 (user prompt 상단) | 현재 호출의 데이터 grounding 규칙과 출력 의도 재확인 |
| `RESPONSE_LANGUAGE_INSTRUCTION` (user prompt 하단) | 한국어 출력 규칙 상세 지시 |

한국어 출력처럼 강하게 강제해야 하는 항목은 **system prompt + 상단 intent + 하단 instruction** 세 곳에 모두 명시한다.
긴 프롬프트에서 attention decay를 방어하는 다중 레이어 reinforcement다.

### 5. 결정적 Skills 정렬

- `infrastructure/skills/loader.ts`의 `readdir`는 OS·inode 순서를 보장하지 않는다.
- `buildAnalysisPrompt`가 active skills를 `skill.name` 기준으로 정렬하여 호출자 의존성을 제거한다.
- 새 skill 타입 그룹이 추가될 때 그룹 내 정렬이 유지되는지 확인한다.

### 6. 한국어 출력 규칙

응답 JSON의 모든 자유 텍스트 필드(`summary`, `description`, `reason`, `basis`, `condition`,
`positionAnalysis`, `entry`, `exit`, `riskReward`)는 한국어 해요체이고, 문장에 가운데 점(·)과
em dash(—)를 쓰지 않는다(`outputLocale.ts`의 `KOREAN_PROSE_STYLE`, 모든 한국어 출력 프롬프트가 공유).
예외는 `buildChatPrompt`(`requestChatCompletion`)다. siglens가 쓰지 않는 레거시 분석 챗 경로라
블록을 싣지 않았고, 실LLM 검증 없이 산출물을 바꾸지 않으려고 그대로 둔다.

이 규칙은 다음 세 곳에 명시한다. 하나라도 누락하지 않는다:

1. `AI_SYSTEM_PROMPT` — "All text content … MUST be written in Korean (한국어)"
2. `ANALYSIS_INTENT_BLOCK` — "All text fields MUST be Korean (한국어)"
3. `RESPONSE_LANGUAGE_INSTRUCTION` — 필드별 상세 지시

### 7. 회귀 방지

- `prompt.ts`의 섹션 순서를 변경할 때는 `src/__tests__/domain/analysis/prompt.test.ts`의
  position assertion(예: Analysis Guidelines → Analysis Request 순서) 이 깨지지 않는지 확인한다.
- AI provider 호출 옵션을 변경할 때는 `src/__tests__/infrastructure/ai/{gemini,claude,utils}.test.ts`의
  spy 검증을 함께 갱신한다.

## Signal Detection

`domain/signals/` contains pure-function signal detectors used by the `/market` page's Panel C.

### Types (`domain/signals/types.ts`)

- `Signal` — `{ type, direction: 'bullish'|'bearish', phase: 'confirmed'|'expected', detectedAt }`
- `TrendState` — `'uptrend' | 'downtrend' | 'sideways'`
- `StockSignalResult` — per-stock result including price, changePercent, trend, and raw signals
- `SectorSignalsResult` — aggregate payload (computedAt + stocks[])

### Modules

- `trend.ts` — `classifyTrend(bars, indicators): TrendState` using EMA20 slope over 20 bars (±3% threshold)
- `confirmed.ts` — 34 detectors: bullish/bearish pairs over RSI, golden/death cross (SMA50 vs SMA200, needs 201 bars), short-term MA cross `short_ma_bullish_cross`/`short_ma_bearish_cross` (SMA20 vs SMA50, the pre-C11e `golden_cross` rule, needs 51 bars; family `ma` in the confluence tally), MACD, Bollinger (band touch, %B; `bollinger_upper_breakout` is a state that fires on every bar the close stays above the upper band, unlike the Keltner and Ichimoku breakouts, which fire only on the crossing bar), Supertrend, Parabolic SAR, Ichimoku, CCI, DMI, CMF, MFI, Keltner, squeeze momentum, plus the price-structure pairs `new_52w_high`/`new_52w_low` (close past every high/low in `[last − 365d, last)`, only when the window's first bar is ≥ 358 days old) and `gap_up`/`gap_down` (last bar's range clears the previous bar's by ≥ 0.25 × ATR(14), or by any amount when ATR is unavailable). The four price-structure types and the 50/200 `golden_cross`/`death_cross` are excluded from the `evaluateConfluence` tally (not measured as votes; the 20/50 rule the tally was measured on is `short_ma_*`, so the tally is unchanged).
- `anticipation.ts` — 8 detectors: RSI regular divergence (bullish/bearish), MACD histogram convergence (bullish/bearish), Bollinger squeeze (bullish/bearish), Support/Resistance proximity (bullish/bearish). `findRsiDivergences(bars, rsi)` (public) returns the two swings behind the RSI divergence signals; `overlays/divergenceCandidates.ts` draws from the same result
- `index.ts` — `detectSignals(bars, indicators, { timeframe }?)` aggregator. `timeframe` only selects the support / resistance proximity distance rule; the prompt and `evaluateConfluence` pass theirs
- `newSignals.ts` — `detectNewConfirmedSignals(bars)`: confirmed signals that begin on the last bar (confirmed in `detectSignals` on `bars` and of a `type` not confirmed on `bars.slice(0, -1)`). The episode-start rule a once-per-session recorder applies, from the bars alone. A cross still inside `CROSS_LOOKBACK_BARS` since an earlier bar, a state signal that keeps holding and any `expected`-phase signal are not returned; one that ended and restarted on the last bar is. Fewer than 2 bars → `[]`.
- `timeline.ts` — `confirmedSignalTimeline(bars, { days, lookbackDays? })`: for each of the last `days` bars, the `phase === 'confirmed'` signals of `detectSignals(window, calculateIndicators(window))`, where `window` is the bars within `lookbackDays` (default `SIGNAL_SCAN_DAILY_LOOKBACK_DAYS` = the `'1Day'` dashboard lookback, 400) up to that bar. Each day equals the dashboard scanner run on that prefix (no look-ahead) and inherits every detector in `detectSignals`. Returns `ConfirmedSignalDay { time, close, changePercent, signals: Signal[] | null }[]`; `signals` is `[]` when the window was evaluated and nothing was confirmed, and `null` when it could not be evaluated (fewer than 2 bars, a non-finite close in the window, or `bars` not strictly increasing in time, which nulls every day). A `lookbackDays` that is not finite and above 0 falls back to the default. One indicator suite per day, so callers chunk long ranges.

### Key Constants (`domain/signals/constants.ts`)

- `CROSS_LOOKBACK_BARS = 3` — max bar distance to accept golden/death/short-MA/MACD cross as recent (public)
- `GOLDEN_CROSS_FAST_PERIOD = 50`, `GOLDEN_CROSS_SLOW_PERIOD = 200` — golden/death cross SMA periods; `SHORT_MA_CROSS_FAST_PERIOD = 20`, `SHORT_MA_CROSS_SLOW_PERIOD = 50` — short-term MA cross (all public, both entrypoints)
- `DIVERGENCE_LOOKBACK_BARS = 20` — newest bars searched for the two divergence swings (public, server entrypoint only); `DIVERGENCE_FRESHNESS_BARS = 5`, `PIVOT_WINDOW = 2`
- `HISTOGRAM_CONVERGENCE_BARS = 5`
- `SQUEEZE_LOOKBACK_BARS = 120`, `SQUEEZE_PERCENTILE = 0.1`, `SQUEEZE_PCT_B_THRESHOLD = 0.5`
- `TREND_SLOPE_LOOKBACK = 20`, `TREND_SLOPE_THRESHOLD = 0.03`; `TREND_EMA_PERIOD = 20` — the EMA period shared by `computeAnalysisTrend`, `classifyTrend` and the other EMA20 readers (anticipation, confluence/higher-timeframe sections); bars of the analyzed timeframe (public, server entrypoint only)
- `SR_PROXIMITY_PCT = 0.02` (`1Day`·`1Week` and when no timeframe is given: distance as a share of the MA), `SR_PROXIMITY_INTRADAY_ATR = 0.5` (intraday: distance in ATR(14); no ATR, no signal), `SR_APPROACH_LOOKBACK = 5`
- `FIFTY_TWO_WEEK_LOOKBACK_DAYS = 365`, `FIFTY_TWO_WEEK_MIN_COVERAGE_DAYS = 358`, `GAP_MIN_ATR_MULT = 0.25`

### Trend Gate (Strict Mode)

Anticipation signals are NOT gated at the domain level. The UI applies a strict-mode filter:
- Strict ON + `expected` bullish → only visible when `trend !== 'uptrend'`
- Strict ON + `expected` bearish → only visible when `trend !== 'downtrend'`
- Strict OFF → all signals visible
- Confirmed signals → always visible

---

## LLM API Key Domain (`src/domain/llm/`)

사용자별 LLM provider API key 저장 흐름에서 사용되는 순수 도메인 유틸.
실제 저장/암호화/DB 접근은 `infrastructure/db/userApiKeyRepository.ts`가
담당하며, 이 레이어는 단순 정규화와 enum 검증만 제공한다.

### Types (`domain/llm/types.ts`)

- `LlmProvider` — `'anthropic' | 'google' | 'openai'`
- `LLM_PROVIDER_VALUES` — 위 union의 single source. `infrastructure/db/constants.ts`에서 그대로 re-export하여 Drizzle enum과 동기화한다.

### Functions (`domain/llm/apiKey.ts`)

- `normalizeLlmApiKey(apiKey: string): string | null` — 양 끝 공백 trim 후 빈 문자열이면 `null` 반환. 호출자가 "missing"과 "blank"를 동일 처리할 수 있도록 한다.
- `isLlmProvider(value: string): value is LlmProvider` — `LLM_PROVIDER_VALUES` 멤버십 검증을 type guard로 노출.

도메인 레이어는 provider별 prefix·길이 검증을 수행하지 않는다. 형식이
시간이 지나며 변할 수 있고, 잘못된 키는 LLM provider 호출 시점에서 자연
스럽게 실패하므로 라이브러리 레벨에서 미리 거부하지 않는다. 호출자(UI)
가 필요하면 입력 폼에서 별도 검증한다.
