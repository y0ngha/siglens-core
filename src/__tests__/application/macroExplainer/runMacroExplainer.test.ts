import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('@/application/analysis/callAnalysisAi');

import { callAnalysisAi } from '@/application/analysis/callAnalysisAi';
import { runMacroExplainer } from '@/application/macroExplainer/runMacroExplainer';
import {
    draftReply,
    EXPLAINER_INPUT,
    GOOD_DRAFT,
    verifyReply,
} from '@/__tests__/domain/macroExplainer/macroExplainerFixtures';
import { MACRO_EXPLAINER_PROMPT_VERSION } from '@/domain/macroExplainer/macroExplainerPrompt';
import { MACRO_EXPLAINER_VERIFY_PROMPT_VERSION } from '@/domain/macroExplainer/macroExplainerVerifyPrompt';
import {
    MACRO_EXPLAINER_RESPONSE_SCHEMA,
    MACRO_EXPLAINER_VERIFY_RESPONSE_SCHEMA,
} from '@/domain/macroExplainer/macroExplainerSchemas';
import type { MacroExplainerDraft } from '@/domain/macroExplainer/types';

const mockCall = callAnalysisAi as Mock;

/** The seven units of GOOD_DRAFT: title, summary, heading, two body sentences, heading, body sentence. */
const GOOD_SENTENCE_COUNT = 7;

type Scripted = string | Error;

function script(writes: Scripted[], verifies: Scripted[]): void {
    const queues: Record<string, Scripted[]> = {
        'macro:explainer': [...writes],
        'macro:explainer-verify': [...verifies],
    };
    mockCall.mockImplementation(async (options: { correlationId: string }) => {
        const next = queues[options.correlationId]?.shift();
        if (next === undefined)
            throw new Error(`unscripted call ${options.correlationId}`);
        if (next instanceof Error) throw next;
        return next;
    });
}

function callsOf(correlationId: string) {
    return mockCall.mock.calls
        .map(([options]) => options)
        .filter(options => options.correlationId === correlationId);
}

function withBody(body: string): MacroExplainerDraft {
    return {
        ...GOOD_DRAFT,
        sections: [{ ...GOOD_DRAFT.sections[0], body }, GOOD_DRAFT.sections[1]],
    };
}

beforeEach(() => {
    mockCall.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('runMacroExplainer', () => {
    it('verifies a draft whose every sentence is supported, with sourcesUsed made by code', async () => {
        script(
            [draftReply({ ...GOOD_DRAFT, sourcesUsed: ['s2'] })],
            [verifyReply(GOOD_SENTENCE_COUNT)]
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('verified');
        expect(result.draft).toEqual({ ...GOOD_DRAFT, sourcesUsed: ['s1'] });
        expect(result.reasons).toEqual([]);
        expect(result.audit).toBeNull();
        expect(result.promptVersions).toEqual({
            write: MACRO_EXPLAINER_PROMPT_VERSION,
            verify: MACRO_EXPLAINER_VERIFY_PROMPT_VERSION,
        });
        expect(result.verification.sentences).toHaveLength(GOOD_SENTENCE_COUNT);
        const [write] = callsOf('macro:explainer');
        const [verify] = callsOf('macro:explainer-verify');
        expect(write.responseSchema).toBe(MACRO_EXPLAINER_RESPONSE_SCHEMA);
        expect(write.fallbackOnProviderFailure).toBe(false);
        expect(verify.responseSchema).toBe(
            MACRO_EXPLAINER_VERIFY_RESPONSE_SCHEMA
        );
        expect(verify.prompt).toContain(
            '6. 다음 금융통화위원회는 1월 15일 오전 10시예요.'
        );
    });

    it('keeps the pro model with reasoning on for the writer and the verifier', async () => {
        script([draftReply(GOOD_DRAFT)], [verifyReply(GOOD_SENTENCE_COUNT)]);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.model).toBe('deepseek-v4.1-pro');
        for (const id of ['macro:explainer', 'macro:explainer-verify']) {
            const [options] = callsOf(id);
            expect(options.model).toBe('deepseek-v4.1-pro');
            expect(options.reasoning).toBe(true);
            expect(options.fallbackOnProviderFailure).toBe(false);
        }
    });

    it('writes and verifies an issue article with the issue section plan, from the issue brief and the documents', async () => {
        script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

        const result = await runMacroExplainer({
            ...EXPLAINER_INPUT,
            kind: 'issue',
            topic: { titleKo: '기준금리 유지' },
            relatedIssue: { title: '기준금리 유지', summary: '연 2.50%예요.' },
        });

        expect(result.status).toBe('verified');
        const [write] = callsOf('macro:explainer');
        expect(write.prompt).toContain('# Section plan (issue)');
        expect(write.prompt).toContain('- kind: issue');
        expect(write.prompt).toContain('연 2.50%예요.');
    });

    it('rejects when one sentence is unsupported, and says which', async () => {
        script(
            [draftReply()],
            [
                verifyReply(GOOD_SENTENCE_COUNT, {
                    4: {
                        verdict: 'unsupported',
                        reason: 'The documents give no meeting count.',
                    },
                }),
            ]
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.draft).toBeNull();
        expect(result.reasons).toEqual([
            {
                where: 'section',
                sectionIndex: 0,
                kind: 'unsupported_sentence',
                excerpt: '금융통화위원회는 연 8회 정기 회의를 열어요.',
                reason: 'The documents give no meeting count.',
            },
        ]);
        expect(result.verification.draft).toEqual({
            ...GOOD_DRAFT,
            sourcesUsed: ['s1'],
        });
    });

    it('sends each section heading as its own numbered unit and rejects an unsupported heading', async () => {
        script(
            [draftReply()],
            [
                verifyReply(GOOD_SENTENCE_COUNT, {
                    2: {
                        verdict: 'unsupported',
                        reason: 'The heading claims too much.',
                    },
                }),
            ]
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        const [verify] = callsOf('macro:explainer-verify');
        expect(verify.prompt).toContain('2. 왜 중요한가요');
        expect(verify.prompt).toContain('5. 다음 일정');
        expect(result.status).toBe('rejected');
        expect(result.draft).toBeNull();
        expect(result.reasons).toEqual([
            {
                where: 'heading',
                sectionIndex: 0,
                kind: 'unsupported_sentence',
                excerpt: '왜 중요한가요',
                reason: 'The heading claims too much.',
            },
        ]);
    });

    it('rejects a supported verdict with no source ids', async () => {
        script(
            [draftReply()],
            [verifyReply(GOOD_SENTENCE_COUNT, { 3: { sourceIds: [] } })]
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons.map(r => [r.where, r.kind])).toEqual([
            ['section', 'unsupported_sentence'],
        ]);
    });

    it('rejects when the verifier names only a source the section does not cite', async () => {
        script(
            [draftReply()],
            [verifyReply(GOOD_SENTENCE_COUNT, { 3: { sourceIds: ['s2'] } })]
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons).toHaveLength(1);
        expect(result.reasons[0]).toMatchObject({ sectionIndex: 0 });
    });

    it.each([
        ['a string index', '3'],
        ['an out-of-range index', 40],
    ])(
        'rejects when the only verdict for a sentence has %s',
        async (_n, index) => {
            const entries = JSON.parse(
                verifyReply(GOOD_SENTENCE_COUNT, { 3: null })
            );
            entries.sentences.push({
                index,
                verdict: 'supported',
                sourceIds: ['s1'],
                reason: '',
            });
            script([draftReply()], [JSON.stringify(entries)]);

            const result = await runMacroExplainer(EXPLAINER_INPUT);

            expect(result.status).toBe('rejected');
            expect(result.reasons.map(r => r.excerpt)).toEqual([
                '한국은행은 금융통화위원회가 기준금리를 연 2.50%로 유지했다고 밝혔어요.',
            ]);
        }
    );

    describe('source text cut', () => {
        const TAIL_FACT = '금융통화위원회는 의장이 소집해요.';
        const head = '금융통화위원회는 기준금리를 정해요. ';
        const longText = `${head.repeat(Math.ceil(20000 / head.length) + 3)}${TAIL_FACT}`;
        const longInput = {
            ...EXPLAINER_INPUT,
            sources: [
                { ...EXPLAINER_INPUT.sources[0], text: longText },
                EXPLAINER_INPUT.sources[1],
            ],
            computed: [],
        };
        const tailDraft: MacroExplainerDraft = {
            ...GOOD_DRAFT,
            sections: [
                {
                    heading: '누가 소집하나요',
                    body: TAIL_FACT,
                    sourceIds: ['s1'],
                },
                {
                    heading: '정하는 일',
                    body: '금융통화위원회는 기준금리를 정해요.',
                    sourceIds: ['s1'],
                },
            ],
        };

        it('cuts at a sentence boundary, lists the cut ids, and rejects a sentence that rests only on the cut part', async () => {
            // title 0, summary 1, heading 2, tail fact 3, heading 4, body 5.
            script(
                [draftReply(tailDraft)],
                [
                    verifyReply(6, {
                        3: {
                            verdict: 'unsupported',
                            reason: 'The documents give no such rule.',
                        },
                    }),
                ]
            );

            const result = await runMacroExplainer(longInput);

            const [verify] = callsOf('macro:explainer-verify');
            const evidence = verify.prompt.split('# Article sentences')[0];
            expect(evidence).not.toContain('의장이 소집해요');
            expect(evidence).toContain('금융통화위원회는 기준금리를 정해요.');
            expect(result.truncatedSourceIds).toEqual(['s1']);
            expect(result.status).toBe('rejected');
            expect(result.reasons.map(r => r.excerpt)).toEqual([TAIL_FACT]);
        });

        it('lists no cut id for a short document', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

            const result = await runMacroExplainer(EXPLAINER_INPUT);

            expect(result.truncatedSourceIds).toEqual([]);
        });
    });

    it('rejects when the verifier skips a sentence', async () => {
        script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT, { 6: null })]);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons.map(r => r.kind)).toEqual([
            'unsupported_sentence',
        ]);
    });

    it('rejects when the verifier reply cannot be read', async () => {
        script([draftReply()], ['not json']);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons).toEqual([
            expect.objectContaining({ where: 'verifier', kind: 'unverified' }),
        ]);
    });

    it('rejects an ungrounded number without calling the verifier', async () => {
        script(
            [
                draftReply(
                    withBody(
                        '한국은행은 기준금리를 연 3.75%로 유지했다고 밝혔어요.'
                    )
                ),
            ],
            []
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons).toContainEqual(
            expect.objectContaining({
                kind: 'ungrounded_number',
                excerpt: '3.75%',
            })
        );
        expect(callsOf('macro:explainer-verify')).toHaveLength(0);
    });

    it('rejects advice wording without calling the verifier', async () => {
        script([draftReply(withBody('금리가 내리면 주식을 사세요.'))], []);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.reasons.map(r => r.kind)).toContain(
            'advice_or_prediction'
        );
        expect(callsOf('macro:explainer-verify')).toHaveLength(0);
    });

    it('rejects a section that cites no source', async () => {
        script(
            [
                draftReply({
                    ...GOOD_DRAFT,
                    sections: [
                        { ...GOOD_DRAFT.sections[0], sourceIds: [] },
                        GOOD_DRAFT.sections[1],
                    ],
                }),
            ],
            []
        );

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        // The structure check and the attribution check (밝혔어요) both report it.
        expect(new Set(result.reasons.map(r => r.kind))).toEqual(
            new Set(['missing_source'])
        );
    });

    it('rejects a reply with no usable article', async () => {
        script(['not json'], []);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('rejected');
        expect(result.verification).toEqual({
            draft: null,
            check: null,
            sentences: [],
        });
        expect(callsOf('macro:explainer-verify')).toHaveLength(0);
    });

    it.each([
        ['no source', { ...EXPLAINER_INPUT, sources: [] }],
        [
            'a repeated source id',
            {
                ...EXPLAINER_INPUT,
                sources: [
                    EXPLAINER_INPUT.sources[0],
                    EXPLAINER_INPUT.sources[0],
                ],
            },
        ],
        [
            'an empty document',
            {
                ...EXPLAINER_INPUT,
                sources: [{ ...EXPLAINER_INPUT.sources[0], text: ' ' }],
            },
        ],
    ])('rejects %s without any model call', async (_name, input) => {
        const result = await runMacroExplainer(input);

        expect(result.status).toBe('rejected');
        expect(result.reasons[0].kind).toBe('input');
        expect(mockCall).not.toHaveBeenCalled();
    });

    it('keeps soft writing issues without blocking', async () => {
        const choppy = withBody(
            '기준금리는 기준이 돼요. 금융통화위원회가 유지했어요. 회의는 연 8회예요.'
        );
        script([draftReply(choppy)], [verifyReply(8)]);

        const result = await runMacroExplainer(EXPLAINER_INPUT);

        expect(result.status).toBe('verified');
        expect(result.softIssues.map(i => i.kind)).toEqual(['writing']);
    });

    describe('audit hook', () => {
        it('passes the verified draft to the audit and keeps its notes when it passes', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);
            const audit = vi.fn(async () => ({ ok: true, notes: 'clean' }));

            const result = await runMacroExplainer(EXPLAINER_INPUT, { audit });

            expect(result.status).toBe('verified');
            expect(result.audit).toEqual({ ok: true, notes: 'clean' });
            expect(audit).toHaveBeenCalledWith({
                ...GOOD_DRAFT,
                sourcesUsed: ['s1'],
            });
        });

        it('returns audit_failed with the draft when the audit says no', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

            const result = await runMacroExplainer(EXPLAINER_INPUT, {
                audit: async () => ({ ok: false, notes: 'AUDIT-NOTE' }),
            });

            expect(result.status).toBe('audit_failed');
            expect(result.draft).toEqual({
                ...GOOD_DRAFT,
                sourcesUsed: ['s1'],
            });
            expect(result.audit).toEqual({ ok: false, notes: 'AUDIT-NOTE' });
            expect(result.reasons).toEqual([]);
        });

        it.each([
            ['undefined', undefined],
            ['null', null],
            ['a string', 'ok'],
            ['ok as a string', { ok: 'true', notes: '' }],
        ])(
            'returns audit_failed when the audit resolves %s',
            async (_n, answer) => {
                script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

                const result = await runMacroExplainer(EXPLAINER_INPUT, {
                    audit: (async () =>
                        answer) as unknown as () => Promise<never>,
                });

                expect(result.status).toBe('audit_failed');
                expect(result.audit).toMatchObject({ ok: false });
                expect(result.draft).not.toBeNull();
            }
        );

        it('passes a deep-frozen copy so the audit cannot change the returned draft', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);
            let seen: MacroExplainerDraft | undefined;

            const result = await runMacroExplainer(EXPLAINER_INPUT, {
                audit: async draft => {
                    seen = draft;
                    return { ok: true, notes: '' };
                },
            });

            expect(Object.isFrozen(seen)).toBe(true);
            expect(Object.isFrozen(seen?.sections)).toBe(true);
            expect(Object.isFrozen(seen?.sections[0].sourceIds)).toBe(true);
            expect(seen).not.toBe(result.draft);
            expect(Object.isFrozen(result.draft)).toBe(false);
        });

        it('lets a mutating audit fail instead of altering the draft', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

            await expect(
                runMacroExplainer(EXPLAINER_INPUT, {
                    audit: async draft => {
                        (
                            draft.sections as unknown as { body: string }[]
                        )[0].body = 'x';
                        return { ok: true, notes: '' };
                    },
                })
            ).rejects.toThrow();
        });

        it('does not call the audit for a rejected draft', async () => {
            script(
                [draftReply()],
                [
                    verifyReply(GOOD_SENTENCE_COUNT, {
                        1: { verdict: 'unsupported' },
                    }),
                ]
            );
            const audit = vi.fn(async () => ({ ok: true, notes: '' }));

            const result = await runMacroExplainer(EXPLAINER_INPUT, { audit });

            expect(result.status).toBe('rejected');
            expect(result.audit).toBeNull();
            expect(audit).not.toHaveBeenCalled();
        });

        it('propagates an audit error', async () => {
            script([draftReply()], [verifyReply(GOOD_SENTENCE_COUNT)]);

            await expect(
                runMacroExplainer(EXPLAINER_INPUT, {
                    audit: async () => {
                        throw new Error('audit down');
                    },
                })
            ).rejects.toThrow('audit down');
        });
    });

    it('throws a provider error so the caller can retry', async () => {
        script([new Error('provider down')], []);

        await expect(runMacroExplainer(EXPLAINER_INPUT)).rejects.toThrow(
            'provider down'
        );
    });
});
