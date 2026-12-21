// ---------------------------------------------------------------------------
// AcpAdapter — any agent speaking the Agent Client Protocol (ACP).
//
// ACP (agentclientprotocol.com) is JSON-RPC 2.0 over the agent's stdio. It is
// what Zed, T3 Code and others use as the generic way to host a coding agent:
// Gemini CLI (`gemini --experimental-acp`), Claude Code through its ACP
// bridge, and a growing list of others. Unlike the CLI adapters this keeps
// one long-lived agent process and opens an ACP session per conversation, so
// it also supports interactive permission requests.
// ---------------------------------------------------------------------------

import { ChildProcess } from 'node:child_process';

import type { DisplayAction, StreamEvent } from '@blue-orange-ai/foundations-llm-client';

import { acpKindToDisplayType, actionEvent, toDisplayText, truncate } from '../actions';
import { JsonRpcPeer } from '../jsonrpc';
import { collectTail, CommandSpec, probeCommand, spawnAgent, terminate } from '../process';
import { LocalModel, ProviderAdapter, TurnContext, TurnInput } from '../ProviderAdapter';

export interface AcpAdapterOptions extends CommandSpec {
    /** Instance id, also the model prefix — e.g. "gemini". */
    id: string;
    displayName: string;
    models?: LocalModel[];
    /** Arguments the agent needs to speak ACP (e.g. ["--experimental-acp"]). */
    args?: string[];
    /** Arguments used for the availability probe (default ["--version"]). */
    probeArgs?: string[];
    /** MCP servers offered to every new session, in ACP's `McpServer` shape. */
    mcpServers?: unknown[];
}

export const ACP_PROTOCOL_VERSION = 1;

interface ToolCallState {
    id: string;
    title: string;
    kind?: string;
    rawInput?: unknown;
}

/** Pure translation of ACP `session/update` payloads into StreamEvents. */
export class AcpUpdateMapper {
    private toolCalls = new Map<string, ToolCallState>();

    constructor(private providerId: string) {}

    map(update: any): StreamEvent[] {
        if (!update) return [];
        const meta = { provider: this.providerId };
        switch (update.sessionUpdate) {
            case 'agent_message_chunk': {
                const text = contentText(update.content);
                return text ? [{ type: 'TEXT', content: text, ...meta }] : [];
            }
            case 'agent_thought_chunk': {
                const text = contentText(update.content);
                return text ? [{ type: 'THINKING', content: text, ...meta }] : [];
            }
            case 'tool_call':
            case 'tool_call_update': {
                const prev = this.toolCalls.get(update.toolCallId);
                const state: ToolCallState = {
                    id: update.toolCallId,
                    title: update.title ?? prev?.title ?? 'Tool call',
                    kind: update.kind ?? prev?.kind,
                    rawInput: update.rawInput ?? prev?.rawInput,
                };
                this.toolCalls.set(state.id, state);
                const action: DisplayAction = {
                    id: state.id,
                    action_type: acpKindToDisplayType(state.kind),
                    title: state.title,
                    status: update.status === 'completed' ? 'COMPLETE' : update.status === 'failed' ? 'ERROR' : 'RUNNING',
                    tool_name: state.kind ?? null,
                    detail: toolCallDetail(update) ?? null,
                    metadata: state.rawInput !== undefined ? { arguments: state.rawInput } : undefined,
                };
                return [actionEvent(action)];
            }
            case 'plan':
                return [
                    actionEvent({
                        id: 'acp-plan',
                        action_type: 'THINKING',
                        title: 'Plan',
                        status: (update.entries || []).every((e: any) => e.status === 'completed') ? 'COMPLETE' : 'RUNNING',
                        detail: (update.entries || [])
                            .map((e: any) => `${e.status === 'completed' ? '[x]' : e.status === 'in_progress' ? '[~]' : '[ ]'} ${e.content}`)
                            .join('\n'),
                    }),
                ];
            default:
                // user_message_chunk (replays), available_commands_update, current_mode_update, …
                return [];
        }
    }
}

const contentText = (content: any): string => {
    if (!content) return '';
    if (content.type === 'text') return content.text || '';
    if (content.type === 'resource_link') return `[${content.name || content.uri}](${content.uri})`;
    return '';
};

const toolCallDetail = (update: any): string | undefined => {
    const out: string[] = [];
    for (const c of update.content || []) {
        if (c.type === 'content') out.push(contentText(c.content));
        else if (c.type === 'diff') out.push(`${c.oldText == null ? 'add' : 'edit'}  ${c.path}`);
    }
    if (!out.length && update.rawOutput !== undefined) out.push(toDisplayText(update.rawOutput));
    const text = out.filter(Boolean).join('\n');
    return text ? truncate(text) : undefined;
};

interface ActiveSession {
    ctx: TurnContext;
    mapper: AcpUpdateMapper;
}

export class AcpAdapter implements ProviderAdapter {
    readonly id: string;
    readonly displayName: string;
    private child?: ChildProcess;
    private peer?: JsonRpcPeer;
    private starting?: Promise<JsonRpcPeer>;
    private agentCapabilities: any = {};
    private stderr: () => string = () => '';
    /** Sessions opened (or loaded) in the current agent process. */
    private openSessions = new Set<string>();
    /** Session ids → the turn currently receiving their updates. */
    private active = new Map<string, ActiveSession>();

    constructor(private options: AcpAdapterOptions) {
        this.id = options.id;
        this.displayName = options.displayName;
    }

    checkAvailability() {
        return probeCommand(this.options, this.options.probeArgs ?? ['--version']);
    }

    async listModels() {
        return this.options.models ?? [{ id: 'default', displayName: this.displayName, default: true }];
    }

    private ensurePeer(): Promise<JsonRpcPeer> {
        if (this.peer && !this.peer.closed) return Promise.resolve(this.peer);
        if (this.starting) return this.starting;
        this.starting = (async () => {
            const child = spawnAgent(this.options, this.options.args || []);
            this.stderr = collectTail(child.stderr);
            const peer = new JsonRpcPeer(child);
            child.once('close', () => {
                if (this.child === child) {
                    this.child = undefined;
                    this.peer = undefined;
                    this.openSessions.clear();
                }
            });

            peer.onNotification('session/update', (params) => {
                const session = this.active.get(params?.sessionId);
                if (!session) return; // e.g. history replayed by session/load
                for (const event of session.mapper.map(params.update)) session.ctx.emit(event);
            });
            peer.onRequest('session/request_permission', async (params) => {
                const session = this.active.get(params?.sessionId);
                if (!session) return { outcome: { outcome: 'cancelled' } };
                const tool = params.toolCall || {};
                const decision = await session.ctx.requestPermission({
                    title: tool.title || 'Tool call',
                    kind: tool.kind,
                    input: tool.rawInput,
                    toolCallId: tool.toolCallId,
                    detail: toolCallDetail(tool) ?? (tool.rawInput !== undefined ? toDisplayText(tool.rawInput) : undefined),
                    options: (params.options || []).map((o: any) => ({ id: o.optionId, name: o.name, kind: o.kind })),
                });
                return decision == null
                    ? { outcome: { outcome: 'cancelled' } }
                    : { outcome: { outcome: 'selected', optionId: decision } };
            });

            try {
                const init = await peer.request('initialize', {
                    protocolVersion: ACP_PROTOCOL_VERSION,
                    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
                    clientInfo: { name: 'blue-orange-llm-local', version: '1' },
                });
                this.agentCapabilities = init?.agentCapabilities || {};
            } catch (err) {
                terminate(child);
                throw new Error(`${this.displayName} did not complete the ACP handshake: ${(err as Error).message}${this.stderr() ? `\n${this.stderr()}` : ''}`);
            }
            this.child = child;
            this.peer = peer;
            return peer;
        })().finally(() => {
            this.starting = undefined;
        });
        return this.starting;
    }

    private async openSession(peer: JsonRpcPeer, input: TurnInput): Promise<{ sessionId: string; fresh: boolean }> {
        const mcpServers = this.options.mcpServers ?? [];
        if (input.threadId && this.openSessions.has(input.threadId)) {
            return { sessionId: input.threadId, fresh: false };
        }
        if (input.threadId && this.agentCapabilities.loadSession) {
            try {
                await peer.request('session/load', { sessionId: input.threadId, cwd: input.cwd, mcpServers });
                this.openSessions.add(input.threadId);
                return { sessionId: input.threadId, fresh: false };
            } catch {
                // fall through to a fresh session with the transcript
            }
        }
        const created = await peer.request('session/new', { cwd: input.cwd, mcpServers });
        this.openSessions.add(created.sessionId);
        if (input.model && input.model !== 'default') {
            // Unstable in ACP; agents without it just keep their default.
            await peer.request('session/set_model', { sessionId: created.sessionId, modelId: input.model }).catch(() => undefined);
        }
        return { sessionId: created.sessionId, fresh: true };
    }

    async runTurn(input: TurnInput, ctx: TurnContext): Promise<void> {
        const peer = await this.ensurePeer();
        const { sessionId, fresh } = await this.openSession(peer, input);
        ctx.setThreadId(sessionId);

        const text = [
            fresh ? input.request.system_prompt : undefined,
            fresh ? input.transcript : undefined,
            input.prompt,
        ]
            .filter(Boolean)
            .join('\n\n');

        this.active.set(sessionId, { ctx, mapper: new AcpUpdateMapper(this.id) });
        const onAbort = () => peer.notify('session/cancel', { sessionId });
        input.signal.addEventListener('abort', onAbort, { once: true });
        try {
            const result = await peer.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
            if (result?.stopReason === 'refusal') throw new Error(`${this.displayName} refused to continue.`);
        } catch (err) {
            if (input.signal.aborted) return;
            throw err;
        } finally {
            input.signal.removeEventListener('abort', onAbort);
            this.active.delete(sessionId);
        }
    }

    forgetThread(threadId: string) {
        this.openSessions.delete(threadId);
    }

    dispose() {
        if (this.child) terminate(this.child);
        this.child = undefined;
        this.peer = undefined;
    }
}
