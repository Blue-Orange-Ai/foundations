// Stand-in for the `claude` CLI in SDK mode (stream-json in and out).
// - Answers the initialize control request.
// - Takes the prompt from the first stream-json user message.
// - "ASK" prompts: sends an AskUserQuestion can_use_tool request.
// - "WRITE" prompts: sends a Write can_use_tool request.
// - "PLAN" prompts: sends an ExitPlanMode can_use_tool request.
// - "EDIT" prompts: an Edit tool call, run without asking.
// - "FAIL" / "HANG" as before; anything else replays the recorded turn.
// Every completed turn ends with an ECHO of {args, stdin, control} so tests
// can check the arguments, the prompt and what the host answered.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
if (args.includes('--version')) {
    console.log('9.9.9 (Fake Claude Code)');
    process.exit(0);
}
const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};
const session = flag('--resume') || 'fake-session-1';
const out = (o) => console.log(JSON.stringify(o));
const waiting = new Map();
const ask = (request) =>
    new Promise((resolve) => {
        const id = `ctl-${waiting.size + 1}`;
        waiting.set(id, resolve);
        out({ type: 'control_request', request_id: id, request });
    });
const echo = (stdin, control) =>
    out({
        type: 'assistant',
        session_id: session,
        parent_tool_use_id: null,
        message: { id: 'echo', role: 'assistant', content: [{ type: 'text', text: `\nECHO${JSON.stringify({ args, stdin, control })}` }] },
    });
const result = () =>
    out({ type: 'result', subtype: 'success', is_error: false, session_id: session, usage: { input_tokens: 1, output_tokens: 1 } });

let started = false;
createInterface({ input: process.stdin }).on('line', async (line) => {
    const msg = JSON.parse(line);
    if (msg.type === 'control_response') {
        waiting.get(msg.response.request_id)?.(msg.response);
        return;
    }
    if (msg.type === 'control_request' && msg.request.subtype === 'initialize') {
        out({
            type: 'control_response',
            response: {
                subtype: 'success',
                request_id: msg.request_id,
                response: {
                    commands: [
                        { name: 'review', description: 'Review a pull request', argumentHint: '<pr>', builtin: true },
                        { name: 'compact', description: 'Summarise the conversation', argumentHint: '' },
                    ],
                    current_permission_mode: flag('--permission-mode') || 'default',
                },
            },
        });
        return;
    }
    if (msg.type !== 'user' || started) return;
    started = true;
    const stdin = msg.message.content.map((c) => c.text).join('');
    out({ type: 'system', subtype: 'init', session_id: session, model: 'fake-model' });

    if (stdin.includes('FAIL')) {
        out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'boom', session_id: session, usage: {} });
        return;
    }
    if (stdin.includes('HANG')) return; // stays open until killed
    if (stdin.includes('ASK')) {
        const input = {
            questions: [
                { question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Red', description: 'warm' }, { label: 'Blue', description: 'cool' }] },
                { question: 'Which sizes?', header: 'Size', multiSelect: true, options: [{ label: 'S' }, { label: 'M' }, { label: 'L' }] },
            ],
        };
        out({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 'tu-ask', name: 'AskUserQuestion', input }] } });
        const control = await ask({ subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input, tool_use_id: 'tu-ask', requires_user_interaction: true });
        out({ type: 'user', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu-ask', content: 'answered' }] } });
        echo(stdin, control);
        result();
        return;
    }
    if (stdin.includes('PLAN')) {
        const input = { plan: '1. Do the thing\n2. Check it', planFilePath: '/plans/p.md' };
        out({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 'tu-plan', name: 'ExitPlanMode', input }] } });
        const control = await ask({ subtype: 'can_use_tool', tool_name: 'ExitPlanMode', input, tool_use_id: 'tu-plan', requires_user_interaction: true });
        out({ type: 'user', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu-plan', content: 'ok' }] } });
        echo(stdin, control);
        result();
        return;
    }
    if (stdin.includes('EDIT')) {
        const input = { file_path: '/work/a.txt', old_string: 'one\ntwo', new_string: 'one\n2' };
        out({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 'tu-e', name: 'Edit', input }] } });
        out({ type: 'user', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu-e', content: 'edited' }] } });
        echo(stdin, null);
        result();
        return;
    }
    if (stdin.includes('WRITE')) {
        const input = { file_path: '/work/a.txt', content: 'hi' };
        out({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 'tu-w', name: 'Write', input }] } });
        const control = await ask({
            subtype: 'can_use_tool',
            tool_name: 'Write',
            input,
            description: 'a.txt',
            tool_use_id: 'tu-w',
            permission_suggestions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
        });
        const allowed = control.response?.behavior === 'allow';
        out({ type: 'user', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu-w', content: allowed ? 'written' : 'denied', is_error: !allowed }] } });
        echo(stdin, control);
        result();
        return;
    }

    const lines = readFileSync(new URL('./claude-tool-turn.jsonl', import.meta.url), 'utf8').trim().split('\n');
    for (const raw of lines) {
        const obj = JSON.parse(raw);
        if (obj.session_id) obj.session_id = session;
        if (obj.type === 'result') echo(stdin, null);
        out(obj);
    }
});
