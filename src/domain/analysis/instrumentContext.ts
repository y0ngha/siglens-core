import { toInlineText } from '@/domain/analysis/inlineText';
import type {
    AnalysisInstrument,
    InstrumentKind,
    InstrumentNotice,
} from '@/domain/types';

/** Most code points of `tracks` printed. */
const TRACKS_MAX_CODE_POINTS = 80;

const FUND_SENTENCE =
    'This is an exchange-traded fund: its price follows the assets it holds. Earnings, insider and company-news reads do not apply to the fund itself, and its volume shows trading in the fund, not demand for the holdings.';

const NOTE_SENTENCE =
    'This is an exchange-traded note: it is debt of its issuer that tracks an index and holds no assets, so it also carries the credit risk of the issuer. Earnings, insider and company-news reads do not apply to the note itself, and its volume shows trading in the note, not demand for what it tracks.';

const SHORT_HORIZON_SENTENCE =
    'Multi-month highs and lows, the 200-bar average and long patterns do not carry the meaning they have on a stock: weight the short horizon, and do not set targets beyond it.';

/** What each kind is, before any daily reset; a stock and a crypto asset need no sentence. */
const KIND_SENTENCE: Readonly<Record<InstrumentKind, string>> = {
    stock: '',
    crypto: '',
    etf: FUND_SENTENCE,
    leveraged_etf: FUND_SENTENCE,
    inverse_etf: FUND_SENTENCE,
    etn: NOTE_SENTENCE,
};

/** A product that resets daily to a multiple of what it tracks. */
interface DailyReset {
    readonly notice: 'leveraged_etf' | 'inverse_etf';
    /** Signed multiple, `null` when the caller did not supply a usable one. */
    readonly multiple: number | null;
}

/**
 * The daily reset of an instrument, `null` when it has none. A leveraged or inverse kind always
 * has one. Any other kind has one when it carries a multiple other than 1, and the sign of the
 * multiple says which. An inverse kind reads its multiple as negative whichever sign the caller
 * used: the kind already says it moves the other way.
 */
function dailyResetOf({
    kind,
    leverage,
}: AnalysisInstrument): DailyReset | null {
    const given =
        leverage !== undefined && Number.isFinite(leverage) && leverage !== 0
            ? leverage
            : null;
    if (kind === 'inverse_etf') {
        return {
            notice: kind,
            multiple: given === null ? null : -Math.abs(given),
        };
    }
    // 1× is no reset multiple, so on a leveraged kind it counts as not supplied.
    const multiple = given === 1 ? null : given;
    if (kind === 'leveraged_etf') return { notice: kind, multiple };
    if (multiple === null) return null;
    return {
        notice: multiple < 0 ? 'inverse_etf' : 'leveraged_etf',
        multiple,
    };
}

/**
 * The notice a screen shows for the instrument, decided from the caller's input and never by the
 * model:
 *
 * - `leveraged_etf` and `inverse_etf`: the kind itself.
 * - any other kind with a `leverage` other than 1: `'inverse_etf'` for a negative multiple,
 *   `'leveraged_etf'` for a positive one.
 * - `etf` and `etn` without one: `'etf'`.
 * - `stock` and `crypto` without one, and no instrument: `null`.
 *
 * A `leverage` of 0 or a non-finite one counts as not supplied.
 *
 * `runAnalysis` stores the same value on a fresh result as `instrumentNotice`. A cached analysis
 * keeps the notice it was written with, so prefer that field when it is present.
 *
 * @param instrument - The analysed product, or `undefined` when it is not known.
 * @returns The notice to show, or `null` when the product needs none.
 *
 * @example
 * ```ts
 * instrumentNoticeOf({ kind: 'etn', leverage: 3 }); // 'leveraged_etf'
 * instrumentNoticeOf({ kind: 'stock' }); // null
 * ```
 */
export function instrumentNoticeOf(
    instrument: AnalysisInstrument | undefined
): InstrumentNotice | null {
    if (instrument === undefined) return null;
    const reset = dailyResetOf(instrument);
    if (reset !== null) return reset.notice;
    return KIND_SENTENCE[instrument.kind] === '' ? null : 'etf';
}

/**
 * @internal
 *
 * The notice of a cached analysis: the one its writer stored, which read the whole instrument.
 * The cache key holds the kind alone, so a reader's `leverage` never overrides it. An entry
 * stored before the field existed takes the notice of the reader's instrument.
 */
export function cachedInstrumentNotice(
    stored: InstrumentNotice | null | undefined,
    instrument: AnalysisInstrument | undefined
): InstrumentNotice | null {
    return stored === undefined ? instrumentNoticeOf(instrument) : stored;
}

/** The daily-reset sentence. A missing multiple or underlying is left unnamed, never guessed. */
function dailyResetSentence(
    { notice, multiple }: DailyReset,
    tracks: string
): string {
    const fixed =
        notice === 'inverse_etf'
            ? 'a fixed inverse multiple of'
            : 'a fixed multiple of';
    const printed = multiple === null ? null : `${multiple}×`;
    return `It resets daily to ${printed ?? fixed} the daily move of ${tracks === '' ? 'its underlying' : tracks}, so over many sessions its return drifts from ${printed ?? 'that multiple of'} the underlying.`;
}

/**
 * @internal
 *
 * The line under `Company:` that says what the chart of a fund, a note or a daily-reset product
 * can and cannot show, or `''` for an instrument that needs none.
 */
export function formatInstrumentLine(
    instrument: AnalysisInstrument | undefined
): string {
    if (instrument === undefined) return '';
    const reset = dailyResetOf(instrument);
    const tracks = toInlineText(
        instrument.tracks ?? '',
        TRACKS_MAX_CODE_POINTS
    );
    return [
        KIND_SENTENCE[instrument.kind],
        ...(reset === null
            ? []
            : [dailyResetSentence(reset, tracks), SHORT_HORIZON_SENTENCE]),
    ]
        .filter(sentence => sentence !== '')
        .join(' ');
}
