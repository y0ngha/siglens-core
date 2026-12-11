import { describe, expect, it } from 'vitest';
import {
    KR_MARKET_TIME_ZONE,
    KR_REGULAR_CLOSE_MINUTE,
    KR_REGULAR_OPEN_MINUTE,
    MARKET_WRAP_TIMING,
} from '@/domain/marketWrap/constants';
import { getMarketWrapSessionGate } from '@/domain/marketWrap/sessionGate';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import type { MarketSessionSpec } from '@/domain/types';

/** A KRX spec as a consumer builds it: core's hours plus its own holiday list. */
const KRX_HOLIDAYS = new Set(['2026-12-25']);
const KRX_LATE_OPEN = new Set(['2026-11-19']);

function localDate(now: Date): string {
    return now.toLocaleDateString('en-CA', { timeZone: KR_MARKET_TIME_ZONE });
}

const KRX_SPEC: MarketSessionSpec = {
    kind: 'scheduled',
    timeZone: KR_MARKET_TIME_ZONE,
    openMinute: KR_REGULAR_OPEN_MINUTE,
    closeMinute: KR_REGULAR_CLOSE_MINUTE,
    weekendDays: [0, 6],
    closeMinuteFor: now =>
        KRX_HOLIDAYS.has(localDate(now)) ? 0 : KR_REGULAR_CLOSE_MINUTE,
    openMinuteFor: now =>
        KRX_LATE_OPEN.has(localDate(now))
            ? KR_REGULAR_OPEN_MINUTE + 60
            : KR_REGULAR_OPEN_MINUTE,
};

/** KST wall clock to a Date (KST is UTC+9, no DST). */
function kst(date: string, time: string): Date {
    return new Date(`${date}T${time}:00+09:00`);
}

describe('Korean regular hours', () => {
    it('are 09:00 to 15:30 KST', () => {
        expect(KR_REGULAR_OPEN_MINUTE).toBe(540);
        expect(KR_REGULAR_CLOSE_MINUTE).toBe(930);
        expect(KR_MARKET_TIME_ZONE).toBe('Asia/Seoul');
    });

    it('time the articles: close 20 minutes after, KR pre-open 60 before, US 90 before', () => {
        expect(MARKET_WRAP_TIMING.kr).toEqual({
            closeDelayMinutes: 20,
            preopenLeadMinutes: 60,
        });
        expect(MARKET_WRAP_TIMING.us).toEqual({
            closeDelayMinutes: 20,
            preopenLeadMinutes: 90,
        });
    });
});

describe('getMarketWrapSessionGate, Korean close', () => {
    it('is not due before 15:50 KST and due from then on the same day', () => {
        // Fri 2026-12-11
        const early = getMarketWrapSessionGate(
            KRX_SPEC,
            'kr',
            'close',
            kst('2026-12-11', '15:49')
        );
        expect(early).toMatchObject({
            due: false,
            reason: 'too_early',
            dueFromMinute: 950,
            sessionDate: '2026-12-11',
        });
        const on = getMarketWrapSessionGate(
            KRX_SPEC,
            'kr',
            'close',
            kst('2026-12-11', '15:50')
        );
        expect(on).toMatchObject({
            due: true,
            reason: 'due',
            earlyClose: false,
        });
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'close',
                kst('2026-12-11', '23:59')
            ).due
        ).toBe(true);
    });

    it('skips weekends and listed holidays', () => {
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'close',
                kst('2026-12-12', '16:00')
            )
        ).toMatchObject({
            due: false,
            reason: 'weekend',
            dueFromMinute: null,
        });
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'close',
                kst('2026-12-25', '16:00')
            )
        ).toMatchObject({
            due: false,
            reason: 'holiday',
        });
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-12-25', '08:00')
            ).reason
        ).toBe('holiday');
    });

    it('flags an early close from the day close and times the article after it', () => {
        const half: MarketSessionSpec = {
            ...KRX_SPEC,
            closeMinuteFor: () => 13 * 60,
        } as MarketSessionSpec;
        const gate = getMarketWrapSessionGate(
            half,
            'kr',
            'close',
            kst('2026-12-11', '13:20')
        );
        expect(gate).toMatchObject({
            due: true,
            earlyClose: true,
            dueFromMinute: 13 * 60 + 20,
        });
    });

    it('does not call a later close (exam day) an early close', () => {
        const late: MarketSessionSpec = {
            ...KRX_SPEC,
            closeMinuteFor: () => 16 * 60 + 30,
        } as MarketSessionSpec;
        const gate = getMarketWrapSessionGate(
            late,
            'kr',
            'close',
            kst('2026-12-11', '16:30')
        );
        expect(gate).toMatchObject({
            due: false,
            earlyClose: false,
            dueFromMinute: 16 * 60 + 50,
        });
    });
});

describe('getMarketWrapSessionGate, Korean pre-open', () => {
    it('is due from 08:00 KST until the 09:00 open', () => {
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-12-11', '07:59')
            )
        ).toMatchObject({
            due: false,
            reason: 'too_early',
            dueFromMinute: 480,
        });
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-12-11', '08:00')
            ).due
        ).toBe(true);
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-12-11', '08:59')
            ).due
        ).toBe(true);
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-12-11', '09:00')
            )
        ).toMatchObject({
            due: false,
            reason: 'session_started',
        });
    });

    it('follows a delayed open (10:00 on exam day)', () => {
        expect(
            getMarketWrapSessionGate(
                KRX_SPEC,
                'kr',
                'preopen',
                kst('2026-11-19', '09:00')
            )
        ).toMatchObject({
            due: true,
            dueFromMinute: 540,
        });
    });
});

describe('getMarketWrapSessionGate, other specs', () => {
    it('times the U.S. close and pre-open from the ET session, DST included', () => {
        // Wed 2026-12-09, ET = UTC-5: close 16:00 ET = 21:00 UTC, article from 21:20 UTC
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'close',
                new Date('2026-12-09T21:19:00Z')
            ).due
        ).toBe(false);
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'close',
                new Date('2026-12-09T21:20:00Z')
            )
        ).toMatchObject({ due: true, sessionDate: '2026-12-09' });
        // Summer: Wed 2026-07-08, ET = UTC-4: from 20:20 UTC
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'close',
                new Date('2026-07-08T20:20:00Z')
            ).due
        ).toBe(true);
        // pre-open: 09:30 ET - 90 = 08:00 ET = 13:00 UTC in winter
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'preopen',
                new Date('2026-12-09T13:00:00Z')
            ).due
        ).toBe(true);
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'preopen',
                new Date('2026-12-09T12:59:00Z')
            ).due
        ).toBe(false);
    });

    it('sees the U.S. holiday and half day through the core calendar', () => {
        // Thanksgiving 2026-11-26 is a holiday; the Friday after closes at 13:00 ET
        expect(
            getMarketWrapSessionGate(
                US_EQUITY_SESSION,
                'us',
                'close',
                new Date('2026-11-26T22:00:00Z')
            ).reason
        ).toBe('holiday');
        const half = getMarketWrapSessionGate(
            US_EQUITY_SESSION,
            'us',
            'close',
            new Date('2026-11-27T18:30:00Z')
        );
        expect(half).toMatchObject({ due: true, earlyClose: true });
    });

    it('never has a session for an always-open spec', () => {
        expect(
            getMarketWrapSessionGate(
                CRYPTO_SESSION,
                'us',
                'close',
                new Date('2026-12-11T12:00:00Z')
            )
        ).toEqual({
            due: false,
            reason: 'always_open',
            sessionDate: '2026-12-11',
            earlyClose: false,
            dueFromMinute: null,
        });
    });

    it('treats a spec without a holiday calendar as a plain weekday schedule', () => {
        const plain: MarketSessionSpec = {
            kind: 'scheduled',
            timeZone: KR_MARKET_TIME_ZONE,
            openMinute: KR_REGULAR_OPEN_MINUTE,
            closeMinute: KR_REGULAR_CLOSE_MINUTE,
            weekendDays: [0, 6],
        };
        expect(
            getMarketWrapSessionGate(
                plain,
                'kr',
                'close',
                kst('2026-12-25', '16:00')
            ).due
        ).toBe(true);
    });
});
