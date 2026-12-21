import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateIndicators } from '@/domain/indicators';
import {
    buildAnalysisPrompt,
    formatWideStructureBlock,
    WIDE_STRUCTURE_HEADING,
    WIDE_STRUCTURE_RULE,
} from '@/domain/analysis/prompt';
import { computeDominantFibonacciProjection } from '@/domain/analysis/fibLevels';
import {
    computeMarketReference,
    swingsWithinWindow,
} from '@/domain/analysis/marketReference';
import {
    HORIZON_WINDOWS_BY_TIMEFRAME,
    WIDE_STRUCTURE_TIMEFRAMES,
} from '@/domain/analysis/marketReferenceConstants';
import { priceQuoting } from '@/domain/analysis/promptFormat';
import {
    parsePromptReferenceLevels,
    parsePromptSupportPrices,
} from '@/domain/analysis/promptNumbers';
import * as printedReferenceLevels from '@/domain/analysis/printedReferenceLevels';
import * as wideStructureLevels from '@/domain/analysis/wideStructureLevels';
import { chartFixture } from '@/__tests__/domain/patterns/fixtures/chartFixture';
import bounceChart from '@/__tests__/fixtures/charts/trend-bounce-above-ema20.json';
import type {
    ReferenceLevel,
    Timeframe,
    WideStructureLevels,
} from '@/domain/types';

const { bars } = chartFixture(bounceChart);
const indicators = calculateIndicators(bars);
const quoting = priceQuoting(bars.at(-1)?.close, 'USD', 'equity', 'share');

const TIMEFRAMES = Object.keys(WIDE_STRUCTURE_TIMEFRAMES) as Timeframe[];
const WITH_LIST = TIMEFRAMES.filter(tf => WIDE_STRUCTURE_TIMEFRAMES[tf]);
const WITHOUT_LIST = TIMEFRAMES.filter(tf => !WIDE_STRUCTURE_TIMEFRAMES[tf]);

const render = (timeframe: Timeframe) =>
    buildAnalysisPrompt({
        symbol: 'TEST',
        companyName: 'Test Co',
        bars,
        indicators,
        skills: [],
        timeframe,
    });

/** The same render with the wider-structure list removed (the feature's input set to none). */
const renderWithoutList = (timeframe: Timeframe) => {
    const spy = vi
        .spyOn(wideStructureLevels, 'selectWideStructureLevels')
        .mockReturnValue(null);
    const prompt = render(timeframe);
    // Read before restoring: `mockRestore` also clears the recorded calls.
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    return { prompt, calls };
};

const selection = (timeframe: Timeframe): WideStructureLevels | null =>
    wideStructureLevels.selectWideStructureLevels(
        bars,
        indicators,
        timeframe,
        computeMarketReference(bars, indicators, timeframe),
        quoting
    );

/** The lines of the `### <heading>` block, heading included, up to the next heading or section. */
function blockLines(text: string, heading: string): string[] {
    const lines = text.split('\n');
    const start = lines.findIndex(line => line.startsWith(heading));
    if (start < 0) return [];
    const rest = lines.slice(start + 1);
    const end = rest.findIndex(
        line => line === '' || line.startsWith('### ') || line.startsWith('## ')
    );
    return [lines[start], ...(end < 0 ? rest : rest.slice(0, end))];
}

/** The dynamic prompt with the wider-structure block and its rule cut out. */
function withoutWideStructure(dynamic: string): string {
    const block = blockLines(dynamic, WIDE_STRUCTURE_HEADING).join('\n');
    return dynamic
        .replace(`\n${block}`, '')
        .replace(`\n${WIDE_STRUCTURE_RULE}`, '');
}

describe('wider structure in the analysis prompt', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(WITH_LIST)(
        'reads the same Fibonacci leg as the long horizon on %s',
        timeframe => {
            const windowBars = Math.min(
                HORIZON_WINDOWS_BY_TIMEFRAME[timeframe].long,
                bars.length
            );
            const leg = computeDominantFibonacciProjection({
                ...indicators.smc,
                ...swingsWithinWindow(indicators.smc, bars.length - windowBars),
            });
            const horizonLeg = computeMarketReference(
                bars,
                indicators,
                timeframe
            ).long.fibProjection;
            expect(leg).not.toBeNull();
            expect(horizonLeg).toEqual(leg);
        }
    );

    it('prints the block on a daily chart exactly', () => {
        expect(
            blockLines(render('1Day').dynamic, WIDE_STRUCTURE_HEADING)
        ).toEqual([
            '### Wider Structure — long-term window (200 bars)',
            'Landmarks beyond the level lists above, from the long-term window: its swing highs and lows, its dominant Fibonacci leg, MA120 and MA200, each at least two ATR(14) from the last close, nearest first. They are reference points, not measured supports or resistances: nothing in the data says the price stops at one. Use them only to describe the wider range the price sits in, in summary and as wider reference levels in keyLevels. Never use them as entryPrices, stopLoss or takeProfitPrices, and never call them strong, firm or key.',
            'Above the close:',
            '- Swing high at 60.62 (+11.17% / +2.7 ATR from price)',
            '- MA200 at 61.64 (+13.05% / +3.2 ATR from price)',
            '- Swing low at 62.79 (+15.15% / +3.7 ATR from price)',
            'Below the close:',
            '- Swing low at 49.42 (-9.37% / -2.3 ATR from price)',
            '- Fib ext 127.2% at 43.88 (-19.53% / -4.7 ATR from price)',
            '- Fib ext 161.8% at 36.83 (-32.46% / -7.9 ATR from price)',
        ]);
    });

    it.each(WITH_LIST)(
        'prints one row per selected landmark, in order, on %s',
        timeframe => {
            const wide = selection(timeframe);
            const expected = (levels: readonly ReferenceLevel[]) =>
                levels.map(l => `${l.label} at ${l.price.toFixed(quoting.dp)}`);
            const rows = blockLines(
                render(timeframe).dynamic,
                WIDE_STRUCTURE_HEADING
            )
                .filter(line => line.startsWith('- '))
                .map(line => line.slice(2, line.indexOf(' (')));
            expect(wide).not.toBeNull();
            expect(rows.length).toBeGreaterThan(0);
            expect(rows).toEqual([
                ...expected(wide?.resistance ?? []),
                ...expected(wide?.support ?? []),
            ]);
        }
    );

    it.each(WITH_LIST)(
        'places the block last in ## Market Reference on %s',
        timeframe => {
            const { dynamic } = render(timeframe);
            const reference = dynamic.indexOf('## Market Reference');
            const block = dynamic.indexOf(`\n${WIDE_STRUCTURE_HEADING}`);
            const pivots = dynamic.indexOf('\nPivot table:');
            const next = dynamic.indexOf('\n## ', reference + 1);
            expect(reference).toBeGreaterThan(-1);
            expect(pivots).toBeGreaterThan(reference);
            expect(block).toBeGreaterThan(pivots);
            expect(next).toBeGreaterThan(block);
        }
    );

    it.each(WITH_LIST)(
        'prints the plan-field rule in the Analysis Request on %s',
        timeframe => {
            const { dynamic } = render(timeframe);
            expect(dynamic.indexOf(WIDE_STRUCTURE_RULE)).toBeGreaterThan(
                dynamic.indexOf('## Analysis Request')
            );
        }
    );

    it.each(WITHOUT_LIST)(
        'prints neither the block nor the rule on %s',
        timeframe => {
            const { dynamic } = render(timeframe);
            expect(dynamic).toContain('## Market Reference');
            expect(dynamic).not.toContain(WIDE_STRUCTURE_HEADING);
            expect(dynamic).not.toContain('Wider Structure Levels');
        }
    );

    it.each(WITHOUT_LIST)(
        'renders %s byte-identical to a render with the list removed',
        timeframe => {
            const on = render(timeframe);
            const { prompt: off, calls } = renderWithoutList(timeframe);
            expect(calls).toBe(1);
            expect(on.stable).toBe(off.stable);
            expect(on.dynamic).toBe(off.dynamic);
        }
    );

    it.each(WITH_LIST)(
        'changes nothing on %s but the block and its rule',
        timeframe => {
            const on = render(timeframe);
            const { prompt: off } = renderWithoutList(timeframe);
            expect(on.dynamic).not.toBe(off.dynamic);
            expect(on.stable).toBe(off.stable);
            expect(withoutWideStructure(on.dynamic)).toBe(off.dynamic);
        }
    );

    describe('separation from the stop, target and plan inputs', () => {
        it.each(WITH_LIST)(
            'renders the same ### Stop & Target Spacing block on %s',
            timeframe => {
                const on = blockLines(
                    render(timeframe).dynamic,
                    '### Stop & Target Spacing'
                );
                const off = blockLines(
                    renderWithoutList(timeframe).prompt.dynamic,
                    '### Stop & Target Spacing'
                );
                expect(on.length).toBeGreaterThan(2);
                expect(on).toEqual(off);
            }
        );

        it.each(WITH_LIST)(
            'returns the same printedSupportPrices on %s',
            timeframe => {
                const on = render(timeframe).printedSupportPrices;
                const off =
                    renderWithoutList(timeframe).prompt.printedSupportPrices;
                const wide = selection(timeframe);
                expect(on.length).toBeGreaterThan(0);
                expect(on).toEqual(off);
                // None of the landmarks leaks into the stop-floor candidates.
                expect(wide?.support.length).toBeGreaterThan(0);
                expect(wide?.support.filter(l => on.includes(l.price))).toEqual(
                    []
                );
            }
        );

        it.each(WITH_LIST)(
            'leaves printedLevelsOnSide unchanged on both sides on %s',
            timeframe => {
                const resultsBySide = (build: () => unknown) => {
                    const spy = vi.spyOn(
                        printedReferenceLevels,
                        'printedLevelsOnSide'
                    );
                    build();
                    const results = spy.mock.calls.map((args, i) => ({
                        side: args[1],
                        levels: spy.mock.results[i]?.value as ReferenceLevel[],
                    }));
                    spy.mockRestore();
                    return results;
                };
                const on = resultsBySide(() => render(timeframe));
                const off = resultsBySide(
                    () => renderWithoutList(timeframe).prompt
                );
                for (const side of ['support', 'resistance'] as const) {
                    const offSide = off.filter(r => r.side === side);
                    const onSide = on.filter(r => r.side === side);
                    expect(offSide.length).toBeGreaterThan(0);
                    expect(onSide.length).toBeGreaterThan(0);
                    for (const r of onSide) {
                        expect(r.levels).toEqual(offSide[0].levels);
                    }
                }
            }
        );
    });
});

describe('prompt readers on a prompt with the wider-structure block', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(WITH_LIST)(
        'reads the same Market Reference level lines on %s',
        timeframe => {
            const on = parsePromptReferenceLevels(render(timeframe).dynamic);
            const off = parsePromptReferenceLevels(
                renderWithoutList(timeframe).prompt.dynamic
            );
            expect(off.length).toBeGreaterThan(0);
            expect(on).toEqual(off);
        }
    );

    it.each(WITH_LIST)(
        'reads the same support prices from the text on %s',
        timeframe => {
            const prompt = render(timeframe);
            expect(parsePromptSupportPrices(prompt.dynamic)).toEqual(
                prompt.printedSupportPrices
            );
        }
    );
});

describe('formatWideStructureBlock', () => {
    const WIDE: WideStructureLevels = {
        windowBars: 156,
        close: 100,
        atr: 2,
        resistance: [
            {
                price: 110,
                label: 'Swing high',
                kind: 'swing_high',
                distancePercent: 10,
            },
        ],
        support: [],
    };

    it('returns an empty string without a list', () => {
        expect(formatWideStructureBlock(null, quoting)).toBe('');
    });

    it('prints the label, the printed price, the signed percent and the ATR distance', () => {
        expect(formatWideStructureBlock(WIDE, quoting)).toContain(
            '\nAbove the close:\n- Swing high at 110.00 (+10.00% / +5.0 ATR from price)\n'
        );
    });

    it('states an empty side instead of dropping it', () => {
        expect(
            formatWideStructureBlock(WIDE, quoting).endsWith(
                '\nBelow the close:\n- none: the long-term window has no further landmark two ATR or more below the close'
            )
        ).toBe(true);
    });

    it('states an empty resistance side too', () => {
        expect(
            formatWideStructureBlock(
                { ...WIDE, resistance: [], support: [] },
                quoting
            )
        ).toContain(
            '\nAbove the close:\n- none: the long-term window has no further landmark two ATR or more above the close\n'
        );
    });

    it('names the window length in the heading', () => {
        expect(
            formatWideStructureBlock(WIDE, quoting).startsWith(
                `${WIDE_STRUCTURE_HEADING} — long-term window (156 bars)\n`
            )
        ).toBe(true);
    });

    it('never uses the level-list headings the stop and support readers parse', () => {
        const text = formatWideStructureBlock(WIDE, quoting);
        expect(text).not.toContain('Support (below):');
        expect(text).not.toContain('Resistance (above):');
    });
});
