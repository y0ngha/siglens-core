import type {
    IntradaySessionReading,
    TimedPrice,
} from '@/domain/analysis/intradaySession';
import {
    differenceDecimalPlaces,
    formatNullableNumber,
    formatQuotedPrice,
    formatSignedNumber,
    formatSignedPercent,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';
import { MINUTES_PER_HOUR, MS_PER_SECOND } from '@/domain/constants/time';
import { ATR_DEFAULT_PERIOD } from '@/domain/indicators/constants';
import { localSessionParts } from '@/domain/session';

/** @internal The session block's heading. */
export const SESSION_BLOCK_HEADER = '### Session (computed)';

const PERCENT = 100;
const UTC_TIME_START = 11;
const UTC_TIME_END = 16;

/** @internal The ATR the opening gap is measured in: the daily one when the run has daily bars, else the chart's own. */
export interface SessionGapAtr {
    readonly value: number | null;
    readonly basis: 'daily' | 'chart';
}

const twoDigits = (n: number): string => String(n).padStart(2, '0');

/** `10:05 exchange time, 15:05 UTC`: the bar rows are in UTC, the session reads in local time, and the model never converts. */
function barClock(barTime: number, timeZone: string): string {
    const at = new Date(barTime * MS_PER_SECOND);
    const { minutesOfDay } = localSessionParts(at, timeZone);
    const local = `${twoDigits(Math.floor(minutesOfDay / MINUTES_PER_HOUR))}:${twoDigits(minutesOfDay % MINUTES_PER_HOUR)}`;
    return `${local} exchange time, ${at.toISOString().slice(UTC_TIME_START, UTC_TIME_END)} UTC`;
}

/**
 * The opening gap, computed from the printed prices so a recomputation from the text matches
 * (DOM-8). `null` when the opening bar is not loaded (there is no open to measure from) or when a
 * scheduled session between the two has no loaded bar (the prior close is then not the one the
 * session opened against).
 */
function gapLine(
    reading: IntradaySessionReading,
    atr: SessionGapAtr,
    quoting: PriceQuoting,
    printed: (price: number) => number
): string | null {
    if (
        !reading.openingBarLoaded ||
        reading.prior === null ||
        !reading.prior.adjacent
    ) {
        return null;
    }
    const priorClose = printed(reading.prior.close);
    if (!(priorClose > 0)) return null;
    const gap = printed(reading.open.price) - priorClose;
    const base = `Opening gap: ${formatSignedPercent((gap / priorClose) * PERCENT)} against the prior session's last close`;
    if (atr.value === null || !(atr.value > 0)) return `${base}.`;
    const atrText = formatNullableNumber(
        atr.value,
        differenceDecimalPlaces(atr.value, quoting.dp)
    );
    const basis =
        atr.basis === 'daily'
            ? `daily ATR(${ATR_DEFAULT_PERIOD}) ${atrText}`
            : `this chart's own ATR(${ATR_DEFAULT_PERIOD}) ${atrText} (no daily ATR was supplied)`;
    return `${base}, ${formatSignedNumber(gap / Number(atrText))} times ${basis}.`;
}

function openingRangeLine(
    reading: IntradaySessionReading,
    snapshotPrice: number,
    quoting: PriceQuoting,
    printed: (price: number) => number
): string {
    const range = reading.openingRange;
    if (range === null) {
        return 'Opening range: not available (the opening bar is not loaded).';
    }
    const { minutes, high, low, status } = range;
    const text = `Opening range (first ${minutes} minutes): high ${formatQuotedPrice(high, quoting)}, low ${formatQuotedPrice(low, quoting)}`;
    if (status === 'forming') return `${text}, still forming.`;
    if (status === 'gaps') {
        return `${text}, from the loaded bars only: some bars of that window are missing from the data.`;
    }
    const price = printed(snapshotPrice);
    const side =
        price > printed(high)
            ? 'above'
            : price < printed(low)
              ? 'below'
              : 'inside';
    return `${text}; the snapshot price ${formatQuotedPrice(snapshotPrice, quoting)} is ${side} it.`;
}

/**
 * @internal
 *
 * `### Session (computed)`: the newest session, the one before it, the opening gap, the opening
 * range and the cumulative volume against earlier sessions at the same point. Lines that could
 * not be measured are left out or say so (DOM-12). Descriptive only, in the wording of the
 * higher-timeframe block.
 *
 * @param reading - See `computeIntradaySession`.
 * @param snapshotPrice - The chart's last close.
 * @param atr - The ATR the gap is measured in.
 */
export function formatIntradaySessionBlock(
    reading: IntradaySessionReading,
    snapshotPrice: number,
    atr: SessionGapAtr,
    quoting: PriceQuoting
): string[] {
    const { timeZone, prior, volumePace } = reading;
    const printed = (price: number): number =>
        Number(formatQuotedPrice(price, quoting));
    const timed = ({ price, barTime }: TimedPrice): string =>
        `${formatQuotedPrice(price, quoting)} (${barClock(barTime, timeZone)})`;
    const total = reading.barsTotal === null ? '' : ` of ${reading.barsTotal}`;
    const gap = gapLine(reading, atr, quoting, printed);
    return [
        SESSION_BLOCK_HEADER,
        `Session ${reading.date} (${reading.closed ? 'closed' : 'still open'}): ${reading.barsLoaded}${total} bars${
            reading.lastBarInProgress ? ', the last one still forming' : ''
        }. ${
            reading.openingBarLoaded
                ? `Open ${timed(reading.open)}`
                : `First loaded price ${timed(reading.open)}, not the session's open: the opening bar is not loaded`
        }; high ${timed(reading.high)}; low ${timed(reading.low)}.`,
        ...(prior === null
            ? []
            : [
                  `Prior session ${prior.date}${
                      prior.adjacent
                          ? ''
                          : ' (the last one loaded: a scheduled session after it has no bars here, so no opening gap is given)'
                  }: high ${formatQuotedPrice(prior.high, quoting)}, low ${formatQuotedPrice(prior.low, quoting)}, close ${formatQuotedPrice(prior.close, quoting)}.`,
              ]),
        ...(gap === null ? [] : [gap]),
        openingRangeLine(reading, snapshotPrice, quoting, printed),
        ...(volumePace === null
            ? []
            : [
                  `Cumulative volume from the open through the ${barClock(volumePace.throughBarTime, timeZone)} bar: ${formatNullableNumber(volumePace.ratio)}× the average of ${volumePace.sessions} earlier loaded sessions through the same point of their session.`,
              ]),
        'Descriptive only: every line in this block states what the loaded regular-session bars show; none was measured as a signal. It does not change the top-level trend, the plan, the entry zone or the stop.',
    ];
}
