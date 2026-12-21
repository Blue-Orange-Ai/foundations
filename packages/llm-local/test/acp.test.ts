import { afterEach, describe, expect, it } from 'vitest';

import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { AccessMode } from '../src/protocol';
import { AcpAdapter } from '../src/server/adapters/AcpAdapter';
import { createInProcessConnection } from '../src/server/inProcess';
import { LocalAgentHost, LocalAgentHostOptions } from '../src/server/LocalAgentHost';
import { fake, runChat } from './helpers';

let hosts: LocalAgentHost[] = [];
afterEach(async () => {
    await Promise.all(hosts.map((h) => h.dispose()));
    hosts = [];
});

const setup = (access: AccessMode, opts: LocalAgentHostOptions = {}) => {
    const host = new LocalAgentHost({
        adapters: [new AcpAdapter({ id: 'fake-acp', displayName: 'Fake ACP', ...fake('fake-acp-agent.mjs') })],
        cwd: process.cwd(),
        access,
        ...opts,
    });
    hosts.push(host);
    return { host, transport: new LocalAgentTransport(createInProcessConnection(host)) };
};

describe('AcpAdapter', () => {
    it('streams thoughts, tool calls and text, allowing edits under workspace-write', async () => {
        const { transport } = setup('workspace-write');
        const out = await runChat(transport, { prompt: 'edit it', conversation_id: 'a' });
        expect(out.error).toBeUndefined();
        expect(out.events.find((e) => e.type === 'THINKING')?.content).toBe('thinking…');
        const actions = out.events.filter((e) => e.type === 'ACTION').map((e) => e.action!);
        expect(actions[0]).toMatchObject({ id: 't1', action_type: 'WRITE_FILE', status: 'RUNNING', title: 'Edit a.txt' });
        expect(actions.at(-1)).toMatchObject({ id: 't1', status: 'COMPLETE', detail: 'edited', title: 'Edit a.txt' });
        expect(out.text).toContain('session=acp-session-1');
    });

    it('denies edits under read-only by default', async () => {
        const { transport } = setup('read-only');
        const out = await runChat(transport, { prompt: 'edit it' });
        const last = out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!;
        expect(last).toMatchObject({ status: 'ERROR', detail: 'denied' });
    });

    it('lets the app answer permission requests', async () => {
        const seen: any[] = [];
        const { transport } = setup('read-only', {
            onPermissionRequest: (req) => {
                seen.push(req);
                return 'yes';
            },
        });
        const out = await runChat(transport, { prompt: 'edit it', conversation_id: 'p' });
        expect(seen[0]).toMatchObject({ providerId: 'fake-acp', conversationId: 'p', kind: 'edit', title: 'Edit a.txt' });
        expect(out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!.status).toBe('COMPLETE');
    });

    it('reuses the session for a conversation and sends the transcript only to a fresh one', async () => {
        const { transport } = setup('workspace-write');
        const history = [{ content: 'earlier', message_type: 'PROMPT' as const, created_at: '' }];
        const first = await runChat(transport, { prompt: 'one', conversation_id: 'same', history });
        expect(first.text).toContain('acp-session-1');
        expect(first.text).toContain('User: earlier');
        const second = await runChat(transport, { prompt: 'two', conversation_id: 'same', history });
        expect(second.text).toContain('acp-session-1');
        expect(second.text).toContain('prompt="two"');
        const other = await runChat(transport, { prompt: 'three', conversation_id: 'other' });
        expect(other.text).toContain('acp-session-2');
    });

    it('cancels a running prompt', async () => {
        const { host, transport } = setup('workspace-write');
        await new Promise<void>((resolve) => {
            const h = transport.chat({ prompt: 'HANG', conversation_id: 'h' } as any, { onEvent: () => undefined, onDone: resolve });
            setTimeout(() => h.abort(), 200);
        });
        await new Promise((r) => setTimeout(r, 200));
        expect((host as any).turns.size).toBe(0);
    });

    it('can forget a conversation', async () => {
        const { transport } = setup('workspace-write');
        await runChat(transport, { prompt: 'one', conversation_id: 'f' });
        expect(await transport.forgetConversation('f')).toEqual({ forgotten: true });
        const again = await runChat(transport, { prompt: 'two', conversation_id: 'f' });
        expect(again.text).toContain('acp-session-2');
    });
});
