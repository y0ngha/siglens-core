/**
 * Output language for AI-generated analysis text.
 *
 * Takes the same values as the consumer's UI locale but means something
 * different: the UI is translated from a message catalog, whereas this makes
 * the model write in that language directly. It therefore rides on the
 * prompt's output contract, not on a translation pipeline.
 *
 * Defaults to {@link DEFAULT_ANALYSIS_LOCALE} (`ko`) everywhere it is
 * optional, so existing callers that omit it keep getting byte-identical
 * Korean output and keep hitting the same cache keys.
 */
export type AnalysisLocale = 'ko' | 'en' | 'ja' | 'zh';

/** Output language used when a caller omits {@link AnalysisLocale}. */
export const DEFAULT_ANALYSIS_LOCALE: AnalysisLocale = 'ko';

/** Every supported output language, in catalog order. */
export const ANALYSIS_LOCALES: readonly AnalysisLocale[] = [
    'ko',
    'en',
    'ja',
    'zh',
];

/**
 * Narrow an untrusted string to {@link AnalysisLocale}.
 *
 * The locale reaches core from a URL segment on the consumer side, so a value
 * outside this union is reachable — a new UI locale shipped before core knows
 * it, or a hand-edited URL. Without this guard the first
 * `OUTPUT_LANGUAGE[locale]` destructure throws a `TypeError` and takes the
 * whole analysis request down; mirrors `isValidTimeframe` for the same reason.
 *
 * @param value - The untrusted locale value.
 * @returns `true` when `value` is an {@link AnalysisLocale}.
 */
export function isValidAnalysisLocale(
    value: string | null | undefined
): value is AnalysisLocale {
    return (
        value !== null &&
        value !== undefined &&
        (ANALYSIS_LOCALES as readonly string[]).includes(value)
    );
}

/**
 * @internal 알 수 없는 값이 오면 기본 로케일로 떨어뜨린다.
 *
 * 로케일을 받는 헬퍼는 모두 이 함수를 거쳐 좁힌다. 로케일별 표를 그대로 읽으면
 * 알 수 없는 값에서 죽고, 검증을 각자 하면 하나만 빠뜨려도 그 경로만 죽는다.
 */
export function resolveAnalysisLocale(locale: AnalysisLocale): AnalysisLocale {
    return isValidAnalysisLocale(locale) ? locale : DEFAULT_ANALYSIS_LOCALE;
}

/**
 * 로케일별 출력 언어 지시문.
 *
 * **영어로 쓴다.** 프롬프트 문자열은 전부 영어라는 이 레포의 규칙(`prompt.ts`
 * 머리말)을 따른다 — 지시문 자체를 대상 언어로 쓰면 모델이 그 언어를 "예시"로
 * 읽고 지시를 흉내 내는 일이 생긴다.
 *
 * `register`는 각 언어의 **공손 층위**다. 한국어의 해요체처럼 언어마다 기본
 * 문체가 다르고, 지정하지 않으면 같은 분석이 호출마다 해요체/합니다체를 오간다.
 * ko도 이 값으로 출력 계약과 필드 지시를 만든다.
 */
const OUTPUT_LANGUAGE: Record<
    AnalysisLocale,
    { readonly name: string; readonly register: string }
> = {
    ko: {
        // 인라인 표기는 `Korean` 한 단어다 — 이 값이 들어가는
        // `Respond in ${name}.` 문장이 이 기능 이전과 **바이트가 같아야**
        // 이미 쌓인 한국어 캐시가 그대로 살아 있다.
        name: 'Korean',
        register: '해요체',
    },
    en: {
        name: 'English',
        register: 'plain, professional prose (no honorifics, no slang)',
    },
    ja: {
        name: 'Japanese (日本語)',
        register: 'polite form (です・ます調)',
    },
    zh: {
        name: 'Simplified Chinese (简体中文)',
        register: 'plain written form (书面语), simplified characters only',
    },
};

/** @internal 프롬프트에 박을 언어 이름 — `"Korean markdown"` 같은 필드 설명에 쓴다. */
export function outputLanguageName(locale: AnalysisLocale): string {
    return OUTPUT_LANGUAGE[resolveAnalysisLocale(locale)].name;
}

/** @internal Output languages that write large amounts in units of their own. */
export type LocalAmountLocale = Exclude<AnalysisLocale, 'en'>;

/** One unit of a language's large numbers. */
interface LocalAmountUnit {
    readonly size: number;
    readonly name: string;
}

/** @internal Each language's large units, largest first. */
export const LOCAL_AMOUNT_UNITS: Readonly<
    Record<LocalAmountLocale, readonly LocalAmountUnit[]>
> = {
    ko: [
        { size: 1e12, name: '조' },
        { size: 1e8, name: '억' },
        { size: 1e4, name: '만' },
    ],
    ja: [
        { size: 1e12, name: '兆' },
        { size: 1e8, name: '億' },
        { size: 1e4, name: '万' },
    ],
    zh: [
        { size: 1e12, name: '万亿' },
        { size: 1e8, name: '亿' },
        { size: 1e4, name: '万' },
    ],
};

/** @internal `조, 억, 만`: the unit names as a rule lists them. */
export function localAmountUnitNames(locale: LocalAmountLocale): string {
    return LOCAL_AMOUNT_UNITS[locale].map(unit => unit.name).join(', ');
}

/**
 * @internal Each language's currency names by ISO code. A code that is not here is printed as
 * the code.
 */
export const LOCAL_CURRENCY_NAMES: Readonly<
    Record<LocalAmountLocale, ReadonlyMap<string, string>>
> = {
    ko: new Map([
        ['USD', '달러'],
        ['KRW', '원'],
        ['JPY', '엔'],
        ['CNY', '위안'],
        ['EUR', '유로'],
        ['TWD', '대만달러'],
        ['HKD', '홍콩달러'],
        ['GBP', '파운드'],
    ]),
    ja: new Map([
        ['USD', 'ドル'],
        ['KRW', 'ウォン'],
        ['JPY', '円'],
        ['CNY', '人民元'],
        ['EUR', 'ユーロ'],
        ['TWD', '台湾ドル'],
        ['HKD', '香港ドル'],
        ['GBP', 'ポンド'],
    ]),
    zh: new Map([
        ['USD', '美元'],
        ['KRW', '韩元'],
        ['JPY', '日元'],
        ['CNY', '元人民币'],
        ['EUR', '欧元'],
        ['TWD', '新台币'],
        ['HKD', '港元'],
        ['GBP', '英镑'],
    ]),
};

/**
 * @internal How the prompt an instruction goes with prints large amounts.
 *
 * - `compact`: as the source has them (`145.1B USD`, `$1.2B`), or not at all.
 * - `localized`: in the output language's units (`formatLocalizedAmount`), or quoting text that
 *   has them so. The `$1.2B` rule then must not reach those amounts.
 */
export type PromptAmountForm = 'compact' | 'localized';

/**
 * How the amounts a `$1.2B` rule has to exempt look, or `null` when it holds for every amount: a
 * compact prompt, or English, which keeps the compact form everywhere.
 *
 * The currency names cover an amount too small for a unit (`12,345ドル`). One printed with a bare
 * ISO code or with no currency needs no exemption there: the rule is about USD and KRW, and both
 * have a name in every language.
 */
function exemptAmounts(
    locale: AnalysisLocale,
    amountForm: PromptAmountForm
): string | null {
    return amountForm === 'compact' || locale === 'en'
        ? null
        : `printed with one of the units ${localAmountUnitNames(locale)}, or with a currency name (${[...LOCAL_CURRENCY_NAMES[locale].values()].join(', ')}),`;
}

/**
 * @internal 비-ko 출력에서 통화를 쓰는 규칙.
 *
 * 프롬프트의 가격은 단위 없는 숫자이고 유일한 가격 서술 예시가 한국어 원화
 * (`122,000원`)라, 영어 분석이 "214.13 dollars"를 쓰는 일이 있었다. 기본
 * 로케일은 자연스러운 한국어(달러/원)를 그대로 두므로 이 문장은 비-ko에만 붙는다 —
 * ko 프롬프트 바이트는 바뀌지 않는다.
 *
 * 금액을 출력 언어의 단위로 찍는 프롬프트(`localized`)에서는 그 금액을 `$1.2B` 규칙에서
 * 뺀다. 안 빼면 이 규칙이 모델에게 億을 B로 되돌리라고 시킨다.
 */
function currencyWritingRule(
    locale: AnalysisLocale,
    amountForm: PromptAmountForm
): string {
    const exempt = exemptAmounts(locale, amountForm);
    const largeAmounts =
        exempt === null
            ? 'write large amounts as $1.2B'
            : `copy an amount that is ${exempt} exactly as printed, and write any other large amount as $1.2B`;
    return `- Write USD prices with a leading $ and cents ($214.13), never "214.13 dollars" or "USD 214.13"; ${largeAmounts}. Write KRW prices as ₩122,000 (or "122,000 won"). The Korean-language examples elsewhere in this prompt (e.g. "122,000원") show structure only — do not copy their wording or their currency; use the listing currency in the format above. This applies to EVERY string field in the JSON, not only the prose — key-level and target reasons, rationale, signal descriptions and scenario triggers: write "pivot S1 at $213.90", never "pivot S1 at 213.90". Price ranges carry the symbol on both ends: "the $208.93 to $243.37 leg", never "the 208.93 to 243.37 leg".`;
}

/**
 * @internal 사용자가 읽는 한국어 산문의 문체 규칙 — 모든 한국어 출력 프롬프트가
 * 이 블록 하나를 공유한다.
 *
 * 운영자의 UX 라이팅 규칙(해요체, 가운데 점·em dash 금지, 짧고 평이한 문장,
 * 도메인 용어 유지)을 프롬프트에서 지킨다. 모델 문장을 코드가 고쳐 쓰지 않으므로
 * (고쳐 쓰기는 새 모순을 만든다) 규칙은 여기서만 건다. 지시문은 영어로 쓰고
 * 예시만 한국어로 둔다. 정적 문자열이라 시스템 프롬프트의 캐시 가능한 접두부를
 * 흔들지 않는다.
 */
export const KOREAN_PROSE_STYLE = [
    '- Korean style: write every sentence in 해요체, never 합니다체. A "~습니다" or noun + "입니다" ending is 합니다체 ("유지됩니다" → "유지돼요", "저항입니다" → "저항이에요", "남아 있습니다" → "남아 있어요").',
    '- Never write a middle dot (·) or an em dash (—) in a sentence you write, even where an example or an output template in this prompt has one ("수익성·성장·재무" → "수익성, 성장, 재무"; "주봉 상승 — EMA20이 …" → "주봉 상승. EMA20이 …"). Join items with a comma or 와/과, and put an aside in its own sentence.',
    '- Exception: a value this prompt tells you to copy exactly keeps its characters (a sector or theme name copied into a name list, an enum value, a sentence this prompt says to write word for word, an official report name such as 임원·주요주주 소유상황보고).',
    '- Keep sentences plain and short. Keep standard terms as they are (RSI, MACD, 지지, 저항).',
].join('\n');

/**
 * @internal 비-ko 출력의 문장 부호 규칙. 가운데 점은 일본어(・)·중국어 표기에서
 * 자연스러운 부호라 em dash만 막는다.
 */
const NON_KOREAN_PUNCTUATION_RULE =
    '- Never write an em dash (—) in any text value; use a comma, a period or parentheses.';

/**
 * @internal
 *
 * 시스템 프롬프트의 출력 언어 계약 한 줄.
 *
 * **이 문장이 언어의 단일 소스다.** 필드 설명에도 언어 이름이 들어가지만
 * 그건 보조이고, 둘이 어긋나면 이쪽이 이긴다고 명시한다 — 스키마 설명은
 * 필드가 40개 넘어 하나만 놓쳐도 그 필드만 다른 언어로 나오기 때문이다.
 *
 * @param amountForm - 함께 나가는 프롬프트가 큰 금액을 찍는 형식({@link PromptAmountForm}).
 */
export function outputLanguageContract(
    locale: AnalysisLocale,
    amountForm: PromptAmountForm = 'compact'
): string {
    /*
     * 기본 로케일은 언어 한 줄 + {@link KOREAN_PROSE_STYLE}이다. 이 문장을
     * 바꾸면 모든 한국어 프롬프트 바이트가 바뀌므로 각 축의 프롬프트 버전을
     * 함께 올린다. 덧붙인 오버라이드 문구는 비-ko에서만 필요하다 — 유저
     * 프롬프트가 "Korean"이라고 못 박아 둔 필드 설명을 뒤집어야 하는 쪽이
     * 그쪽뿐이다.
     */
    const safe = resolveAnalysisLocale(locale);
    if (safe === DEFAULT_ANALYSIS_LOCALE) {
        return `- All text content inside the JSON MUST be written in Korean (한국어) in ${OUTPUT_LANGUAGE.ko.register}.\n${KOREAN_PROSE_STYLE}`;
    }
    const { name, register } = OUTPUT_LANGUAGE[safe];
    return [
        `- All text content inside the JSON MUST be written in ${name} in ${register}.`,
        `- This language rule overrides every other language hint in the user prompt. If a field description names a different language, ignore that name and still write ${name}.`,
        '- Ticker symbols, company names as officially registered, and standard finance abbreviations (RSI, MACD, EPS, P/E) stay in their original form.',
        NON_KOREAN_PUNCTUATION_RULE,
        currencyWritingRule(safe, amountForm),
    ].join('\n');
}

/**
 * @internal
 *
 * 유저 프롬프트 **끝**에 붙이는 출력 언어 리마인더.
 *
 * 시스템 프롬프트가 이미 같은 계약을 담고 있는데 한 번 더 붙이는 이유:
 * 유저 프롬프트에는 `"Korean markdown summary"`처럼 언어를 못 박은 필드 설명이
 * 40개 넘게 들어 있다. 그걸 전부 고치는 대신(하나만 놓쳐도 그 필드만 다른
 * 언어로 나온다) **마지막 지시**로 덮는다 — 어느 필드 설명이 무슨 언어를
 * 말하든 최종 출력 언어는 여기서 정해진다.
 *
 * 기본 로케일(ko)에서는 빈 문자열이다. 지금까지 나가던 프롬프트와 바이트가
 * 같아야 기존 캐시 엔트리와 프리픽스 캐시가 그대로 살아 있다.
 *
 * @param amountForm - 시스템 프롬프트의 {@link outputLanguageContract}에 넘긴 값과 같아야 한다.
 */
export function outputLanguageReminder(
    locale: AnalysisLocale,
    amountForm: PromptAmountForm = 'compact'
): string {
    const safe = resolveAnalysisLocale(locale);
    if (safe === DEFAULT_ANALYSIS_LOCALE) return '';
    const { name, register } = OUTPUT_LANGUAGE[safe];
    const exempt = exemptAmounts(safe, amountForm);
    const largeAmounts =
        exempt === null
            ? 'large amounts as $1.2B'
            : `an amount ${exempt} exactly as printed, any other large amount as $1.2B`;
    return [
        '',
        'OUTPUT LANGUAGE (FINAL, OVERRIDES EVERYTHING ABOVE)',
        `- Write every human-readable text value in ${name}, in ${register}.`,
        `- Field descriptions above may say "Korean" or use field names ending in "Ko". Those name the field, not the language. Write ${name} regardless.`,
        '- Keep JSON keys, ticker symbols, and standard finance abbreviations exactly as specified.',
        `- Currency: USD prices as $214.13 (leading $, cents), never "214.13 dollars" or "USD 214.13"; ${largeAmounts}; KRW as ₩122,000 or "122,000 won". Applies to every string field (reasons, rationale, signals, scenarios), never a bare number: "pivot S1 at $213.90", not "pivot S1 at 213.90"; ranges as "$208.93 to $243.37".`,
    ].join('\n');
}

/**
 * @internal 유저 프롬프트 본문의 **필드 언어 지시** 한 줄.
 *
 * 여섯 축(financials·fundamental·congress·marketNewsDigest·news·overall)이
 * 글자 그대로 같은 문장을 각자 하드코딩하고 있었다. 한 곳으로 모으면
 * 다음에 축이 늘어도 이 줄을 빠뜨릴 자리가 없다 — 축마다 따로 고치면
 * 일부 축을 놓치기 쉽다.
 *
 * `Ko`/`KO` 접미는 **스키마 필드명**이지 언어 주장이 아니다. 그래서 문장은
 * 필드명을 그대로 두고 내용 언어만 말한다.
 */
export function localizedFieldDirective(locale: AnalysisLocale): string {
    const safe = resolveAnalysisLocale(locale);
    if (safe === DEFAULT_ANALYSIS_LOCALE) {
        return `- All KO fields must be written in Korean (${OUTPUT_LANGUAGE.ko.register}).`;
    }
    const { name, register } = OUTPUT_LANGUAGE[safe];
    return `- The KO-suffixed fields are schema names, not a language claim — write their content in ${name} in ${register}.`;
}

/**
 * @internal `## Output Schema` 예시 안의 **언어 표기**.
 *
 * 스키마 예시는 모델이 그대로 흉내 내는 자리라, 지시문보다 힘이 셀 수 있다.
 * 예시가 `(한국어)`라고 적혀 있으면 말미 리마인더가 영어를 말해도 모델은
 * 예시를 따라간다 — 축마다 따로 두면 일부 축에 `(한국어)`가 남기 쉽다.
 *
 * **기본 로케일은 `한국어` 문자열 그대로다.** 예시가 한 글자라도 바뀌면
 * 기본 로케일 프롬프트의 바이트가 달라져 기존 캐시가 통째로 낡는다.
 */
export function schemaLanguageLabel(locale: AnalysisLocale): string {
    const safe = resolveAnalysisLocale(locale);
    return safe === DEFAULT_ANALYSIS_LOCALE
        ? '한국어'
        : OUTPUT_LANGUAGE[safe].name;
}

/**
 * @internal 로케일별 캐시/in-flight 키 접미.
 *
 * 캐시 키(`infrastructure/cache/config.ts`)와 news-card in-flight 키가 각자
 * 같은 규칙을 구현하고 있었다 — 규약이 바뀌면 한쪽만 고쳐질 자리다.
 * **기본 로케일은 빈 문자열**이라 이 기능 이전 키와 바이트가 같다.
 */
export function localeKeySuffixFor(locale: AnalysisLocale | undefined): string {
    if (locale === undefined) return '';
    /*
     * **이 파일의 다른 함수들과 같이 `resolveAnalysisLocale`를 거친다.** 안 거치면 유니언
     * 밖의 값(`'kr'` 같은 오타, core가 아직 모르는 새 UI 로케일)이 왔을 때
     * 산출물은 `resolveAnalysisLocale` 덕에 한국어로 나오는데 키만 `:lang=kr`로 갈린다 —
     * 크래시는 아니지만 그 요청이 기존 한국어 캐시를 영영 못 맞힌다.
     */
    const safe = resolveAnalysisLocale(locale);
    return safe === DEFAULT_ANALYSIS_LOCALE ? '' : `:lang=${safe}`;
}
