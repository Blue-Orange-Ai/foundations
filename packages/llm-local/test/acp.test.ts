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

    it('denies edits outside the access mode when configured to', async () => {
        const { transport } = setup('read-only', { whenOutsideAccess: 'deny' });
        const out = await runChat(transport, { prompt: 'edit it' });
        const last = out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!;
        expect(last).toMatchObject({ status: 'ERROR', detail: 'denied' });
    });

    it('asks the user in the chat about edits outside the access mode', async () => {
        const { host, transport } = setup('read-only');
        const out = await runChat(transport, { prompt: 'edit it', conversation_id: 'ask' }, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') {
                expect(event.request).toMatchObject({
                    kind: 'PERMISSION',
                    title: 'Edit a.txt',
                    tool_call_id: 't1',
                    provider: 'fake-acp',
                    questions: [{ id: 'decision', options: [{ id: 'yes', label: 'Allow', kind: 'allow_once' }, { id: 'no', label: 'Reject', kind: 'reject_once' }] }],
                });
                expect(host.pendingRequests()).toHaveLength(1);
                await transport.respond(event.request.id, { answers: { decision: { choices: ['yes'] } } });
            }
        });
        expect(out.error).toBeUndefined();
        const requests = out.events.filter((e) => e.type === 'REQUEST').map((e) => e.request!);
        expect(requests.map((r) => r.status)).toEqual(['PENDING', 'ANSWERED']);
        expect(out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!.status).toBe('COMPLETE');
        expect(host.pendingRequests()).toHaveLength(0);
    });

    it('treats a dismissed question as a cancelled permission', async () => {
        const { transport } = setup('read-only');
        const out = await runChat(transport, { prompt: 'edit it' }, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') await transport.respond(event.request.id, null);
        });
        expect(out.events.filter((e) => e.type === 'REQUEST').at(-1)!.request!.status).toBe('CANCELLED');
        expect(out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!).toMatchObject({ status: 'ERROR', detail: 'denied' });
        // Answering twice is refused.
        const id = out.events.find((e) => e.type === 'REQUEST')!.request!.id;
        await expect(transport.respond(id, null)).rejects.toThrow(/no longer waiting/);
    });

    it('cancels a waiting question when the turn is stopped', async () => {
        const { host, transport } = setup('read-only');
        await new Promise<void>((resolve) => {
            const h = transport.chat({ prompt: 'edit it' } as any, {
                onEvent: (e) => {
                    if (e.type === 'REQUEST') setTimeout(() => h.abort(), 20);
                },
                onDone: resolve,
            });
        });
        await new Promise((r) => setTimeout(r, 100));
        expect(host.pendingRequests()).toHaveLength(0);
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

    it('shows the diffs of edits', async () => {
        const { transport } = setup('workspace-write');
        const out = await runChat(transport, { prompt: 'edit it', conversation_id: 'd' });
        const last = out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!;
        expect(last).toMatchObject({ status: 'COMPLETE', detail: 'edited' });
        expect(last.diffs).toEqual([{ path: 'a.txt', old_text: 'one\ntwo\n', new_text: 'one\n2\n' }]);
    });

    it('describes modes and commands before the first turn, and the turn reuses that session', async () => {
        const { transport } = setup('workspace-write');
        const info = await transport.getSessionInfo({ model: 'fake-acp/default', conversation_id: 'm' });
        expect(info.modes).toEqual([
            { id: 'ask', name: 'Ask', description: 'Answers without editing' },
            { id: 'code', name: 'Code', description: null },
        ]);
        expect(info.current_mode).toBe('code');
        expect(info.commands).toEqual([
            { name: 'review', description: 'Review the changes', hint: null },
            { name: 'test', description: 'Run the tests', hint: 'test name' },
        ]);
        const out = await runChat(transport, { prompt: 'hi', model: 'fake-acp/default', conversation_id: 'm' });
        expect(out.text).toContain('session=acp-session-1 mode=code');
        const session = out.events.find((e) => e.type === 'SESSION')!.session!;
        expect(session).toMatchObject({ current_mode: 'code', commands: info.commands });
    });

    it('switches the session mode the request asks for', async () => {
        const { transport } = setup('workspace-write');
        const out = await runChat(transport, { prompt: 'hi', conversation_id: 's', mode: 'ask' } as any);
        expect(out.error).toBeUndefined();
        expect(out.text).toContain('mode=ask');
        const sessions = out.events.filter((e) => e.type === 'SESSION').map((e) => e.session!);
        expect(sessions.some((s) => s.current_mode === 'ask')).toBe(true);
        // Unknown modes are ignored rather than failing the turn.
        const again = await runChat(transport, { prompt: 'hi', conversation_id: 's', mode: 'nope' } as any);
        expect(again.error).toBeUndefined();
        expect(again.text).toContain('mode=ask');
    });

    it('can forget a conversation', async () => {
        const { transport } = setup('workspace-write');
        await runChat(transport, { prompt: 'one', conversation_id: 'f' });
        expect(await transport.forgetConversation('f')).toEqual({ forgotten: true });
        const again = await runChat(transport, { prompt: 'two', conversation_id: 'f' });
        expect(again.text).toContain('acp-session-2');
    });
});
