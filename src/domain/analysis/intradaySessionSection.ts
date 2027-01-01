import { hasUsablePrices } from '@/domain/analysis/analysisUtils';
import {
    formatMinuteOfDay,
    type IntradaySessionReading,
    type TimedPrice,
} from '@/domain/analysis/intradaySession';
import {
    differenceDecimalPlaces,
    formatNullableNumber,
    formatQuotedPrice,
    formatSignedNumber,
    formatSignedPercent,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';
import { MS_PER_SECOND } from '@/domain/constants/time';
import { ATR_DEFAULT_PERIOD } from '@/domain/indicators/constants';
import { localSessionParts } from '@/domain/session';
import type { Bar, EarlySessionEnd } from '@/domain/types';

/** @internal The session block's heading. */
export const SESSION_BLOCK_HEADER = '### Session (computed)';

const PERCENT = 100;
const UTC_DATE_END = 10;
const UTC_TIME_START = 11;
const UTC_TIME_END = 16;

/** @internal The ATR the opening gap is measured in: the daily one when the run has daily bars, else the chart's own. */
export interface SessionGapAtr {
    readonly value: number | null;
    readonly basis: 'daily' | 'chart';
}

/** `10:05 exchange time, 15:05 UTC`: the bar rows are in UTC, the session reads in local time, and the model never converts. */
function barClock(barTime: number, timeZone: string): string {
    const at = new Date(barTime * MS_PER_SECOND);
    const { minutesOfDay } = localSessionParts(at, timeZone);
    return `${formatMinuteOfDay(minutesOfDay)} exchange time, ${at.toISOString().slice(UTC_TIME_START, UTC_TIME_END)} UTC`;
}

type PriorSession = NonNullable<IntradaySessionReading['prior']>;

/**
 * The end of the prior session's bars when its printed close is that early price instead of the
 * close: the chart stops early as a rule, and so does this very session, without a point at the close.
 */
const earlyPriorEndOf = (
    earlyEnd: EarlySessionEnd | null,
    prior: PriorSession
): string | null =>
    earlyEnd === null || prior.closingBarLoaded ? null : prior.earlyEndTime;

/**
 * Where the bars of an early-ending chart stop and what follows for the answer. It says what the
 * bars do not show, never why: a thin symbol may not have traded there, and a closing price may
 * have been merged into the newest session's last bar. When a few sessions end elsewhere, the
 * line speaks of the others only and says on which side a finished newest session is. The rule
 * about quoting a volume is part of the line because it holds only when the line prints (DOM-15).
 */
function earlyEndLine(
    early: EarlySessionEnd,
    reading: IntradaySessionReading
): string {
    const { prior, closed, earlyEndTime } = reading;
    const end = `${early.lastBarEndTime} exchange time`;
    const close = `${early.closeTime} exchange time${early.closesDiffer ? ' or later' : ''}`;
    const all = early.sessions === early.finishedSessions;
    const newest =
        all || !closed
            ? ''
            : earlyEndTime === early.lastBarEndTime
              ? ', the newest session among them,'
              : ', the newest session not among them,';
    const sessions = all
        ? `all ${early.sessions} finished sessions loaded here`
        : `${early.sessions} of the ${early.finishedSessions} finished sessions loaded here${newest}`;
    const except = early.closingPointLoaded
        ? ', apart from a price-only point at the close where one is loaded,'
        : '';
    return `In ${sessions} the bars end at ${end}${except} while the regular session closes at ${close}. ${all ? 'The' : 'Their'} bars do not show what traded between the two times: its volume is missing, and a high or low set there may be missing too. When you quote the volume of ${all ? 'a finished session' : 'one of those sessions'}, say once that it runs to ${end}; beyond that do not describe the stretch at all, neither as no trading nor as volume drying up into the close.${
        prior !== null && earlyPriorEndOf(early, prior) !== null
            ? " The prior session's close in this block is the price of its last loaded bar, not the official close."
            : ''
    }`;
}

/** What the opening gap is measured against. */
interface GapBase {
    readonly close: number;
    readonly label: string;
}

/** A daily bar's exchange date: daily bars are stamped at UTC midnight of it. */
const dailyBarDate = (bar: Bar): string =>
    new Date(bar.time * MS_PER_SECOND).toISOString().slice(0, UTC_DATE_END);

/**
 * The prior session's last close, except when its bars stop early (`earlyPriorEndOf`): then the
 * close of that date's daily bar, or the last loaded price named as what it is (DOM-13).
 *
 * The daily bar counts as the official close only when the daily series also has a bar dated on
 * or after the current session; a series that ends at the prior date may be an older read whose
 * last bar is still partial. This rests on an assumption about the input: a daily series that
 * reaches the current session's date was read after the prior session closed. A caller that
 * appends a live bar for today to an older cached history breaks it, and the partial close of the
 * prior date is then printed as the official one.
 */
function gapBaseOf(
    reading: IntradaySessionReading,
    prior: PriorSession,
    dailyBars: readonly Bar[],
    quoting: PriceQuoting
): GapBase {
    const earlyPriorEnd = earlyPriorEndOf(reading.earlyEnd, prior);
    if (earlyPriorEnd === null) {
        return { close: prior.close, label: "the prior session's last close" };
    }
    const official = dailyBars.some(bar => dailyBarDate(bar) >= reading.date)
        ? dailyBars.find(
              bar => hasUsablePrices(bar) && dailyBarDate(bar) === prior.date
          )
        : undefined;
    return official === undefined
        ? {
              close: prior.close,
              label: `the prior session's last loaded bar, which ends at ${earlyPriorEnd} exchange time, not its official close`,
          }
        : {
              close: official.close,
              label: `the prior session's official close ${formatQuotedPrice(official.close, quoting)} (from the daily bars)`,
          };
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
    dailyBars: readonly Bar[],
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
    const gapBase = gapBaseOf(reading, reading.prior, dailyBars, quoting);
    const priorClose = printed(gapBase.close);
    if (!(priorClose > 0)) return null;
    const gap = printed(reading.open.price) - priorClose;
    const base = `Opening gap: ${formatSignedPercent((gap / priorClose) * PERCENT)} against ${gapBase.label}`;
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
 * range and the cumulative volume against earlier sessions at the same point. When the bars of
 * nearly every finished session stop before the close, one more line says so. Lines that could not be
 * measured are left out or say so (DOM-12). Descriptive only, in the wording of the
 * higher-timeframe block.
 *
 * @param reading - See `computeIntradaySession`.
 * @param snapshotPrice - The chart's last close.
 * @param atr - The ATR the gap is measured in.
 * @param quoting - The chart's price precision.
 * @param dailyBars - The run's daily bars, read only for the prior session's official close when
 *   the intraday bars stop before it; `[]` when the run has none.
 */
export function formatIntradaySessionBlock(
    reading: IntradaySessionReading,
    snapshotPrice: number,
    atr: SessionGapAtr,
    quoting: PriceQuoting,
    dailyBars: readonly Bar[]
): string[] {
    const { timeZone, prior, volumePace, earlyEnd } = reading;
    const printed = (price: number): number =>
        Number(formatQuotedPrice(price, quoting));
    const timed = ({ price, barTime }: TimedPrice): string =>
        `${formatQuotedPrice(price, quoting)} (${barClock(barTime, timeZone)})`;
    const total = reading.barsTotal === null ? '' : ` of ${reading.barsTotal}`;
    const gap = gapLine(reading, atr, dailyBars, quoting, printed);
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
        ...(earlyEnd === null ? [] : [earlyEndLine(earlyEnd, reading)]),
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
