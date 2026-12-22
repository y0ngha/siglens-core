import { spawnSync } from 'node:child_process';
import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Runs `.claude/hooks/validate-exit-signal.js` the way Claude Code does: JSON
 * on stdin, verdict in the exit code. `spawnSync` matters here: on Linux it
 * connects stdin as a socket, as Claude Code does, while a shell pipe hides a
 * hook that cannot read a socket.
 *
 * Inputs and transcripts keep the shape recorded from Claude Code 2.1.352 and
 * 2.1.354, cut down to the fields the hook reads. Agent names and their signals
 * come from `.claude/agents/`, so an agent or a status added there but not to
 * the hook fails here.
 */

const REPO_ROOT = resolve(__dirname, '../../../..');
const HOOK = resolve(REPO_ROOT, '.claude/hooks/validate-exit-signal.js');
const AGENTS_DIR = resolve(REPO_ROOT, '.claude/agents');

const ALLOW_STOP = 0;
const BLOCK_STOP = 2;

const NO_SIGNAL = 'The review is finished.';
/** Nested findings, with a lone brace in a string to trip up brace counting. */
const NESTED_SIGNAL = JSON.stringify({
    agent: 'review-agent',
    status: 'changes_requested',
    round: 1,
    findings: {
        required: [{ file: 'src/a.ts', line: 1, issue: 'stray `}`' }],
        recommended: [{ file: 'src/b.ts', line: 2, issue: 'naming' }],
    },
});

/** Each agent definition with its sample signals; bare `{…}` values become 1. */
const AGENTS = readdirSync(AGENTS_DIR)
    .filter(file => file.endsWith('.md'))
    .map(file => {
        const definition = readFileSync(join(AGENTS_DIR, file), 'utf8');
        const [, agentType] = /^name: (\S+)$/m.exec(definition) ?? [];
        const samples = definition.matchAll(/```json\n([\s\S]*?)```/g);
        const signals = [...samples].map(([, sample]) => {
            const report = sample.replace(/: \{[^{}"\n]+\}/g, ': 1');
            return { status: JSON.parse(report).status, report };
        });
        return { agentType, signals };
    });

/** Transcript entries. Claude Code writes one JSON line per content block. */
const assistantEntry = (block: object) => ({
    type: 'assistant',
    message: { role: 'assistant', content: [block] },
});
const promptEntry = (content: string) => ({
    type: 'user',
    message: { role: 'user', content },
});
/** Its text must never be taken for the sub-agent's report. */
const toolResultEntry = {
    type: 'user',
    message: {
        role: 'user',
        content: [{ type: 'tool_result' }, { type: 'text', text: 'Reminder.' }],
    },
};

/** The two ways to report: the last text, or in auto mode a tool call. */
const reportAsText = (text: string) => [assistantEntry({ type: 'text', text })];
const reportAsHandback = (message: string) => [
    assistantEntry({
        type: 'tool_use',
        name: 'SubagentHandback',
        input: { message },
    }),
    toolResultEntry,
];

describe('validate-exit-signal hook', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'exit-signal-'));

    afterAll(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    const runHook = (stdin: string) =>
        spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });

    /** Runs the hook for review-agent, unless `input` names another agent. */
    const stopAgent = (input: object) =>
        runHook(JSON.stringify({ agent_type: 'review-agent', ...input }));

    /** Writes a transcript. A further prompt in `entries` starts a new run. */
    const writeTranscript = (...entries: object[]) => {
        const path = join(mkdtempSync(join(tempDir, 'run-')), 'agent.jsonl');
        const lines = [
            promptEntry('Review the branch.'),
            assistantEntry({ type: 'thinking', thinking: '' }),
            ...entries,
            { type: 'attachment' },
        ].map(entry => `${JSON.stringify(entry)}\n`);
        writeFileSync(path, lines.join(''));
        return path;
    };

    it('finds documented signals in every agent definition', () => {
        expect(AGENTS).not.toEqual([]);
        expect(AGENTS.filter(({ signals }) => signals.length === 0)).toEqual(
            []
        );
    });

    describe.each(AGENTS)('when $agentType stops', ({ agentType, signals }) => {
        it.each(signals)('accepts its "$status" signal', ({ report }) => {
            expect(
                stopAgent({
                    agent_type: agentType,
                    last_assistant_message: report,
                }).status
            ).toBe(ALLOW_STOP);
        });

        it('accepts "failed", which CLAUDE.md routes for any agent', () => {
            expect(
                stopAgent({
                    agent_type: agentType,
                    last_assistant_message: JSON.stringify({
                        agent: agentType,
                        status: 'failed',
                    }),
                }).status
            ).toBe(ALLOW_STOP);
        });

        it('blocks a report without a signal', () => {
            expect(
                stopAgent({
                    agent_type: agentType,
                    last_assistant_message: NO_SIGNAL,
                }).status
            ).toBe(BLOCK_STOP);
        });
    });

    describe('when the report is only in the sub-agent transcript', () => {
        const REPORT_KINDS = [
            { kind: 'last text', report: reportAsText },
            { kind: 'SubagentHandback call', report: reportAsHandback },
        ];

        it.each(REPORT_KINDS)('accepts a signal in the $kind', ({ report }) => {
            expect(
                stopAgent({
                    agent_transcript_path: writeTranscript(
                        ...report(NESTED_SIGNAL)
                    ),
                }).status
            ).toBe(ALLOW_STOP);
        });

        it.each(REPORT_KINDS)(
            'blocks when the $kind has no signal but an earlier one had',
            ({ report }) => {
                expect(
                    stopAgent({
                        agent_transcript_path: writeTranscript(
                            ...report(NESTED_SIGNAL),
                            ...report(NO_SIGNAL)
                        ),
                    }).status
                ).toBe(BLOCK_STOP);
            }
        );

        it('prefers the handed-back report over a closing text', () => {
            expect(
                stopAgent({
                    last_assistant_message: NO_SIGNAL,
                    agent_transcript_path: writeTranscript(
                        ...reportAsHandback(NESTED_SIGNAL),
                        ...reportAsText(NO_SIGNAL)
                    ),
                }).status
            ).toBe(ALLOW_STOP);
        });

        it('ignores a signal from before the sub-agent was resumed', () => {
            expect(
                stopAgent({
                    last_assistant_message: NO_SIGNAL,
                    agent_transcript_path: writeTranscript(
                        ...reportAsHandback(NESTED_SIGNAL),
                        promptEntry('Review it again.'),
                        ...reportAsText(NO_SIGNAL)
                    ),
                }).status
            ).toBe(BLOCK_STOP);
        });

        it('ignores a signal in the main session transcript', () => {
            expect(
                stopAgent({
                    transcript_path: writeTranscript(
                        ...reportAsText(NESTED_SIGNAL)
                    ),
                    agent_transcript_path: writeTranscript(
                        ...reportAsText(NO_SIGNAL)
                    ),
                }).status
            ).toBe(BLOCK_STOP);
        });
    });

    describe('when the transcript is unusable', () => {
        it.each([
            ['missing', () => join(tempDir, 'missing.jsonl')],
            [
                'in an unknown format',
                () => writeTranscript({ type: 'assistant', message: {} }),
            ],
        ])('still judges last_assistant_message if it is %s', (_why, path) => {
            expect(
                stopAgent({
                    last_assistant_message: NO_SIGNAL,
                    agent_transcript_path: path(),
                }).status
            ).toBe(BLOCK_STOP);
        });
    });

    describe('when text surrounds the signal', () => {
        it.each([
            ['after prose with braces', `Read \`{ a }\`.\n${NESTED_SIGNAL}`],
            ['after another JSON object', `{ "draft": 1 }\n${NESTED_SIGNAL}`],
            ['in a code fence', `\`\`\`json\n${NESTED_SIGNAL}\n\`\`\``],
        ])('finds the signal %s', (_place, report) => {
            expect(stopAgent({ last_assistant_message: report }).status).toBe(
                ALLOW_STOP
            );
        });
    });

    describe('when the signal is malformed', () => {
        it.each([
            [
                'cut off after a finding',
                NESTED_SIGNAL.split(',"recommended"')[0],
                'missing or malformed',
            ],
            [
                'without a status',
                '{ "agent": "review-agent" }',
                'Invalid status: "undefined"',
            ],
            [
                'with an unknown status',
                '{ "agent": "review-agent", "status": "finished" }',
                'Invalid status: "finished"',
            ],
            [
                'with a status of another agent',
                '{ "agent": "review-agent", "status": "done" }',
                'Invalid status: "done"',
            ],
            [
                'naming another agent',
                '{ "agent": "git-agent", "status": "done" }',
                'Wrong agent name: "git-agent"',
            ],
        ])('blocks a signal %s and says why', (_defect, report, feedback) => {
            const { status, stderr } = stopAgent({
                last_assistant_message: report,
            });
            expect(status).toBe(BLOCK_STOP);
            expect(stderr).toContain(feedback);
        });
    });

    describe('when blocking would be wrong', () => {
        it.each(['Explore', 'general-purpose', ''])(
            'lets another sub-agent stop (agent_type "%s")',
            agentType => {
                expect(
                    stopAgent({
                        agent_type: agentType,
                        last_assistant_message: NO_SIGNAL,
                    }).status
                ).toBe(ALLOW_STOP);
            }
        );

        it('never blocks the same sub-agent twice', () => {
            expect(
                stopAgent({
                    stop_hook_active: true,
                    last_assistant_message: NO_SIGNAL,
                }).status
            ).toBe(ALLOW_STOP);
        });

        it.each(['', 'not json'])('allows unreadable input "%s"', stdin => {
            expect(runHook(stdin).status).toBe(ALLOW_STOP);
        });

        it('allows a stop when the transcript cannot be read', () => {
            expect(
                stopAgent({
                    agent_transcript_path: join(tempDir, 'missing.jsonl'),
                }).status
            ).toBe(ALLOW_STOP);
        });

        it('allows a stop when the transcript holds no report', () => {
            expect(
                stopAgent({ agent_transcript_path: writeTranscript() }).status
            ).toBe(ALLOW_STOP);
        });
    });
});
