import { describe, expect, it } from 'vitest';
import { validateMarketWrapInput } from '@/domain/marketWrap/validateMarketWrapInput';
import {
    EXPECTATION_WITH_FIGURES,
    KR_PREOPEN_INPUT,
    KR_WRAP_INPUT,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

describe('validateMarketWrapInput', () => {
    it('accepts the U.S. and Korean fixtures', () => {
        expect(validateMarketWrapInput(WRAP_INPUT)).toEqual([]);
        expect(validateMarketWrapInput(PREOPEN_INPUT)).toEqual([]);
        expect(validateMarketWrapInput(KR_WRAP_INPUT)).toEqual([]);
        expect(validateMarketWrapInput(KR_PREOPEN_INPUT)).toEqual([]);
    });

    it('rejects Korean-only fields on a U.S. close input, market absent or us', () => {
        const withKr = {
            ...WRAP_INPUT,
            fx: [],
            investorFlows: [],
            usOvernight: { summary: null, rows: [] },
            futures: [],
        };
        expect(validateMarketWrapInput(withKr).map(p => p.field)).toEqual([
            'fx',
            'investorFlows',
            'usOvernight',
            'futures',
        ]);
        expect(
            validateMarketWrapInput({ ...withKr, market: 'us' })
        ).toHaveLength(4);
    });

    it('rejects Korean-only fields on a U.S. pre-open input but allows its futures', () => {
        const problems = validateMarketWrapInput({
            ...PREOPEN_INPUT,
            fx: [],
        });
        expect(problems.map(p => p.field)).toEqual(['fx']);
    });

    it('needs an index row for a Korean close', () => {
        const problems = validateMarketWrapInput({
            ...KR_WRAP_INPUT,
            indices: [],
        });
        expect(problems).toEqual([
            {
                field: 'indices',
                reason: 'A Korean wrap-up needs at least one index row (코스피).',
                kind: 'missing_data',
            },
        ]);
    });

    it('tells a programmer error from missing day data by kind', () => {
        const kinds = (input: Parameters<typeof validateMarketWrapInput>[0]) =>
            validateMarketWrapInput(input).map(p => p.kind);
        expect(kinds({ ...WRAP_INPUT, fx: [] })).toEqual(['invalid_input']);
        expect(
            kinds({
                ...WRAP_INPUT,
                expectations: [{ ...EXPECTATION_WITH_FIGURES, estimate: ' ' }],
            })
        ).toEqual(['invalid_input']);
        expect(kinds({ ...KR_WRAP_INPUT, indices: [] })).toEqual([
            'missing_data',
        ]);
        expect(
            kinds({
                ...KR_PREOPEN_INPUT,
                futures: [],
                usOvernight: undefined,
            })
        ).toEqual(['missing_data']);
    });

    it('names the row and field of an empty label or value', () => {
        const problems = validateMarketWrapInput({
            ...KR_WRAP_INPUT,
            indices: [
                { label: '', value: '1', changePct: null, note: null },
                { label: '코스피', value: ' ', changePct: null, note: null },
            ],
            investorFlows: [
                { label: '외국인', value: '', changePct: null, note: null },
            ],
        });
        expect(problems.map(p => p.field)).toEqual([
            'indices[0].label',
            'indices[1].value',
            'investorFlows[0].value',
        ]);
    });

    it('needs futures or a U.S. overnight context for a Korean pre-open', () => {
        const none = {
            ...KR_PREOPEN_INPUT,
            futures: [],
            usOvernight: undefined,
        };
        expect(validateMarketWrapInput(none).map(p => p.field)).toEqual([
            'futures',
        ]);
        const emptyOvernight = {
            ...none,
            usOvernight: { summary: ' ', rows: [] },
        };
        expect(validateMarketWrapInput(emptyOvernight)).toHaveLength(1);
        const overnightOnly = {
            ...none,
            usOvernight: { summary: '미국 증시는 올랐어요.', rows: [] },
        };
        expect(validateMarketWrapInput(overnightOnly)).toEqual([]);
    });

    it('rejects an empty-string estimate or track record in any market', () => {
        const bad = {
            ...WRAP_INPUT,
            expectations: [
                { ...EXPECTATION_WITH_FIGURES, estimate: '', trackRecord: ' ' },
            ],
        };
        expect(validateMarketWrapInput(bad).map(p => p.field)).toEqual([
            'expectations[0].estimate',
            'expectations[0].trackRecord',
        ]);
        const fine = {
            ...KR_WRAP_INPUT,
            expectations: [{ ...EXPECTATION_WITH_FIGURES, estimate: null }],
        };
        expect(validateMarketWrapInput(fine)).toEqual([]);
    });

    it('rejects a blank or multi-line news label in any market', () => {
        const [first, ...rest] = WRAP_INPUT.articles;
        const problems = validateMarketWrapInput({
            ...WRAP_INPUT,
            newsWindow: { sinceLabel: ' ', spansBreak: true },
            articles: [{ ...first, publishedLabel: 'Fri\n12:00' }, ...rest],
        });

        expect(problems.map(p => [p.field, p.kind])).toEqual([
            ['newsWindow.sinceLabel', 'invalid_input'],
            ['articles[0].publishedLabel', 'invalid_input'],
        ]);
    });

    it('accepts news labels that are absent or one non-empty line', () => {
        const [first, ...rest] = KR_WRAP_INPUT.articles;
        expect(
            validateMarketWrapInput({
                ...KR_WRAP_INPUT,
                newsWindow: { sinceLabel: 'Fri 15:30 KST', spansBreak: true },
                articles: [{ ...first, publishedLabel: 'Sat 09:10' }, ...rest],
            })
        ).toEqual([]);
    });
});
