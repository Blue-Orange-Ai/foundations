// Minimal ACP agent over stdio for tests: one session per session/new, asks
// for permission before an "edit", streams thoughts/text/tool updates.
import { createInterface } from 'node:readline';

if (process.argv.includes('--version')) {
    console.log('fake-acp 1.0');
    process.exit(0);
}
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
let nextId = 1000;
const waiting = new Map();
const request = (method, params) =>
    new Promise((resolve) => {
        const id = nextId++;
        waiting.set(id, resolve);
        send({ id, method, params });
    });
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
let sessions = 0;
const cancelled = new Set();

createInterface({ input: process.stdin }).on('line', async (line) => {
    const msg = JSON.parse(line);
    if (msg.id !== undefined && !msg.method) {
        waiting.get(msg.id)?.(msg.result);
        return;
    }
    const { id, method, params } = msg;
    switch (method) {
        case 'initialize':
            return send({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false } } });
        case 'session/new':
            return send({ id, result: { sessionId: `acp-session-${++sessions}` } });
        case 'session/cancel':
            cancelled.add(params.sessionId);
            return;
        case 'session/prompt': {
            const sid = params.sessionId;
            const text = params.prompt.map((p) => p.text).join('');
            if (text.includes('HANG')) {
                const timer = setInterval(() => {
                    if (cancelled.has(sid)) {
                        clearInterval(timer);
                        send({ id, result: { stopReason: 'cancelled' } });
                    }
                }, 10);
                return;
            }
            update(sid, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking…' } });
            update(sid, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Edit a.txt', kind: 'edit', status: 'pending', rawInput: { path: 'a.txt' } });
            const perm = await request('session/request_permission', {
                sessionId: sid,
                toolCall: { toolCallId: 't1', title: 'Edit a.txt', kind: 'edit' },
                options: [
                    { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
                    { optionId: 'no', name: 'Reject', kind: 'reject_once' },
                ],
            });
            const allowed = perm?.outcome?.outcome === 'selected' && perm.outcome.optionId === 'yes';
            update(sid, {
                sessionUpdate: 'tool_call_update',
                toolCallId: 't1',
                status: allowed ? 'completed' : 'failed',
                content: [{ type: 'content', content: { type: 'text', text: allowed ? 'edited' : 'denied' } }],
            });
            update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `session=${sid} ` } });
            update(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `prompt=${JSON.stringify(text)}` } });
            return send({ id, result: { stopReason: 'end_turn' } });
        }
        default:
            return send({ id, error: { code: -32601, message: 'nope' } });
    }
});
