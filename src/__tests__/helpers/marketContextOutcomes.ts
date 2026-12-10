import type { AnalysisMarketContextOutcome } from '@/domain/expectations/types';

/**
 * Reads `동결 25%, 25bp 인하 75%` into structured outcomes (`prob` in `[0, 1]`),
 * so a test can state its probabilities the way the printed block shows them.
 * An empty string is no outcomes.
 */
export function outcomesOf(text: string): AnalysisMarketContextOutcome[] {
    if (text === '') return [];
    return text.split(', ').map(part => {
        const match = /^(.*) (\d+(?:\.\d+)?)%$/.exec(part);
        if (match === null) throw new Error(`bad outcome text: ${part}`);
        return { name: match[1], prob: Number(match[2]) / 100 };
    });
}
