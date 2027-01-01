import { isFiniteNumber } from '@/domain/investorFlows/scoreHelpers';
import type { BalanceSheetRow } from '@/domain/types';

/** Net debt of one balance sheet row, with what it was counted from. */
export interface NetDebtReading {
    /** Net debt in the row's reporting currency; negative means net cash, 0 is neither. */
    value: number;
    /**
     * `'cash_and_short_term_investments'`: total debt minus cash and short-term investments.
     * `'provider'`: the row's own `netDebt`, whose definition of cash is the provider's.
     */
    basis: 'cash_and_short_term_investments' | 'provider';
}

/**
 * Reads the net debt of a balance sheet row, counting short-term investments as cash.
 *
 * Providers disagree on the cash they subtract: some take cash equivalents only, so a company
 * that holds its cash in short-term securities looks indebted. The row is therefore counted as
 * `totalDebt − cashAndShortTermInvestments` whenever both columns are known and consistent.
 *
 * The provider's `netDebt` checks the two columns: the cash it subtracted (`totalDebt − netDebt`)
 * must lie between 0 and `cashAndShortTermInvestments`, both inclusive. Outside that range a column
 * was zero-filled or the row contradicts itself, and the provider's figure is returned instead.
 * Without a provider figure there is nothing to check against and the columns are counted as they
 * are. Non-finite numbers count as missing.
 *
 * @param row - Balance sheet row, or `undefined` when the company has none.
 * @returns The reading and its basis, or `null` when neither basis has the numbers it needs.
 *
 * @example
 * ```ts
 * readNetDebt({ totalDebt: 140, cashAndShortTermInvestments: 265, netDebt: 86 });
 * // → { value: -125, basis: 'cash_and_short_term_investments' }   (net cash)
 * readNetDebt({ totalDebt: 0, cashAndShortTermInvestments: 50, netDebt: 20 });
 * // → { value: 20, basis: 'provider' }   (the debt column was zero-filled)
 * ```
 */
export function readNetDebt(
    row:
        | Pick<
              BalanceSheetRow,
              'netDebt' | 'totalDebt' | 'cashAndShortTermInvestments'
          >
        | undefined
): NetDebtReading | null {
    if (row === undefined) return null;
    const { netDebt, totalDebt, cashAndShortTermInvestments: cash } = row;
    const hasProvider = isFiniteNumber(netDebt);

    if (isFiniteNumber(totalDebt) && isFiniteNumber(cash)) {
        const isConsistent =
            !hasProvider ||
            (totalDebt - netDebt >= 0 && totalDebt - netDebt <= cash);
        if (isConsistent)
            return {
                value: totalDebt - cash,
                basis: 'cash_and_short_term_investments',
            };
    }

    return hasProvider ? { value: netDebt, basis: 'provider' } : null;
}
