import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// The real UI reducer, so these tests check what the chat would render.
import { StreamAccumulator } from '../../llm-client/src/services/StreamAccumulator';
import { createInProcessConnection } from '../src/server/inProcess';
import { LocalAgentHost } from '../src/server/LocalAgentHost';
import { ClaudeCodeAdapter, ClaudeStreamMapper, claudeToolDiffs } from '../src/server/adapters/ClaudeCodeAdapter';
import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { echoOf, fake, fixture, runChat } from './helpers';

describe('ClaudeStreamMapper (recorded Claude Code output)', () => {
    const lines = readFileSync(fixture('claude-tool-turn.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

    it('turns a tool-use turn into one action, streamed text and usage', () => {
        const mapper = new ClaudeStreamMapper();
        const events = lines.flatMap((l) => mapper.map(l));
        const acc = new StreamAccumulator();
        events.forEach((e) => acc.apply(e));
        const parts = acc.finalise();

        expect(parts.map((p) => p.type)).toEqual(['action', 'text']);
        const action = parts[0] as any;
        expect(action).toMatchObject({ actionType: 'READ_FILE', status: 'COMPLETE', toolName: 'Read', title: 'Read /work/note.txt' });
        expect(action.detail).toContain('pineapple');
        // Deltas only: the full `assistant` message must not double the text.
        expect((parts[1] as any).text).toBe('The secret word in note.txt is "pineapple."');
        expect(acc.getUsage()?.response_tokens).toBeGreaterThan(0);
        expect(mapper.sessionId).toBe('208337b6-6131-426d-8575-8cc6461c04ef');
        expect(mapper.error).toBeUndefined();
        expect(mapper.finished).toBe(true);
    });

    it('reports an error result', () => {
        const mapper = new ClaudeStreamMapper();
        mapper.map({ type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's' });
        expect(mapper.error).toMatch(/error_max_turns/);
    });

    it('derives diffs from Edit, MultiEdit and Write inputs', () => {
        expect(claudeToolDiffs('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' })).toEqual([
            { path: 'a.ts', old_text: 'x', new_text: 'y' },
        ]);
        expect(
            claudeToolDiffs('MultiEdit', { file_path: 'a.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] }),
        ).toHaveLength(2);
        expect(claudeToolDiffs('Write', { file_path: 'new.ts', content: 'z' }, () => null)).toEqual([
            { path: 'new.ts', old_text: null, new_text: 'z' },
        ]);
        expect(claudeToolDiffs('Write', { file_path: 'old.ts', content: 'z' }, () => 'before')).toEqual([
            { path: 'old.ts', old_text: 'before', new_text: 'z' },
        ]);
        // Placed in the file when the snippet can be found there.
        expect(claudeToolDiffs('Edit', { file_path: 'a.ts', old_string: 'beta', new_string: 'BETA' }, () => 'alpha\nbeta\ngamma\n')).toEqual([
            { path: 'a.ts', old_text: 'beta', new_text: 'BETA', start_line: 2 },
        ]);
        expect(claudeToolDiffs('Read', { file_path: 'a.ts' })).toBeNull();
    });

    it('ignores subagent traffic', () => {
        const mapper = new ClaudeStreamMapper();
        expect(
            mapper.map({ type: 'stream_event', parent_tool_use_id: 'x', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } } }),
        ).toEqual([]);
    });
});

describe('ClaudeCodeAdapter through the host', () => {
    const setup = (opts: ConstructorParameters<typeof LocalAgentHost>[0] = {}) => {
        const host = new LocalAgentHost({ adapters: [new ClaudeCodeAdapter(fake('fake-claude.mjs'))], cwd: process.cwd(), ...opts });
        const transport = new LocalAgentTransport(createInProcessConnection(host));
        return { host, transport };
    };

    it('lists namespaced models with one default', async () => {
        const { transport } = setup();
        const models = await transport.getModels();
        expect(models.map((m) => m.name)).toEqual(['claude-code/default', 'claude-code/opus', 'claude-code/sonnet', 'claude-code/haiku']);
        expect(models.filter((m) => m.default)).toHaveLength(1);
        expect(await transport.getTools()).toEqual([]);
    });

    it('binds the conversation to the Claude session and resumes it', async () => {
        const { transport } = setup();
        const first = await runChat(transport, { prompt: 'hello', conversation_id: 'c1', model: 'claude-code/opus' });
        expect(first.error).toBeUndefined();
        const echo1 = echoOf(first.text);
        expect(echo1.stdin).toBe('hello');
        expect(echo1.args).toEqual(expect.arrayContaining(['-p', '--output-format', 'stream-json', '--model', 'opus', '--permission-mode', 'acceptEdits']));
        expect(echo1.args).not.toContain('--resume');
        expect(first.events.some((e) => e.type === 'ACTION')).toBe(true);

        const second = await runChat(transport, {
            prompt: 'again',
            conversation_id: 'c1',
            history: [{ content: 'hello', message_type: 'PROMPT', created_at: '' }],
        });
        const echo2 = echoOf(second.text);
        expect(echo2.args).toEqual(expect.arrayContaining(['--resume', 'fake-session-1']));
        // Resumed: the transcript is not replayed.
        expect(echo2.stdin).toBe('again');
    });

    it('replays history as a transcript when there is no thread to resume', async () => {
        const { transport } = setup();
        const out = await runChat(transport, {
            prompt: 'and now?',
            conversation_id: 'c-new',
            history: [
                { content: 'first question', message_type: 'PROMPT', created_at: '' },
                { content: 'first answer', message_type: 'RESPONSE', created_at: '' },
            ],
        });
        const { stdin } = echoOf(out.text);
        expect(stdin).toContain('User: first question');
        expect(stdin).toContain('Assistant: first answer');
        expect(stdin.endsWith('and now?')).toBe(true);
    });

    it('maps access modes, honouring the client only when allowed', async () => {
        const locked = setup({ access: 'read-only' });
        const a = echoOf((await runChat(locked.transport, { prompt: 'x', access: 'full-access' } as any)).text);
        expect(a.args).toEqual(expect.arrayContaining(['--permission-mode', 'manual']));

        const open = setup({ allowClientAccess: true });
        const b = echoOf((await runChat(open.transport, { prompt: 'x', access: 'full-access' } as any)).text);
        expect(b.args).toEqual(expect.arrayContaining(['--permission-mode', 'bypassPermissions']));
    });

    it('puts AskUserQuestion to the user and returns the answers to Claude Code', async () => {
        const { transport } = setup();
        const out = await runChat(transport, { prompt: 'ASK me things' }, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') {
                expect(event.request).toMatchObject({
                    kind: 'QUESTION',
                    title: 'Claude has a few questions',
                    tool_call_id: 'tu-ask',
                    questions: [
                        { id: 'q0', prompt: 'Which colour?', header: 'Colour', multiple: false, freeform: true, options: [{ id: 'o0', label: 'Red', description: 'warm' }, { id: 'o1', label: 'Blue' }] },
                        { id: 'q1', prompt: 'Which sizes?', multiple: true },
                    ],
                });
                await transport.respond(event.request.id, {
                    answers: { q0: { choices: ['o1'] }, q1: { choices: ['o0', 'o2'], text: 'XL too' } },
                });
            }
        });
        expect(out.error).toBeUndefined();
        const { control } = echoOf(out.text);
        expect(control.response).toEqual({
            behavior: 'allow',
            updatedInput: expect.objectContaining({ answers: { 'Which colour?': 'Blue', 'Which sizes?': 'S, L, XL too' } }),
        });
        // The questionnaire replaces the tool call in the transcript.
        expect(out.events.some((e) => e.type === 'ACTION' && e.action?.tool_name === 'AskUserQuestion')).toBe(false);
    });

    it('denies AskUserQuestion when the user dismisses it', async () => {
        const { transport } = setup();
        const out = await runChat(transport, { prompt: 'ASK' }, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') await transport.respond(event.request.id, null);
        });
        expect(echoOf(out.text).control.response.behavior).toBe('deny');
    });

    it('asks the user before a write under read-only, and offers "always allow"', async () => {
        const { transport } = setup({ access: 'read-only' });
        const out = await runChat(transport, { prompt: 'WRITE it' }, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') {
                expect(event.request).toMatchObject({ kind: 'PERMISSION', title: 'Write /work/a.txt', detail: 'a.txt' });
                expect(event.request.questions[0].options.map((o) => o.id)).toEqual(['allow', 'always', 'deny']);
                await transport.respond(event.request.id, { answers: { decision: { choices: ['always'] } } });
            }
        });
        const { control } = echoOf(out.text);
        expect(control.response).toMatchObject({
            behavior: 'allow',
            updatedInput: { file_path: '/work/a.txt', content: 'hi' },
            updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
        });
        expect(out.events.filter((e) => e.type === 'ACTION').at(-1)!.action!.status).toBe('COMPLETE');
    });

    it('allows writes the access mode covers without asking', async () => {
        const { transport } = setup({ access: 'workspace-write' });
        const out = await runChat(transport, { prompt: 'WRITE it' });
        expect(out.events.some((e) => e.type === 'REQUEST')).toBe(false);
        expect(echoOf(out.text).control.response.behavior).toBe('allow');
    });

    it('attaches diffs to edit tool calls', async () => {
        const { transport } = setup({ access: 'workspace-write' });
        const out = await runChat(transport, { prompt: 'EDIT it' });
        const actions = out.events.filter((e) => e.type === 'ACTION').map((e) => e.action!);
        const diff = [{ path: '/work/a.txt', old_text: 'one\ntwo', new_text: 'one\n2' }];
        expect(actions[0]).toMatchObject({ tool_name: 'Edit', status: 'RUNNING', diffs: diff });
        expect(actions.at(-1)).toMatchObject({ status: 'COMPLETE', diffs: diff });
    });

    it('describes its modes and slash commands, caching the commands per folder', async () => {
        const adapter = new ClaudeCodeAdapter(fake('fake-claude.mjs'));
        const host = new LocalAgentHost({ adapters: [adapter], cwd: process.cwd() });
        const transport = new LocalAgentTransport(createInProcessConnection(host));
        const info = await transport.getSessionInfo({ model: 'claude-code/default' });
        expect(info.modes!.map((m) => m.id)).toEqual(['default', 'plan']);
        expect(info.current_mode).toBe('default');
        expect(info.commands).toEqual([
            { name: 'review', description: 'Review a pull request', hint: '<pr>' },
            { name: 'compact', description: 'Summarise the conversation', hint: null },
        ]);
        const cached = (adapter as any).commandCache.get(process.cwd()).commands;
        await transport.getSessionInfo({ model: 'claude-code/default' });
        expect((adapter as any).commandCache.get(process.cwd()).commands).toBe(cached);
    });

    it('sends the commands it reports during a turn as a SESSION event', async () => {
        const { transport } = setup();
        const out = await runChat(transport, { prompt: 'hello' });
        const session = out.events.find((e) => e.type === 'SESSION')!.session!;
        expect(session.current_mode).toBe('default');
        expect(session.commands!.map((c) => c.name)).toEqual(['review', 'compact']);
    });

    it('runs plan mode and switches to the access mode when the plan is approved', async () => {
        const { transport } = setup({ access: 'workspace-write' });
        const out = await runChat(transport, { prompt: 'PLAN it', mode: 'plan' } as any, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') {
                expect(event.request).toMatchObject({ kind: 'PERMISSION', detail: '1. Do the thing\n2. Check it', tool_call_id: 'tu-plan' });
                expect(event.request.questions[0].options.map((o) => o.id)).toEqual(['approve', 'keep']);
                await transport.respond(event.request.id, { answers: { decision: { choices: ['approve'] } } });
            }
        });
        expect(out.error).toBeUndefined();
        const { args, control } = echoOf(out.text);
        expect(args).toEqual(expect.arrayContaining(['--permission-mode', 'plan']));
        expect(control.response).toMatchObject({
            behavior: 'allow',
            updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
        });
        const modes = out.events.filter((e) => e.type === 'SESSION').map((e) => e.session!.current_mode);
        expect(modes).toEqual(['plan', 'default']);
        expect(out.events.some((e) => e.type === 'ACTION' && e.action?.tool_name === 'ExitPlanMode')).toBe(false);
    });

    it('keeps planning when the plan is not approved', async () => {
        const { transport } = setup({ access: 'workspace-write' });
        const out = await runChat(transport, { prompt: 'PLAN it', mode: 'plan' } as any, async (event) => {
            if (event.type === 'REQUEST' && event.request?.status === 'PENDING') {
                await transport.respond(event.request.id, { answers: { decision: { choices: ['keep'] } } });
            }
        });
        expect(echoOf(out.text).control.response).toMatchObject({ behavior: 'deny', message: expect.stringMatching(/keep planning/) });
        expect(out.events.filter((e) => e.type === 'SESSION').map((e) => e.session!.current_mode)).toEqual(['plan']);
    });

    it('surfaces a failed turn as an error', async () => {
        const { transport } = setup();
        const out = await runChat(transport, { prompt: 'FAIL please' });
        expect(out.error?.message).toBe('boom');
    });

    it('interrupts a running turn and frees the conversation', async () => {
        const { host, transport } = setup();
        const done = new Promise<void>((resolve) => {
            const handle = transport.chat({ prompt: 'HANG', conversation_id: 'c-hang' } as any, {
                onEvent: () => undefined,
                onDone: () => resolve(),
                onError: (e) => {
                    throw e;
                },
            });
            setTimeout(() => handle.abort(), 300);
        });
        await done;
        // The host finishes interrupting in the background.
        await new Promise((r) => setTimeout(r, 300));
        expect((host as any).turns.size).toBe(0);
        const next = await runChat(transport, { prompt: 'hi', conversation_id: 'c-hang' });
        expect(next.error).toBeUndefined();
    });

    it('rejects a second concurrent turn on the same conversation', async () => {
        const { transport } = setup();
        const hang = transport.chat({ prompt: 'HANG', conversation_id: 'busy' } as any, { onEvent: () => undefined });
        await new Promise((r) => setTimeout(r, 200));
        const out = await runChat(transport, { prompt: 'hi', conversation_id: 'busy' });
        expect(out.error?.message).toMatch(/already has a turn running/);
        hang.abort();
    });
});

describe('availability', () => {
    it('hides agents that are not installed and says why', async () => {
        const host = new LocalAgentHost({
            adapters: [new ClaudeCodeAdapter({ command: 'definitely-not-a-real-binary-xyz' }), new ClaudeCodeAdapter({ ...fake('fake-claude.mjs'), id: 'cc2' })],
            log: () => undefined,
        });
        const transport = new LocalAgentTransport(createInProcessConnection(host));
        const providers = await transport.getProviders();
        expect(providers[0]).toMatchObject({ id: 'claude-code', available: false });
        expect(providers[0].reason).toMatch(/not found/);
        expect(providers[1]).toMatchObject({ id: 'cc2', available: true });
        const models = await transport.getModels();
        expect(models.every((m) => m.provider === 'cc2')).toBe(true);
        // With no model given, the first available agent runs the turn.
        const out = await runChat(transport, { prompt: 'hi' });
        expect(out.error).toBeUndefined();
    });
});
