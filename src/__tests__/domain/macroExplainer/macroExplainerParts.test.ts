import { describe, expect, it } from 'vitest';
import {
    draftReply,
    EXPLAINER_INPUT,
    GOOD_DRAFT,
    goodSentences,
    verifyReply,
} from '@/__tests__/domain/macroExplainer/macroExplainerFixtures';
import { MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH } from '@/domain/macroExplainer/constants';
import {
    buildMacroExplainerPrompt,
    MACRO_EXPLAINER_PROMPT_VERSION,
} from '@/domain/macroExplainer/macroExplainerPrompt';
import {
    buildMacroExplainerVerifyPrompt,
    MACRO_EXPLAINER_VERIFY_PROMPT_VERSION,
} from '@/domain/macroExplainer/macroExplainerVerifyPrompt';
import { normalizeMacroExplainerDraft } from '@/domain/macroExplainer/normalizeMacroExplainerDraft';
import {
    normalizeMacroExplainerVerification,
    requireCitedSources,
} from '@/domain/macroExplainer/normalizeMacroExplainerVerification';
import {
    cutSourceText,
    macroExplainerGroundTruth,
    renderMacroExplainerEvidence,
    truncatedSourceIds,
    truncateExplainerSources,
} from '@/domain/macroExplainer/renderMacroExplainerInput';
import { splitDraftSentences } from '@/domain/macroExplainer/splitDraftSentences';

describe('prompt versions', () => {
    it('are dated version strings', () => {
        expect(MACRO_EXPLAINER_PROMPT_VERSION).toBe('2026-12-11.6');
        expect(MACRO_EXPLAINER_VERIFY_PROMPT_VERSION).toBe('2026-12-11.6');
        expect(MACRO_EXPLAINER_PROMPT_VERSION).toMatch(
            /^\d{4}-\d{2}-\d{2}\.\d+$/
        );
        expect(MACRO_EXPLAINER_VERIFY_PROMPT_VERSION).toMatch(
            /^\d{4}-\d{2}-\d{2}\.\d+$/
        );
    });
});

describe('splitDraftSentences', () => {
    it('numbers the title, the summary sentences, each heading and each body sentence in reading order', () => {
        const sentences = splitDraftSentences(GOOD_DRAFT);

        expect(sentences.map(s => [s.index, s.where, s.sectionIndex])).toEqual([
            [0, 'title', null],
            [1, 'summary', null],
            [2, 'heading', 0],
            [3, 'section', 0],
            [4, 'section', 0],
            [5, 'heading', 1],
            [6, 'section', 1],
        ]);
        expect(sentences[2].text).toBe('왜 중요한가요');
        expect(sentences[4].text).toBe(
            '금융통화위원회는 연 8회 정기 회의를 열어요.'
        );
    });
});

describe('normalizeMacroExplainerDraft', () => {
    it('parses a reply, de-duplicates ids and drops a section with no body', () => {
        const draft = normalizeMacroExplainerDraft(
            JSON.stringify({
                titleKo: ' 기준금리 ',
                summaryKo: '한 줄이에요.',
                sections: [
                    {
                        heading: '가',
                        body: '본문이에요.',
                        sourceIds: ['s1', 's1', ' '],
                    },
                    { heading: '나', body: '  ', sourceIds: ['s1'] },
                ],
                sourcesUsed: ['s1', 's1'],
            })
        );

        expect(draft).toEqual({
            titleKo: '기준금리',
            summaryKo: '한 줄이에요.',
            sections: [
                { heading: '가', body: '본문이에요.', sourceIds: ['s1'] },
            ],
            sourcesUsed: ['s1'],
        });
    });

    it.each([
        ['null', null],
        ['not json', 'nope'],
        ['empty title', JSON.stringify({ ...GOOD_DRAFT, titleKo: '' })],
        ['empty summary', JSON.stringify({ ...GOOD_DRAFT, summaryKo: ' ' })],
        ['no section', JSON.stringify({ ...GOOD_DRAFT, sections: [] })],
    ])('returns null for %s', (_name, raw) => {
        expect(normalizeMacroExplainerDraft(raw)).toBeNull();
    });

    it('keeps a source id the input does not have, for the check to report', () => {
        const draft = normalizeMacroExplainerDraft(
            draftReply({
                ...GOOD_DRAFT,
                sections: [{ ...GOOD_DRAFT.sections[0], sourceIds: ['zz'] }],
            })
        );

        expect(draft?.sections[0].sourceIds).toEqual(['zz']);
    });
});

describe('normalizeMacroExplainerVerification', () => {
    const sentences = goodSentences();
    const ids = ['s1', 's2'];

    it('supports a sentence the reply supports with a known id', () => {
        const result = normalizeMacroExplainerVerification(
            verifyReply(7),
            sentences,
            ids,
            true
        );

        expect(result.readable).toBe(true);
        expect(result.verdicts.every(v => v.verdict === 'supported')).toBe(
            true
        );
        expect(result.verdicts[0].supportedBy).toEqual(['s1']);
    });

    it('fails closed on an unsupported verdict and keeps its reason', () => {
        const result = normalizeMacroExplainerVerification(
            verifyReply(7, {
                3: { verdict: 'unsupported', reason: 'REASON-MARK' },
            }),
            sentences,
            ids,
            true
        );

        expect(result.verdicts[3]).toMatchObject({
            verdict: 'unsupported',
            supportedBy: [],
            reason: 'REASON-MARK',
        });
    });

    it('fails closed on a sentence the reply skips', () => {
        const result = normalizeMacroExplainerVerification(
            verifyReply(7, { 2: null }),
            sentences,
            ids,
            true
        );

        expect(result.verdicts[2].verdict).toBe('unsupported');
    });

    it('lets an unsupported entry win over a supported one for the same index', () => {
        const raw = JSON.stringify({
            sentences: [
                {
                    index: 0,
                    verdict: 'supported',
                    sourceIds: ['s1'],
                    reason: '',
                },
                {
                    index: 0,
                    verdict: 'unsupported',
                    sourceIds: [],
                    reason: 'X',
                },
            ],
        });

        const result = normalizeMacroExplainerVerification(
            raw,
            sentences.slice(0, 1),
            ids,
            false
        );

        expect(result.verdicts[0].verdict).toBe('unsupported');
    });

    it('drops unknown ids, and treats a supported sentence left with none as unsupported', () => {
        const result = normalizeMacroExplainerVerification(
            verifyReply(7, {
                0: { sourceIds: ['s1', 'zz'] },
                1: { sourceIds: ['zz'] },
            }),
            sentences,
            ids,
            true
        );

        expect(result.verdicts[0].supportedBy).toEqual(['s1']);
        expect(result.verdicts[1].verdict).toBe('unsupported');
    });

    it('treats a supported verdict with an empty sourceIds list as unsupported', () => {
        const result = normalizeMacroExplainerVerification(
            verifyReply(7, { 3: { sourceIds: [] } }),
            sentences,
            ids,
            true
        );

        expect(result.verdicts[3]).toMatchObject({
            verdict: 'unsupported',
            supportedBy: [],
        });
    });

    it.each([
        ['a string index', '3'],
        ['an out-of-range index', 99],
        ['a negative index', -1],
    ])('does not credit a verdict with %s to any sentence', (_n, index) => {
        const raw = JSON.stringify({
            sentences: [
                { index, verdict: 'supported', sourceIds: ['s1'], reason: '' },
            ],
        });

        const result = normalizeMacroExplainerVerification(
            raw,
            sentences,
            ids,
            true
        );

        expect(result.verdicts.every(v => v.verdict === 'unsupported')).toBe(
            true
        );
    });

    it('accepts the computed id only when the input has computed values', () => {
        const raw = verifyReply(7, { 6: { sourceIds: ['computed'] } });

        expect(
            normalizeMacroExplainerVerification(raw, sentences, ids, true)
                .verdicts[6].verdict
        ).toBe('supported');
        expect(
            normalizeMacroExplainerVerification(raw, sentences, ids, false)
                .verdicts[6].verdict
        ).toBe('unsupported');
    });

    it.each([
        ['null', null],
        ['not json', 'nope'],
        ['no sentences field', JSON.stringify({ verdict: 'pass' })],
    ])(
        'marks every sentence unsupported for an unreadable reply (%s)',
        (_n, raw) => {
            const result = normalizeMacroExplainerVerification(
                raw,
                sentences,
                ids,
                true
            );

            expect(result.readable).toBe(false);
            expect(
                result.verdicts.every(v => v.verdict === 'unsupported')
            ).toBe(true);
        }
    );
});

describe('rendering and prompts', () => {
    it('cuts a long document in the evidence and in the ground truth alike', () => {
        const long = {
            ...EXPLAINER_INPUT,
            sources: [
                {
                    ...EXPLAINER_INPUT.sources[0],
                    text: `${'가'.repeat(MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH)}9876`,
                },
            ],
        };

        expect(renderMacroExplainerEvidence(long)).not.toContain('9876');
        expect(macroExplainerGroundTruth(long)).not.toContain('9876');
    });

    it('prints (none) when there is no computed value', () => {
        const text = renderMacroExplainerEvidence({
            ...EXPLAINER_INPUT,
            computed: undefined,
        });

        expect(text).toContain('(none)');
    });

    it('names the banned punctuation with its join words and the attribution rule', () => {
        const { system } = buildMacroExplainerPrompt(EXPLAINER_INPUT);

        expect(system).toContain(
            'exclamation mark (!), em dash (—) or middle dot (·)'
        );
        expect(system).toContain('Join items with 와/과, commas or 및');
        expect(system).toContain(
            'Attribute each fact only to the agency or actor the document names'
        );
        expect(system).toContain('name body B, never agency A');
        expect(system).not.toContain('Census');
    });

    it('keeps the system text fixed and puts the evidence last in the writer prompt', () => {
        const a = buildMacroExplainerPrompt(EXPLAINER_INPUT);
        const b = buildMacroExplainerPrompt({
            ...EXPLAINER_INPUT,
            kind: 'issue',
            relatedIssue: { title: 'T-MARK', summary: 'S-MARK' },
        });

        expect(a.system).toBe(b.system);
        expect(a.dynamic).toContain('market term');
        expect(b.dynamic).toContain('market issue');
        expect(b.dynamic).toContain('angle only');
        expect(b.dynamic.indexOf('T-MARK')).toBeLessThan(
            b.dynamic.indexOf('## Official documents')
        );
        expect(a.dynamic).not.toContain('Related issue');
        expect(a.dynamic).toContain('1월 15일 오전 10시');
    });

    it('shows the verifier the same evidence and the numbered sentences', () => {
        const prompt = buildMacroExplainerVerifyPrompt(
            EXPLAINER_INPUT,
            goodSentences()
        );

        expect(prompt.dynamic).toContain(
            renderMacroExplainerEvidence(EXPLAINER_INPUT)
        );
        expect(prompt.dynamic).toContain(
            '4. 금융통화위원회는 연 8회 정기 회의를 열어요.'
        );
    });
});

describe('requireCitedSources', () => {
    const ids = ['s1', 's2'];
    const verify = (overrides: Parameters<typeof verifyReply>[1]) =>
        normalizeMacroExplainerVerification(
            verifyReply(7, overrides),
            goodSentences(),
            ids,
            true
        );
    const draft = { ...GOOD_DRAFT, sourcesUsed: ['s1'] };

    it('keeps a verdict that names a source its section cites, or computed', () => {
        const result = requireCitedSources(
            verify({
                3: { sourceIds: ['s1'] },
                6: { sourceIds: ['computed'] },
            }),
            draft
        );

        expect(result.verdicts.every(v => v.verdict === 'supported')).toBe(
            true
        );
    });

    it('turns a verdict that names only a source its section does not cite into unsupported', () => {
        const result = requireCitedSources(
            verify({ 3: { sourceIds: ['s2'] }, 2: { sourceIds: ['s2'] } }),
            draft
        );

        expect(result.verdicts[3]).toMatchObject({
            verdict: 'unsupported',
            supportedBy: [],
        });
        expect(result.verdicts[2].verdict).toBe('unsupported');
        expect(result.verdicts[4].verdict).toBe('supported');
    });

    it('lets a title or summary rest on any source the article cites, but not on one it never cites', () => {
        const result = requireCitedSources(
            verify({ 0: { sourceIds: ['s1'] }, 1: { sourceIds: ['s2'] } }),
            draft
        );

        expect(result.verdicts[0].verdict).toBe('supported');
        expect(result.verdicts[1].verdict).toBe('unsupported');
    });
});

describe('cutSourceText', () => {
    const limit = MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH;

    it('returns a short text unchanged', () => {
        expect(cutSourceText('짧은 글이에요.')).toBe('짧은 글이에요.');
    });

    it('cuts at the last sentence end within the limit, never inside a number', () => {
        const sentence = '기준금리는 연 2.50%로 유지했어요. ';
        const text = sentence.repeat(Math.ceil(limit / sentence.length) + 5);

        const cut = cutSourceText(text);

        expect(cut.length).toBeLessThanOrEqual(limit);
        expect(cut.endsWith('유지했어요.')).toBe(true);
        expect(cut.length).toBeGreaterThan(limit - sentence.length);
    });

    it('cuts at a line break when it is the last boundary', () => {
        const text = `${'가'.repeat(limit - 10)}\n${'나'.repeat(50)}`;

        expect(cutSourceText(text)).toBe(`${'가'.repeat(limit - 10)}\n`);
    });

    it('does not end on the dot of a decimal number', () => {
        const text = `${'가'.repeat(limit - 3)} 2.50% 이후`;

        const cut = cutSourceText(text);

        expect(cut.endsWith('2.')).toBe(false);
        expect(cut.length).toBeLessThanOrEqual(limit);
    });

    it('lists the ids whose text is cut', () => {
        const long = {
            ...EXPLAINER_INPUT,
            sources: [
                EXPLAINER_INPUT.sources[0],
                { ...EXPLAINER_INPUT.sources[1], text: '가'.repeat(limit + 1) },
            ],
        };

        expect(truncatedSourceIds(long)).toEqual(['s2']);
        expect(truncatedSourceIds(EXPLAINER_INPUT)).toEqual([]);
    });
});

describe('truncateExplainerSources', () => {
    const limit = MACRO_EXPLAINER_MAX_SOURCE_TEXT_LENGTH;
    const sentence = '기준금리는 연 2.50%로 유지했어요. ';
    const long = {
        ...EXPLAINER_INPUT,
        sources: [
            EXPLAINER_INPUT.sources[0],
            {
                ...EXPLAINER_INPUT.sources[1],
                text: sentence.repeat(Math.ceil(limit / sentence.length) + 5),
            },
        ],
    };

    it('returns the texts the writer saw: cut where long, unchanged where short', () => {
        const [short, cut] = truncateExplainerSources(long.sources);

        expect(short).toEqual(long.sources[0]);
        expect(cut.text).toBe(cutSourceText(long.sources[1].text));
        expect(cut.text.length).toBeLessThanOrEqual(limit);
        expect({ ...cut, text: '' }).toEqual({ ...long.sources[1], text: '' });
    });

    it('is exactly what the evidence and the ground truth print', () => {
        const cutSources = truncateExplainerSources(long.sources);
        const evidence = renderMacroExplainerEvidence(long);

        for (const source of cutSources) {
            expect(evidence).toContain(`\n${source.text}`);
        }
        expect(evidence).not.toContain(long.sources[1].text);
        expect(macroExplainerGroundTruth(long)).toContain(
            JSON.stringify(cutSources[1].text).slice(1, -1)
        );
    });

    it('cuts exactly the ids truncatedSourceIds lists, and does not change its input', () => {
        const before = structuredClone(long.sources);
        const cutIds = truncateExplainerSources(long.sources)
            .filter((source, i) => source.text !== long.sources[i].text)
            .map(source => source.id);

        expect(cutIds).toEqual(truncatedSourceIds(long));
        expect(long.sources).toEqual(before);
    });
});

describe('writer prompt rules (fidelity)', () => {
    const { system } = buildMacroExplainerPrompt(EXPLAINER_INPUT);

    it('keeps the documents defined terms and gives the English original at most once, only for official names', () => {
        expect(system).toContain('# Defined terms');
        expect(system).toContain('at most once in the whole article');
        expect(system).toContain('only for an official name or abbreviation');
        expect(system).toContain(
            'A plain term (연방기금금리, 지급준비금, 공개시장운영, 통화정책) stays Korean only'
        );
        expect(system).not.toContain('예금취급기관(depository institutions)');
        expect(system).toContain('Never swap it for a broader');
    });

    it('carries a short glossary for common official terms, used only when the document has the term', () => {
        expect(system).toContain('depository institutions 예금취급기관');
        expect(system).toContain('households 가계');
        expect(system).not.toContain('reserve balances');
        expect(system).toContain(
            'Use one only when the document has that term'
        );
    });

    it('requires every heading to restate something a document says', () => {
        expect(system).toContain('# Headings');
        expect(system).toContain(
            'A heading restates something a document says'
        );
        expect(system).toContain(
            'Never invent a frame the documents do not state'
        );
    });

    it('forbids claims beyond the documents, and no longer orders a why-it-matters section', () => {
        expect(system).toContain('Claim nothing beyond the documents');
        expect(system).not.toContain('Why it matters to market watchers');
    });
});

describe('term article is evergreen (prompts)', () => {
    const { system, dynamic } = buildMacroExplainerPrompt(EXPLAINER_INPUT);

    it('plans definition, collection, publisher and cadence, and how to read, with no next date', () => {
        expect(dynamic).toContain('evergreen');
        expect(dynamic).toContain('How it is calculated or collected');
        expect(dynamic).toContain('Who publishes it and how often');
        expect(dynamic).toContain('매월 초 or 매주 목요일');
        expect(dynamic).toContain('How to read it');
        expect(dynamic).toContain('Never write the latest reading');
        expect(dynamic).toContain('a next-release date');
        expect(dynamic).toContain('write 2015년부터, never 2015년 1월부터');
        expect(dynamic).not.toContain('The next date, only when');
    });

    it('keeps the next-date guidance in the issue plan', () => {
        const issue = buildMacroExplainerPrompt({
            ...EXPLAINER_INPUT,
            kind: 'issue',
        });

        expect(issue.dynamic).toContain('When it takes effect');
        expect(issue.dynamic).not.toContain('evergreen');
    });

    it('lets a term explain a reading rule the documents state, without forecasts', () => {
        expect(system).toContain('Exception, term articles only');
        expect(system).toContain('a threshold like 50 or 100');
        expect(system).toContain('preliminary against revised');
        expect(system).toContain('no forecast, no advice');
    });

    it('bans untranslated English except official names in parentheses at first mention', () => {
        expect(system).toContain('No untranslated English in the prose');
        expect(system).toContain('소비자심리지수(CCSI)');
    });

    it('lets the verifier accept a standard Korean name with its abbreviation, and still reject invented titles', () => {
        const verify = buildMacroExplainerVerifyPrompt(
            EXPLAINER_INPUT,
            goodSentences()
        ).system;

        expect(verify).toContain('소비자심리지수(CCSI)');
        expect(verify).toContain('기업경기실사지수(BSI)');
        expect(verify).toContain('양적긴축(QT)');
        expect(verify).toContain(
            'print the abbreviation itself or its English full name'
        );
        expect(verify).toContain('the Korean name alone is not enough');
        expect(verify).toContain('invented title');
        expect(verify).toContain('untranslated');
    });
});

describe('issue kind prompt', () => {
    const issueInput = {
        ...EXPLAINER_INPUT,
        kind: 'issue' as const,
        topic: { titleKo: '미국 주식 23/5 거래' },
        relatedIssue: {
            title: '23/5 거래 시행',
            summary: '야간 세션이 생겨요.',
        },
    };

    it('plans what changed, when, for whom and what it means, descriptively', () => {
        const { dynamic } = buildMacroExplainerPrompt(issueInput);

        expect(dynamic).toContain('# Section plan (issue)');
        expect(dynamic).toContain('What changed or was decided');
        expect(dynamic).toContain('When it takes effect');
        expect(dynamic).toContain('Who or what it applies to');
        expect(dynamic).toContain('What it means for investors');
        expect(dynamic).toContain('never say what readers should do');
        expect(dynamic).toContain('never say what will happen to prices');
        expect(dynamic).not.toContain('# Section plan (term)');
    });

    it('puts the issue brief before the documents and keeps it a non-source', () => {
        const { dynamic } = buildMacroExplainerPrompt(issueInput);

        expect(dynamic.indexOf('야간 세션이 생겨요.')).toBeLessThan(
            dynamic.indexOf('## Official documents')
        );
        expect(dynamic).toContain('not a source of facts');
    });

    it('gives a term the term plan, not the issue plan', () => {
        const { dynamic } = buildMacroExplainerPrompt(EXPLAINER_INPUT);

        expect(dynamic).toContain('# Section plan (term)');
        expect(dynamic).not.toContain('# Section plan (issue)');
    });
});
