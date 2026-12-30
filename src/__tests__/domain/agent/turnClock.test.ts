import { describe, expect, it } from 'vitest';
import {
    buildAgentSystemPrompt,
    buildAgentTurnContext,
} from '@/domain/agent/buildAgentSystemPrompt';
import {
    US_AFTER_HOURS_MINUTES,
    US_DAILY_PAUSE_START_MINUTE,
    US_CLOSED_BEFORE_OVERNIGHT_STATE,
    US_DAILY_PAUSE_STATE,
    US_DAY_MARKET_LABEL,
    US_DAY_MARKET_MINUTES,
    US_OVERNIGHT_LAUNCH_MS,
    US_OVERNIGHT_START_MINUTE,
    US_OVERNIGHT_STATE,
    US_PRE_MARKET_OPEN_MINUTE,
    formatLead,
    formatLocalWeek,
    formatMarketLine,
    formatUsDayMarketLine,
    formatUsTradingDayLine,
    formatWeekdayClock,
} from '@/domain/agent/turnClock';
import { US_EQUITY_SESSION } from '@/domain/session';
import type { MarketSessionSpec } from '@/domain/types';
import { TEST_AGENT_TOOL_SET } from '@/__tests__/fixtures/agentToolSet';

/** Test-local KRX: the real list lives in the consumer. 09:00–15:30 KST, Mon–Fri, no holidays. */
const KRX: Extract<MarketSessionSpec, { kind: 'scheduled' }> = {
    kind: 'scheduled',
    timeZone: 'Asia/Seoul',
    openMinute: 540,
    closeMinute: 930,
    weekendDays: [0, 6],
};

const note = (iso: string, extra: { timeZone?: string } = {}): string =>
    buildAgentTurnContext({
        locale: 'ko',
        now: new Date(iso),
        krSession: KRX,
        ...extra,
    });

const WEEK_NOV_16 = 'this week Mon 2026-11-16 to Sun 2026-11-22';
const WEEK_NOV_23 = 'this week Mon 2026-11-23 to Sun 2026-11-29';

describe('buildAgentTurnContext — exact notes', () => {
    it('Fri pre-market: US pre-market hours, KRX closed over the weekend', () => {
        expect(note('2026-11-20T14:09:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-20 23:09 KST (Friday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 14:09 · ET: Fri 2026-11-20 09:09 · KST: Fri 2026-11-20 23:09',
                '- US stocks (NYSE/Nasdaq): pre-market hours; opens Fri 2026-11-20 09:30 ET (Fri 2026-11-20 23:30 KST) (in 21m)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-23 09:00 KST (in 2d 9h)',
            ].join('\n')
        );
    });

    it('Fri regular session: US open with its close, KRX closed', () => {
        expect(note('2026-11-20T15:00:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-21 00:00 KST (Saturday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 15:00 · ET: Fri 2026-11-20 10:00 · KST: Sat 2026-11-21 00:00',
                '- US stocks (NYSE/Nasdaq): open; closes Fri 2026-11-20 16:00 ET (Sat 2026-11-21 06:00 KST) (in 6h 0m)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-23 09:00 KST (in 2d 9h)',
            ].join('\n')
        );
    });

    it('Fri evening: US after-hours, next open on Monday', () => {
        expect(note('2026-11-20T22:30:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-21 07:30 KST (Saturday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 22:30 · ET: Fri 2026-11-20 17:30 · KST: Sat 2026-11-21 07:30',
                '- US stocks (NYSE/Nasdaq): after-hours; opens Mon 2026-11-23 09:30 ET (Mon 2026-11-23 23:30 KST) (in 2d 16h)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-23 09:00 KST (in 2d 1h)',
            ].join('\n')
        );
    });

    it('20:00 ET: the after-hours end is exclusive, KRX is open', () => {
        expect(note('2026-11-20T01:00:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-20 10:00 KST (Friday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 01:00 · ET: Thu 2026-11-19 20:00 · KST: Fri 2026-11-20 10:00',
                '- US stocks (NYSE/Nasdaq): closed; opens Fri 2026-11-20 09:30 ET (Fri 2026-11-20 23:30 KST) (in 13h 30m)',
                '- Korean stocks (KRX): open; closes Fri 2026-11-20 15:30 KST (in 5h 30m)',
            ].join('\n')
        );
    });

    it('Thanksgiving: the US holiday has no pre-market and opens the next day', () => {
        expect(note('2026-11-26T15:00:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-27 00:00 KST (Friday; ${WEEK_NOV_23})`,
                '- UTC: Thu 2026-11-26 15:00 · ET: Thu 2026-11-26 10:00 · KST: Fri 2026-11-27 00:00',
                '- US stocks (NYSE/Nasdaq): closed; opens Fri 2026-11-27 09:30 ET (Fri 2026-11-27 23:30 KST) (in 23h 30m)',
                '- Korean stocks (KRX): closed; opens Fri 2026-11-27 09:00 KST (in 9h 0m)',
            ].join('\n')
        );
    });

    it('half day: US open until 13:00 ET', () => {
        expect(note('2026-11-27T17:30:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-28 02:30 KST (Saturday; ${WEEK_NOV_23})`,
                '- UTC: Fri 2026-11-27 17:30 · ET: Fri 2026-11-27 12:30 · KST: Sat 2026-11-28 02:30',
                '- US stocks (NYSE/Nasdaq): open; closes Fri 2026-11-27 13:00 ET (Sat 2026-11-28 03:00 KST) (in 30m)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-30 09:00 KST (in 2d 6h)',
            ].join('\n')
        );
    });

    it('half day after the 13:00 bell: after-hours starts at the early close', () => {
        expect(note('2026-11-27T18:30:00Z')).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-28 03:30 KST (Saturday; ${WEEK_NOV_23})`,
                '- UTC: Fri 2026-11-27 18:30 · ET: Fri 2026-11-27 13:30 · KST: Sat 2026-11-28 03:30',
                '- US stocks (NYSE/Nasdaq): after-hours; opens Mon 2026-11-30 09:30 ET (Mon 2026-11-30 23:30 KST) (in 2d 20h)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-30 09:00 KST (in 2d 5h)',
            ].join('\n')
        );
    });

    it('summer time: ET 09:30 is 22:30 KST (EDT), where winter is 23:30', () => {
        expect(note('2026-07-15T12:00:00Z')).toContain(
            '- US stocks (NYSE/Nasdaq): pre-market hours; opens Wed 2026-07-15 09:30 ET (Wed 2026-07-15 22:30 KST) (in 1h 30m)'
        );
    });

    it('a user zone equal to the market zone prints the time once, the other market gets the conversion', () => {
        expect(
            note('2026-11-20T15:00:00Z', { timeZone: 'America/New_York' })
        ).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-20 10:00 EST (Friday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 15:00 · ET: Fri 2026-11-20 10:00 · KST: Sat 2026-11-21 00:00',
                '- US stocks (NYSE/Nasdaq): open; closes Fri 2026-11-20 16:00 ET (in 6h 0m)',
                '- Korean stocks (KRX): closed; opens Mon 2026-11-23 09:00 KST (Sun 2026-11-22 19:00 EST) (in 2d 9h)',
            ].join('\n')
        );
    });

    it('prints no KRX line without krSession', () => {
        const context = buildAgentTurnContext({
            locale: 'ko',
            now: new Date('2026-11-20T14:09:00Z'),
        });
        expect(context).toBe(
            [
                '## Now',
                `- User's local time: 2026-11-20 23:09 KST (Friday; ${WEEK_NOV_16})`,
                '- UTC: Fri 2026-11-20 14:09 · ET: Fri 2026-11-20 09:09 · KST: Fri 2026-11-20 23:09',
                '- US stocks (NYSE/Nasdaq): pre-market hours; opens Fri 2026-11-20 09:30 ET (Fri 2026-11-20 23:30 KST) (in 21m)',
            ].join('\n')
        );
    });

    it('prints no KRX line for an always-open spec', () => {
        const context = buildAgentTurnContext({
            locale: 'ko',
            now: new Date('2026-11-20T14:09:00Z'),
            krSession: { kind: 'always-open' },
        });
        expect(context).not.toContain('KRX');
    });

    it('writes the user line in a non-KST zone while the other lines stay fixed', () => {
        expect(
            note('2026-11-20T14:09:00Z', { timeZone: 'America/Los_Angeles' })
        ).toContain(
            `- User's local time: 2026-11-20 06:09 PST (Friday; ${WEEK_NOV_16})\n- UTC: Fri 2026-11-20 14:09`
        );
    });

    it('falls back to the locale zone for an invalid zone', () => {
        expect(note('2026-11-20T14:09:00Z', { timeZone: 'Not/AZone' })).toBe(
            note('2026-11-20T14:09:00Z')
        );
    });

    it('ignores the deprecated etSessionStatus', () => {
        const base = {
            locale: 'ko' as const,
            now: new Date('2026-11-20T14:09:00Z'),
        };
        expect(
            buildAgentTurnContext({ ...base, etSessionStatus: 'open' })
        ).toBe(buildAgentTurnContext(base));
    });
});

describe('formatMarketLine — session windows', () => {
    const us = (iso: string): string =>
        formatMarketLine({
            label: 'US',
            zoneLabel: 'ET',
            now: new Date(iso),
            spec: US_EQUITY_SESSION,
            extendedHours: true,
        });

    it('keeps the window constants at 04:00 ET and four hours after the close', () => {
        expect(US_PRE_MARKET_OPEN_MINUTE).toBe(240);
        expect(US_AFTER_HOURS_MINUTES).toBe(240);
    });

    it('04:00 ET is pre-market, 03:59 ET is closed', () => {
        expect(us('2026-11-20T09:00:00Z')).toBe(
            '- US: pre-market hours; opens Fri 2026-11-20 09:30 ET (in 5h 30m)'
        );
        expect(us('2026-11-20T08:59:00Z')).toBe(
            '- US: closed; opens Fri 2026-11-20 09:30 ET (in 5h 31m)'
        );
    });

    it('09:30 ET is open', () => {
        expect(us('2026-11-20T14:30:00Z')).toBe(
            '- US: open; closes Fri 2026-11-20 16:00 ET (in 6h 30m)'
        );
    });

    it('16:00 ET is after-hours, one minute before 16:00 is still open', () => {
        expect(us('2026-11-20T21:00:00Z')).toBe(
            '- US: after-hours; opens Mon 2026-11-23 09:30 ET (in 2d 17h)'
        );
        expect(us('2026-11-20T20:59:00Z')).toBe(
            '- US: open; closes Fri 2026-11-20 16:00 ET (in 1m)'
        );
    });

    it('a Saturday is closed even at a pre-market clock time', () => {
        expect(us('2026-11-21T14:00:00Z')).toBe(
            '- US: closed; opens Mon 2026-11-23 09:30 ET (in 2d 0h)'
        );
    });

    it('a non-US line never prints the extended-hours states', () => {
        const line = formatMarketLine({
            label: 'KRX',
            zoneLabel: 'KST',
            now: new Date('2026-11-20T23:30:00Z'), // Sat 08:30 KST
            spec: KRX,
            extendedHours: false,
        });
        expect(line).toBe(
            '- KRX: closed; opens Mon 2026-11-23 09:00 KST (in 2d 0h)'
        );
    });

    it('an always-open spec prints open alone', () => {
        expect(
            formatMarketLine({
                label: 'Crypto',
                zoneLabel: 'UTC',
                now: new Date('2026-11-20T14:09:00Z'),
                spec: { kind: 'always-open' },
                extendedHours: false,
            })
        ).toBe('- Crypto: open');
    });

    it('prints the state alone when the spec has no trading day', () => {
        expect(
            formatMarketLine({
                label: 'X',
                zoneLabel: 'KST',
                now: new Date('2026-11-20T14:09:00Z'),
                spec: {
                    kind: 'scheduled',
                    timeZone: 'Asia/Seoul',
                    openMinute: 540,
                    closeMinute: 930,
                    weekendDays: [0, 1, 2, 3, 4, 5, 6],
                },
                extendedHours: false,
            })
        ).toBe('- X: closed');
    });
});

describe('formatMarketLine — overnight session (from 2026-12-06 21:00 ET)', () => {
    const us = (iso: string): string =>
        formatMarketLine({
            label: 'US',
            zoneLabel: 'ET',
            now: new Date(iso),
            spec: US_EQUITY_SESSION,
            extendedHours: true,
        });
    const OVERNIGHT =
        'overnight session (SIGLENS charts cover only 04:00–20:00 ET; overnight trades do not set the official close)';
    const PAUSE =
        'daily exchange pause (exchange overnight session from 21:00 ET)';
    const CLOSED_BEFORE = 'closed (exchange overnight session from 21:00 ET)';

    it('pins the constants and the exact state text', () => {
        expect(US_OVERNIGHT_START_MINUTE).toBe(21 * 60);
        expect(US_DAILY_PAUSE_START_MINUTE).toBe(20 * 60);
        expect(new Date(US_OVERNIGHT_LAUNCH_MS).toISOString()).toBe(
            '2026-12-07T02:00:00.000Z'
        );
        expect(US_OVERNIGHT_STATE).toBe(OVERNIGHT);
        expect(US_DAILY_PAUSE_STATE).toBe(PAUSE);
        expect(US_CLOSED_BEFORE_OVERNIGHT_STATE).toBe(CLOSED_BEFORE);
    });

    it('one minute before the launch is still closed, the launch instant is overnight', () => {
        // Sun 2026-12-06 20:59 ET and 21:00 ET.
        expect(us('2026-12-07T01:59:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-07 09:30 ET (in 12h 31m)'
        );
        expect(us('2026-12-07T02:00:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Mon 2026-12-07 09:30 ET (in 12h 30m)`
        );
    });

    it('before the launch the same weekday clock times keep their old labels', () => {
        // Mon 2026-11-30 20:30 ET, 22:00 ET and Tue 03:00 ET.
        expect(us('2026-12-01T01:30:00Z')).toBe(
            '- US: closed; opens Tue 2026-12-01 09:30 ET (in 13h 0m)'
        );
        expect(us('2026-12-01T03:00:00Z')).toBe(
            '- US: closed; opens Tue 2026-12-01 09:30 ET (in 11h 30m)'
        );
        expect(us('2026-12-01T08:00:00Z')).toBe(
            '- US: closed; opens Tue 2026-12-01 09:30 ET (in 6h 30m)'
        );
    });

    it('overnight runs to 04:00 ET exclusive, then pre-market starts', () => {
        // Mon 2026-12-07 03:59 ET and 04:00 ET.
        expect(us('2026-12-07T08:59:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Mon 2026-12-07 09:30 ET (in 5h 31m)`
        );
        expect(us('2026-12-07T09:00:00Z')).toBe(
            '- US: pre-market hours; opens Mon 2026-12-07 09:30 ET (in 5h 30m)'
        );
    });

    it('a weekday evening: after-hours to 20:00, pause to 21:00, then overnight', () => {
        // Mon 2026-12-07 19:59, 20:00, 20:59, 21:00 ET.
        expect(us('2026-12-08T00:59:00Z')).toBe(
            '- US: after-hours; opens Tue 2026-12-08 09:30 ET (in 13h 31m)'
        );
        expect(us('2026-12-08T01:00:00Z')).toBe(
            `- US: ${PAUSE}; opens Tue 2026-12-08 09:30 ET (in 13h 30m)`
        );
        expect(us('2026-12-08T01:59:00Z')).toBe(
            `- US: ${PAUSE}; opens Tue 2026-12-08 09:30 ET (in 12h 31m)`
        );
        expect(us('2026-12-08T02:00:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Tue 2026-12-08 09:30 ET (in 12h 30m)`
        );
    });

    it('no Friday-night or Saturday session', () => {
        // Fri 2026-12-11 20:30 ET, 21:30 ET, Sat 02:00 ET, Sat 21:30 ET.
        expect(us('2026-12-12T01:30:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-14 09:30 ET (in 2d 13h)'
        );
        expect(us('2026-12-12T02:30:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-14 09:30 ET (in 2d 12h)'
        );
        expect(us('2026-12-12T07:00:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-14 09:30 ET (in 2d 7h)'
        );
        expect(us('2026-12-13T02:30:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-14 09:30 ET (in 1d 12h)'
        );
    });

    it('Sunday 20:00–21:00 is closed with the 21:00 start named, not a pause', () => {
        // Sun 2026-12-13 20:30 ET and 21:30 ET: nothing traded on Sunday.
        expect(us('2026-12-14T01:30:00Z')).toBe(
            `- US: ${CLOSED_BEFORE}; opens Mon 2026-12-14 09:30 ET (in 13h 0m)`
        );
        expect(us('2026-12-14T02:30:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Mon 2026-12-14 09:30 ET (in 12h 0m)`
        );
    });

    it('no session on a holiday eve; it resumes at 21:00 on the holiday evening', () => {
        // Thu 2026-12-24 (half day) 20:30 and 21:30 ET, Fri 2026-12-25 02:00 ET.
        expect(us('2026-12-25T01:30:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-28 09:30 ET (in 3d 13h)'
        );
        expect(us('2026-12-25T02:30:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-28 09:30 ET (in 3d 12h)'
        );
        expect(us('2026-12-25T07:00:00Z')).toBe(
            '- US: closed; opens Mon 2026-12-28 09:30 ET (in 3d 7h)'
        );
        // Sun 2027-01-17 21:30 ET: Monday is MLK Day, so no Sunday-night session.
        expect(us('2027-01-18T02:30:00Z')).toBe(
            '- US: closed; opens Tue 2027-01-19 09:30 ET (in 1d 12h)'
        );
        // Mon 2027-01-18 (holiday) 20:30 ET: closed, not a pause; 21:30 ET: Tuesday trades.
        expect(us('2027-01-19T01:30:00Z')).toBe(
            `- US: ${CLOSED_BEFORE}; opens Tue 2027-01-19 09:30 ET (in 13h 0m)`
        );
        expect(us('2027-01-19T02:30:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Tue 2027-01-19 09:30 ET (in 12h 0m)`
        );
    });

    it('a Friday half day: after-hours to 17:00, then closed with no pause; the week reopens Sunday 21:00', () => {
        // Fri 2027-11-26 is the half day after Thanksgiving; Mon 2027-11-29 trades.
        // 16:59 ET after-hours, 17:00 ET closed, 20:30 ET closed (Saturday follows, no pause).
        expect(us('2027-11-26T21:59:00Z')).toBe(
            '- US: after-hours; opens Mon 2027-11-29 09:30 ET (in 2d 16h)'
        );
        expect(us('2027-11-26T22:00:00Z')).toBe(
            '- US: closed; opens Mon 2027-11-29 09:30 ET (in 2d 16h)'
        );
        expect(us('2027-11-27T01:30:00Z')).toBe(
            '- US: closed; opens Mon 2027-11-29 09:30 ET (in 2d 13h)'
        );
        // Sun 2027-11-28 21:30 ET is overnight.
        expect(us('2027-11-29T02:30:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Mon 2027-11-29 09:30 ET (in 12h 0m)`
        );
    });

    it('summer time: Sunday 21:00 EDT is overnight on a DST-change weekend', () => {
        // Sun 2027-03-14 is the spring-forward day; 21:30 EDT is 01:30 UTC.
        expect(us('2027-03-15T01:30:00Z')).toBe(
            `- US: ${OVERNIGHT}; opens Mon 2027-03-15 09:30 ET (in 12h 0m)`
        );
        // Sat 2027-03-13 21:30 EST: no session on a Saturday night.
        expect(us('2027-03-14T02:30:00Z')).toBe(
            '- US: closed; opens Mon 2027-03-15 09:30 ET (in 1d 11h)'
        );
    });

    it('the KRX line never prints the overnight states', () => {
        const line = formatMarketLine({
            label: 'KRX',
            zoneLabel: 'KST',
            now: new Date('2026-12-08T13:00:00Z'), // Tue 22:00 KST
            spec: KRX,
            extendedHours: false,
        });
        expect(line).toBe(
            '- KRX: closed; opens Wed 2026-12-09 09:00 KST (in 11h 0m)'
        );
    });

    it('the turn note carries the overnight state with the reader-zone conversion', () => {
        expect(note('2026-12-08T03:00:00Z')).toContain(
            `- US stocks (NYSE/Nasdaq): ${OVERNIGHT}; opens Tue 2026-12-08 09:30 ET (Tue 2026-12-08 23:30 KST) (in 11h 30m)`
        );
    });
});

describe('formatUsDayMarketLine — the 데이장 hours', () => {
    const seoul = (iso: string): string | null =>
        formatUsDayMarketLine(new Date(iso), 'Asia/Seoul');
    const LABEL =
        '- US day market (overnight session; 데이장, 데이마켓 or 주간거래 at Korean brokers)';
    const tail = (join: string): string =>
        `Before 21:00 ET${join} only alternative venues trade, then Nasdaq and NYSE Arca too; exact hours differ by broker.`;

    it('pins the label and the length', () => {
        expect(`- ${US_DAY_MARKET_LABEL}`).toBe(LABEL);
        expect(US_DAY_MARKET_MINUTES).toBe(480);
    });

    it('asked during the session, the note holds 10:00 to 18:00 KST next to the 23:30 regular open', () => {
        // Wed 2026-12-30 13:41 KST: the turn that was answered with 23:30.
        const context = note('2026-12-30T04:41:00Z');
        expect(context).toContain('opens Wed 2026-12-30 09:30 ET');
        expect(context).toContain('(Wed 2026-12-30 23:30 KST)');
        expect(context.split('\n')).toContain(
            `${LABEL}: open now, closes in 4h 19m; this session Tue 2026-12-29 20:00 to Wed 2026-12-30 04:00 ET (Wed 2026-12-30 10:00 to Wed 2026-12-30 18:00 KST). ${tail(' (11:00 KST)')}`
        );
    });

    it('daylight time: the session is 09:00 to 17:00 KST', () => {
        // Wed 2027-07-14 13:00 KST.
        expect(seoul('2027-07-14T04:00:00Z')).toBe(
            `${LABEL}: open now, closes in 4h 0m; this session Tue 2027-07-13 20:00 to Wed 2027-07-14 04:00 ET (Wed 2027-07-14 09:00 to Wed 2027-07-14 17:00 KST). ${tail(' (10:00 KST)')}`
        );
    });

    it('is open from 20:00 ET inclusive to 04:00 ET exclusive', () => {
        expect(seoul('2026-12-30T00:59:00Z')).toContain(
            ': closed, opens in 1m; next session Tue 2026-12-29 20:00 to Wed 2026-12-30 04:00 ET'
        );
        expect(seoul('2026-12-30T01:00:00Z')).toContain(
            ': open now, closes in 8h 0m; this session Tue 2026-12-29 20:00'
        );
        expect(seoul('2026-12-30T08:59:00Z')).toContain(
            ': open now, closes in 1m; this session Tue 2026-12-29 20:00'
        );
        expect(seoul('2026-12-30T09:00:00Z')).toContain(
            ': closed, opens in 16h 0m; next session Wed 2026-12-30 20:00'
        );
    });

    it('skips the weekend and a holiday to the next trading day', () => {
        // Sat 2026-12-12 12:00 KST → Monday's session.
        expect(seoul('2026-12-12T03:00:00Z')).toContain(
            'next session Sun 2026-12-13 20:00 to Mon 2026-12-14 04:00 ET (Mon 2026-12-14 10:00 to Mon 2026-12-14 18:00 KST)'
        );
        // Thu 2026-12-24 21:30 ET: Christmas and the weekend follow.
        expect(seoul('2026-12-25T02:30:00Z')).toContain(
            ': closed, opens in 2d 22h; next session Sun 2026-12-27 20:00 to Mon 2026-12-28 04:00 ET'
        );
    });

    it('the first session after the clocks change keeps its eight hours', () => {
        // Sun 2027-03-14 is the spring-forward day.
        expect(seoul('2027-03-14T12:00:00Z')).toContain(
            'next session Sun 2027-03-14 20:00 to Mon 2027-03-15 04:00 ET (Mon 2027-03-15 09:00 to Mon 2027-03-15 17:00 KST)'
        );
    });

    it('prints the hours once for a reader on New York time', () => {
        expect(
            formatUsDayMarketLine(
                new Date('2026-12-30T04:41:00Z'),
                'America/New_York'
            )
        ).toBe(
            `${LABEL}: open now, closes in 4h 19m; this session Tue 2026-12-29 20:00 to Wed 2026-12-30 04:00 ET. ${tail('')}`
        );
    });

    it('is absent before the launch, so older notes keep their bytes', () => {
        expect(seoul('2026-12-07T01:59:00Z')).toBeNull();
        expect(seoul('2026-12-07T02:00:00Z')).not.toBeNull();
        expect(note('2026-11-20T14:09:00Z')).not.toContain('day market');
    });

    it('the prompt points the Korean names at the line and bans the regular open', () => {
        const prompt = buildAgentSystemPrompt({
            locale: 'ko',
            tools: TEST_AGENT_TOOL_SET.tools,
            toolSet: TEST_AGENT_TOOL_SET,
        });
        const rule = prompt
            .split('\n')
            .find(line => line.startsWith('- US day market:'));
        expect(rule).toContain('데이장 and 데이마켓, and 주간거래');
        expect(rule).toContain('when the question is about US stocks');
        expect(rule).toContain('not weekly volume such as 주간 거래량');
        expect(rule).toContain('"US day market" line');
        expect(rule).toContain('never answer with the regular open');
        expect(rule).toContain('copy the "US trading day" line');
        expect(rule).toContain('only when a tool result labels one as such');
        expect(rule).toContain('never calling it the day-market price');
    });
});

describe('formatUsTradingDayLine — 데이장, 프리장, 정규장, 애프터장', () => {
    const seoul = (iso: string): string | null =>
        formatUsTradingDayLine(new Date(iso), 'Asia/Seoul');
    const WINTER =
        'clock times in KST: day market (데이장) 10:00–18:00, pre-market (프리장) 18:00–23:30, regular session (정규장) 23:30–06:00, after-hours (애프터장) 06:00–10:00';

    it.each([
        ['day market', '2026-12-30T04:41:00Z'],
        ['pre-market', '2026-12-30T10:00:00Z'],
        ['regular', '2026-12-30T15:00:00Z'],
        ['after-hours', '2026-12-31T00:59:00Z'],
    ])('standard time, asked in the %s: the day in progress', (_name, iso) => {
        expect(seoul(iso)).toBe(`- US trading day Wed 2026-12-30, ${WINTER}`);
    });

    it('moves to the next trading day when after-hours ends at 10:00 KST', () => {
        expect(seoul('2026-12-31T01:00:00Z')).toBe(
            `- US trading day Thu 2026-12-31, ${WINTER}`
        );
    });

    it('daylight time: every session is one hour earlier', () => {
        expect(seoul('2027-07-14T04:00:00Z')).toBe(
            '- US trading day Wed 2027-07-14, clock times in KST: day market (데이장) 09:00–17:00, pre-market (프리장) 17:00–22:30, regular session (정규장) 22:30–05:00, after-hours (애프터장) 05:00–09:00'
        );
    });

    it('a half day prints its early close', () => {
        // Fri 2027-11-26 closes at 13:00 ET.
        expect(seoul('2027-11-26T15:00:00Z')).toContain(
            'regular session (정규장) 23:30–03:00, after-hours (애프터장) 03:00–07:00'
        );
    });

    it('skips the weekend and is absent before the launch', () => {
        expect(seoul('2026-12-12T03:00:00Z')).toContain(
            'US trading day Mon 2026-12-14'
        );
        expect(seoul('2026-12-07T01:59:00Z')).toBeNull();
    });

    it('the turn note carries the line', () => {
        expect(note('2026-12-30T04:41:00Z').split('\n')).toContain(
            `- US trading day Wed 2026-12-30, ${WINTER}`
        );
    });
});

describe('formatLead', () => {
    it.each([
        [1, 'in 1m'],
        [20 * 60_000 + 10_000, 'in 21m'],
        [59 * 60_000, 'in 59m'],
        [60 * 60_000, 'in 1h 0m'],
        [(3 * 60 + 5) * 60_000, 'in 3h 5m'],
        [(23 * 60 + 59) * 60_000, 'in 23h 59m'],
        [24 * 3_600_000, 'in 1d 0h'],
        [(2 * 24 + 9) * 3_600_000 + 51 * 60_000, 'in 2d 9h'],
    ])('%d ms is %s', (ms, expected) => {
        expect(formatLead(ms)).toBe(expected);
    });
});

describe('formatWeekdayClock and formatLocalWeek', () => {
    it('formats the weekday and clock in the given zone', () => {
        expect(
            formatWeekdayClock(new Date('2026-11-20T14:09:00Z'), 'UTC')
        ).toBe('Fri 2026-11-20 14:09');
        expect(
            formatWeekdayClock(new Date('2026-11-20T14:09:00Z'), 'Asia/Seoul')
        ).toBe('Fri 2026-11-20 23:09');
    });

    it('a Sunday belongs to the week that started the Monday before', () => {
        expect(formatLocalWeek(new Date('2026-11-22T12:00:00Z'), 'UTC')).toBe(
            'Mon 2026-11-16 to Sun 2026-11-22'
        );
    });

    it('a Monday starts its own week', () => {
        expect(formatLocalWeek(new Date('2026-11-23T12:00:00Z'), 'UTC')).toBe(
            'Mon 2026-11-23 to Sun 2026-11-29'
        );
    });

    it('reads the week by the zone calendar, not UTC', () => {
        // Sun 23:30 UTC is already Monday in Seoul.
        expect(
            formatLocalWeek(new Date('2026-11-22T23:30:00Z'), 'Asia/Seoul')
        ).toBe('Mon 2026-11-23 to Sun 2026-11-29');
    });

    it('crosses a year boundary', () => {
        expect(formatLocalWeek(new Date('2026-12-31T12:00:00Z'), 'UTC')).toBe(
            'Mon 2026-12-28 to Sun 2027-01-03'
        );
    });
});
