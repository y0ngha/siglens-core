import { describe, it, expect } from 'vitest';
import {
    CONFLUENCE_PARAMS_BY_TIMEFRAME,
    DETERMINISTIC_METRICS_HEADER,
    formatDeterministicMetricsSection as formatSection,
    newsDrivenWashoutEvent,
    pullbackEventCaveat,
    sellOffRateScopeOf,
    type SellOffRateScope,
} from '@/domain/analysis/confluenceSection';
import { US_EQUITY_SESSION } from '@/domain/session';
import {
    CONFLUENCE_MIN_BARS,
    confluenceFamilyWeight,
    type SignalFreshness,
} from '@/domain/signals/confluence';
import type {
    AnalysisInstrument,
    AssetClass,
    Bar,
    CurrencyCode,
    HorizonReference,
    MarketEvent,
    MarketReference,
    ReferenceLevel,
    Timeframe,
} from '@/domain/types';
import {
    formatQuotedPrice,
    roundQuotedPrice,
    type PriceQuoting,
} from '@/domain/analysis/promptFormat';

const USD_QUOTING: PriceQuoting = { dp: 2, krxTick: null };

/**
 * The section as these tests used it before the trend block existed: no computed trend
 * (`null` prints its "not measurable" form). The trend block has its own tests in
 * `analysisTrendPrompt.test.ts`.
 */
function formatDeterministicMetricsSection(
    barSeries: readonly Bar[],
    timeframe: Timeframe,
    reference: MarketReference,
    quoting?: PriceQuoting,
    events?: readonly MarketEvent[],
    earningsDates?: readonly string[]
): string {
    return formatSection(
        barSeries,
        timeframe,
        reference,
        quoting,
        events,
        earningsDates,
        null
    );
}

function bars(count: number, start = 100, step = 0.4): Bar[] {
    return Array.from({ length: count }, (_, i) => {
        const close = start + i * step;
        return {
            time: 1700000000 + i * 1800,
            open: close,
            high: close * 1.002,
            low: close * 0.998,
            close,
            volume: 1000 + i,
        };
    });
}

/** Falling series — exercises the bearish side of the trend filter. */
function fallingBars(count: number): Bar[] {
    return bars(count, 160, -0.4);
}

/**
 * Uptrend that breaks down in the last three bars.
 *
 * A monotone decline produces no bearish signals at all: the crosses happened long ago so
 * nothing is "newly lit", and a persistently low RSI reads as oversold, which is bullish.
 * Firing the exit rule takes a late reversal.
 */
function reversalBars(count: number): Bar[] {
    const closes: number[] = [];
    let price = 100;
    for (let i = 0; i < count; i++) {
        price += i < count - 3 ? 0.5 : -4;
        closes.push(price);
    }
    return closes.map((close, i) => ({
        time: 1700000000 + i * 1800,
        open: close,
        high: close * 1.003,
        low: close * 0.997,
        close,
        volume: 900_000 + (i % 5) * 90_000,
    }));
}

function level(price: number, distancePercent: number): ReferenceLevel {
    return { price, label: 'MA50', kind: 'ma', distancePercent };
}

function horizon(
    resistance: ReferenceLevel[],
    support: ReferenceLevel[]
): HorizonReference {
    return {
        window: { bars: 60, fromTime: 1700000000, toTime: 1700108000 },
        levels: { resistance, support },
        structure: {
            priceVsMA60: 'above',
            priceVsMA200: 'above',
            emaStack: 'aligned_up',
            swingStructure: 'HH_HL',
            adx: 25,
            efficiencyRatio: 0.4,
            regime: 'trending',
        },
    };
}

function reference(
    resistance: ReferenceLevel[] = [level(101, 1)],
    support: ReferenceLevel[] = [level(96, -4)]
): MarketReference {
    const h = horizon(resistance, support);
    return { short: h, medium: h, long: h };
}

const EMPTY_REFERENCE: MarketReference = (() => {
    const h = horizon([], []);
    return { short: h, medium: h, long: h };
})();

describe('CONFLUENCE_PARAMS_BY_TIMEFRAME', () => {
    it('gives the daily chart the parameters the rule was actually backtested with', () => {
        // 3 families, expected signals at full weight — the configuration measured at 70%
        // over a ten-day hold on daily bars.
        expect(CONFLUENCE_PARAMS_BY_TIMEFRAME['1Day']).toEqual({
            min: 3,
            expectedWeight: 1,
        });
    });

    it('gives the weekly chart the daily parameters, unmeasured', () => {
        expect(CONFLUENCE_PARAMS_BY_TIMEFRAME['1Week']).toEqual(
            CONFLUENCE_PARAMS_BY_TIMEFRAME['1Day']
        );
    });

    it('gives every intraday chart the looser, unvalidated variant', () => {
        // A 30-minute bar is not a small daily bar: the same "3 signals" bar is reached far
        // more often and by weaker evidence, so intraday trades the backtest's authority
        // for a comparable signal rate.
        const intraday: Timeframe[] = [
            '5Min',
            '15Min',
            '30Min',
            '1Hour',
            '4Hour',
        ];
        for (const tf of intraday) {
            expect(CONFLUENCE_PARAMS_BY_TIMEFRAME[tf], tf).toEqual({
                min: 2.5,
                expectedWeight: 0.5,
            });
        }
    });
});

describe('the Indicator Agreement block', () => {
    // A steady rise: the last close is above its SMA50.
    const rising = bars(CONFLUENCE_MIN_BARS + 5);
    const TREND_FILTER = (() => {
        const last = rising.at(-1)?.close ?? 0;
        const window = rising.slice(-50);
        const sma = window.reduce((sum, b) => sum + b.close, 0) / window.length;
        return `Trend filter: close ${last.toFixed(2)} vs SMA50 ${sma.toFixed(2)} (above)`;
    })();
    const COUNTING_UNIT =
        'Counting unit: indicator groups. RSI, StochRSI and Connors RSI are one group (they transform the same close series); MACD line/signal/histogram are one; every Bollinger read is one. Do not recount the raw indicator list as independent confirmations.';
    const INTRADAY =
        'Reliability: Intraday, descriptive only — the rule has no measured forward edge on intraday bars (1-hour backtests found no advantage over the baseline after costs). Report the tally as how many indicator groups agree; do not treat a met entry or exit rule as a reason to enter or exit.';
    const WEEKLY =
        'Reliability: Weekly, not measured: descriptive only. Report the tally as how many indicator groups agree.';

    function block(
        timeframe: Timeframe,
        signals: Partial<SignalFreshness>
    ): string[] {
        const out = formatSection(
            rising,
            timeframe,
            reference(),
            undefined,
            undefined,
            undefined,
            null,
            {
                bullish: [],
                bearish: [],
                freshBullish: [],
                freshBearish: [],
                ...signals,
            }
        );
        const lines = out.split('\n');
        const start = lines.findIndex(l =>
            l.startsWith('### Indicator Agreement')
        );
        expect(start).toBeGreaterThan(-1);
        const end = lines.indexOf(COUNTING_UNIT, start);
        expect(end).toBeGreaterThan(start);
        return lines.slice(start, end + 1);
    }

    it('counts completed groups only, once per family, with no anticipated clause', () => {
        expect(
            block('30Min', {
                bullish: [
                    'cci_bullish_cross',
                    'macd_bullish_cross',
                    'macd_histogram_bullish_convergence',
                    'rsi_oversold',
                ],
                bearish: ['dmi_bearish_cross'],
                freshBullish: ['rsi_oversold'],
            })
        ).toEqual([
            '### Indicator Agreement (computed, 30Min bars)',
            'Bullish signals: cci_bullish_cross(cci), macd_bullish_cross(macd), macd_histogram_bullish_convergence(macd, half weight — anticipated, not a completed event), rsi_oversold(rsi)',
            'Bearish signals: dmi_bearish_cross(dmi)',
            'Newly lit on this bar (bullish): rsi_oversold(rsi)',
            'Newly lit on this bar (bearish): none',
            TREND_FILTER,
            'Entry rule (summed weight of bullish groups >= 2.5, >= 1 newly lit, close above SMA50): MET',
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): not met',
            'Agreeing indicator groups with a completed signal: 3 bullish vs 1 bearish',
            INTRADAY,
            COUNTING_UNIT,
        ]);
    });

    it('lists an anticipated-only group apart from the completed one on the same side', () => {
        expect(
            block('1Hour', {
                bullish: ['cci_bullish_cross'],
                bearish: ['dmi_bearish_cross', 'resistance_proximity_bearish'],
                freshBearish: ['resistance_proximity_bearish'],
            })
        ).toEqual([
            '### Indicator Agreement (computed, 1Hour bars)',
            'Bullish signals: cci_bullish_cross(cci)',
            'Bearish signals: dmi_bearish_cross(dmi), resistance_proximity_bearish(level, half weight — anticipated, not a completed event)',
            'Newly lit on this bar (bullish): none',
            'Newly lit on this bar (bearish): resistance_proximity_bearish(level, half weight — anticipated, not a completed event)',
            TREND_FILTER,
            'Entry rule (summed weight of bullish groups >= 2.5, >= 1 newly lit, close above SMA50): not met',
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): not met',
            'Agreeing indicator groups with a completed signal: 1 bullish vs 1 bearish; with anticipated signals only: 1 bearish (each weighs 0.5 in the entry and exit rules above, where a group with a completed signal weighs 1)',
            INTRADAY,
            COUNTING_UNIT,
        ]);
    });

    it('prints zero completed groups on a side that has anticipated ones only', () => {
        expect(
            block('4Hour', {
                bullish: [
                    'bollinger_squeeze_bullish',
                    'support_proximity_bullish',
                ],
                bearish: ['cci_bearish_cross', 'rsi_bearish_divergence'],
            })
        ).toEqual([
            '### Indicator Agreement (computed, 4Hour bars)',
            'Bullish signals: bollinger_squeeze_bullish(bollinger, half weight — anticipated, not a completed event), support_proximity_bullish(level, half weight — anticipated, not a completed event)',
            'Bearish signals: cci_bearish_cross(cci), rsi_bearish_divergence(rsi, half weight — anticipated, not a completed event)',
            'Newly lit on this bar (bullish): none',
            'Newly lit on this bar (bearish): none',
            TREND_FILTER,
            'Entry rule (summed weight of bullish groups >= 2.5, >= 1 newly lit, close above SMA50): not met',
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): not met',
            'Agreeing indicator groups with a completed signal: 0 bullish vs 1 bearish; with anticipated signals only: 2 bullish, 1 bearish (each weighs 0.5 in the entry and exit rules above, where a group with a completed signal weighs 1)',
            INTRADAY,
            COUNTING_UNIT,
        ]);
    });

    it('says an anticipated-only group weighs 1 on the weekly chart, where it completes the rule', () => {
        expect(
            block('1Week', {
                bullish: [
                    'cci_bullish_cross',
                    'macd_bullish_cross',
                    'support_proximity_bullish',
                ],
                freshBullish: ['support_proximity_bullish'],
            })
        ).toEqual([
            '### Indicator Agreement (computed, 1Week bars)',
            'Bullish signals: cci_bullish_cross(cci), macd_bullish_cross(macd), support_proximity_bullish(level, anticipated, not a completed event)',
            'Bearish signals: none',
            'Newly lit on this bar (bullish): support_proximity_bullish(level, anticipated, not a completed event)',
            'Newly lit on this bar (bearish): none',
            TREND_FILTER,
            'Entry rule (summed weight of bullish groups >= 3, >= 1 newly lit, close above SMA50): MET',
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): not met',
            'Agreeing indicator groups with a completed signal: 2 bullish vs 0 bearish; with anticipated signals only: 1 bullish (each weighs 1 in the entry and exit rules above, where a group with a completed signal weighs 1)',
            WEEKLY,
            COUNTING_UNIT,
        ]);
    });

    it('prints zero on both sides when no signal is active', () => {
        expect(block('5Min', {})).toEqual([
            '### Indicator Agreement (computed, 5Min bars)',
            'Bullish signals: none',
            'Bearish signals: none',
            'Newly lit on this bar (bullish): none',
            'Newly lit on this bar (bearish): none',
            TREND_FILTER,
            'Entry rule (summed weight of bullish groups >= 2.5, >= 1 newly lit, close above SMA50): not met',
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): not met',
            'Agreeing indicator groups with a completed signal: 0 bullish vs 0 bearish',
            INTRADAY,
            COUNTING_UNIT,
        ]);
    });

    it('prints counts that add up to the weight the rules compare', () => {
        const bullish = [
            'cci_bullish_cross',
            'macd_bullish_cross',
            'macd_histogram_bullish_convergence',
            'rsi_bullish_divergence',
            'support_proximity_bullish',
        ];
        // Two completed families (cci, macd) and two anticipated-only ones (rsi, level).
        expect(block('30Min', { bullish }).join('\n')).toContain(
            'with a completed signal: 2 bullish vs 0 bearish; with anticipated signals only: 2 bullish (each weighs 0.5'
        );
        expect(confluenceFamilyWeight(bullish, 0.5)).toBe(2 + 2 * 0.5);
    });
});

describe('formatDeterministicMetricsSection', () => {
    const enough = bars(CONFLUENCE_MIN_BARS + 5);

    it('renders the tally with its own threshold so the verdict is checkable', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference()
        );
        expect(out).toContain(DETERMINISTIC_METRICS_HEADER);
        expect(out).toContain('### Indicator Agreement');
        expect(out).toContain(
            'Entry rule (summed weight of bullish groups >= 2.5'
        );
        // No printed 0-100 score — the model quoted it ("47/100") as a finding.
        expect(out).not.toMatch(/score|\/ ?100/i);
        expect(out).toMatch(
            /Agreeing indicator groups with a completed signal: \d+ bullish vs \d+ bearish/
        );
    });

    it('prints the daily threshold on the daily chart', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '1Day',
            reference()
        );
        expect(out).toContain(
            'Entry rule (summed weight of bullish groups >= 3'
        );
        expect(out).toContain('Reliability: Daily, descriptive only');
    });

    it('prints the noise sentence in the spacing block: half the mean bar range, no anchors on at-price levels', () => {
        // bars() spans 0.4% per bar, so the band is 0.20%. The sentence moved here from the
        // removed risk:reward block and sits with the lists it describes.
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference(
                [level(100.1, 0.1), level(103, 3)],
                [level(99.95, -0.05), level(98, -2)]
            )
        );
        const spacingAt = out.indexOf('### Stop & Target Spacing');
        const noiseAt = out.indexOf('Levels within 0.20% of the current price');
        expect(spacingAt).toBeGreaterThan(-1);
        expect(noiseAt).toBeGreaterThan(spacingAt);
        expect(out).toContain(
            'are skipped in the lists below. Do not anchor a stop-loss or an entry trigger on such an at-price level.'
        );
    });

    it('carries no structural risk:reward block, ratio or verdict sentence on any timeframe', () => {
        for (const timeframe of ['1Day', '30Min'] as const) {
            const out = formatDeterministicMetricsSection(
                enough,
                timeframe,
                reference([level(101, 1)], [level(96, -4)])
            );
            expect(out).not.toContain('Risk:Reward From Current Price');
            expect(out).not.toMatch(/structural/i);
            expect(out).not.toContain('Nearest resistance');
            expect(out).not.toContain('Below 1.0');
            expect(out).not.toContain('named pullback level');
        }
    });

    it('renders the spacing candidates at the precision it is given', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference([level(0.08423, 1)], [level(0.0826, -2)]),
            { dp: 5, krxTick: null }
        );
        expect(out).toContain('(MA50 at 0.08260)');
    });

    it('prints no noise line when the bars have zero range', () => {
        const flat = enough.map(b => ({ ...b, high: b.close, low: b.close }));
        const out = formatDeterministicMetricsSection(
            flat,
            '30Min',
            reference()
        );
        expect(out).not.toContain('Levels within');
    });

    it('prints no noise line when no bar range is usable', () => {
        // Every bar fails the `high >= low` guard, so no range is measurable at all —
        // a separate branch from zero-width bars, which still produce a (zero) range.
        const inverted = enough.map(b => ({
            ...b,
            high: b.close * 0.99,
            low: b.close * 1.01,
        }));
        const out = formatDeterministicMetricsSection(
            inverted,
            '30Min',
            reference()
        );
        expect(out).not.toContain('Levels within');
    });

    it('prints the last close with the zone formatter and the exact-edge entry rule', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference(),
            { dp: 3, krxTick: null }
        );
        const close = enough.at(-1)?.close ?? 0;
        expect(out).toContain('### Entry Zone vs Last Close');
        expect(out).toContain(`Last close ${close.toFixed(3)}.`);
        expect(out).toContain('its low <= close <= its high');
        expect(out).toContain(
            'a zone whose high is below the close is a pullback plan'
        );
        expect(out).toContain('Step 1 of the action rules gives');
        // The verdict words live in Step 1 only; the block prints the close and the rule.
        const block = out.slice(out.indexOf('### Entry Zone vs Last Close'));
        expect(block).not.toMatch(/"enter"|"wait"|"avoid"/);
        expect(out).toContain(
            "Place the zone where your analysis puts the entry; it contains this close only when the close itself sits at that level or Step 1's sell-off path applies."
        );
        expect(out).not.toContain('make the zone contain the last close');
    });

    it('prints the last close at the KRX tick for a Korean listing', () => {
        const krw = enough.map(b => ({
            ...b,
            open: b.open * 700,
            high: b.high * 700,
            low: b.low * 700,
            close: b.close * 700,
        }));
        const close = krw.at(-1)?.close ?? 0;
        const quoting: PriceQuoting = { dp: 0, krxTick: 'share' };
        const out = formatDeterministicMetricsSection(
            krw,
            '30Min',
            reference(),
            quoting
        );
        // The raw close is off the tick grid, so the printed one proves the tick rounding.
        expect(roundQuotedPrice(close, quoting)).not.toBe(close);
        expect(out).toContain(
            `Last close ${formatQuotedPrice(close, quoting)}.`
        );
    });

    it('omits the entry-zone block without a usable last close', () => {
        expect(
            formatDeterministicMetricsSection([], '1Day', EMPTY_REFERENCE)
        ).not.toContain('### Entry Zone vs Last Close');
    });

    it('renders the daily rule as descriptive, with the re-measurement instead of the old win rate', () => {
        // The old 70% came from a rule that counted signal TYPES and was never compared
        // with a baseline; re-measured out of sample the daily entry rule did not
        // beat the baseline. The prompt must say so rather than lend it authority.
        const out = formatDeterministicMetricsSection(
            enough,
            '1Day',
            reference()
        );
        expect(out).toContain(
            'days with this entry rule met were followed by below-baseline 10-day returns in every period'
        );
        expect(out).toContain('not as evidence for or against entering');
        expect(out).not.toContain('strong evidence');
        expect(out).not.toContain('70%');
    });

    it('leaves the exit threshold below the raised daily entry threshold', () => {
        // Entry 3 / exit 2.5. Tightening entry must never tighten exit with it.
        const out = formatDeterministicMetricsSection(
            enough,
            '1Day',
            reference()
        );
        expect(out).toContain(
            'Entry rule (summed weight of bullish groups >= 3'
        );
        expect(out).toContain(
            'Exit rule (summed weight of bearish groups >= 2.5'
        );
    });

    it('prints the weekly reliability line, with no daily measurement and no pullback block', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '1Week',
            reference()
        );
        expect(out).toContain(
            'Entry rule (summed weight of bullish groups >= 3'
        );
        expect(out).toContain(
            'Reliability: Weekly, not measured: descriptive only. Report the tally as how many indicator groups agree.'
        );
        expect(out).not.toContain('measured 2000');
        expect(out).not.toMatch(/intraday/i);
        expect(out).not.toContain('Short-term sell-off check');
    });

    it('marks the intraday variant as unvalidated rather than borrowing the win rate', () => {
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference()
        );
        expect(out).toContain('Reliability: Intraday, descriptive only');
        expect(out).toContain('no measured forward edge on intraday bars');
        expect(out).not.toContain('70% win rate');
    });

    it('names the counting unit so the model does not recount indicator rows', () => {
        // The prompt lists RSI, StochRSI and Connors RSI separately elsewhere; without
        // this line they read as three confirmations of the same close series.
        const out = formatDeterministicMetricsSection(
            enough,
            '30Min',
            reference()
        );
        expect(out).toContain('Counting unit: indicator groups');
        expect(out).toContain('RSI, StochRSI and Connors RSI are one group');
    });

    it('says so explicitly when the history is too short to measure', () => {
        // A silently absent section reads to the model as "no confluence", which is a
        // different and stronger claim than "not measurable".
        const out = formatDeterministicMetricsSection(
            bars(10),
            '30Min',
            reference()
        );
        expect(out).toContain('Not measurable');
        expect(out).toContain('received 10');
        expect(out).not.toMatch(/Agreeing indicator groups/);
    });

    describe('names the bar count only when bars are the cause', () => {
        const tallyLine = (barSeries: readonly Bar[]): string | undefined => {
            const lines = formatDeterministicMetricsSection(
                barSeries,
                '30Min',
                reference()
            ).split('\n');
            return lines[
                lines.indexOf(
                    '### Indicator Agreement (computed, 30Min bars)'
                ) + 1
            ];
        };

        it('at the minimum: too few bars', () => {
            expect(tallyLine(bars(120))).toBe(
                'Not measurable: the check needs more than 120 bars and received 120. This is an absence of measurement, not an absence of agreement — judge the indicators yourself for this chart.'
            );
        });

        it.each([0, Number.NaN])(
            'with enough bars and a last close of %d: the close',
            close => {
                const series = bars(160);
                expect(
                    tallyLine([
                        ...series.slice(0, -1),
                        { ...series[159], close },
                    ])
                ).toBe(
                    'Not measurable: the check needs a usable last close, and it is unavailable here. This is an absence of measurement, not an absence of agreement — judge the indicators yourself for this chart.'
                );
            }
        );

        it('enough bars without a positive ATR are still measured', () => {
            const still = bars(160, 100, 0).map(bar => ({
                ...bar,
                high: bar.close,
                low: bar.close,
            }));
            expect(tallyLine(still)).not.toContain('Not measurable');
        });

        it('one bar above the minimum is measured', () => {
            expect(tallyLine(bars(121))).not.toContain('Not measurable');
        });
    });

    it('skips levels the reference builder flagged at price', () => {
        const flagged: MarketReference = {
            short: horizon(
                [{ ...level(100.1, 0.1), atPrice: true }, level(104, 4)],
                [{ ...level(99.9, -0.1), atPrice: true }, level(99, -1)]
            ),
            medium: horizon([], []),
            long: horizon([], []),
        };
        const out = formatDeterministicMetricsSection(enough, '30Min', flagged);
        expect(out).toContain('at 104');
        expect(out).not.toContain('at 100.1');
    });

    it('renders the bearish side of the trend filter on a falling chart', () => {
        // Every other case here trends up, so `close > SMA50` was the only branch the
        // suite ever rendered — and the exit rule was never seen firing at all.
        const out = formatDeterministicMetricsSection(
            fallingBars(CONFLUENCE_MIN_BARS + 5),
            '30Min',
            reference()
        );
        expect(out).toContain('at or below');
        expect(out).not.toContain('SMA50 unavailable');
        expect(out).toContain(
            'Exit rule (summed weight of bearish groups >= 2.5'
        );
    });

    it('renders a fired exit rule', () => {
        const out = formatDeterministicMetricsSection(
            reversalBars(130),
            '30Min',
            reference()
        );
        expect(out).toContain(
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50): MET'
        );
        expect(out).toContain('Newly lit on this bar (bearish):');
        // The exit side never gained the higher-timeframe or volume gate that entry has,
        // so its rendered clause list must stay shorter than entry's.
        expect(out).not.toContain(
            'Exit rule (summed weight of bearish groups >= 2.5, >= 1 newly lit, close below SMA50, higher timeframe'
        );
    });

    it('never throws on an empty bar array', () => {
        expect(() =>
            formatDeterministicMetricsSection([], '1Day', EMPTY_REFERENCE)
        ).not.toThrow();
    });
});

describe('formatDeterministicMetricsSection — Short-Term Washout', () => {
    const shortDaily = bars(CONFLUENCE_MIN_BARS + 5);

    /** 250 daily bars rising, the last one dropping below the 14-bar low — still above MA200. */
    function washoutBars(): Bar[] {
        const closes = [
            ...Array.from({ length: 249 }, (_, i) => 100 + i * 0.5),
            205,
        ];
        return closes.map((close, i) => ({
            time: 1700000000 + i * 86400,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            volume: 1000 + i,
        }));
    }

    /** 상승 추세 끝 14봉 범위(고가 225, 저가 217)의 85% 지점 — %R -85, MA200 위. */
    function nearWashoutBars(): Bar[] {
        const closes = [
            ...Array.from({ length: 249 }, (_, i) => 100 + i * 0.5),
            218.2,
        ];
        return closes.map((close, i) => ({
            time: 1700000000 + i * 86400,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            volume: 1000 + i,
        }));
    }

    /** 하락 추세 끝에서 신저가 — %R ≤ -90, MA200 아래. */
    function belowMa200Bars(): Bar[] {
        const closes = [
            ...Array.from({ length: 249 }, (_, i) => 300 - i * 0.5),
            170,
        ];
        return closes.map((close, i) => ({
            time: 1700000000 + i * 86400,
            open: close,
            high: close + 1,
            low: close - 1,
            close,
            volume: 1000 + i,
        }));
    }

    it('never prints the internal labels (confluence / washout / engine) in any measured block — the model echoes them', () => {
        const banned = /confluence|washout|\bengine\b/i;
        const lastMs = washoutBars().at(-1)!.time * 1000;
        const event: MarketEvent = {
            publishedAt: new Date(lastMs + 13 * 3_600_000),
            category: 'earnings',
            sentiment: 'bearish',
            impact: 'high',
        };
        const outputs = [
            formatDeterministicMetricsSection(
                washoutBars(),
                '1Day',
                reference()
            ),
            formatDeterministicMetricsSection(
                washoutBars(),
                '1Day',
                reference(),
                USD_QUOTING,
                [event]
            ),
            formatDeterministicMetricsSection(shortDaily, '1Day', reference()),
            formatDeterministicMetricsSection(bars(10), '1Day', reference()),
            // The two readings that carry their own base-rate text.
            formatDeterministicMetricsSection(
                nearWashoutBars(),
                '1Day',
                reference()
            ),
            formatDeterministicMetricsSection(
                belowMa200Bars(),
                '1Day',
                reference()
            ),
        ];
        // The scan only means something if the blocks it covers were really rendered.
        expect(outputs[4]).toContain('Reading: near sell-off in an uptrend');
        expect(outputs[4]).toContain('Measured: Historical base rate');
        expect(outputs[5]).toContain('Reading: sell-off below MA200');
        expect(outputs[5]).toContain('Measured: Historical base rate');
        for (const out of outputs) {
            expect(out.split('\n').filter(line => banned.test(line))).toEqual(
                []
            );
        }
    });

    it('renders the reading, its inputs and the measured base rate on a daily washout, between the tally and the stop and target spacing', () => {
        const out = formatDeterministicMetricsSection(
            washoutBars(),
            '1Day',
            reference()
        );
        expect(out).toContain(
            '### Short-term sell-off check (computed, 1Day bars)'
        );
        expect(out).toContain('Reading: sell-off in an uptrend');
        expect(out).toMatch(/Williams %R\(14\): -\d/);
        expect(out).toContain('RSI(2): ');
        expect(out).toContain('Exit reference MA5: ');
        expect(out).toContain(
            'Measured: Historical base rate, not an instruction.'
        );
        const washoutAt = out.indexOf('### Short-term sell-off check');
        expect(washoutAt).toBeGreaterThan(
            out.indexOf('### Indicator Agreement')
        );
        expect(washoutAt).toBeLessThan(
            out.indexOf('### Stop & Target Spacing')
        );
    });

    it('prints the computed entry verdict for a washout in an uptrend, before the base rate', () => {
        const out = formatDeterministicMetricsSection(
            washoutBars(),
            '1Day',
            reference()
        );
        const verdictAt = out.indexOf(
            'Entry verdict (computed): enter — sell-off path.'
        );
        expect(verdictAt).toBeGreaterThan(
            out.indexOf('Reading: sell-off in an uptrend')
        );
        expect(verdictAt).toBeLessThan(
            out.indexOf('Measured: Historical base rate')
        );
        expect(out).toContain('No confirmation candle is required.');
    });

    it('suspends the verdict when an earnings event landed in the last sessions — a news-driven drop the measurement does not cover', () => {
        const bs = washoutBars();
        const lastMs = bs.at(-1)!.time * 1000;
        const earnings: MarketEvent = {
            // 같은 세션의 기사는 봉 스탬프(UTC 자정)보다 늦게 찍힌다.
            publishedAt: new Date(lastMs + 13 * 3_600_000),
            category: 'earnings',
            sentiment: 'bearish',
            impact: 'high',
        };
        const out = formatDeterministicMetricsSection(
            bs,
            '1Day',
            reference(),
            USD_QUOTING,
            [earnings],
            [new Date(lastMs).toISOString().slice(0, 10)]
        );
        const publishedUtc = new Date(lastMs + 13 * 3_600_000)
            .toISOString()
            .slice(0, 16)
            .replace('T', ' ');
        expect(out).toContain(
            `Entry verdict (computed): none — a high-impact earnings event (bearish, published ${publishedUtc} UTC) landed within the last 3 sessions.`
        );
        // 판정 줄은 이벤트를 직접 적는다 — `## Market Events`는 건수 상한이 있어 그 기사가 없을 수 있다.
        expect(out).not.toContain('see ## Market Events');
        expect(out).not.toContain('enter — sell-off path');
        expect(out).toContain('Reading: sell-off in an uptrend');
    });

    it('keeps the enter verdict when the only event is old, bullish or not a company event', () => {
        const bs = washoutBars();
        const lastMs = bs.at(-1)!.time * 1000;
        const day = 86_400_000;
        const events: MarketEvent[] = [
            {
                publishedAt: new Date(lastMs - 5 * day),
                category: 'earnings',
                sentiment: 'bearish',
                impact: 'high',
            },
            {
                publishedAt: new Date(lastMs),
                category: 'earnings',
                sentiment: 'bullish',
                impact: 'high',
            },
            {
                publishedAt: new Date(lastMs),
                category: 'product',
                sentiment: 'bearish',
                impact: 'high',
            },
        ];
        const out = formatDeterministicMetricsSection(
            bs,
            '1Day',
            reference(),
            USD_QUOTING,
            events
        );
        expect(out).toContain(
            'Entry verdict (computed): enter — sell-off path.'
        );
    });

    it('prints no entry verdict for a near washout, which stays a model judgment', () => {
        const out = formatDeterministicMetricsSection(
            nearWashoutBars(),
            '1Day',
            reference()
        );
        expect(out).toContain('Reading: near sell-off in an uptrend');
        expect(out).toContain('Measured: Historical base rate');
        expect(out).not.toContain('Entry verdict (computed)');
    });

    it('prints no entry verdict for a washout below MA200', () => {
        const out = formatDeterministicMetricsSection(
            belowMa200Bars(),
            '1Day',
            reference()
        );
        expect(out).toContain('Reading: sell-off below MA200');
        expect(out).not.toContain('Entry verdict (computed)');
    });

    it('prints no base rate when the reading is none', () => {
        const out = formatDeterministicMetricsSection(
            bars(260, 100, 0.4),
            '1Day',
            reference()
        );
        expect(out).toContain('Reading: none');
        expect(out).not.toContain('Measured: Historical base rate');
        expect(out).not.toContain('Entry verdict (computed)');
    });

    describe('where the measured sentences apply', () => {
        const NOTES = [
            [
                'kr',
                ' These figures were measured on U.S. large caps, not on Korean stocks.',
            ],
            [
                'fund',
                ' These figures were measured on U.S. large caps, not on funds or notes.',
            ],
        ] as const;
        const blockOf = (series: Bar[], scope?: SellOffRateScope): string[] => {
            const lines = formatSection(
                series,
                '1Day',
                reference(),
                USD_QUOTING,
                [],
                undefined,
                null,
                undefined,
                [],
                undefined,
                scope === undefined ? undefined : { rateScope: scope }
            ).split('\n');
            const from = lines.findIndex(line =>
                line.startsWith('### Short-term sell-off check')
            );
            const to = lines.findIndex(
                (line, i) => i > from && line.startsWith('### ')
            );
            return lines.slice(from, to);
        };
        const series: [string, Bar[]][] = [
            ['sell-off in an uptrend', washoutBars()],
            ['near sell-off', nearWashoutBars()],
            ['sell-off below MA200', belowMa200Bars()],
        ];

        it.each([
            ['equity', 'USD', undefined, 'us'],
            ['equity', 'KRW', undefined, 'kr'],
            ['crypto', 'USD', undefined, 'none'],
            ['crypto', 'KRW', undefined, 'none'],
            ['equity', 'USD', { kind: 'stock' }, 'us'],
            ['equity', 'KRW', { kind: 'stock' }, 'kr'],
            ['equity', 'USD', { kind: 'crypto' }, 'none'],
            ['equity', 'USD', { kind: 'etf' }, 'fund'],
            ['equity', 'KRW', { kind: 'etn' }, 'fund'],
            ['equity', 'USD', { kind: 'etf', leverage: 1 }, 'fund'],
            ['equity', 'USD', { kind: 'leveraged_etf' }, 'none'],
            ['equity', 'USD', { kind: 'inverse_etf', leverage: -1 }, 'none'],
            ['equity', 'USD', { kind: 'etn', leverage: 3 }, 'none'],
            ['equity', 'USD', { kind: 'etn', leverage: -1 }, 'none'],
            ['equity', 'USD', { kind: 'etf', leverage: 1.5 }, 'none'],
        ] as [
            AssetClass,
            CurrencyCode,
            AnalysisInstrument | undefined,
            SellOffRateScope,
        ][])('%s %s %o: %s', (assetClass, currency, instrument, scope) => {
            expect(sellOffRateScopeOf(assetClass, currency, instrument)).toBe(
                scope
            );
        });

        it.each(series)('%s: us is the default', (_, daily) => {
            expect(blockOf(daily, 'us')).toEqual(blockOf(daily));
            expect(blockOf(daily).join('\n')).not.toContain('large caps');
        });

        it.each(
            series.flatMap(([name, daily]) =>
                NOTES.map(([scope, note]) => ({ name, daily, scope, note }))
            )
        )(
            '$name: $scope adds what was measured to the Measured line alone',
            ({ daily, scope, note }) => {
                expect(blockOf(daily, scope)).toEqual(
                    blockOf(daily).map(line =>
                        line.startsWith('Measured: ') ? `${line}${note}` : line
                    )
                );
                expect(blockOf(daily, scope).at(-1)).toContain(note);
            }
        );

        it.each(series)(
            '%s: none keeps the values and the reading, without a rate or a verdict',
            (_, daily) => {
                const [heading, close, oscillators, exit, reading] =
                    blockOf(daily);
                expect(blockOf(daily, 'none')).toEqual([
                    heading,
                    close,
                    oscillators,
                    exit.replace(/ — the measured sell-off .*$/, ''),
                    reading,
                ]);
                expect(blockOf(daily, 'none').join('\n')).not.toMatch(
                    /measured|verdict/i
                );
            }
        );
    });

    it('says the reading is not measurable below 200 daily bars instead of omitting it', () => {
        const out = formatDeterministicMetricsSection(
            shortDaily,
            '1Day',
            reference()
        );
        expect(out).toContain('### Short-term sell-off check');
        expect(out).toContain(
            `Not measurable: the reading needs 200 daily bars for MA200 and received ${shortDaily.length}. This is an absence of measurement, not an absence of a sell-off.`
        );
        // The guideline tells this form from a reading of `none` by the missing line.
        expect(out).not.toMatch(/^Reading:/m);
    });

    it('names what the reading needs, not a cause, when there are enough bars', () => {
        const daily = washoutBars();
        const bars = [
            ...daily.slice(0, -1),
            { ...daily[daily.length - 1], close: Number.NaN },
        ];
        expect(bars.length).toBeGreaterThanOrEqual(200);
        const out = formatDeterministicMetricsSection(
            bars,
            '1Day',
            reference()
        );
        expect(out).toContain(
            'Not measurable: the reading needs a usable last close, MA200 (200 daily bars) and Williams %R(14), and at least one of them is unavailable here. This is an absence of measurement, not an absence of a sell-off.'
        );
        expect(out).not.toContain('for MA200 and received');
        expect(out).not.toMatch(/^Reading:/m);
    });

    it('is not rendered on intraday charts, where it was never measured', () => {
        const out = formatDeterministicMetricsSection(
            washoutBars(),
            '30Min',
            reference()
        );
        expect(out).not.toContain('Short-term sell-off check');
    });
});

describe('newsDrivenWashoutEvent', () => {
    const day = 86_400_000;
    const daily = (n: number): Bar[] =>
        Array.from({ length: n }, (_, i) => ({
            time: 1_700_006_400 + i * 86_400,
            open: 100,
            high: 101,
            low: 99,
            close: 100,
            volume: 1000,
        }));
    const event = (
        at: number,
        over: Partial<MarketEvent> = {}
    ): MarketEvent => ({
        publishedAt: new Date(at),
        category: 'earnings',
        sentiment: 'bearish',
        impact: 'high',
        ...over,
    });
    const bs = daily(10);
    const lastMs = bs.at(-1)!.time * 1000;
    const thirdLastMs = bs.at(-3)!.time * 1000;

    describe('잡는 경우', () => {
        it('마지막 봉 당일(봉 스탬프 이후) 기사', () => {
            const e = event(lastMs + 20 * 3_600_000);
            expect(newsDrivenWashoutEvent([e], bs)).toBe(e);
        });

        it('3세션 전 봉 스탬프 시각의 기사(창의 시작 경계 포함)', () => {
            expect(
                newsDrivenWashoutEvent([event(thirdLastMs)], bs)
            ).not.toBeNull();
        });

        it('가이던스·규제 이벤트, 중립 방향, medium 영향도 잡는다', () => {
            expect(
                newsDrivenWashoutEvent(
                    [
                        event(lastMs, {
                            category: 'guidance',
                            sentiment: 'neutral',
                            impact: 'medium',
                        }),
                    ],
                    bs
                )
            ).not.toBeNull();
            expect(
                newsDrivenWashoutEvent(
                    [event(lastMs, { category: 'regulation' })],
                    bs
                )
            ).not.toBeNull();
        });
    });

    describe('잡지 않는 경우', () => {
        it('창보다 오래된 기사, 또는 다음 날 이후 기사', () => {
            expect(
                newsDrivenWashoutEvent([event(thirdLastMs - 1)], bs)
            ).toBeNull();
            expect(
                newsDrivenWashoutEvent([event(lastMs + day)], bs)
            ).toBeNull();
        });

        it('bullish 방향, 회사 이벤트가 아닌 범주, low·negligible 영향', () => {
            expect(
                newsDrivenWashoutEvent(
                    [event(lastMs, { sentiment: 'bullish' })],
                    bs
                )
            ).toBeNull();
            expect(
                newsDrivenWashoutEvent(
                    [event(lastMs, { category: 'macro' })],
                    bs
                )
            ).toBeNull();
            expect(
                newsDrivenWashoutEvent(
                    [event(lastMs, { category: 'm_and_a' })],
                    bs
                )
            ).toBeNull();
            expect(
                newsDrivenWashoutEvent([event(lastMs, { impact: 'low' })], bs)
            ).toBeNull();
            expect(
                newsDrivenWashoutEvent(
                    [event(lastMs, { impact: 'negligible' })],
                    bs
                )
            ).toBeNull();
        });

        it('이벤트나 봉이 없으면 null', () => {
            expect(newsDrivenWashoutEvent([], bs)).toBeNull();
            expect(newsDrivenWashoutEvent([event(lastMs)], [])).toBeNull();
        });
    });

    it('봉이 3개보다 적으면 첫 봉부터 본다', () => {
        const two = daily(2);
        expect(
            newsDrivenWashoutEvent([event(two[0]!.time * 1000)], two)
        ).not.toBeNull();
    });
});

describe('newsDrivenWashoutEvent with earningsDates', () => {
    const bs: Bar[] = Array.from({ length: 10 }, (_, i) => ({
        time: 1_700_006_400 + i * 86_400,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1000,
    }));
    const lastMs = bs.at(-1)!.time * 1000;
    const lastDay = new Date(lastMs).toISOString().slice(0, 10);
    const ev = (over: Partial<MarketEvent> = {}): MarketEvent => ({
        publishedAt: new Date(lastMs + 3_600_000),
        category: 'earnings',
        sentiment: 'bearish',
        impact: 'high',
        ...over,
    });

    it('ignores themed earnings news off every report date', () => {
        expect(
            newsDrivenWashoutEvent([ev()], bs, ['2026-08-26', '2099-01-01'])
        ).toBeNull();
    });

    it('treats [] like undefined: calendar unknown suspends on the safe side', () => {
        const e = ev();
        expect(newsDrivenWashoutEvent([e], bs, [])).toBe(e);
        expect(
            pullbackEventCaveat({ events: [e], earningsDates: [], bars: bs })
        ).toContain('earnings-related news');
    });

    it('still fires on a real report date', () => {
        const e = ev();
        expect(newsDrivenWashoutEvent([e], bs, [lastDay])).toBe(e);
    });

    it('keeps guidance and regulation regardless of dates', () => {
        const g = ev({ category: 'guidance' });
        expect(newsDrivenWashoutEvent([g], bs, ['2026-08-26'])).toBe(g);
    });

    it('without dates still suspends (safe side) but never calls it a report', () => {
        const e = ev();
        expect(newsDrivenWashoutEvent([e], bs)).toBe(e);
        const caveat = pullbackEventCaveat({ events: [e], bars: bs });
        expect(caveat).toContain('earnings-related news');
        expect(caveat).not.toContain('-impact earnings event');
    });
});

describe('pullbackEventCaveat', () => {
    const bs: Bar[] = Array.from({ length: 10 }, (_, i) => ({
        time: 1_700_006_400 + i * 86_400,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1000,
    }));
    const lastMs = bs.at(-1)!.time * 1000;
    const e: MarketEvent = {
        publishedAt: new Date(lastMs + 3_600_000),
        category: 'earnings',
        sentiment: 'bearish',
        impact: 'high',
    };

    it('is null for themed earnings news off every report date', () => {
        expect(
            pullbackEventCaveat({
                events: [e],
                earningsDates: ['2026-08-26'],
                bars: bs,
            })
        ).toBeNull();
    });

    it('names a real report within the last sessions', () => {
        const day = e.publishedAt.toISOString().slice(0, 10);
        const out = pullbackEventCaveat({
            events: [e],
            earningsDates: [day],
            bars: bs,
        });
        expect(out).toContain('high-impact earnings event');
        expect(out).toContain('may not apply');
    });

    it('is null with no events or no bars', () => {
        expect(pullbackEventCaveat({ events: [], bars: bs })).toBeNull();
        expect(pullbackEventCaveat({ events: [e], bars: [] })).toBeNull();
        const marketClock = {
            session: US_EQUITY_SESSION,
            now: new Date(lastMs + 7_200_000),
        };
        expect(
            pullbackEventCaveat({ events: [e], bars: [], marketClock })
        ).toBeNull();
        // A series too short to have a fourth-last bar starts at its first one.
        expect(
            pullbackEventCaveat({
                events: [e],
                bars: bs.slice(-2),
                marketClock,
            })
        ).toContain('landed within the last 3 sessions.');
    });
});
