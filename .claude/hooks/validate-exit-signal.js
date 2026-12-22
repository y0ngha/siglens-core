#!/usr/bin/env node

/**
 * SubagentStop hook — validates that this project's sub-agents emit a proper
 * exit signal ("Exit Signal Contract" in CLAUDE.md).
 *
 * Claude Code passes hook input via stdin as JSON
 * (https://code.claude.com/docs/en/hooks#subagentstop).
 * Input shape: { agent_type, last_assistant_message, agent_transcript_path,
 * stop_hook_active, ... }. `transcript_path` is there too, but it points to the
 * main session's transcript, not the sub-agent's.
 *
 * Exit codes:
 * 0 — valid exit signal found, or nothing to validate (another sub-agent, one
 * that was already blocked once, a hook error): allow the sub-agent to stop
 * 2 — no valid exit signal found, block the sub-agent from stopping
 * (stderr is fed back to the sub-agent as an error message)
 */

const fs = require('fs');

// The sub-agents in .claude/agents/ and the statuses each may end with.
// CLAUDE.md routes "failed" for all of them. Other sub-agents have no exit signal.
const STATUSES_BY_AGENT = {
    'review-agent': [
        'approved',
        'changes_requested',
        'loop_limit_reached',
        'failed',
    ],
    'mistake-managing-agent': ['done', 'failed'],
    'git-agent': ['done', 'failed'],
    'issue-agent': ['done', 'failed'],
};

function getHookInput() {
    // File descriptor 0, not '/dev/stdin': Claude Code connects stdin as a
    // socket, and Linux cannot reopen a socket by path (ENXIO).
    return JSON.parse(fs.readFileSync(0, 'utf8'));
}

/** The transcript's entries, one per line, without blank or partial lines. */
function getTranscriptEntries(transcriptPath) {
    return fs
        .readFileSync(transcriptPath, 'utf8')
        .split('\n')
        .flatMap(line => {
            try {
                return [JSON.parse(line)];
            } catch {
                return [];
            }
        });
}

/**
 * The report in the sub-agent's own transcript, or undefined if there is none.
 *
 * In auto mode a sub-agent reports by calling the SubagentHandback tool.
 * `last_assistant_message` holds that report only since Claude Code 2.1.353.
 * Before that it is absent or holds a closing text, so the tool call is the
 * only place to find the report.
 */
function getTranscriptReport(transcriptPath) {
    try {
        const entries = getTranscriptEntries(transcriptPath);
        // A resumed sub-agent keeps its earlier runs in the same transcript. A
        // run starts with a prompt, whose content is a string (a tool result's
        // is an array).
        const lastPrompt = entries.findLastIndex(
            ({ type, message }) =>
                type === 'user' && typeof message.content === 'string'
        );
        const blocks = entries
            .slice(lastPrompt + 1)
            .filter(({ type }) => type === 'assistant')
            .flatMap(({ message }) => message.content);
        const handback = blocks.findLast(
            ({ name }) => name === 'SubagentHandback'
        );
        const text = blocks.findLast(({ type }) => type === 'text');

        return handback ? handback.input.message : text?.text;
    } catch {
        // Without a usable transcript, `last_assistant_message` is judged alone
        return undefined;
    }
}

/**
 * The JSON object that ends the report, or null. Text around it (prose, a code
 * fence) is ignored: the first `{` from which everything up to the last `}`
 * parses opens the outermost object, however deeply it is nested.
 */
function parseFinalObject(report) {
    const end = report.lastIndexOf('}') + 1;

    for (
        let start = report.indexOf('{');
        start !== -1;
        start = report.indexOf('{', start + 1)
    ) {
        try {
            return JSON.parse(report.slice(start, end));
        } catch {}
    }

    return null;
}

function validateSignal(signal, agentType) {
    const validStatuses = STATUSES_BY_AGENT[agentType];

    if (!signal) {
        exitWithError(
            '[hook] ⚠️  Sub-agent did not emit a valid exit signal: the JSON is missing or malformed.\n' +
                'Emit the exit signal JSON defined in your instructions as the final output, with nothing after it.\n' +
                `It needs "agent": "${agentType}" and a "status" field.`
        );
    }

    if (signal.agent !== agentType) {
        exitWithError(
            `[hook] ⚠️  Wrong agent name: "${signal.agent}". Expected: "${agentType}"`
        );
    }

    if (!validStatuses.includes(signal.status)) {
        exitWithError(
            `[hook] ⚠️  Invalid status: "${signal.status}". Expected one of: ${validStatuses.join(', ')}`
        );
    }
}

function exitWithError(message) {
    console.error(message);
    process.exit(2);
}

function main() {
    const input = getHookInput();

    // Prevent infinite loop: if SubagentStop was already triggered once, allow stop
    if (input.stop_hook_active === true) {
        process.exit(0);
    }

    if (!Object.hasOwn(STATUSES_BY_AGENT, input.agent_type)) {
        process.exit(0);
    }

    const reports = [
        input.last_assistant_message,
        getTranscriptReport(input.agent_transcript_path),
    ].filter(Boolean);

    // Nothing to judge is a hook error, not a missing signal
    if (reports.length === 0) {
        throw new Error('no report in the hook input or the transcript');
    }

    const signal = reports.map(parseFinalObject).find(object => object?.agent);

    validateSignal(signal, input.agent_type);

    console.log(
        `[hook] ✅ Exit signal valid: agent=${signal.agent} status=${signal.status}`
    );
    process.exit(0);
}

try {
    main();
} catch (error) {
    // Don't block on hook errors. The message only shows in the debug log.
    console.error(`[hook] Exit signal not checked: ${error.message}`);
    process.exit(0);
}
