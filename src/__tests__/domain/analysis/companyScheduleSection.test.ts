import { describe, expect, it } from 'vitest';
import {
    formatCompanyScheduleSection,
    type CompanyScheduleInput,
} from '@/domain/analysis/companyScheduleSection';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { MarketEvent, Timeframe } from '@/domain/types';
import { KRX_SESSION } from './fixtures/sessionBars';

const NOON = new Date('2027-01-20T17:00:00Z');
const render = (input: Partial<CompanyScheduleInput>): string =>
    formatCompanyScheduleSection({
        earningsDates: undefined,
        timeframe: '1Day',
        now: NOON,
        session: US_EQUITY_SESSION,
        printedEvents: [],
        ...input,
    });

describe('formatCompanyScheduleSection', () => {
    it('prints the date and its weekday, never a count of days', () => {
        expect(render({ earningsDates: ['2027-01-28'] })).toBe(
            [
                '## Company Schedule',
                "- Earnings report: 2027-01-28 (Thursday). It is inside this chart's horizon. Refer to it by this date; the time of day is not known.",
            ].join('\n')
        );
    });

    it('picks the nearest date from today on, whatever the order', () => {
        expect(
            render({
                earningsDates: [
                    '2027-04-28',
                    '2027-01-29',
                    '2027-01-19',
                    '2027-01-22',
                ],
            })
        ).toContain('Earnings report: 2027-01-22 (Friday).');
    });

    it.each([
        ['5Min', '2027-01-21', '2027-01-22'],
        ['15Min', '2027-01-21', '2027-01-22'],
        ['30Min', '2027-01-21', '2027-01-22'],
        ['1Hour', '2027-01-22', '2027-01-23'],
        ['4Hour', '2027-01-25', '2027-01-26'],
        ['1Day', '2027-01-30', '2027-01-31'],
        ['1Week', '2027-02-19', '2027-02-20'],
    ] as [Timeframe, string, string][])(
        '%s: the last calendar day of the horizon prints, the next one does not',
        (timeframe, last, next) => {
            expect(render({ timeframe, earningsDates: [last] })).toContain(
                last
            );
            expect(render({ timeframe, earningsDates: [next] })).toBe('');
        }
    );

    describe('today is the date in the session time zone', () => {
        const earningsDates = ['2027-01-20'];

        it('New York: still the 20th at 02:00 UTC on the 21st', () => {
            const now = new Date('2027-01-21T02:00:00Z');
            expect(render({ now, earningsDates })).toContain('2027-01-20');
        });

        it('Seoul: already the 21st at 16:00 UTC on the 20th', () => {
            const now = new Date('2027-01-20T16:00:00Z');
            expect(render({ now, earningsDates, session: KRX_SESSION })).toBe(
                ''
            );
        });

        it.each([undefined, CRYPTO_SESSION])(
            'UTC without a scheduled session',
            session => {
                expect(
                    render({
                        now: new Date('2027-01-20T23:59:00Z'),
                        earningsDates,
                        session,
                    })
                ).toContain('2027-01-20');
                expect(
                    render({
                        now: new Date('2027-01-21T00:00:00Z'),
                        earningsDates,
                        session,
                    })
                ).toBe('');
            }
        );
    });

    describe('a report dated today', () => {
        const earningsDates = ['2027-01-20'];
        const published = (
            iso: string,
            category: MarketEvent['category'] = 'earnings'
        ): MarketEvent => ({
            publishedAt: new Date(iso),
            category,
            sentiment: 'neutral',
            impact: 'high',
        });
        const MAY_BE_OUT =
            '## Company Schedule\n- Earnings report: 2027-01-20 (today). It may already be out; the time of day is not known.';

        it('may already be out when no printed event says so', () => {
            expect(render({ earningsDates })).toBe(MAY_BE_OUT);
        });

        it('points at earnings news of that day without calling the report out', () => {
            expect(
                render({
                    earningsDates,
                    printedEvents: [
                        {
                            ...published('2027-01-20T12:00:00Z'),
                            headline:
                                'What to expect when Test Co reports tonight',
                        },
                    ],
                })
            ).toBe(
                '## Company Schedule\n- Earnings report: 2027-01-20 (today). ## Market Events prints earnings news dated that day, which may be the report or a preview of it; the time of day is not known.'
            );
        });

        it.each([
            ['another category', published('2027-01-20T13:00:00Z', 'guidance')],
            // 23:00 in New York on the 19th.
            [
                'the day before in the session zone',
                published('2027-01-20T04:00:00Z'),
            ],
        ])('%s is not that news', (_, event) => {
            expect(render({ earningsDates, printedEvents: [event] })).toBe(
                MAY_BE_OUT
            );
        });
    });

    it.each([
        ['no dates', undefined],
        ['an empty list', []],
        ['only past dates', ['2026-10-28']],
        ['strings that are no calendar date', ['2027-02-30', 'soon', '']],
    ])('prints nothing for %s', (_, earningsDates) => {
        expect(render({ earningsDates, timeframe: '1Week' })).toBe('');
    });
});
