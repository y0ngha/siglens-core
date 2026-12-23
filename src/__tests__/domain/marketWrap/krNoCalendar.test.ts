import { describe, expect, it } from 'vitest';
import {
    KR_NO_CALENDAR_LINE,
    renderEarningsAndExDividends,
    renderMarketWrapInput,
} from '@/domain/marketWrap/renderMarketWrapInput';
import { renderMarketWrapPreopenInput } from '@/domain/marketWrap/renderMarketWrapPreopenInput';
import {
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const EX_DIVIDEND = { label: '삼성전자', detail: null };

describe('renderEarningsAndExDividends', () => {
    describe('a Korean input', () => {
        it('prints the not-covered line when both lists are empty', () => {
            expect(
                renderEarningsAndExDividends('kr', 'Earnings:', [], [])
            ).toEqual([KR_NO_CALENDAR_LINE]);
        });

        it('prints both lists when one of them has an item', () => {
            expect(
                renderEarningsAndExDividends(
                    'kr',
                    'Earnings:',
                    [],
                    [EX_DIVIDEND]
                )
            ).toEqual(['Earnings:', '- (none)', 'Ex-dividend:', '- 삼성전자']);
        });
    });

    describe('a U.S. or market-less input', () => {
        it('prints both lists with (none) when they are empty', () => {
            const lists = ['Earnings:', '- (none)', 'Ex-dividend:', '- (none)'];

            expect(
                renderEarningsAndExDividends(undefined, 'Earnings:', [], [])
            ).toEqual(lists);
            expect(
                renderEarningsAndExDividends('us', 'Earnings:', [], [])
            ).toEqual(lists);
        });
    });
});

describe('the Korean schedule sections', () => {
    it('print the not-covered line in place of earnings and ex-dividend lists', () => {
        const close = renderMarketWrapInput(KR_WRAP_INPUT);
        const preopen = renderMarketWrapPreopenInput(KR_PREOPEN_INPUT);

        expect({
            close: close.includes(KR_NO_CALENDAR_LINE),
            closeLists: close.includes('\nEarnings:\n'),
            preopen: preopen.includes(KR_NO_CALENDAR_LINE),
            preopenLists: preopen.includes('Earnings (before the open):'),
        }).toEqual({
            close: true,
            closeLists: false,
            preopen: true,
            preopenLists: false,
        });
    });

    it('leave the U.S. schedule sections as they were', () => {
        expect(renderMarketWrapInput(WRAP_INPUT)).not.toContain(
            KR_NO_CALENDAR_LINE
        );
        expect(renderMarketWrapPreopenInput(PREOPEN_INPUT)).not.toContain(
            KR_NO_CALENDAR_LINE
        );
        expect(renderMarketWrapPreopenInput(PREOPEN_INPUT)).toContain(
            'Earnings (before the open):'
        );
    });
});
