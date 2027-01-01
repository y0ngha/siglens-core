import { describe, expect, it } from 'vitest';

import {
    readNetDebt,
    type NetDebtReading,
} from '@/domain/analysis/netDebtReading';

type Column = number | null;

/** A reading from the row's total debt, cash and short-term investments, and provider net debt. */
const read = (
    totalDebt: Column,
    cashAndShortTermInvestments: Column,
    netDebt: Column
): NetDebtReading | null =>
    readNetDebt({ totalDebt, cashAndShortTermInvestments, netDebt });

const counted = (value: number): NetDebtReading => ({
    value,
    basis: 'cash_and_short_term_investments',
});
const provider = (value: number): NetDebtReading => ({
    value,
    basis: 'provider',
});

describe('readNetDebt', () => {
    describe('counts cash and short-term investments when the row is consistent', () => {
        it.each([
            // case, total debt, cash + short-term investments, provider, value
            ['both bases on the net debt side', 101, 65, 47, 36],
            ['both bases on the net cash side', 35, 65, -10, -30],
            ['net cash where the provider says net debt', 143, 265, 87, -122],
            ['provider subtracted no cash', 40, 65, 40, -25],
            ['provider subtracted all of it', 100, 65, 35, 35],
            ['counted exactly zero', 65, 65, 12, 0],
            ['provider exactly zero', 40, 65, 0, -25],
            ['no debt and no cash', 0, 0, 0, 0],
        ])('%s', (_case, totalDebt, cash, netDebt, value) => {
            expect(read(totalDebt, cash, netDebt)).toEqual(counted(value));
        });

        it('a Korean listing, whose provider figure already counts them', () => {
            const totalDebt = 912_400_000_000;
            const cash = 1_845_200_000_000;

            expect(read(totalDebt, cash, totalDebt - cash)).toEqual(
                counted(-932_800_000_000)
            );
        });

        it.each([null, Number.NaN, Number.POSITIVE_INFINITY])(
            'a provider figure of %s leaves nothing to check against',
            netDebt => {
                expect(read(101, 65, netDebt)).toEqual(counted(36));
            }
        );
    });

    describe("falls back to the provider's figure", () => {
        it.each([
            ['cash column zero-filled', 10, 0, -30],
            ['debt column zero-filled', 0, 50, 20],
            ['subtracted cash one over the sum', 100, 65, 34],
            ['subtracted cash of -1', 100, 65, 101],
            ['cash unknown', 101, null, 47],
            ['total debt unknown', null, 65, 47],
            ['cash not finite', 101, Number.POSITIVE_INFINITY, 47],
            ['total debt not finite', Number.NaN, 65, 47],
            ['only a zero provider figure', null, null, 0],
        ])('%s', (_case, totalDebt, cash, netDebt) => {
            expect(read(totalDebt, cash, netDebt)).toEqual(provider(netDebt));
        });
    });

    describe('returns null when nothing can be read', () => {
        it.each([
            ['provider and cash unknown', 101, null, null],
            ['provider and total debt unknown', null, 65, null],
            ['all unknown', null, null, null],
            ['provider not finite, cash unknown', 101, null, Number.NaN],
        ])('%s', (_case, totalDebt, cash, netDebt) => {
            expect(read(totalDebt, cash, netDebt)).toBeNull();
        });

        it('no row', () => {
            expect(readNetDebt(undefined)).toBeNull();
        });
    });
});
