import { describe, expect, it } from 'vitest';
import {
    BAR_IN_PROGRESS_CONTEXT,
    BAR_IN_PROGRESS_TAG,
    NOT_FINAL_NOTE,
    UNFINISHED_BAR_RULE,
} from '@/domain/analysis/barProgress';
import {
    METRICS_INTRO,
    METRICS_INTRO_WITH_CONTEXT_BLOCKS,
} from '@/domain/analysis/confluenceSection';
import { aggregateBarsToHourly } from '@/domain/analysis/aggregateBarsToHourly';
import { computeAnalysisTrend } from '@/domain/analysis/analysisTrend';
import {
    higherTimeframeSeriesOf,
    type HigherContextInput,
} from '@/domain/analysis/higherTimeframe';
import { SESSION_BLOCK_HEADER } from '@/domain/analysis/intradaySessionSection';
import {
    buildAnalysisPrompt,
    type BuildAnalysisPromptOptions,
} from '@/domain/analysis/prompt';
import {
    PROVIDER_TIMEFRAMES,
    TIMEFRAME_MINUTES,
    TIMEFRAMES,
} from '@/domain/constants/market';
import { SECONDS_PER_DAY } from '@/domain/constants/time';
import { calculateIndicators } from '@/domain/indicators';
import { CRYPTO_SESSION, US_EQUITY_SESSION } from '@/domain/session';
import { FIFTY_TWO_WEEK_LOOKBACK_DAYS } from '@/domain/signals/constants';
import type { Bar, MarketSessionSpec, Timeframe } from '@/domain/types';
import {
    dailySessionBars,
    intradayBars,
    type ScheduledSession,
    weeklySessionBars,
} from './fixtures/sessionBars';

/**
 * Renders whole prompts from synthetic bars (`fixtures/sessionBars.ts`: no stored market bars are
 * committed) over the lookback each timeframe loads. No model is called.
 */

const US = US_EQUITY_SESSION as ScheduledSession;
const TODAY = '2026-12-22';
const TODAY_TIME = Date.parse(`${TODAY}T00:00:00Z`) / 1000;
/** 12:02 ET on a Tuesday: every last bar below is still forming. */
const OPEN_NOW = new Date(`${TODAY}T17:02:00Z`);
/** After the bell of the same day. */
const CLOSED_NOW = new Date(`${TODAY}T22:00:00Z`);

const INTRADAY_FROM: Record<string, string> = {
    '5Min': '2026-12-12',
    '15Min': '2026-12-02',
    '30Min': '2026-11-22',
    '1Hour': '2026-10-23',
    '4Hour': '2026-06-05',
};
const DAILY = dailySessionBars(US, '2021-12-20', TODAY);
const STANDARD_DAILY = dailySessionBars(US, '2024-12-23', TODAY);
const DAILY_DATA = {
    bars: STANDARD_DAILY,
    indicators: calculateIndicators(STANDARD_DAILY),
    fearGreedBars: DAILY,
};

function barsOf(timeframe: Timeframe, now: Date): Bar[] {
    if (timeframe === '1Day') return STANDARD_DAILY;
    if (timeframe === '1Week')
        return weeklySessionBars(US, '2021-12-20', TODAY);
    return intradayBars({
        spec: US,
        from: INTRADAY_FROM[timeframe],
        to: TODAY,
        stepMinutes: TIMEFRAME_MINUTES[timeframe],
        now,
    });
}

interface RenderOptions {
    now?: Date;
    session?: MarketSessionSpec;
    clock?: boolean;
    higher?: boolean;
    /** The daily fetch failed: the context is supplied without a higher series. */
    dailyFailed?: boolean;
    dailyBars?: boolean;
    bars?: Bar[];
    includesExtendedHours?: boolean;
    assetClass?: 'equity' | 'crypto';
    /** News, schedule and product inputs. */
    context?: Pick<
        BuildAnalysisPromptOptions,
        | 'marketEvents'
        | 'freshMarketEvents'
        | 'earningsDates'
        | 'instrument'
        | 'now'
    >;
}

function build(timeframe: Timeframe, options: RenderOptions = {}) {
    const {
        now = OPEN_NOW,
        session = US,
        clock = true,
        higher = true,
        dailyFailed = false,
        dailyBars = true,
        bars = barsOf(timeframe, now),
        includesExtendedHours,
        assetClass = 'equity',
        context = {},
    } = options;
    const higherContext: HigherContextInput | undefined = higher
        ? {
              higher: dailyFailed
                  ? null
                  : higherTimeframeSeriesOf(
                        timeframe,
                        timeframe === '1Week'
                            ? {
                                  bars,
                                  indicators: calculateIndicators(bars),
                                  fearGreedBars: DAILY,
                              }
                            : DAILY_DATA
                    ),
              backdrop: null,
          }
        : undefined;
    return buildAnalysisPrompt({
        symbol: 'TEST',
        companyName: 'Test Co',
        bars,
        indicators: calculateIndicators(bars),
        skills: [],
        timeframe,
        assetClass,
        marketClock: clock ? { session, now } : undefined,
        dailyBars:
            timeframe === '1Week' && clock && dailyBars ? DAILY : undefined,
        higherContext,
        includesExtendedHours,
        ...context,
    });
}

const render = (timeframe: Timeframe, options?: RenderOptions): string =>
    build(timeframe, options).dynamic;
const lineOf = (text: string, prefix: string): string =>
    text.split('\n').find(line => line.startsWith(prefix)) ?? '';
const rowsOf = (text: string): string[] =>
    text.split('\n').filter(line => line.startsWith('[ts:'));

describe('rendered prompts', () => {
    const cases = TIMEFRAMES.flatMap(timeframe =>
        [OPEN_NOW, CLOSED_NOW].map(now => ({
            timeframe,
            at: now === OPEN_NOW ? 'mid-session' : 'after the close',
            now,
        }))
    );

    it.each(cases)(
        '$timeframe $at: no NaN, no negative zero, no empty section',
        ({ timeframe, now }) => {
            const { stable, dynamic } = build(timeframe, { now });
            expect(dynamic).not.toMatch(/\bNaN\b|undefined|Infinity/);
            expect(dynamic).not.toMatch(/-0(?:\.0+)?(?![\d.])/);
            expect(stable).toContain('## Loaded Window');
            const lines = dynamic.split('\n');
            const headings = lines.flatMap((line, i) =>
                /^#{2,3} /.test(line) ? [i] : []
            );
            expect(headings.length).toBeGreaterThan(10);
            // A heading with no line of its own before a heading of the same or a higher level.
            const levelOf = (line: string): number =>
                /^#+ /.exec(line)?.[0].length ?? Number.POSITIVE_INFINITY;
            const empty = headings.filter(i => {
                const next = lines
                    .slice(i + 1)
                    .find(line => line.trim() !== '');
                return next === undefined || levelOf(next) <= levelOf(lines[i]);
            });
            expect(empty.map(i => lines[i])).toEqual([]);
        }
    );

    it.each(TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: the session block is there exactly on 5Min to 1Hour',
        ({ timeframe }) => {
            const expected = ['5Min', '15Min', '30Min', '1Hour'].includes(
                timeframe
            );
            expect(render(timeframe).includes(SESSION_BLOCK_HEADER)).toBe(
                expected
            );
        }
    );
});

describe('without a market clock', () => {
    it.each(TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: nothing the clock brings is printed',
        ({ timeframe }) => {
            const text = render(timeframe, { clock: false, higher: false });
            const { stable } = build(timeframe, {
                clock: false,
                higher: false,
            });
            expect(stable).not.toMatch(/bar-in-progress|Unfinished Bar/);
            expect(text).not.toMatch(
                /bar in progress|bar-in-progress|in progress, partial|Unfinished Bar|last finished bar|### Session|Hourly \(built/
            );
            expect(text).toContain(METRICS_INTRO);
            expect(lineOf(text, '- Volume: last bar')).toMatch(
                /^- Volume: last bar \d+\.\d\d× 20-bar average$/
            );
            expect(lineOf(text, '- Current bar')).toMatch(
                /^- Current bar: Buy/
            );
        }
    );

    it('keeps the daily wording', () => {
        expect(render('1Day', { clock: false })).toContain(
            'each bar is one full session, so'
        );
    });
});

describe('the last bar in progress', () => {
    it.each(PROVIDER_TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: tags the last row, points at the tag and asks for it in the request',
        ({ timeframe }) => {
            const text = render(timeframe);
            const rows = rowsOf(text);
            expect(rows.length).toBeGreaterThan(1);
            expect(
                rows.flatMap((row, i) =>
                    row.includes(BAR_IN_PROGRESS_TAG) ? [i] : []
                )
            ).toEqual([rows.length - 1]);
            expect(lineOf(text, 'Timeframe interpretation:')).toContain(
                BAR_IN_PROGRESS_CONTEXT
            );
            expect(text.slice(text.indexOf('## Analysis Request'))).toContain(
                UNFINISHED_BAR_RULE
            );
            expect(lineOf(text, '- Current bar')).toContain(
                '(in progress, partial volume)'
            );
            expect(lineOf(text, '- Volume: last finished bar')).toMatch(
                /; the bar in progress is partial$/
            );
        }
    );

    it.each(PROVIDER_TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: marks nothing once the bar has closed',
        ({ timeframe }) => {
            const text = render(timeframe, { now: CLOSED_NOW });
            expect(text).not.toMatch(
                /bar in progress|bar-in-progress|partial volume|Unfinished Bar/
            );
            expect(text).toContain('- Volume: last finished bar (');
        }
    );

    it('does not call the unfinished daily bar a full session', () => {
        const line = lineOf(render('1Day'), 'Timeframe interpretation:');
        expect(line).toContain('each finished bar is one full session');
        expect(line).not.toContain('each bar is one full session');
    });

    it('tags the daily bar of a 24/7 market until its UTC day is over', () => {
        const crypto = (now: string) =>
            render('1Day', {
                now: new Date(now),
                session: CRYPTO_SESSION,
                assetClass: 'crypto',
            });
        expect(crypto('2026-12-22T23:59:00Z')).toContain(BAR_IN_PROGRESS_TAG);
        const over = crypto('2026-12-23T01:00:00Z');
        expect(over).not.toMatch(
            /bar in progress|bar-in-progress|partial|Unfinished Bar/
        );
        expect(over).not.toContain('The last daily bar is the current session');
        expect(lineOf(over, '- Volume: last finished bar')).toContain(
            '(2026-12-22 00:00)'
        );
    });

    it('keeps an hourly bar with extended hours open until its own end', () => {
        const bars = intradayBars({
            spec: US,
            from: INTRADAY_FROM['1Hour'],
            to: TODAY,
            stepMinutes: 60,
        });
        const at = (now: string, includesExtendedHours: boolean) =>
            render('1Hour', {
                bars,
                now: new Date(now),
                includesExtendedHours,
            });
        const open = at('2026-12-22T21:10:00Z', true);
        expect(rowsOf(open).at(-1)).toContain('2026-12-22 20:30');
        expect(rowsOf(open).at(-1)).toContain(BAR_IN_PROGRESS_TAG);
        expect(lineOf(open, '- Volume: last finished bar')).toContain(
            '(2026-12-22 19:30)'
        );
        expect(at('2026-12-22T21:10:00Z', false)).not.toContain(
            BAR_IN_PROGRESS_TAG
        );
        expect(at('2026-12-22T21:30:00Z', true)).not.toContain(
            BAR_IN_PROGRESS_TAG
        );
    });

    describe('the weekly interpretation line', () => {
        const PREFIX =
            'Timeframe interpretation: Weekly chart built by SIGLENS from daily bars: each bar is one ISO week (Monday start). Readings describe a multi-week to multi-month picture; ';
        const line = (options: RenderOptions) =>
            lineOf(render('1Week', options), 'Timeframe interpretation:');

        it('names the week tag when the daily bars are supplied', () => {
            expect(line({})).toBe(
                `${PREFIX}the last bar is the current, unfinished week (the last row of ## Recent Bar Data carries a week-in-progress tag).`
            );
        });

        it('names the bar tag without the daily bars, and prints that tag and its rule', () => {
            expect(line({ dailyBars: false })).toBe(
                `${PREFIX}the last bar is the current, unfinished week (the last row of ## Recent Bar Data carries a bar-in-progress tag).`
            );
            const text = render('1Week', { dailyBars: false });
            expect(rowsOf(text).at(-1)).toContain(BAR_IN_PROGRESS_TAG);
            expect(text).toContain(UNFINISHED_BAR_RULE);
            expect(text).not.toMatch(/week.in.progress|Unfinished Week/);
        });

        it('says the week is finished once it is', () => {
            expect(line({ now: new Date('2026-12-26T15:00:00Z') })).toBe(
                `${PREFIX}the last bar is a finished week.`
            );
        });

        it('leaves the progress unknown without a clock', () => {
            expect(line({ clock: false })).toBe(
                `${PREFIX}the last bar may be the current, unfinished week (it is stated when the last row of ## Recent Bar Data carries a week-in-progress tag; no tag means its progress is unknown).`
            );
        });
    });

    it('keeps the week tag and its own rule on a weekly chart', () => {
        const text = render('1Week');
        expect(text).toContain('(week in progress: 2 of 4 sessions so far');
        expect(text).toContain('### Unfinished Week');
        expect(text).not.toContain(BAR_IN_PROGRESS_TAG);
        expect(text).not.toContain('### Unfinished Bar');
        expect(lineOf(text, '- Current bar')).toContain('in progress');
    });

    it('marks the pattern on the last bar only', () => {
        // A doji as the last bar: a single-candle pattern zero bars ago.
        const source = barsOf('1Day', OPEN_NOW);
        const last = source[source.length - 1];
        const doji: Bar = {
            ...last,
            open: 100,
            close: 100.01,
            high: 103,
            low: 97,
        };
        const bars = [...source.slice(0, -1), doji];
        const patternLines = (text: string) =>
            text.split('\n').filter(line => /^- \[\d+ bars ago/.test(line));
        const open = patternLines(render('1Day', { bars }));
        const onLast = open.filter(line => line.startsWith('- [0 bars ago'));
        const older = open.filter(line => !line.startsWith('- [0 bars ago'));
        expect(onLast.length).toBeGreaterThan(0);
        expect(onLast.every(line => line.endsWith(NOT_FINAL_NOTE))).toBe(true);
        expect(older.some(line => line.includes(NOT_FINAL_NOTE))).toBe(false);
        const closed = patternLines(render('1Day', { bars, now: CLOSED_NOW }));
        expect(closed.length).toBe(open.length);
        expect(closed.join('\n')).not.toContain(NOT_FINAL_NOTE);
    });

    it('leaves an older pattern unmarked', () => {
        // Doji three bars back, plain bars after it.
        const source = barsOf('1Day', OPEN_NOW);
        const bars = source.map((bar, i) =>
            i === source.length - 4
                ? { ...bar, open: 100, close: 100.01, high: 103, low: 97 }
                : bar
        );
        const older = render('1Day', { bars })
            .split('\n')
            .filter(line => /^- \[[1-9]\d* bars ago/.test(line));
        expect(older.length).toBeGreaterThan(0);
        expect(older.join('\n')).not.toContain(NOT_FINAL_NOTE);
    });

    it('marks a cycle stage entered on it, and not one entered earlier', () => {
        const entered = / entered on this bar from stage \d/;
        const linesOf = (length: number, now: Date): string[] => {
            const bars = STANDARD_DAILY.slice(0, length);
            const last = { ...bars[length - 1], time: TODAY_TIME };
            return render('1Day', {
                bars: [...bars.slice(0, -1), last],
                higher: false,
                now,
            })
                .split('\n')
                .filter(line => /^- (?:MA|MACD) cycle \(/.test(line));
        };
        // The synthetic wave changes stage many times; these lengths end on the bars around one.
        const lengths = Array.from({ length: 60 }, (_, i) => 200 + i);
        const open = lengths.flatMap(length => linesOf(length, OPEN_NOW));
        const closed = lengths.flatMap(length => linesOf(length, CLOSED_NOW));
        expect(open.some(line => entered.test(line))).toBe(true);
        expect(open.some(line => / ago from stage /.test(line))).toBe(true);
        expect(open).toEqual(
            closed.map(line =>
                entered.test(line) ? `${line} ${NOT_FINAL_NOTE}` : line
            )
        );
        expect(UNFINISHED_BAR_RULE).toContain(
            'a signal newly lit on it or a cycle stage entered on it as confirmed.'
        );
    });

    it('marks the signals newly lit on it, and not an empty list', () => {
        const source = barsOf('1Day', OPEN_NOW);
        const last = source[source.length - 1];
        const surge: Bar = {
            ...last,
            close: last.open * 1.2,
            high: last.open * 1.21,
        };
        const bars = [...source.slice(0, -1), surge];
        const lines = (now: Date) =>
            render('1Day', { bars, now })
                .split('\n')
                .filter(line => line.startsWith('Newly lit on this bar'));
        const open = lines(OPEN_NOW);
        expect(open).toHaveLength(2);
        const lit = open.filter(line => !line.endsWith(': none'));
        expect(lit.length).toBeGreaterThan(0);
        expect(lit.every(line => line.endsWith(` ${NOT_FINAL_NOTE}`))).toBe(
            true
        );
        // The same list with the note cut is the closed bar's list: nothing else moved.
        expect(open.map(l => l.replace(` ${NOT_FINAL_NOTE}`, ''))).toEqual(
            lines(CLOSED_NOW)
        );
    });
});

describe('the session block in a prompt', () => {
    it('sits between the higher-timeframe block and the tally', () => {
        const text = render('5Min');
        const order = [
            '### Trend (computed)',
            '### Higher Timeframe (computed',
            SESSION_BLOCK_HEADER,
            '### Indicator Agreement',
        ].map(heading => text.indexOf(heading));
        expect(order.every(index => index >= 0)).toBe(true);
        expect(order).toEqual([...order].toSorted((a, b) => a - b));
    });

    it('measures the gap in the daily ATR, else in its own', () => {
        expect(lineOf(render('5Min'), 'Opening gap:')).toContain(
            'times daily ATR(14)'
        );
        const alone = render('5Min', { higher: false });
        expect(lineOf(alone, 'Opening gap:')).toContain(
            "times this chart's own ATR(14)"
        );
        expect(alone).toContain(METRICS_INTRO);
        expect(alone).not.toContain(METRICS_INTRO_WITH_CONTEXT_BLOCKS);
    });

    it('takes the official close from the daily bars when the intraday bars stop early', () => {
        // Nothing from 15:30 ET (20:30 UTC) on; the prior session is Monday 2026-12-21.
        const bars = barsOf('5Min', OPEN_NOW).filter(
            b => (b.time % SECONDS_PER_DAY) / 3600 < 20.5
        );
        const official = STANDARD_DAILY.find(
            b => b.time === TODAY_TIME - SECONDS_PER_DAY
        );
        const text = render('5Min', { bars });
        expect(text).toContain(
            'the bars end at 15:30 exchange time while the regular session closes at 16:00 exchange time'
        );
        expect(lineOf(text, 'Opening gap:')).toContain(
            `against the prior session's official close ${official?.close.toFixed(2)} (from the daily bars), `
        );
        expect(
            lineOf(render('5Min', { bars, dailyFailed: true }), 'Opening gap:')
        ).toContain(
            "against the prior session's last loaded bar, which ends at 15:30 exchange time, not its official close, "
        );
    });

    it('is absent with extended hours, on a 24/7 market and without bars', () => {
        expect(render('5Min', { includesExtendedHours: true })).not.toContain(
            SESSION_BLOCK_HEADER
        );
        expect(
            render('5Min', { session: CRYPTO_SESSION, assetClass: 'crypto' })
        ).not.toContain(SESSION_BLOCK_HEADER);
        expect(render('5Min', { bars: [] })).not.toContain(
            SESSION_BLOCK_HEADER
        );
    });
});

describe('the hourly reading', () => {
    it.each(['5Min', '15Min', '30Min'] as const)(
        '%s: prints the line ahead of the daily one and stores the same values',
        timeframe => {
            const { dynamic, higherTimeframe } = build(timeframe);
            const hourly = higherTimeframe?.hourly;
            const bars = aggregateBarsToHourly(barsOf(timeframe, OPEN_NOW), US);
            const expected = computeAnalysisTrend(
                bars,
                calculateIndicators(bars)
            );
            expect(expected).not.toBeNull();
            expect(hourly).toMatchObject({
                trend: expected?.trend,
                slopeAtr: expected?.slopeAtr,
                bars: bars.length,
            });
            const slope = expected?.slopeAtr ?? Number.NaN;
            const line = lineOf(dynamic, 'Hourly (built');
            expect(line).toBe(
                `Hourly (built from this chart's bars): trend ${expected?.trend} (EMA20 moved ${slope >= 0 ? '+' : ''}${slope.toFixed(2)} ATR(14) over the last 20 hourly bars), RSI(14) ${hourly?.rsi14?.toFixed(1)}. The last hourly bar can cover less than an hour.`
            );
            expect(dynamic.indexOf(line)).toBeLessThan(
                dynamic.indexOf('\nDaily trend:')
            );
        }
    );

    it('says not measurable under 40 hourly bars, never neutral', () => {
        const bars = barsOf('5Min', OPEN_NOW).slice(-200);
        const { dynamic, higherTimeframe } = build('5Min', { bars });
        const count = aggregateBarsToHourly(bars, US).length;
        expect(count).toBeLessThan(40);
        expect(higherTimeframe?.hourly).toMatchObject({
            trend: null,
            slopeAtr: null,
            bars: count,
        });
        expect(lineOf(dynamic, 'Hourly (built')).toContain(
            `trend Not measurable: the rule needs at least 40 hourly bars and a positive ATR(14); received ${count} bars, RSI(14) `
        );
    });

    it('leaves the RSI out when too few hourly bars give none', () => {
        const { dynamic, higherTimeframe } = build('5Min', {
            bars: barsOf('5Min', OPEN_NOW).slice(-60),
        });
        expect(higherTimeframe?.hourly?.rsi14).toBeNull();
        expect(lineOf(dynamic, 'Hourly (built')).toMatch(
            /received \d+ bars\. The last hourly bar/
        );
    });

    it('is printed and stored when the daily fetch failed', () => {
        const { dynamic, higherTimeframe } = build('5Min', {
            dailyFailed: true,
        });
        const withDaily = build('5Min');
        expect(higherTimeframe).toEqual({
            kind: 'daily',
            trend: null,
            slopeAtr: null,
            rsi14: null,
            closeVsMa50Pct: null,
            lastBarInProgress: false,
            bars: 0,
            alignment: null,
            hourly: withDaily.higherTimeframe?.hourly,
        });
        const start = dynamic.indexOf('### Higher Timeframe');
        expect(
            dynamic
                .slice(start, dynamic.indexOf(SESSION_BLOCK_HEADER))
                .trimEnd()
                .split('\n')
        ).toEqual([
            '### Higher Timeframe (computed, daily bars)',
            lineOf(withDaily.dynamic, 'Hourly (built'),
            'Daily trend: Not measurable: the rule needs at least 40 daily bars (EMA20 20 bars back), a positive ATR(14) and a positive close; received 0 bars. This is an absence of measurement, not an absence of a trend.',
            'Descriptive only: no daily trend is computed here; a remark on the daily picture is your own weak estimate from the moving averages and must be labelled as one. It does not change the top-level trend, the plan or the entry zone.',
        ]);
        expect(dynamic).not.toContain('- 52-week high ');
        expect(lineOf(dynamic, 'Opening gap:')).toContain(
            "chart's own ATR(14)"
        );
    });

    it('brings no block to an hourly chart whose daily fetch failed', () => {
        const { dynamic, higherTimeframe } = build('1Hour', {
            dailyFailed: true,
        });
        expect(higherTimeframe).toBeNull();
        expect(dynamic).not.toContain('### Higher Timeframe');
    });

    it.each(['1Hour', '4Hour', '1Day', '1Week'] as const)(
        '%s has none',
        timeframe => {
            const { dynamic, higherTimeframe } = build(timeframe);
            expect(higherTimeframe).not.toBeNull();
            expect('hourly' in (higherTimeframe ?? {})).toBe(false);
            expect(dynamic).not.toContain('Hourly (built');
        }
    );

    it('needs the session schedule', () => {
        const { dynamic, higherTimeframe } = build('5Min', { clock: false });
        expect(dynamic).toContain('Daily trend:');
        expect('hourly' in (higherTimeframe ?? {})).toBe(false);
        expect(dynamic).not.toContain('Hourly (built');
    });
});

describe('## Loaded Window', () => {
    it.each([
        ['5Min', /^## Loaded Window \(\d+ bars, ≈ 7 trading days\)$/],
        ['1Hour', /^## Loaded Window \(\d+ bars, ≈ 42 trading days\)$/],
        ['1Day', /^## Loaded Window \(\d+ bars, ≈ 24 months\)$/],
        ['1Week', /^## Loaded Window \(\d+ bars, ≈ 5 years\)$/],
    ] as const)('%s states how long the window is', (timeframe, heading) => {
        const text = render(timeframe);
        expect(lineOf(text, '## Loaded Window')).toMatch(heading);
        expect(text).not.toMatch(/Long-term Context|Period (?:High|Low)/);
    });

    const LINE = '- 52-week high ';
    const POSITION = '- 52-week position: ';

    /** The daily chart with its last close (and a bar around it) moved to `close`. */
    const closingAt = (close: number, bar: Partial<Bar> = {}): Bar[] => [
        ...STANDARD_DAILY.slice(0, -1),
        {
            ...STANDARD_DAILY[STANDARD_DAILY.length - 1],
            open: close,
            high: close,
            low: close,
            close,
            ...bar,
        },
    ];
    const dailyPosition = (bars: Bar[]): string =>
        lineOf(render('1Day', { bars, higher: false }), POSITION);
    /** The high and low of the year before the last bar, as printed. */
    const lastTime = STANDARD_DAILY[STANDARD_DAILY.length - 1].time;
    const priorYear = STANDARD_DAILY.slice(0, -1).filter(
        bar =>
            bar.time >=
            lastTime - FIFTY_TWO_WEEK_LOOKBACK_DAYS * SECONDS_PER_DAY
    );
    const yearHigh = Number(
        Math.max(...priorYear.map(bar => bar.high)).toFixed(2)
    );
    const yearLow = Number(
        Math.min(...priorYear.map(bar => bar.low)).toFixed(2)
    );
    const upTheRange = (share: number): number =>
        Number((yearLow + share * (yearHigh - yearLow)).toFixed(2));

    it('says how far up the 52-week range the price stands, right below the range', () => {
        const lines = render('1Day', {
            bars: closingAt(upTheRange(0.84)),
            higher: false,
        }).split('\n');
        const at = lines.findIndex(line => line.startsWith(LINE));
        expect(at).toBeGreaterThan(0);
        expect(lines[at + 1]).toBe(
            '- 52-week position: 84% of the way from the low up to the high (nearer the high)'
        );
    });

    it.each([
        [
            'below the middle',
            upTheRange(0.34),
            '34% of the way from the low up to the high (nearer the low)',
        ],
        [
            'in the middle',
            upTheRange(0.5),
            '50% of the way from the low up to the high (midway between the two)',
        ],
        ['on the high', yearHigh, 'at the 52-week high'],
        ['on the low', yearLow, 'at the 52-week low'],
        // The last bar belongs to the range, so a new extreme is the extreme.
        ['on a new high', yearHigh + 5, 'at the 52-week high'],
        ['on a new low', yearLow - 5, 'at the 52-week low'],
    ])('a daily close %s', (_, close, text) => {
        expect(dailyPosition(closingAt(close))).toBe(`${POSITION}${text}`);
    });

    it('prints no percentage for a daily close its own unusable bar leaves outside the range', () => {
        expect(dailyPosition(closingAt(yearHigh + 5, { open: 0 }))).toBe(
            `${POSITION}above the 52-week high`
        );
        expect(dailyPosition(closingAt(yearLow - 5, { open: 0 }))).toBe(
            `${POSITION}below the 52-week low`
        );
    });

    it('reads the weekly and the intraday chart too', () => {
        const inside =
            /^- 52-week position: (?:at the 52-week (?:high|low)|\d{1,3}% of the way from the low up to the high \((?:nearer the (?:high|low)|midway between the two)\))$/;
        expect(lineOf(render('1Week'), POSITION)).toMatch(inside);
        const weekly = barsOf('1Week', OPEN_NOW).slice(-51);
        expect(render('1Week', { bars: weekly })).not.toContain(POSITION);
        expect(render('5Min', { higher: false })).not.toContain(POSITION);
    });

    it('names the daily bars when an intraday price left their range', () => {
        const bars = barsOf('5Min', OPEN_NOW);
        const closing = (close: number): string =>
            lineOf(
                render('5Min', {
                    bars: [
                        ...bars.slice(0, -1),
                        { ...bars[bars.length - 1], close },
                    ],
                }),
                POSITION
            );
        expect(closing(1_000)).toBe(
            `${POSITION}above the 52-week high of the daily bars through 2026-12-22`
        );
        expect(closing(1)).toBe(
            `${POSITION}below the 52-week low of the daily bars through 2026-12-22`
        );
        const [high, low] = [
            ...lineOf(render('5Min'), LINE).matchAll(
                /(?:high|low) ([\d.]+) \(/g
            ),
        ].map(match => Number(match[1]));
        expect(closing(low + 0.84 * (high - low))).toBe(
            `${POSITION}84% of the way from the low up to the high (nearer the high)`
        );
    });

    it('tells the model to take the nearer extreme from that line alone', () => {
        expect(build('1Day').stable).toContain(
            'For a 52-week extreme quote the `52-week high` line when it is printed. Say which of the two extremes the price is nearer to only from the `52-week position` line, and never compare the two percentages of the `52-week high` line with each other. When these lines are not printed, say nothing about a 52-week range.'
        );
    });

    it('reads the 52-week range from the daily chart itself', () => {
        const year = STANDARD_DAILY.filter(
            bar =>
                bar.time >=
                STANDARD_DAILY.at(-1)!.time -
                    FIFTY_TWO_WEEK_LOOKBACK_DAYS * SECONDS_PER_DAY
        );
        const high = Math.max(...year.map(bar => bar.high));
        const low = Math.min(...year.map(bar => bar.low));
        const line = lineOf(render('1Day', { higher: false }), LINE);
        expect(line).toMatch(
            /^- 52-week high [\d.]+ \(\d{4}-\d\d-\d\d, price \d+\.\d\d% (?:above|below) it\) \/ low [\d.]+ \(\d{4}-\d\d-\d\d, price \d+\.\d\d% (?:above|below) it\)$/
        );
        expect(line).toContain(`high ${high.toFixed(2)} (`);
        expect(line).toContain(`low ${low.toFixed(2)} (`);
    });

    it('is left out of a daily chart with a shorter history', () => {
        const text = render('1Day', { bars: STANDARD_DAILY.slice(-200) });
        expect(text).toContain('## Loaded Window (200 bars');
        expect(text).not.toContain(LINE);
        expect(text).not.toContain(POSITION);
    });

    it('drops the distance, not the range, when the last close is unusable', () => {
        const last = STANDARD_DAILY[STANDARD_DAILY.length - 1];
        const line = (bars: Bar[]) =>
            lineOf(render('1Day', { bars, higher: false }), LINE);
        const head = STANDARD_DAILY.slice(0, -1);
        const expected = line(head).replace(/, price [^)]+ it/g, '');
        expect(expected).toMatch(
            /^- 52-week high [\d.]+ \([\d-]+\) \/ low [\d.]+ \([\d-]+\)$/
        );
        [Number.NaN, 0].forEach(close => {
            const bars = [...head, { ...last, close }];
            expect(line(bars)).toBe(expected);
            expect(dailyPosition(bars)).toBe('');
        });
    });

    it('names the weeks on a weekly chart', () => {
        expect(lineOf(render('1Week'), LINE)).toMatch(
            /\(week of \d{4}-\d\d-\d\d, .*\(week of /
        );
    });

    it('takes an intraday range from the daily bars and says through when', () => {
        expect(lineOf(render('5Min'), LINE)).toMatch(
            /; from daily bars through 2026-12-22$/
        );
        expect(render('5Min', { higher: false })).not.toContain(LINE);
    });

    it('says there is no data without bars', () => {
        expect(render('1Day', { bars: [], higher: false })).toContain(
            '## Loaded Window\n- No data available'
        );
    });
});

describe('news, schedule and fund context on every timeframe', () => {
    /** Weeks after the bars, so every last bar has ended. */
    const later = new Date('2027-01-04T15:00:00Z');
    const eventAt = (publishedAt: Date) => ({
        publishedAt,
        category: 'regulation' as const,
        sentiment: 'neutral' as const,
        impact: 'medium' as const,
        headline: 'Rule change',
    });
    const addedLines = (
        timeframe: Timeframe,
        context: RenderOptions['context']
    ): string[] => {
        const base = render(timeframe).split('\n');
        const text = render(timeframe, { context: { now: later, ...context } });
        expect(text).not.toMatch(/\bNaN\b|undefined|Infinity/);
        return text.split('\n').filter(line => !base.includes(line));
    };

    it.each(TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: events and schedule only add their own lines',
        ({ timeframe }) => {
            const last = barsOf(timeframe, OPEN_NOW).at(-1)!;
            expect(
                addedLines(timeframe, {
                    marketEvents: [eventAt(new Date(last.time * 1000))],
                    freshMarketEvents: [
                        eventAt(new Date('2027-01-02T10:30:00Z')),
                    ],
                    earningsDates: ['2027-01-05'],
                })
            ).toEqual([
                expect.stringMatching(/^## Market Events \(/),
                expect.stringMatching(
                    /^- 0 bars ago \(.*\): regulation, neutral, medium impact — "Rule change"$/
                ),
                '### After the last bar (not in the bars above)',
                '- 2027-01-02 10:30 UTC: regulation, neutral, medium impact — "Rule change"',
                '## Company Schedule',
                expect.stringMatching(
                    /^- Earnings report: 2027-01-05 \(Tuesday\)/
                ),
            ]);
        }
    );

    it.each(TIMEFRAMES.map(timeframe => ({ timeframe })))(
        '$timeframe: a fund adds its line and no schedule',
        ({ timeframe }) => {
            expect(
                addedLines(timeframe, {
                    earningsDates: ['2027-01-05'],
                    instrument: { kind: 'etf' },
                })
            ).toEqual([
                expect.stringMatching(/^This is an exchange-traded fund: /),
            ]);
        }
    );
});
