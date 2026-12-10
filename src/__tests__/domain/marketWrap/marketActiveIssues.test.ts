import { describe, expect, it } from 'vitest';
import { checkMarketWrapDraft } from '@/domain/marketWrap/checkMarketWrapDraft';
import { buildMarketPreopenPrompt } from '@/domain/marketWrap/marketPreopenPrompt';
import { buildMarketPreopenReviewPrompt } from '@/domain/marketWrap/marketPreopenReviewPrompt';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    ACTIVE_ISSUES,
    GOOD_NARRATIVE,
    GOOD_PREOPEN_NARRATIVE,
    PREOPEN_INPUT,
    WRAP_INPUT,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

const HEADING =
    '## Active issues (ongoing market issues; not articles, no outlet, no id)';
const ROW =
    '- 미국 정부 셧다운 우려 (topic: fiscal, first seen 12월 8일): 예산안 협상이 이어지고 있어요.';

describe('activeIssues absent or empty', () => {
    it('leaves every prompt byte-identical', () => {
        const empty = { activeIssues: [] };
        expect(buildMarketWrapPrompt({ ...WRAP_INPUT, ...empty })).toEqual(
            buildMarketWrapPrompt(WRAP_INPUT)
        );
        expect(
            buildMarketWrapReviewPrompt(
                { ...WRAP_INPUT, ...empty },
                GOOD_NARRATIVE
            )
        ).toEqual(buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE));
        expect(
            buildMarketPreopenPrompt({ ...PREOPEN_INPUT, ...empty })
        ).toEqual(buildMarketPreopenPrompt(PREOPEN_INPUT));
        expect(buildMarketWrapPrompt(WRAP_INPUT).dynamic).not.toContain(
            'Active issues'
        );
        expect(buildMarketPreopenPrompt(PREOPEN_INPUT).dynamic).not.toContain(
            'Active issues'
        );
    });
});

describe('activeIssues present', () => {
    const close = { ...WRAP_INPUT, activeIssues: ACTIVE_ISSUES };
    const preopen = { ...PREOPEN_INPUT, activeIssues: ACTIVE_ISSUES };

    it('renders the block in the data section of the close writer, before the earlier summaries', () => {
        const { system, dynamic } = buildMarketWrapPrompt(close);
        expect(dynamic).toContain(HEADING);
        expect(dynamic).toContain(ROW);
        expect(dynamic).toContain('the drivers paragraph may name at most 2');
        expect(dynamic.indexOf(HEADING)).toBeGreaterThan(
            dynamic.indexOf('# Session data')
        );
        expect(dynamic.indexOf(HEADING)).toBeLessThan(
            dynamic.indexOf('## Earlier summaries')
        );
        expect(system).toBe(buildMarketWrapPrompt(WRAP_INPUT).system);
    });

    it('renders it for the pre-open writer with the today_schedule rule', () => {
        const { system, dynamic } = buildMarketPreopenPrompt(preopen);
        expect(dynamic).toContain(ROW);
        expect(dynamic).toContain(
            'the today_schedule paragraph may name at most 2'
        );
        expect(system).toBe(buildMarketPreopenPrompt(PREOPEN_INPUT).system);
    });

    it('shows the reviewer the same block, so facts are checked against the summaries', () => {
        for (const prompt of [
            buildMarketWrapReviewPrompt(close, GOOD_NARRATIVE),
            buildMarketPreopenReviewPrompt(preopen, GOOD_PREOPEN_NARRATIVE),
        ]) {
            expect(prompt.dynamic).toContain(ROW);
            expect(prompt.dynamic).toContain(
                'Any claim about an issue that its summary does not print is an unsupported fact'
            );
            expect(prompt.dynamic.indexOf(HEADING)).toBeLessThan(
                prompt.dynamic.indexOf('# Draft')
            );
        }
    });

    it('lets numbers of a summary ground, and flags more than 2 titles', () => {
        const withNumber = {
            ...close,
            activeIssues: [
                {
                    ...ACTIVE_ISSUES[0],
                    summary: '협상이 17일째 이어지고 있어요.',
                },
            ],
        };
        const narrative = {
            ...GOOD_NARRATIVE,
            paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
                i === 0
                    ? {
                          ...p,
                          body: `${p.body}\n협상이 17일째 이어지고 있어요.`,
                      }
                    : p
            ),
        };
        expect(
            checkMarketWrapDraft(narrative, withNumber).issues.filter(
                issue => issue.kind === 'number'
            )
        ).toEqual([]);

        const three = {
            ...close,
            activeIssues: [
                ...ACTIVE_ISSUES,
                { ...ACTIVE_ISSUES[0], title: '관세 인상 논의' },
            ],
        };
        const mentions = {
            ...GOOD_NARRATIVE,
            paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) =>
                i === 0
                    ? {
                          ...p,
                          body: '미국 정부 셧다운 우려가 이어져요.\n반도체 수출 규제 논의가 이어져요.',
                      }
                    : i === 1
                      ? { ...p, body: '관세 인상 논의가 이어져요.' }
                      : p
            ),
        };
        const issues = checkMarketWrapDraft(mentions, three).issues.filter(
            issue => issue.kind === 'other'
        );
        expect(issues).toEqual([
            expect.objectContaining({
                where: 1,
                reason: expect.stringContaining('more than 2 active issues'),
            }),
        ]);
        expect(
            checkMarketWrapDraft(mentions, close).issues.filter(
                issue => issue.kind === 'other'
            )
        ).toEqual([]);
    });
});

describe('active issue title limit', () => {
    const three = (titles: string[]) => ({
        ...WRAP_INPUT,
        activeIssues: titles.map(title => ({
            ...ACTIVE_ISSUES[0],
            title,
        })),
    });
    const withBodies = (summary: string, bodies: string[]) => ({
        summary,
        paragraphs: GOOD_NARRATIVE.paragraphs.map((p, i) => ({
            ...p,
            body: bodies[i] ?? p.body,
        })),
    });
    const otherIssues = (
        narrative: ReturnType<typeof withBodies>,
        input: ReturnType<typeof three>
    ) =>
        checkMarketWrapDraft(narrative, input).issues.filter(
            issue => issue.kind === 'other'
        );

    it('does not count a title that is a substring of another title', () => {
        const input = three(['관세', '관세 인상 논의', '셧다운 우려']);
        const narrative = withBodies(GOOD_NARRATIVE.summary, [
            '관세 인상 논의가 이어져요.',
            '셧다운 우려가 이어져요.',
        ]);
        expect(otherIssues(narrative, input)).toEqual([]);
    });

    it('counts titles named in the summary', () => {
        const input = three(['관세 인상 논의', '셧다운 우려', '수출 규제']);
        const narrative = withBodies(
            '관세 인상 논의와 셧다운 우려, 수출 규제가 이어져요.',
            []
        );
        expect(otherIssues(narrative, input)).toEqual([
            expect.objectContaining({ where: 'summary' }),
        ]);
    });

    it('matches a title the writer rewrote without a middle dot or em dash', () => {
        const input = three(['미·중 관세 협상', '셧다운 우려', '수출 규제']);
        const narrative = withBodies(GOOD_NARRATIVE.summary, [
            '미 중 관세 협상이 이어져요.',
            '셧다운 우려가 이어져요.',
            '수출 규제가 이어져요.',
        ]);
        expect(otherIssues(narrative, input)).toEqual([
            expect.objectContaining({ where: 2 }),
        ]);
    });

    it('matches a title that carries quotes in the input', () => {
        const input = three(['"관세" 협상', '셧다운 우려', '수출 규제']);
        const narrative = withBodies(GOOD_NARRATIVE.summary, [
            '관세 협상이 이어져요.',
            '셧다운 우려가 이어져요.',
            '수출 규제가 이어져요.',
        ]);
        expect(otherIssues(narrative, input)).toHaveLength(1);
    });
});

describe('the active-issues rule', () => {
    it('says the issues may be skipped when the paragraph is not written', () => {
        const { dynamic } = buildMarketWrapPrompt({
            ...WRAP_INPUT,
            activeIssues: ACTIVE_ISSUES,
        });
        expect(dynamic).toContain(
            'Skip them entirely when that paragraph is not written.'
        );
    });
});
