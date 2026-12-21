// Stand-in for `codex exec --json`.
const args = process.argv.slice(2);
if (args.includes('--version')) {
    console.log('codex-cli 0.0.0-fake');
    process.exit(0);
}
let stdin = '';
process.stdin.on('data', (c) => (stdin += c));
process.stdin.on('end', () => {
    const resumeAt = args.indexOf('resume');
    const thread = resumeAt >= 0 ? args[resumeAt + 1] : 'thread-abc';
    const out = (o) => console.log(JSON.stringify(o));
    out({ type: 'thread.started', thread_id: thread });
    out({ type: 'turn.started' });
    if (stdin.includes('FAIL')) {
        out({ type: 'error', message: 'stream disconnected' });
        out({ type: 'turn.failed', error: { message: 'model refused' } });
        return;
    }
    out({ type: 'item.completed', item: { id: 'item_0', type: 'reasoning', text: '**Looking around**' } });
    out({ type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: 'ls', aggregated_output: '', exit_code: null, status: 'in_progress' } });
    out({ type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: 'ls', aggregated_output: 'a.txt\n', exit_code: 0, status: 'completed' } });
    out({ type: 'item.completed', item: { id: 'item_2', type: 'file_change', changes: [{ path: 'a.txt', kind: 'update' }], status: 'completed' } });
    out({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: JSON.stringify({ args, stdin }) } });
    out({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 5 } });
});
