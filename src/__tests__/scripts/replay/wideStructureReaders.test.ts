import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateIndicators } from '@/domain/indicators';
import {
    buildAnalysisPrompt,
    WIDE_STRUCTURE_HEADING,
} from '@/domain/analysis/prompt';
import { WIDE_STRUCTURE_TIMEFRAMES } from '@/domain/analysis/marketReferenceConstants';
import * as wideStructureLevels from '@/domain/analysis/wideStructureLevels';
import { chartFixture } from '@/__tests__/domain/patterns/fixtures/chartFixture';
import bounceChart from '@/__tests__/fixtures/charts/trend-bounce-above-ema20.json';
import { printedSupports } from '../../../../scripts/replay/analysisFieldsEvalPlan';
import { DAILY_ONLY_PATTERNS } from '../../../../scripts/replay/htfEvalWeekly';
import { marketReferenceOf } from '../../../../scripts/replay/htfEvalPrompt';
import type { Timeframe } from '@/domain/types';

/**
 * The replay readers that parse `## Market Reference` must not take a `### Wider Structure` row
 * for one of theirs: the stop-candidate reader (`printedSupports`) and the weekly K1 hygiene
 * checks (daily-only sentences, session VWAP, printed pivots).
 */

const { bars } = chartFixture(bounceChart);
const indicators = calculateIndicators(bars);
const WITH_LIST = (
    Object.keys(WIDE_STRUCTURE_TIMEFRAMES) as Timeframe[]
).filter(tf => WIDE_STRUCTURE_TIMEFRAMES[tf]);

const render = (timeframe: Timeframe): string =>
    buildAnalysisPrompt({
        symbol: 'TEST',
        companyName: 'Test Co',
        bars,
        indicators,
        skills: [],
        timeframe,
    }).dynamic;

function renderWithoutList(timeframe: Timeframe): string {
    vi.spyOn(wideStructureLevels, 'selectWideStructureLevels').mockReturnValue(
        null
    );
    const dynamic = render(timeframe);
    vi.restoreAllMocks();
    return dynamic;
}

/** The `### Wider Structure` block of a prompt, heading to the end of its section. */
function wideBlock(dynamic: string): string {
    const start = dynamic.indexOf(`\n${WIDE_STRUCTURE_HEADING}`);
    const end = dynamic.indexOf('\n\n', start + 1);
    return start < 0 ? '' : dynamic.slice(start + 1, end < 0 ? undefined : end);
}

describe('replay prompt readers with the wider-structure block', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(WITH_LIST)(
        'printedSupports reads the same stop candidates on %s',
        timeframe => {
            const off = printedSupports(renderWithoutList(timeframe));
            expect(off.length).toBeGreaterThan(0);
            expect(printedSupports(render(timeframe))).toEqual(off);
        }
    );

    it('prints the block inside the weekly Market Reference the K1 checks read', () => {
        const block = wideBlock(render('1Week'));
        expect(block.split('\n').length).toBeGreaterThan(3);
        expect(marketReferenceOf(render('1Week'))).toContain(block);
    });

    it('matches none of the daily-only sentences on a weekly prompt', () => {
        const block = wideBlock(render('1Week'));
        expect(block).not.toBe('');
        expect(
            DAILY_ONLY_PATTERNS.filter(p => p.pattern.test(block)).map(
                p => p.name
            )
        ).toEqual([]);
    });

    it('carries no session VWAP and no pivot row on a weekly prompt', () => {
        const block = wideBlock(render('1Week'));
        expect(block).not.toBe('');
        expect(/\bVWAP\b/.test(block)).toBe(false);
        // The row shape of htfEvalWeekly's own (unexported) `printedPivots` reader.
        expect(/^- (\S+) \(Pivot (PP|R1|S1|R2|S2)[;)]/m.test(block)).toBe(
            false
        );
    });
});
