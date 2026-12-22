import { matchAllFrom } from '@/domain/regexCompat';

/**
 * @internal
 * What a locked price reads as in prose. Symbols only, so it fits every output locale, and
 * the unit word around it stays (`252.13달러` → `•••달러`).
 */
export const LOCKED_PRICE_TEXT = '•••';

/** Digits with or without thousands commas, and an optional decimal part. */
const DIGITS = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;

/** Myriad unit characters of the four output locales and `K`, with their values. */
const UNIT_VALUES: Readonly<Record<string, number>> = {
    억: 1e8,
    億: 1e8,
    亿: 1e8,
    만: 1e4,
    万: 1e4,
    萬: 1e4,
    천: 1e3,
    千: 1e3,
    K: 1e3,
    k: 1e3,
    백: 1e2,
    百: 1e2,
};
const UNIT_CHARS = String.raw`(?:[억億亿만万萬천千백百]{1,2}|[Kk](?![A-Za-z]))`;
const WON_WORD = String.raw`(?:원|ウォン|韩元|韓元|元|円|won)`;

/** `28만5천`, `25万2,300`, `1억2,500만`, `5천3백`, `1.2K`: digit groups with a unit each. */
const UNIT_AMOUNT = String.raw`${DIGITS}\s?${UNIT_CHARS}(?:\s?${DIGITS}\s?${UNIT_CHARS})*(?:${DIGITS}|\s${DIGITS}(?=\s?${WON_WORD}))?`;

/** One written amount. What may stand before it is {@link startsAmount}. */
const AMOUNT = new RegExp(
    String.raw`(?:${UNIT_AMOUNT}|${DIGITS})(?!\d|[.,]\d)`,
    'uy'
);

/**
 * Whether an amount may start here: a digit, separator or Latin letter in front makes it part of
 * something else (`MA200`, `S3`), except a currency code (`USD252`).
 */
const startsAmount = (text: string, at: number): boolean =>
    !/[\d.,A-Za-z]/.test(text.charAt(at - 1)) ||
    /(?:USD|KRW|JPY|CNY)$/.test(text.slice(Math.max(0, at - 3), at));

/** Each digit group of an amount with the unit characters after it, when it has any. */
const AMOUNT_PART = new RegExp(`(${DIGITS})\\s?(${UNIT_CHARS})?`, 'gu');

/** The far end of a range, whose unit the near end shares (`25~26만원`). */
const RANGE_UNIT = new RegExp(
    String.raw`^\s?(?:[~\-–〜]|에서|부터|から|至|到)\s?${DIGITS}\s?(${UNIT_CHARS})`,
    'u'
);

/** An ATR or risk multiple, a ratio or a percent. */
const RATIO_AFTER = /^\s?(?:ATR|R(?![A-Za-z])|[x×](?![A-Za-z])|배|%)/u;

/**
 * A count: days, weeks, bars, periods, shares, points, years. A closed list of whole forms,
 * because the bare characters also start words that follow a price (`252 일대`, `252 주변`,
 * `252 次のサポート`). A form that is not listed counts as a price, so it is hidden.
 */
const COUNT_AFTER = new RegExp(
    String.raw`^(?:\s?(?:${[
        '거래일',
        String.raw`일(?:선|봉|간|째|\s?(?:이동|이평|평균|신고가|신저가|고점|저점|연속))`,
        String.raw`주(?:선|봉|\s?(?:이동|이평|평균|신고가|신저가|최고|최저|고점|저점|연속))`,
        '개월',
        '[개회](?![가-힣])',
        '번째',
        '점(?![검차진])',
        '[봉년명]',
        '日(?:線|线|移動|移动|均|間|间|高|安|新)',
        '[週周](?:線|线|移動|移动|均|間|间|高|安|新)',
        '[ヶ个個]月',
        '年(?![内來来])',
        '本(?:足|の)',
        '根',
    ].join('|')})|[- ]?(?:${[
        '(?:day|week|month|year|bar|period|session|share|point)s?',
        '(?:S|E|W|D)?MA',
    ].join('|')})(?![A-Za-z]))`,
    'u'
);

/** A share count: `100만 주예요`, `3,000주를`. */
const SHARES_AFTER = /^\s?주(?=$|[.,)]|예요|이에요|를|가\s|는\s|로\s)/u;

/** The year of a date: `2025-03`, `2025-03-05`, `2025/3/5`. */
const YEAR = /^(?:19|20)\d{2}$/u;
const DATE_AFTER = /^[-/](?:0?[1-9]|1[0-2])(?:[-/]\d{1,2})?(?!\d|[,.]\d)/u;

/**
 * An oscillator named right before the figure: `RSI 70`, `RSI(14)는 70`, `ADX at 25`. Only its
 * parameters, a particle or a linking word may stand between, so `RSI와 지지선 252` stays a price.
 */
const READING_BEFORE =
    /(?:^|[^A-Za-z])(?:RSI|MFI|ADX|CCI|CMF|DMI|[+-]?DI|%[KD]|ROC|스토캐스틱|Stochastics?|ストキャスティクス|随机指标)(?:\([\d,\s]*\)?)?(?:[\s:=~]|은|는|이|가|도|값|현재|지금|약|at|is|of|near|around|は|が|为|约|約)*$/iu;

/** An index name that ends in a number: `S&P 500`, `Nasdaq 100`, `코스피 200`. */
const INDEX_BEFORE =
    /(?:S&P|Nasdaq|Russell|KOSPI|KOSDAQ|나스닥|러셀|코스피|코스닥|日経|ナスダック|标普|纳斯达克|沪深)\s?$/iu;

const CURRENCY_BEFORE = /(?:[$₩¥€£]|USD|KRW|JPY|CNY)\s?$/u;
const PRICE_UNIT_AFTER =
    /^\s?(?:원|ウォン|달러|ドル|円|美元|韩元|韓元|元|dollars?|won|KRW|USD)/iu;

/**
 * `，` is also the Chinese and Japanese comma, so it is a separator only inside a number: it is
 * read together with the digit before it.
 */
const FULL_WIDTH = /[０-９]，(?=[０-９]{3}(?![０-９]))|[０-９．％～]/gu;
const FULL_WIDTH_OFFSET = 0xfee0;

/** Full-width digits and marks as ASCII. One character for one, so offsets stay valid. */
function toHalfWidth(text: string): string {
    return text.replace(FULL_WIDTH, chars =>
        Array.from(chars, char =>
            String.fromCharCode(char.charCodeAt(0) - FULL_WIDTH_OFFSET)
        ).join('')
    );
}

/** A written amount: its value, and the value of one step of its last written digit. */
interface WrittenAmount {
    readonly value: number;
    readonly step: number;
}

const unitValueOf = (units: string | undefined): number =>
    [...(units ?? '')].reduce(
        (product, char) => product * UNIT_VALUES[char],
        1
    );

/** Reads an amount matched by {@link AMOUNT}; `sharedUnit` is the unit of the range it opens. */
function readAmount(
    written: string,
    sharedUnit: string | undefined
): WrittenAmount {
    return [...written.matchAll(AMOUNT_PART)].reduce<WrittenAmount>(
        ({ value }, [, digits, units]) => {
            const unit = unitValueOf(units ?? sharedUnit);
            const decimals = digits.split('.')[1]?.length ?? 0;
            return {
                value: value + Number(digits.replace(/,/g, '')) * unit,
                step: unit * 10 ** -decimals,
            };
        },
        { value: 0, step: 1 }
    );
}

/** The step a whole number ending in zeros was rounded to at most: `285,000` → 1,000. */
function coarsestStep({ value, step }: WrittenAmount): number {
    const zeros = /0*$/.exec(String(Math.round(value / step)))?.[0].length ?? 0;
    return value > 0 ? step * 10 ** zeros : step;
}

/**
 * Whether an amount states `price`: it is the price rounded to a step that keeps at least two
 * of its significant digits. `250` and `252` state 252.13, `300` does not; `0.083` states
 * 0.0825, `0.1` does not.
 */
function statesPrice(amount: WrittenAmount, price: number): boolean {
    const slack = 1e-9 * Math.max(1, price);
    const largestStep = 10 ** (Math.floor(Math.log10(price)) - 1);
    if (amount.step > largestStep * (1 + 1e-9)) return false;
    const step = Math.min(coarsestStep(amount), largestStep);
    return Math.abs(amount.value - price) <= step / 2 + slack;
}

function nearestStated(
    amount: WrittenAmount,
    prices: readonly number[]
): number {
    return prices
        .filter(price => statesPrice(amount, price))
        .reduce(
            (least, price) => Math.min(least, Math.abs(price - amount.value)),
            Infinity
        );
}

/** Whether the text around a figure says it is not a price. */
function isOtherNumber(
    written: string,
    before: string,
    after: string
): boolean {
    if (RATIO_AFTER.test(after)) return true;
    if (CURRENCY_BEFORE.test(before) || PRICE_UNIT_AFTER.test(after)) {
        return false;
    }
    if (READING_BEFORE.test(before) || INDEX_BEFORE.test(before)) return true;
    if (YEAR.test(written) && DATE_AFTER.test(after)) return true;
    return (
        !written.includes('.') &&
        (COUNT_AFTER.test(after) || SHARES_AFTER.test(after))
    );
}

/** How much text before a figure is read for a currency mark or an indicator name. */
const LOOK_BEHIND = 24;
/** How much text after a figure is read for a count word or the far end of a range. */
const LOOK_AHEAD = 24;

const isPrice = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * @internal
 * Prose with every figure that states a locked price replaced by {@link LOCKED_PRICE_TEXT}.
 *
 * The tier gate nulls the structured prices, but the free `summary` is model prose that quotes
 * the same support, resistance and plan prices, so the paywall leaked through the sentence next
 * to it. Only the figure changes; words, units and every other number (percentages, ATR
 * multiples, day and bar counts, dates, oscillator readings, the last close) stay.
 *
 * An amount states a price when it is that price rounded ({@link statesPrice}), so an
 * approximate quote (`250달러 부근`) is hidden too. Myriad amounts (`28만5천원`, `25万ウォン`,
 * `1억2,500만원`), a unit shared by a range (`25~26만원`) and full-width digits are read. When a
 * locked and an open price both fit, the nearer one decides and a tie is open: hiding a price the
 * reader already sees would only garble the sentence.
 *
 * Limits: a price written out in words is not found, and a number that is neither a count nor a
 * named oscillator reading but fits a locked price is hidden with it. When unsure it hides.
 *
 * Running it again changes nothing. With no locked price the text is returned as is.
 *
 * @param text - Model prose shown to the tier.
 * @param locked - Prices the tier may not see. Non-finite and non-positive values are ignored.
 * @param open - Prices the tier does see.
 */
export function maskLockedPrices(
    text: string,
    locked: readonly number[],
    open: readonly number[]
): string {
    const lockedPrices = locked.filter(isPrice);
    if (lockedPrices.length === 0) return text;
    const openPrices = open.filter(isPrice);
    const readable = toHalfWidth(text);

    const parts: string[] = [];
    let cursor = 0;
    for (const match of matchAllFrom(readable, AMOUNT, startsAmount)) {
        const [written] = match;
        const end = match.index + written.length;
        const before = readable.slice(
            Math.max(0, match.index - LOOK_BEHIND),
            match.index
        );
        const after = readable.slice(end, end + LOOK_AHEAD);
        if (isOtherNumber(written, before, after)) continue;
        const amount = readAmount(written, RANGE_UNIT.exec(after)?.[1]);
        const isLocked =
            nearestStated(amount, lockedPrices) <
            nearestStated(amount, openPrices);
        if (!isLocked) continue;
        parts.push(text.slice(cursor, match.index), LOCKED_PRICE_TEXT);
        cursor = end;
    }
    return [...parts, text.slice(cursor)].join('');
}
