// Stand-in for the `claude` CLI: replays the recorded tool-use turn, but with
// the session id it was asked to resume (or a fresh one) and the prompt it got
// on stdin echoed back, so tests can check argument and stdin handling.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args.includes('--version')) {
    console.log('9.9.9 (Fake Claude Code)');
    process.exit(0);
}
const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};
let stdin = '';
process.stdin.on('data', (c) => (stdin += c));
process.stdin.on('end', async () => {
    const session = flag('--resume') || 'fake-session-1';
    if (stdin.includes('FAIL')) {
        console.log(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'boom', session_id: session, usage: {} }));
        return;
    }
    if (stdin.includes('HANG')) {
        console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: session, model: 'fake' }));
        setInterval(() => {}, 1000);
        return;
    }
    const lines = readFileSync(new URL('./claude-tool-turn.jsonl', import.meta.url), 'utf8').trim().split('\n');
    for (const line of lines) {
        const obj = JSON.parse(line);
        if (obj.session_id) obj.session_id = session;
        if (obj.type === 'result') {
            // Echo what we received as a non-streamed assistant message.
            const echo = { args, stdin };
            console.log(JSON.stringify({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { id: 'echo', role: 'assistant', content: [{ type: 'text', text: `\nECHO${JSON.stringify(echo)}` }] } }));
        }
        console.log(JSON.stringify(obj));
    }
});
