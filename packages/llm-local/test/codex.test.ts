import { describe, expect, it } from 'vitest';

import { StreamAccumulator } from '../../llm-client/src/services/StreamAccumulator';
import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { CodexAdapter, CodexEventMapper } from '../src/server/adapters/CodexAdapter';
import { createInProcessConnection } from '../src/server/inProcess';
import { LocalAgentHost } from '../src/server/LocalAgentHost';
import { echoOf, fake, runChat } from './helpers';

const setup = () => {
    const host = new LocalAgentHost({ adapters: [new CodexAdapter(fake('fake-codex.mjs'))], cwd: process.cwd() });
    return new LocalAgentTransport(createInProcessConnection(host));
};

describe('CodexEventMapper', () => {
    it('treats an error followed by turn.completed as transient', () => {
        const m = new CodexEventMapper();
        m.map({ type: 'error', message: 'reconnecting' });
        m.map({ type: 'turn.completed', usage: {} });
        expect(m.error).toBeUndefined();
    });

    it('marks a non-zero exit code as an error action', () => {
        const [e] = new CodexEventMapper().map({
            type: 'item.completed',
            item: { id: 'i', type: 'command_execution', command: 'false', aggregated_output: '', exit_code: 1, status: 'completed' },
        });
        expect(e.action?.status).toBe('ERROR');
    });
});

describe('CodexAdapter through the host', () => {
    it('renders reasoning, commands, file changes and the answer', async () => {
        const out = await runChat(setup(), { prompt: 'do it', conversation_id: 'x', system_prompt: 'Be brief.' });
        expect(out.error).toBeUndefined();
        const acc = new StreamAccumulator();
        out.events.forEach((e) => acc.apply(e));
        const parts = acc.finalise() as any[];
        expect(parts.map((p) => p.type)).toEqual(['reasoning', 'action', 'action', 'text']);
        expect(parts[1]).toMatchObject({ actionType: 'RUN_COMMAND', title: 'ls', status: 'COMPLETE', detail: 'a.txt\n' });
        expect(parts[2]).toMatchObject({ actionType: 'WRITE_FILE', title: 'Update a.txt', status: 'COMPLETE' });
        expect(acc.getUsage()).toMatchObject({ request_tokens: 10, response_tokens: 5, total_tokens: 15 });

        const { args, stdin } = echoOf(out.text);
        expect(args.slice(0, 3)).toEqual(['exec', '--json', '-s']);
        expect(args).toEqual(expect.arrayContaining(['workspace-write', '-C', process.cwd(), '--skip-git-repo-check']));
        expect(args).not.toContain('resume');
        expect(args.at(-1)).toBe('-');
        expect(stdin).toBe('Be brief.\n\ndo it');
    });

    it('resumes the bound thread on the next turn', async () => {
        const transport = setup();
        await runChat(transport, { prompt: 'one', conversation_id: 'conv' });
        const out = await runChat(transport, { prompt: 'two', conversation_id: 'conv', system_prompt: 'Be brief.' });
        const { args, stdin } = echoOf(out.text);
        const r = args.indexOf('resume');
        expect(args.slice(r, r + 3)).toEqual(['resume', 'thread-abc', '-']);
        // exec-level options come before the subcommand
        expect(args.indexOf('-s')).toBeLessThan(r);
        expect(stdin).toBe('two');
    });

    it('reports turn.failed', async () => {
        const out = await runChat(setup(), { prompt: 'FAIL' });
        expect(out.error?.message).toBe('model refused');
    });
});
