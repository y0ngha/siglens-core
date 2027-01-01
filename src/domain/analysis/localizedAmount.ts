import {
    compactAmountValue,
    formatLargeAmount,
} from '@/domain/analysis/promptFormat';
import {
    LOCAL_AMOUNT_UNITS,
    LOCAL_CURRENCY_NAMES,
    localAmountUnitNames,
    outputLanguageName,
    resolveAnalysisLocale,
    type AnalysisLocale,
    type LocalAmountLocale,
} from './outputLocale';

/** How one language writes an amount: digit grouping and the gap before the currency name. */
interface LocalAmountStyle {
    /** Thousands separators inside a unit. Chinese prose leaves them out (`1451亿美元`). */
    readonly grouping: boolean;
    /** Text between the unit and a currency name of the language. */
    readonly currencyGap: string;
}

const LOCAL_AMOUNT_STYLE: Readonly<
    Record<LocalAmountLocale, LocalAmountStyle>
> = {
    ko: {
        grouping: true,
        currencyGap: ' ',
    },
    ja: {
        grouping: true,
        currencyGap: '',
    },
    zh: {
        grouping: false,
        currencyGap: '',
    },
};

/** `999.9M` is `9.999억`: the most decimals a compact figure needs in a local unit. */
const LOCAL_AMOUNT_MAX_DECIMALS = 3;

/** From here the compact form scales (`1.0M`); a smaller amount is printed in whole digits. */
const SCALED_AMOUNT_MIN = 1e6;

function currencySuffix(
    currency: string | undefined,
    locale: LocalAmountLocale
): string {
    if (!currency) return '';
    const name = LOCAL_CURRENCY_NAMES[locale].get(currency);
    return name === undefined
        ? ` ${currency}`
        : `${LOCAL_AMOUNT_STYLE[locale].currencyGap}${name}`;
}

/**
 * @internal
 * A large money amount in the output language's own units (`1,451억 달러`, `1,451億ドル`,
 * `1451亿美元`), or `'N/A'`. English returns {@link formatLargeAmount} unchanged.
 *
 * The model copies an amount in the shape the prompt prints, and converting `145.1B` to 억
 * itself invites a factor-of-ten error. The line therefore carries **only** the localized form:
 * printed beside the compact one, it would leave the model a suffix to copy and two figures to
 * reconcile.
 *
 * The value is the one the compact form prints ({@link compactAmountValue}), so every language
 * shows the same figure at the same precision (one decimal of M, B or T), and an amount whose
 * rounding reaches the next unit moves up to it (`999_950_000_000` reads `1조`, not `10,000억`).
 * One unit is used, never `1조 2,000억`. Below one million the whole digits are kept
 * (`12,345 달러`), as in the compact form.
 *
 * @param currency - Free ISO code, as in {@link formatLargeAmount}: an unknown code stays a
 *   code, and a missing one leaves the amount unlabelled.
 */
export function formatLocalizedAmount(
    n: number | null | undefined,
    currency: string | undefined,
    locale: AnalysisLocale
): string {
    const safe = resolveAnalysisLocale(locale);
    if (safe === 'en') return formatLargeAmount(n, currency);
    const value = compactAmountValue(n);
    if (value === null) return 'N/A';
    const size = Math.abs(value);
    const unit =
        size >= SCALED_AMOUNT_MIN
            ? LOCAL_AMOUNT_UNITS[safe].find(u => size >= u.size)
            : undefined;
    const digits = (value / (unit?.size ?? 1)).toLocaleString('en-US', {
        useGrouping: LOCAL_AMOUNT_STYLE[safe].grouping,
        maximumFractionDigits: LOCAL_AMOUNT_MAX_DECIMALS,
    });
    return `${digits}${unit?.name ?? ''}${currencySuffix(currency, safe)}`;
}

/**
 * @internal
 * The output rule that goes with {@link formatLocalizedAmount}, led by a line break so it follows
 * another rule line. `''` for English, whose prompts keep the compact form and their bytes.
 *
 * @param amounts - What the prompt prints in that form, as a singular noun phrase. It scopes the
 *   rule: an amount quoted inside an article is not one of them.
 */
export function localizedAmountRule(
    locale: AnalysisLocale,
    amounts: string
): string {
    const safe = resolveAnalysisLocale(locale);
    if (safe === 'en') return '';
    return `\n- ${amounts} is already printed the way ${outputLanguageName(safe)} writes it (large units ${localAmountUnitNames(safe)}). Copy it exactly as printed, currency included. Never convert it, and never write it with a K, M, B or T suffix. When it is printed without a currency, do not add one.`;
}
