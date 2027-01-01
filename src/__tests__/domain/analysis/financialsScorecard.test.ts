import { describe, expect, it } from 'vitest';

import { computeFinancialsScorecard } from '@/domain/analysis/financialsScorecard';
import type {
    BalanceSheetRow,
    CashFlowGrowthRow,
    CashFlowRow,
    FinancialGrowthRow,
    FinancialsSnapshot,
    IncomeGrowthRow,
    IncomeStatementRow,
} from '@/domain/types';

// ─── Row factories (only the fields the scorer reads are meaningful) ──────────

const income = (o: Partial<IncomeStatementRow> = {}): IncomeStatementRow => ({
    fiscalYear: '2024',
    period: 'FY',
    date: '2024-12-31',
    revenue: null,
    grossProfit: null,
    operatingIncome: null,
    netIncome: null,
    ebitda: null,
    eps: null,
    epsDiluted: null,
    grossMargin: null,
    operatingMargin: null,
    netMargin: null,
    ...o,
});

const balance = (o: Partial<BalanceSheetRow> = {}): BalanceSheetRow => ({
    fiscalYear: '2024',
    period: 'FY',
    date: '2024-12-31',
    totalAssets: null,
    totalCurrentAssets: null,
    totalLiabilities: null,
    totalCurrentLiabilities: null,
    cashAndShortTermInvestments: null,
    totalDebt: null,
    netDebt: null,
    totalStockholdersEquity: null,
    currentRatio: null,
    ...o,
});

const cash = (o: Partial<CashFlowRow> = {}): CashFlowRow => ({
    fiscalYear: '2024',
    period: 'FY',
    date: '2024-12-31',
    operatingCashFlow: null,
    capitalExpenditure: null,
    freeCashFlow: null,
    dividendsPaid: null,
    fcfMargin: null,
    ...o,
});

const finGrowth = (
    o: Partial<FinancialGrowthRow> = {}
): FinancialGrowthRow => ({
    fiscalYear: '2024',
    period: 'FY',
    revenueGrowth: null,
    netIncomeGrowth: null,
    epsGrowth: null,
    freeCashFlowGrowth: null,
    operatingCashFlowGrowth: null,
    assetGrowth: null,
    debtGrowth: null,
    threeYRevenueGrowthPerShare: null,
    fiveYRevenueGrowthPerShare: null,
    tenYRevenueGrowthPerShare: null,
    ...o,
});

const incGrowth = (o: Partial<IncomeGrowthRow> = {}): IncomeGrowthRow => ({
    fiscalYear: '2024',
    period: 'FY',
    growthRevenue: null,
    growthNetIncome: null,
    growthEPS: null,
    growthOperatingIncome: null,
    ...o,
});

const cashGrowth = (o: Partial<CashFlowGrowthRow> = {}): CashFlowGrowthRow => ({
    fiscalYear: '2024',
    period: 'FY',
    growthOperatingCashFlow: null,
    growthFreeCashFlow: null,
    growthCapitalExpenditure: null,
    ...o,
});

const empty = (): FinancialsSnapshot => ({
    income: [],
    balance: [],
    cashFlow: [],
    incomeGrowth: [] as IncomeGrowthRow[],
    financialGrowth: [],
    cashFlowGrowth: [] as CashFlowGrowthRow[],
});

// ─── Empty snapshot — deterministic worst case ───────────────────────────────

describe('computeFinancialsScorecard — empty snapshot', () => {
    const card = computeFinancialsScorecard(empty());

    it('every axis is score 0 / grade F', () => {
        for (const axis of [
            card.growth,
            card.quality,
            card.solvency,
            card.cash,
        ]) {
            expect(axis.score).toBe(0);
            expect(axis.grade).toBe('F');
            expect(axis.signals).toEqual([]);
            expect(axis.insufficientData).toBe(true);
        }
    });

    it('every axis still emits its metrics with null values', () => {
        expect(card.growth.metrics).toHaveLength(5);
        expect(card.quality.metrics).toHaveLength(3);
        expect(card.solvency.metrics).toHaveLength(3);
        expect(card.cash.metrics).toHaveLength(5);
        for (const axis of [
            card.growth,
            card.quality,
            card.solvency,
            card.cash,
        ]) {
            for (const m of axis.metrics) expect(m.value).toBeNull();
        }
    });

    it('composite is score 0 / grade F with a deterministic summary', () => {
        expect(card.composite.score).toBe(0);
        expect(card.composite.grade).toBe('F');
        expect(card.composite.insufficientData).toBe(true);
        expect(typeof card.composite.summaryKo).toBe('string');
        expect(card.composite.summaryKo.length).toBeGreaterThan(0);
    });
});

// ─── Strong company — A/B composite, net_cash signal ─────────────────────────

describe('computeFinancialsScorecard — strong company', () => {
    const strong = (): FinancialsSnapshot => ({
        income: [
            income({
                revenue: 1000,
                netIncome: 250,
                netMargin: 25,
                operatingMargin: 30,
            }),
            income({ netMargin: 22 }),
        ],
        balance: [
            balance({
                currentRatio: 2.5,
                totalLiabilities: 300,
                totalAssets: 1000,
                netDebt: -200,
            }),
        ],
        cashFlow: [
            cash({
                fcfMargin: 25,
                freeCashFlow: 240,
                operatingCashFlow: 300,
                capitalExpenditure: -50,
            }),
            cash({ freeCashFlow: 200 }),
        ],
        incomeGrowth: [],
        financialGrowth: [
            finGrowth({
                revenueGrowth: 0.25,
                netIncomeGrowth: 0.3,
                epsGrowth: 0.28,
                freeCashFlowGrowth: 0.22,
                debtGrowth: -0.05,
            }),
            finGrowth({ revenueGrowth: 0.15 }),
        ],
        cashFlowGrowth: [],
    });

    const card = computeFinancialsScorecard(strong());

    it('composite grade is A or B', () => {
        expect(['A', 'B']).toContain(card.composite.grade);
    });

    it('solvency carries a net_cash signal when the provider figure is negative', () => {
        expect(card.solvency.signals.map(s => s.type)).toContain('net_cash');
    });

    it('quality carries earnings_quality_good (accruals >= 1)', () => {
        // OCF 300 / netIncome 250 = 1.2 >= 1
        expect(card.quality.signals.map(s => s.type)).toContain(
            'earnings_quality_good'
        );
    });

    it('growth has revenue_accel + operating_leverage signals', () => {
        const types = card.growth.signals.map(s => s.type);
        expect(types).toContain('revenue_accel'); // 0.25 > 0.15
        expect(types).toContain('operating_leverage'); // 0.3 > 0.25
    });

    it('cash carries fcf_solid', () => {
        expect(card.cash.signals.map(s => s.type)).toContain('fcf_solid');
    });
});

// ─── Partial data — only income populated ────────────────────────────────────

describe('computeFinancialsScorecard — only income', () => {
    const card = computeFinancialsScorecard({
        ...empty(),
        income: [income({ netMargin: 25, operatingMargin: 30 })],
    });

    it('quality > 0 while growth/solvency/cash stay 0', () => {
        expect(card.quality.score).toBeGreaterThan(0);
        expect(card.growth.score).toBe(0);
        expect(card.solvency.score).toBe(0);
        expect(card.cash.score).toBe(0);
    });
});

// ─── Growth band boundaries ──────────────────────────────────────────────────

describe('scoreGrowth — band boundaries + consistency', () => {
    const withRev = (g: number) =>
        computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: g })],
        }).growth.score;

    it('covers each growthBand tier', () => {
        // band: >=0.20→100, >=0.10→75, >=0.05→55, >=0→40, else 15
        // single metric present → avg = band; consistency: g>0 ⇒ 100, g<0 ⇒ 0
        expect(withRev(0.25)).toBe(Math.round(100 * 0.7 + 100 * 0.3)); // 100
        expect(withRev(0.15)).toBe(Math.round(75 * 0.7 + 100 * 0.3)); // 83
        expect(withRev(0.07)).toBe(Math.round(55 * 0.7 + 100 * 0.3)); // 69
        expect(withRev(0.0)).toBe(Math.round(40 * 0.7 + 0 * 0.3)); // 28 (0 is not >0 → consistency 0)
        expect(withRev(-0.1)).toBe(Math.round(15 * 0.7 + 0 * 0.3)); // 11
    });

    it('revenueGrowth == 0 → consistency 0 (not > 0)', () => {
        // band(0)=40, consistency: 0 is not >0 ⇒ 0
        expect(withRev(0)).toBe(Math.round(40 * 0.7 + 0 * 0.3));
    });

    it('growth_decline signal when revenueGrowth < 0', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: -0.2 })],
        });
        expect(card.growth.signals.map(s => s.type)).toContain(
            'growth_decline'
        );
    });

    it('no accel/leverage signals when prior row or fields missing', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.1 })],
        });
        const types = card.growth.signals.map(s => s.type);
        expect(types).not.toContain('revenue_accel');
        expect(types).not.toContain('operating_leverage');
    });

    it('metrics scaled to percent (×100) and null when absent', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [
                finGrowth({ revenueGrowth: 0.2, netIncomeGrowth: null }),
            ],
        });
        const rev = card.growth.metrics.find(m => m.labelKo.includes('매출'));
        expect(rev?.value).toBeCloseTo(20);
        expect(rev?.unit).toBe('pct');
        const ni = card.growth.metrics.find(m => m.labelKo.includes('순이익'));
        expect(ni?.value).toBeNull();
    });
});

// ─── Quality: margin bands, trend, accruals ──────────────────────────────────

describe('scoreQuality — margin bands / trend / accruals', () => {
    it('covers each marginBand tier', () => {
        const score = (m: number) =>
            computeFinancialsScorecard({
                ...empty(),
                income: [income({ netMargin: m, operatingMargin: m })],
            }).quality.score;
        // No prev (no trend), no accruals → clamp(base)
        expect(score(25)).toBe(100); // >=20
        expect(score(15)).toBe(75); // >=12
        expect(score(8)).toBe(55); // >=6
        expect(score(2)).toBe(40); // >=0
        expect(score(-5)).toBe(15); // <0
    });

    it('margin trend up adds +15 and emits margin_expansion', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 15, operatingMargin: 15 }),
                income({ netMargin: 10 }),
            ],
        });
        // base 75, +15 trend = 90
        expect(card.quality.score).toBe(90);
        expect(card.quality.signals.map(s => s.type)).toContain(
            'margin_expansion'
        );
    });

    it('margin trend down subtracts 15 and emits margin_contraction', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 15, operatingMargin: 15 }),
                income({ netMargin: 20 }),
            ],
        });
        expect(card.quality.score).toBe(60); // 75 - 15
        expect(card.quality.signals.map(s => s.type)).toContain(
            'margin_contraction'
        );
    });

    it('accruals >= 1 adds +20 and emits earnings_quality_good', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 8, operatingMargin: 8, netIncome: 100 }),
            ],
            cashFlow: [cash({ operatingCashFlow: 120 })], // 1.2
        });
        // base 55 + accruals 20 = 75
        expect(card.quality.score).toBe(75);
        expect(card.quality.signals.map(s => s.type)).toContain(
            'earnings_quality_good'
        );
        const acc = card.quality.metrics.find(m => m.unit === 'ratio');
        expect(acc?.value).toBeCloseTo(1.2);
    });

    it('accruals < 0.8 subtracts 20 and emits accrual_warning', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 8, operatingMargin: 8, netIncome: 100 }),
            ],
            cashFlow: [cash({ operatingCashFlow: 70 })], // 0.7
        });
        expect(card.quality.score).toBe(35); // 55 - 20
        expect(card.quality.signals.map(s => s.type)).toContain(
            'accrual_warning'
        );
    });

    it('0.8 <= accruals < 1 has no accrual delta and no signal', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 8, operatingMargin: 8, netIncome: 100 }),
            ],
            cashFlow: [cash({ operatingCashFlow: 90 })], // 0.9
        });
        expect(card.quality.score).toBe(55); // unchanged
        const types = card.quality.signals.map(s => s.type);
        expect(types).not.toContain('earnings_quality_good');
        expect(types).not.toContain('accrual_warning');
    });

    it('accruals null when netIncome is 0 (denominator 0)', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 8, operatingMargin: 8, netIncome: 0 }),
            ],
            cashFlow: [cash({ operatingCashFlow: 90 })],
        });
        const acc = card.quality.metrics.find(m => m.unit === 'ratio');
        expect(acc?.value).toBeNull();
        expect(card.quality.score).toBe(55); // no accrual delta
    });

    // Margins are fixed at 8 (base 55) and there is no prior row, so the ratio alone moves the
    // score. The ratio is read only against a profit.
    it.each([
        // net income, operating cash flow, metric, signals, score
        [-40, -50, null, [], 55],
        [-40, 0, null, [], 55],
        [-40, 50, null, [], 55],
        [-40, null, null, [], 55],
        [0, -50, null, [], 55],
        [0, 0, null, [], 55],
        [0, 50, null, [], 55],
        [0, null, null, [], 55],
        [40, -50, -1.25, ['accrual_warning'], 35],
        [40, 0, 0, ['accrual_warning'], 35],
        [40, 50, 1.25, ['earnings_quality_good'], 75],
        [40, null, null, [], 55],
    ] as const)(
        'net income %s with operating cash flow %s → ratio %s, signals %j, score %s',
        (netIncome, operatingCashFlow, value, signals, score) => {
            const { quality } = computeFinancialsScorecard({
                ...empty(),
                income: [
                    income({ netMargin: 8, operatingMargin: 8, netIncome }),
                ],
                cashFlow: [cash({ operatingCashFlow })],
            });

            expect(quality.metrics.find(m => m.id === 'accrualRatio')).toEqual({
                id: 'accrualRatio',
                labelKo: '순이익 대비 영업현금',
                value,
                unit: 'ratio',
            });
            expect(quality.signals.map(s => s.type)).toEqual(signals);
            expect(quality.score).toBe(score);
        }
    );
});

// ─── Solvency: currentRatio / debtRatio bands, net cash, debt rising ─────────

describe('scoreSolvency — bands / net cash / debt rising', () => {
    const crScore = (cr: number) =>
        computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: cr })],
        }).solvency.score;

    it('covers each currentRatioBand tier (debtRatio absent)', () => {
        // only currentRatio present → avg = currentRatioBand
        expect(crScore(2)).toBe(100); // >=2
        expect(crScore(1.6)).toBe(80); // >=1.5
        expect(crScore(1.2)).toBe(55); // >=1
        expect(crScore(0.9)).toBe(35); // >=0.8
        expect(crScore(0.5)).toBe(15); // else
    });

    it('covers each debtRatioBand tier (currentRatio absent)', () => {
        const drScore = (liab: number) =>
            computeFinancialsScorecard({
                ...empty(),
                balance: [
                    balance({ totalLiabilities: liab, totalAssets: 100 }),
                ],
            }).solvency.score;
        expect(drScore(40)).toBe(100); // 0.4 <=0.4
        expect(drScore(55)).toBe(75); // 0.55 <=0.55
        expect(drScore(70)).toBe(50); // 0.70 <=0.7
        expect(drScore(85)).toBe(30); // 0.85 <=0.85
        expect(drScore(95)).toBe(15); // else
    });

    it('debtRatio null when totalAssets is 0', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            balance: [
                balance({
                    currentRatio: 2,
                    totalLiabilities: 50,
                    totalAssets: 0,
                }),
            ],
        });
        // debtRatioBand null → avg = currentRatioBand only = 100
        expect(card.solvency.score).toBe(100);
        const dr = card.solvency.metrics.find(m =>
            m.labelKo.includes('부채비율')
        );
        expect(dr?.value).toBeNull();
    });

    it('net cash bonus +15 and net_cash signal when only a negative netDebt is known', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 1.2, netDebt: -10 })],
        });
        // base 55 + 15 = 70
        expect(card.solvency.score).toBe(70);
        expect(card.solvency.signals.map(s => s.type)).toContain('net_cash');
    });

    it('debt rising penalty -10 and debt_rising signal when debtGrowth > 0.10', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 1.2 })],
            financialGrowth: [finGrowth({ debtGrowth: 0.2 })],
        });
        // base 55 - 10 = 45
        expect(card.solvency.score).toBe(45);
        expect(card.solvency.signals.map(s => s.type)).toContain('debt_rising');
    });

    it('no debt_rising when debtGrowth <= 0.10', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 1.2 })],
            financialGrowth: [finGrowth({ debtGrowth: 0.05 })],
        });
        expect(card.solvency.signals.map(s => s.type)).not.toContain(
            'debt_rising'
        );
        expect(card.solvency.score).toBe(55);
    });

    it.each([
        // case, total debt, cash and short-term investments, provider net debt,
        // metric value, net cash, score (base 55 from the current ratio alone)
        ['counted: net cash the provider misses', 143, 265, 87, -122, true, 70],
        ['counted: net debt', 124, 62, 81, 62, false, 55],
        ['counted: exactly zero', 65, 65, 12, 0, false, 55],
        ['cash zero-filled: provider net cash', 10, 0, -30, -30, true, 70],
        ['debt zero-filled: provider net debt', 0, 50, 20, 20, false, 55],
        ['provider figure missing', 40, 65, null, -25, true, 70],
        ['only the provider figure, zero', null, null, 0, 0, false, 55],
        ['nothing known', null, 65, null, null, false, 55],
    ] as const)(
        'the net_cash signal and the netDebt metric read one figure: %s',
        (_case, totalDebt, cashAndSti, netDebt, value, isNetCash, score) => {
            const { solvency } = computeFinancialsScorecard({
                ...empty(),
                balance: [
                    balance({
                        currentRatio: 1.2,
                        totalDebt,
                        cashAndShortTermInvestments: cashAndSti,
                        netDebt,
                    }),
                ],
            });

            expect(solvency.metrics.find(m => m.id === 'netDebt')).toEqual({
                id: 'netDebt',
                labelKo: '순부채',
                value,
                unit: 'usd',
            });
            expect(solvency.signals.map(s => s.type)).toEqual(
                isNetCash ? ['net_cash'] : []
            );
            expect(solvency.score).toBe(score);
        }
    );

    it('reads net cash from the latest balance row only', () => {
        const { solvency } = computeFinancialsScorecard({
            ...empty(),
            balance: [
                balance({ currentRatio: 1.2, netDebt: 5 }),
                balance({ currentRatio: 1.2, netDebt: -10 }),
            ],
        });

        expect(solvency.signals).toEqual([]);
        expect(solvency.score).toBe(55);
    });

    it('netDebt metric carries usd unit', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 1.2, netDebt: 500 })],
        });
        const nd = card.solvency.metrics.find(m => m.unit === 'usd');
        expect(nd?.value).toBe(500);
    });
});

// ─── Cash: fcfMargin / conversion bands, positiveRatio, capex, fcf signals ───

describe('scoreCash — bands / positiveRatio / capex / fcf signals', () => {
    it('covers each fcfMarginBand tier (only fcfMargin present, no non-null fcf rows)', () => {
        const score = (m: number) =>
            computeFinancialsScorecard({
                ...empty(),
                cashFlow: [cash({ fcfMargin: m })],
            }).cash.score;
        // freeCashFlow null on the only row → no non-null fcf rows → positiveRatio
        // metric is null (excluded), conversion null → base = fcfMarginBand alone.
        expect(score(25)).toBe(100); // >=20
        expect(score(15)).toBe(75); // >=10
        expect(score(8)).toBe(55); // >=5
        expect(score(2)).toBe(40); // >=0
        expect(score(-5)).toBe(15); // <0
    });

    it('positiveRatio is a real 0 when an fcf row exists but is not positive', () => {
        // freeCashFlow 0 (non-null, not >0) → fcfRows.length 1 → positiveRatio 0 counts
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 25, freeCashFlow: 0 })],
        });
        // conversion null (ocf null). base = avg([100, 0]) = 50
        expect(card.cash.score).toBe(50);
    });

    it('covers each conversionBand tier', () => {
        // fcfMargin null, fcf>0 (positiveRatio 100), conversion = fcf/ocf
        const score = (fcf: number, ocf: number) =>
            computeFinancialsScorecard({
                ...empty(),
                cashFlow: [cash({ freeCashFlow: fcf, operatingCashFlow: ocf })],
            }).cash.score;
        // base = avg([positiveRatio(100), convBand]) since fcfMargin null
        expect(score(80, 100)).toBe(Math.round((100 + 100) / 2)); // 0.8 →100
        expect(score(60, 100)).toBe(Math.round((100 + 75) / 2)); // 0.6 →75
        expect(score(40, 100)).toBe(Math.round((100 + 50) / 2)); // 0.4 →50
        expect(score(10, 100)).toBe(Math.round((100 + 30) / 2)); // >=0 →30
    });

    it('conversion < 0 band (negative fcf)', () => {
        // fcf < 0 → positiveRatio 0, conversion negative → band 10
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ freeCashFlow: -10, operatingCashFlow: 100 })],
        });
        // base = avg([positiveRatio(0), 10]) = 5
        expect(card.cash.score).toBe(5);
        expect(card.cash.signals.map(s => s.type)).toContain('fcf_negative');
    });

    it('conversion null when operatingCashFlow is 0', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [
                cash({ fcfMargin: 20, freeCashFlow: 5, operatingCashFlow: 0 }),
            ],
        });
        const conv = card.cash.metrics.find(m => m.labelKo.includes('전환'));
        expect(conv?.value).toBeNull();
    });

    it('positiveRatio across multiple rows', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [
                cash({ freeCashFlow: 10 }),
                cash({ freeCashFlow: -5 }),
                cash({ freeCashFlow: 20 }),
                cash({ freeCashFlow: null }),
            ],
        });
        // 2 of 3 non-null positive → positiveRatio ≈ 66.67; latest fcf 10 > 0 → fcf_solid
        expect(card.cash.signals.map(s => s.type)).toContain('fcf_solid');
        expect(card.cash.score).toBeGreaterThan(0);
    });

    it('capex heavy penalty -10 and capex_heavy signal when intensity > 0.15', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [income({ revenue: 1000 })],
            cashFlow: [
                cash({
                    fcfMargin: 25,
                    freeCashFlow: 200,
                    operatingCashFlow: 400,
                    capitalExpenditure: -200,
                }),
            ],
        });
        // capex intensity = 200/1000 = 0.2 > 0.15
        expect(card.cash.signals.map(s => s.type)).toContain('capex_heavy');
        const ci = card.cash.metrics.find(m => m.labelKo.includes('설비'));
        expect(ci?.value).toBeCloseTo(0.2);
    });

    it('no capex_heavy when intensity <= 0.15', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [income({ revenue: 1000 })],
            cashFlow: [
                cash({
                    fcfMargin: 25,
                    freeCashFlow: 200,
                    operatingCashFlow: 400,
                    capitalExpenditure: -50,
                }),
            ],
        });
        expect(card.cash.signals.map(s => s.type)).not.toContain('capex_heavy');
    });

    it('capex intensity null when revenue absent', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [
                cash({
                    fcfMargin: 25,
                    freeCashFlow: 200,
                    operatingCashFlow: 400,
                    capitalExpenditure: -200,
                }),
            ],
        });
        const ci = card.cash.metrics.find(m => m.labelKo.includes('설비'));
        expect(ci?.value).toBeNull();
        expect(card.cash.signals.map(s => s.type)).not.toContain('capex_heavy');
    });
});

// ─── Composite summary determinism ───────────────────────────────────────────

describe('composite summaryKo', () => {
    it('mentions top axis (우수) and bottom axis (주의) in Korean', () => {
        const card = computeFinancialsScorecard({
            income: [
                income({
                    revenue: 1000,
                    netIncome: 250,
                    netMargin: 25,
                    operatingMargin: 30,
                }),
            ],
            balance: [
                balance({
                    currentRatio: 0.5,
                    totalLiabilities: 95,
                    totalAssets: 100,
                }),
            ],
            cashFlow: [
                cash({
                    fcfMargin: 25,
                    freeCashFlow: 240,
                    operatingCashFlow: 300,
                }),
            ],
            incomeGrowth: [],
            financialGrowth: [],
            cashFlowGrowth: [],
        });
        expect(card.composite.summaryKo).toContain('우수');
        expect(card.composite.summaryKo).toContain('주의');
    });

    it('is deterministic for identical input', () => {
        const snap = empty();
        expect(computeFinancialsScorecard(snap).composite.summaryKo).toBe(
            computeFinancialsScorecard(snap).composite.summaryKo
        );
    });

    // buildSummaryKo tie fix: top and bottom must be DIFFERENT axes even when
    // every axis collapses to the same score/grade.
    it('all-F (empty) snapshot names two different axes (top !== bottom)', () => {
        const summary = computeFinancialsScorecard(empty()).composite.summaryKo;
        // All axes are unscored, yet the two named axes still differ.
        expect(summary).toBe('성장성 자료 부족, 수익성 자료 부족');
    });

    it('all-equal-score axes still resolve to two distinct axes', () => {
        // Symmetric snapshot where each axis lands on the same score band.
        const snap: FinancialsSnapshot = {
            ...empty(),
            income: [income({ netMargin: 25, operatingMargin: 25 })], // quality 100
            balance: [balance({ currentRatio: 2 })], // solvency 100
            cashFlow: [cash({ fcfMargin: 25 })], // cash 100
            financialGrowth: [
                finGrowth({
                    revenueGrowth: 0.25,
                    netIncomeGrowth: 0.25,
                    epsGrowth: 0.25,
                    freeCashFlowGrowth: 0.25,
                }),
            ], // growth 100
        };
        const card = computeFinancialsScorecard(snap);
        const summary = card.composite.summaryKo;
        const top = summary.split(' 우수')[0];
        const bottom = summary.split(', ')[1].split(' 주의')[0];
        expect(top).not.toBe(bottom);
    });

    it('ranks by score, not grade, when two axes share a grade', () => {
        // Two axes are both grade A but with different scores; the higher score
        // must win 우수 and a lower-score axis must take 주의.
        const snap: FinancialsSnapshot = {
            ...empty(),
            income: [income({ netMargin: 25, operatingMargin: 25 })], // quality 100 (A)
            financialGrowth: [
                finGrowth({
                    revenueGrowth: 0.21,
                    netIncomeGrowth: 0.21,
                    epsGrowth: 0.21,
                    freeCashFlowGrowth: 0.21,
                }),
            ], // growth 100 (A) but solvency/cash are 0/F
        };
        const card = computeFinancialsScorecard(snap);
        // top must be one of the high scorers; bottom one of the 0-score axes.
        // solvency and cash have no data, so they are not ranked.
        expect(card.composite.summaryKo).toBe('성장성 우수(A), 수익성 주의(A)');
    });
});

// ─── equality-neutral margin trend ────────────────────────────────────────────
//
// When latest netMargin === prev netMargin the scorecard must emit NO trend
// signal (neither margin_expansion nor margin_contraction) and apply 0 delta.
// Before the fix, `<=` covered equality causing a spurious −15 penalty and
// a margin_contraction signal.

describe('scoreQuality — margin-tie is neutral (no signal, no delta)', () => {
    it('equal netMargin yields no margin signal and no ±15 delta', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [
                income({ netMargin: 15, operatingMargin: 15 }),
                income({ netMargin: 15 }), // tie
            ],
        });
        // base avg(marginBand(15), marginBand(15)) = avg(75, 75) = 75; no delta
        expect(card.quality.score).toBe(75);
        const types = card.quality.signals.map(s => s.type);
        expect(types).not.toContain('margin_contraction');
        expect(types).not.toContain('margin_expansion');
    });

    it('tie with null prev is treated as no-trend (noContribution)', () => {
        // Only one income row → prev is undefined → no trend contribution.
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [income({ netMargin: 15, operatingMargin: 15 })],
        });
        expect(card.quality.score).toBe(75);
        const types = card.quality.signals.map(s => s.type);
        expect(types).not.toContain('margin_contraction');
        expect(types).not.toContain('margin_expansion');
    });
});

// ─── B9: incomeGrowth & cashFlowGrowth are genuinely used ─────────────────────

describe('scoreGrowth — incomeGrowth participation (B9)', () => {
    it('incomeGrowth influences the growth score (blended when present)', () => {
        const withoutIncome = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.25 })],
        }).growth.score;

        // Strong financialGrowth but WEAK incomeGrowth should pull the score down.
        const withWeakIncome = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.25 })],
            incomeGrowth: [incGrowth({ growthRevenue: -0.2 })],
        }).growth.score;

        expect(withWeakIncome).toBeLessThan(withoutIncome);
    });

    it('exposes the operating-income growth metric from incomeGrowth', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.1 })],
            incomeGrowth: [incGrowth({ growthOperatingIncome: 0.3 })],
        });
        const opMetric = card.growth.metrics.find(m =>
            m.labelKo.includes('영업이익')
        );
        expect(opMetric?.value).toBeCloseTo(30); // ×100 percent
    });

    it('emits operating_income_growth signal when operating income grows >10%', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.1 })],
            incomeGrowth: [incGrowth({ growthOperatingIncome: 0.2 })],
        });
        expect(card.growth.signals.map(s => s.type)).toContain(
            'operating_income_growth'
        );
    });

    it('absent incomeGrowth leaves the core growth score unchanged', () => {
        // Regression guard: the blend must be a no-op when incomeGrowth is empty.
        const score = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.15 })],
        }).growth.score;
        expect(score).toBe(Math.round(75 * 0.7 + 100 * 0.3)); // 83, original formula
    });
});

describe('scoreCash — cashFlowGrowth participation (B9)', () => {
    it('cashFlowGrowth influences the cash score (blended when present)', () => {
        const base = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 25, freeCashFlow: 100 })],
        }).cash.score;

        const withWeakGrowth = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 25, freeCashFlow: 100 })],
            cashFlowGrowth: [cashGrowth({ growthFreeCashFlow: -0.3 })],
        }).cash.score;

        expect(withWeakGrowth).toBeLessThan(base);
    });

    it('exposes FCF and OCF growth metrics from cashFlowGrowth', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 25 })],
            cashFlowGrowth: [
                cashGrowth({
                    growthFreeCashFlow: 0.2,
                    growthOperatingCashFlow: 0.15,
                }),
            ],
        });
        const fcfG = card.cash.metrics.find(m => m.labelKo === 'FCF 성장률');
        const ocfG = card.cash.metrics.find(m =>
            m.labelKo.includes('영업현금흐름')
        );
        expect(fcfG?.value).toBeCloseTo(20);
        expect(ocfG?.value).toBeCloseTo(15);
    });

    it('emits fcf_growth signal when FCF grows >10%', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 25, freeCashFlow: 100 })],
            cashFlowGrowth: [cashGrowth({ growthFreeCashFlow: 0.2 })],
        });
        expect(card.cash.signals.map(s => s.type)).toContain('fcf_growth');
    });

    it('absent cashFlowGrowth leaves the core cash score unchanged', () => {
        const score = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 15 })],
        }).cash.score;
        expect(score).toBe(75); // fcfMarginBand(15)=75, no other metrics
    });
});

describe('computeFinancialsScorecard — stable identifiers', () => {
    it('gives every metric a stable id, unique within its axis', () => {
        const card = computeFinancialsScorecard(empty());
        const axes = [card.growth, card.quality, card.solvency, card.cash];
        for (const axis of axes) {
            const ids = axis.metrics.map(m => m.id);
            expect(
                ids.every(id => typeof id === 'string' && id.length > 0)
            ).toBe(true);
            expect(new Set(ids).size).toBe(ids.length);
        }
        expect(card.growth.metrics.map(m => m.id)).toEqual([
            'revenueGrowth',
            'netIncomeGrowth',
            'epsGrowth',
            'fcfGrowth',
            'operatingIncomeGrowth',
        ]);
        expect(card.cash.metrics.map(m => m.id)).toEqual([
            'fcfMargin',
            'fcfConversion',
            'capexIntensity',
            'fcfGrowth',
            'operatingCashFlowGrowth',
        ]);
    });

    it('picks the highest-scoring axis as strongest', () => {
        const { composite } = computeFinancialsScorecard({
            ...empty(),
            income: [income({ netMargin: 25, operatingMargin: 25 })],
        });
        expect(composite.strongestAxis).toBe('quality');
        expect(composite.weakestAxis).toBe('growth');
    });

    it('breaks exact ties in the stable axis order (growth, quality, solvency, cash)', () => {
        const { composite } = computeFinancialsScorecard(empty());
        expect(composite.strongestAxis).toBe('growth');
        expect(composite.weakestAxis).toBe('quality');
    });

    it('names the same strongest and weakest axes as summaryKo', () => {
        const LABEL = {
            growth: '성장성',
            quality: '수익성',
            solvency: '안정성',
            cash: '현금창출력',
        } as const;
        const qualityLed: FinancialsSnapshot = {
            ...empty(),
            income: [income({ netMargin: 25, operatingMargin: 25 })],
        };
        for (const snap of [empty(), qualityLed]) {
            const { composite } = computeFinancialsScorecard(snap);
            expect(composite.strongestAxis).not.toBe(composite.weakestAxis);
            expect(
                composite.summaryKo.startsWith(
                    `${LABEL[composite.strongestAxis]} `
                )
            ).toBe(true);
            expect(composite.summaryKo).toContain(
                `, ${LABEL[composite.weakestAxis]} `
            );
        }
    });
});

// ─── Missing data is not scored as worst ─────────────────────────────────────

describe('computeFinancialsScorecard — an axis without base metrics', () => {
    const unscored = {
        score: 0,
        grade: 'F',
        signals: [],
        insufficientData: true,
    };

    it('growth: rows present but every growth band null', () => {
        const { growth } = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [
                finGrowth({ debtGrowth: 0.2 }),
                finGrowth({ revenueGrowth: 0.3 }),
            ],
            incomeGrowth: [incGrowth()],
        });
        expect(growth).toMatchObject(unscored);
    });

    it('quality: no margins, so no accrual signal either', () => {
        const { quality } = computeFinancialsScorecard({
            ...empty(),
            income: [income({ netIncome: 100 })],
            cashFlow: [cash({ operatingCashFlow: 120 })],
        });
        expect(quality).toMatchObject(unscored);
    });

    it('solvency: no ratios, so no net-cash or debt signal either', () => {
        const { solvency } = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ netDebt: -10 })],
            financialGrowth: [finGrowth({ debtGrowth: 0.2 })],
        });
        expect(solvency).toMatchObject(unscored);
    });

    it('cash: nothing to score, so no capex signal either', () => {
        const { cash: axis } = computeFinancialsScorecard({
            ...empty(),
            income: [income({ revenue: 1000 })],
            cashFlow: [cash({ capitalExpenditure: -500 })],
            cashFlowGrowth: [cashGrowth()],
        });
        expect(axis).toMatchObject(unscored);
    });

    it('omits the flag entirely on a scored axis and composite', () => {
        const card = computeFinancialsScorecard({
            ...empty(),
            income: [income({ netMargin: 25 })],
        });
        expect(card.quality).not.toHaveProperty('insufficientData');
        expect(card.composite).not.toHaveProperty('insufficientData');
    });
});

describe('computeFinancialsScorecard — revenue missing at the provider', () => {
    // Revenue, margins and EPS are null; net income, operating income and cash
    // flow are reported.
    const card = computeFinancialsScorecard({
        income: [
            income({ netIncome: 450, operatingIncome: 430 }),
            income({ netIncome: 340, operatingIncome: 330 }),
        ],
        balance: [
            balance({
                currentRatio: 2.4,
                totalLiabilities: 27,
                totalAssets: 100,
                netDebt: -500,
            }),
        ],
        cashFlow: [
            cash({ operatingCashFlow: 730, freeCashFlow: 370 }),
            cash({ operatingCashFlow: 440, freeCashFlow: 190 }),
        ],
        incomeGrowth: [
            incGrowth({ growthNetIncome: 0.3, growthOperatingIncome: 0.33 }),
        ],
        financialGrowth: [
            finGrowth({ netIncomeGrowth: 0.3, freeCashFlowGrowth: 0.9 }),
        ],
        cashFlowGrowth: [
            cashGrowth({
                growthOperatingCashFlow: 0.65,
                growthFreeCashFlow: 0.9,
            }),
        ],
    });

    it('does not score quality', () => {
        expect(card.quality.insufficientData).toBe(true);
        expect(card.quality.signals).toEqual([]);
    });

    it('scores the other three axes from what is there', () => {
        // growth: no revenueGrowth, so the band average (100) with no
        // consistency term, blended with the income band (100).
        expect([card.growth.score, card.growth.grade]).toEqual([100, 'A']);
        expect([card.solvency.score, card.solvency.grade]).toEqual([100, 'A']);
        // cash: avg(positive share 100, conversion 370/730 → 50) = 75,
        // blended with the cash-growth band 100 at 0.15 = 78.75.
        expect([card.cash.score, card.cash.grade]).toEqual([79, 'B']);
    });

    it('averages the composite over the three scored axes', () => {
        expect(card.composite).toEqual({
            score: 93,
            grade: 'A',
            summaryKo: '성장성 우수(A), 현금창출력 주의(B)',
            strongestAxis: 'growth',
            weakestAxis: 'cash',
        });
    });
});

describe('computeFinancialsScorecard — partial growth data', () => {
    it('growth: band average alone when no row reports revenue growth', () => {
        const { growth } = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ netIncomeGrowth: 0.15 })],
        });
        expect(growth.score).toBe(75);
    });

    it('growth: an all-null income-growth row does not pull the blend to 0', () => {
        const { growth } = computeFinancialsScorecard({
            ...empty(),
            financialGrowth: [finGrowth({ revenueGrowth: 0.15 })],
            incomeGrowth: [incGrowth()],
        });
        expect(growth.score).toBe(83);
    });

    it('growth: the income band is the base when financial growth has none', () => {
        const { growth } = computeFinancialsScorecard({
            ...empty(),
            incomeGrowth: [incGrowth({ growthOperatingIncome: 0.15 })],
        });
        expect(growth.score).toBe(75);
        expect(growth).not.toHaveProperty('insufficientData');
        expect(growth.signals.map(s => s.type)).toEqual([
            'operating_income_growth',
        ]);
    });

    it('cash: an all-null cash-growth row does not pull the blend to 0', () => {
        const { cash: axis } = computeFinancialsScorecard({
            ...empty(),
            cashFlow: [cash({ fcfMargin: 15 })],
            cashFlowGrowth: [cashGrowth()],
        });
        expect(axis.score).toBe(75);
    });

    it('cash: the growth band is the base when the level metrics are all null', () => {
        const { cash: axis } = computeFinancialsScorecard({
            ...empty(),
            cashFlowGrowth: [cashGrowth({ growthOperatingCashFlow: 0.15 })],
        });
        expect(axis.score).toBe(75);
        expect(axis).not.toHaveProperty('insufficientData');
    });
});

describe('computeFinancialsScorecard — composite over scored axes', () => {
    it('one scored axis: it is the composite, the other name is unscored', () => {
        const { composite } = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 0.5 })],
        });
        expect(composite).toEqual({
            score: 15,
            grade: 'F',
            summaryKo: '안정성 우수(F), 성장성 자료 부족',
            strongestAxis: 'solvency',
            weakestAxis: 'growth',
        });
    });

    it('a scored axis at 0 still ranks above an unscored one', () => {
        const { composite } = computeFinancialsScorecard({
            ...empty(),
            balance: [balance({ currentRatio: 0.5 })],
            financialGrowth: [finGrowth({ debtGrowth: 0.2 })],
        });
        expect(composite.strongestAxis).toBe('solvency');
    });

    it('no scored axis: placeholder values and the flag', () => {
        expect(computeFinancialsScorecard(empty()).composite).toEqual({
            score: 0,
            grade: 'F',
            summaryKo: '성장성 자료 부족, 수익성 자료 부족',
            strongestAxis: 'growth',
            weakestAxis: 'quality',
            insufficientData: true,
        });
    });
});
