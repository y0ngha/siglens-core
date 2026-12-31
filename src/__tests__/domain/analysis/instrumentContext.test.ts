import { describe, expect, it } from 'vitest';
import {
    formatInstrumentLine,
    instrumentNoticeOf,
} from '@/domain/analysis/instrumentContext';
import type { AnalysisInstrument } from '@/domain/types';

const FUND =
    'This is an exchange-traded fund: its price follows the assets it holds. Earnings, insider and company-news reads do not apply to the fund itself, and its volume shows trading in the fund, not demand for the holdings.';
const NOTE =
    'This is an exchange-traded note: it is debt of its issuer that tracks an index and holds no assets, so it also carries the credit risk of the issuer. Earnings, insider and company-news reads do not apply to the note itself, and its volume shows trading in the note, not demand for what it tracks.';
const SHORT_HORIZON =
    'Multi-month highs and lows, the 200-bar average and long patterns do not carry the meaning they have on a stock: weight the short horizon, and do not set targets beyond it.';

describe('instrumentNoticeOf', () => {
    it.each([
        ['etf', undefined, 'etf'],
        ['etn', undefined, 'etf'],
        ['etn', 1, 'etf'],
        ['etn', 3, 'leveraged_etf'],
        ['etn', 0.5, 'leveraged_etf'],
        ['etn', -1, 'inverse_etf'],
        ['etn', -2, 'inverse_etf'],
        ['etf', 2, 'leveraged_etf'],
        ['leveraged_etf', undefined, 'leveraged_etf'],
        ['inverse_etf', undefined, 'inverse_etf'],
        ['inverse_etf', 1, 'inverse_etf'],
        ['stock', undefined, null],
        ['stock', 1, null],
        ['crypto', undefined, null],
    ] as const)('%s at %s → %s', (kind, leverage, notice) => {
        expect(instrumentNoticeOf({ kind, leverage })).toBe(notice);
    });

    it('has none without an instrument', () => {
        expect(instrumentNoticeOf(undefined)).toBeNull();
    });
});

describe('formatInstrumentLine', () => {
    it.each([undefined, { kind: 'stock' }, { kind: 'crypto' }] as const)(
        'prints nothing for an instrument with no limit to state',
        instrument => {
            expect(formatInstrumentLine(instrument)).toBe('');
        }
    );

    it('says what a fund and a note are, alone without a multiple', () => {
        const tracks = 'the S&P 500';
        expect(formatInstrumentLine({ kind: 'etf', tracks })).toBe(FUND);
        expect(formatInstrumentLine({ kind: 'etn', tracks })).toBe(NOTE);
        expect(formatInstrumentLine({ kind: 'etn', leverage: 1 })).toBe(NOTE);
    });

    it.each([
        ['etn', `${NOTE} `],
        ['etf', `${FUND} `],
        ['stock', ''],
        ['crypto', ''],
    ] as const)(
        '%s with a multiple gets the daily-reset sentence',
        (kind, own) => {
            expect(
                formatInstrumentLine({ kind, leverage: -2, tracks: 'gold' })
            ).toBe(
                `${own}It resets daily to -2× the daily move of gold, so over many sessions its return drifts from -2× the underlying. ${SHORT_HORIZON}`
            );
        }
    );

    it('reads 1× on a leveraged kind as not supplied', () => {
        expect(
            formatInstrumentLine({ kind: 'leveraged_etf', leverage: 1 })
        ).toBe(formatInstrumentLine({ kind: 'leveraged_etf' }));
    });

    it.each([
        [
            'multiple and underlying',
            { kind: 'leveraged_etf', leverage: 3, tracks: 'the Nasdaq-100' },
            'It resets daily to 3× the daily move of the Nasdaq-100, so over many sessions its return drifts from 3× the underlying.',
        ],
        [
            'a fractional multiple, no underlying',
            { kind: 'leveraged_etf', leverage: 1.5 },
            'It resets daily to 1.5× the daily move of its underlying, so over many sessions its return drifts from 1.5× the underlying.',
        ],
        [
            'no multiple',
            { kind: 'leveraged_etf', tracks: 'the Nasdaq-100' },
            'It resets daily to a fixed multiple of the daily move of the Nasdaq-100, so over many sessions its return drifts from that multiple of the underlying.',
        ],
        [
            'an inverse fund given a positive multiple',
            {
                kind: 'inverse_etf',
                leverage: 2,
                tracks: 'KOSPI\u202E 200\nfutures',
            },
            'It resets daily to -2× the daily move of KOSPI 200 futures, so over many sessions its return drifts from -2× the underlying.',
        ],
        [
            'an inverse fund given a negative multiple',
            { kind: 'inverse_etf', leverage: -1 },
            'It resets daily to -1× the daily move of its underlying, so over many sessions its return drifts from -1× the underlying.',
        ],
        [
            'an inverse fund with neither',
            { kind: 'inverse_etf', tracks: ' \u200B' },
            'It resets daily to a fixed inverse multiple of the daily move of its underlying, so over many sessions its return drifts from that multiple of the underlying.',
        ],
    ] as [string, AnalysisInstrument, string][])(
        '%s',
        (_, instrument, sentence) => {
            expect(formatInstrumentLine(instrument)).toBe(
                `${FUND} ${sentence} ${SHORT_HORIZON}`
            );
        }
    );

    it.each([0, Number.NaN, Number.POSITIVE_INFINITY])(
        'a multiple of %s counts as missing',
        leverage => {
            expect(
                formatInstrumentLine({ kind: 'leveraged_etf', leverage })
            ).toBe(formatInstrumentLine({ kind: 'leveraged_etf' }));
        }
    );
});
