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
import { promises as fs } from 'node:fs';
import { pathToFileURL } from 'node:url';

import type {
    AgentCommand,
    AgentMode,
    AgentSessionInfo,
    DisplayAction,
    FileDiff,
    StreamEvent,
} from '@blue-orange-ai/foundations-llm-client';

import { readInlineImage, TurnAttachment } from '../attachments';
import { acpKindToDisplayType, actionEvent, toDisplayText, truncate } from '../actions';
import { JsonRpcPeer } from '../jsonrpc';
import { collectTail, CommandSpec, probeCommand, spawnAgent, terminate } from '../process';
import { DescribeSessionInput, LocalModel, ProviderAdapter, TurnContext, TurnInput } from '../ProviderAdapter';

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

/** Agents pass these on as they are, and the APIs behind them take 5 MB of base64. */
const MAX_INLINE_BYTES = 3.75 * 1024 * 1024;

/**
 * Attachments as ACP content: a picture or sound itself where the agent says it
 * takes them, else a link to the file, which every agent has to accept.
 */
export const acpAttachments = (attachments: TurnAttachment[] | undefined, capabilities: any): Promise<unknown[]> =>
    Promise.all(
        (attachments || []).map(async (a) => {
            const uri = pathToFileURL(a.path).href;
            if (capabilities?.image) {
                const image = await readInlineImage(a, MAX_INLINE_BYTES);
                if (image) return { type: 'image', mimeType: image.mimeType, data: image.data, uri };
            }
            if (capabilities?.audio && a.contentType.startsWith('audio/') && a.size <= MAX_INLINE_BYTES) {
                return { type: 'audio', mimeType: a.contentType, data: (await fs.readFile(a.path)).toString('base64') };
            }
            return { type: 'resource_link', uri, name: a.name, mimeType: a.contentType, size: a.size };
        }),
    );

interface ToolCallState {
    id: string;
    title: string;
    kind?: string;
    rawInput?: unknown;
    diffs?: FileDiff[];
}

/** ACP `available_commands_update` entries → AgentCommand. */
export const acpCommands = (list: any[] | undefined): AgentCommand[] =>
    (list || [])
        .filter((c) => c && typeof c.name === 'string')
        .map((c) => ({ name: c.name, description: c.description || null, hint: c.input?.hint || null }));

/** ACP `SessionModeState` → modes + current mode. */
export const acpModes = (state: any): Pick<AgentSessionInfo, 'modes' | 'current_mode'> => {
    if (!state || !Array.isArray(state.availableModes)) return {};
    const modes: AgentMode[] = state.availableModes
        .filter((m: any) => m && typeof m.id === 'string')
        .map((m: any) => ({ id: m.id, name: m.name || m.id, description: m.description || null }));
    return { modes, current_mode: state.currentModeId ?? null };
};

/** ACP tool-call `diff` content → FileDiff. */
export const acpDiffs = (content: any[] | undefined): FileDiff[] =>
    (content || [])
        .filter((c) => c?.type === 'diff' && typeof c.path === 'string')
        .map((c) => ({ path: c.path, old_text: c.oldText ?? null, new_text: c.newText ?? '' }));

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
                const diffs = acpDiffs(update.content);
                const state: ToolCallState = {
                    id: update.toolCallId,
                    title: update.title ?? prev?.title ?? 'Tool call',
                    kind: update.kind ?? prev?.kind,
                    rawInput: update.rawInput ?? prev?.rawInput,
                    diffs: diffs.length ? diffs : prev?.diffs,
                };
                this.toolCalls.set(state.id, state);
                const action: DisplayAction = {
                    id: state.id,
                    action_type: acpKindToDisplayType(state.kind),
                    title: state.title,
                    status: update.status === 'completed' ? 'COMPLETE' : update.status === 'failed' ? 'ERROR' : 'RUNNING',
                    tool_name: state.kind ?? null,
                    detail: toolCallDetail(update, false) ?? null,
                    metadata: state.rawInput !== undefined ? { arguments: state.rawInput } : undefined,
                    diffs: state.diffs ?? null,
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
            case 'available_commands_update':
                return [{ type: 'SESSION', session: { commands: acpCommands(update.availableCommands) }, ...meta }];
            case 'current_mode_update':
                return [{ type: 'SESSION', session: { current_mode: update.currentModeId ?? null }, ...meta }];
            default:
                // user_message_chunk (replays), …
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

/** Text for a tool call's detail; diffs are listed by path unless shown as diffs. */
const toolCallDetail = (update: any, withDiffs = true): string | undefined => {
    const out: string[] = [];
    for (const c of update.content || []) {
        if (c.type === 'content') out.push(contentText(c.content));
        else if (c.type === 'diff' && withDiffs) out.push(`${c.oldText == null ? 'add' : 'edit'}  ${c.path}`);
    }
    if (!out.length && update.rawOutput !== undefined) out.push(toDisplayText(update.rawOutput));
    const text = out.filter(Boolean).join('\n');
    return text ? truncate(text) : undefined;
};

/** What we know about an open ACP session, kept up to date between turns. */
interface SessionState {
    modes?: AgentMode[] | null;
    current_mode?: string | null;
    commands?: AgentCommand[] | null;
    /** Resolves the first time the agent sends its command list. */
    commandsSeen: Promise<void>;
    markCommandsSeen: () => void;
}

const newSessionState = (): SessionState => {
    let markCommandsSeen = () => undefined as void;
    const commandsSeen = new Promise<void>((resolve) => (markCommandsSeen = resolve));
    return { commandsSeen, markCommandsSeen };
};

const sessionInfo = (state: SessionState | undefined): AgentSessionInfo => ({
    modes: state?.modes ?? null,
    current_mode: state?.current_mode ?? null,
    commands: state?.commands ?? null,
});

/** How long describeSession waits for a fresh session's command list. */
const COMMANDS_WAIT_MS = 400;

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
    private openSessions = new Map<string, SessionState>();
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
                this.trackSession(params?.sessionId, params?.update);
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

    /** Keep mode and command state current, whether or not a turn is running. */
    private trackSession(sessionId: string | undefined, update: any) {
        const state = sessionId ? this.openSessions.get(sessionId) : undefined;
        if (!state || !update) return;
        if (update.sessionUpdate === 'available_commands_update') {
            state.commands = acpCommands(update.availableCommands);
            state.markCommandsSeen();
        } else if (update.sessionUpdate === 'current_mode_update') {
            state.current_mode = update.currentModeId ?? null;
        }
    }

    private registerSession(sessionId: string, response: any): SessionState {
        const state = this.openSessions.get(sessionId) ?? newSessionState();
        const modes = acpModes(response?.modes);
        if (modes.modes) Object.assign(state, modes);
        this.openSessions.set(sessionId, state);
        return state;
    }

    private async openSession(
        peer: JsonRpcPeer,
        input: { threadId?: string; cwd: string; model?: string },
    ): Promise<{ sessionId: string; fresh: boolean }> {
        const mcpServers = this.options.mcpServers ?? [];
        if (input.threadId && this.openSessions.has(input.threadId)) {
            return { sessionId: input.threadId, fresh: false };
        }
        if (input.threadId && this.agentCapabilities.loadSession) {
            try {
                // Register first: the agent replays history and commands while loading.
                this.registerSession(input.threadId, undefined);
                const loaded = await peer.request('session/load', { sessionId: input.threadId, cwd: input.cwd, mcpServers });
                this.registerSession(input.threadId, loaded);
                return { sessionId: input.threadId, fresh: false };
            } catch {
                this.openSessions.delete(input.threadId);
                // fall through to a fresh session with the transcript
            }
        }
        const created = await peer.request('session/new', { cwd: input.cwd, mcpServers });
        this.registerSession(created.sessionId, created);
        if (input.model && input.model !== 'default') {
            // Unstable in ACP; agents without it just keep their default.
            await peer.request('session/set_model', { sessionId: created.sessionId, modelId: input.model }).catch(() => undefined);
        }
        return { sessionId: created.sessionId, fresh: true };
    }

    async describeSession(input: DescribeSessionInput): Promise<{ info: AgentSessionInfo; threadId?: string }> {
        const peer = await this.ensurePeer();
        const { sessionId } = await this.openSession(peer, input);
        const state = this.openSessions.get(sessionId);
        if (state && !state.commands) {
            // Agents usually announce commands right after session/new.
            await Promise.race([state.commandsSeen, new Promise((r) => setTimeout(r, COMMANDS_WAIT_MS))]);
        }
        return { info: sessionInfo(state), threadId: sessionId };
    }

    async runTurn(input: TurnInput, ctx: TurnContext): Promise<void> {
        const peer = await this.ensurePeer();
        const { sessionId, fresh } = await this.openSession(peer, input);
        ctx.setThreadId(sessionId);
        const state = this.openSessions.get(sessionId)!;

        if (input.mode && input.mode !== state.current_mode && (!state.modes || state.modes.some((m) => m.id === input.mode))) {
            try {
                await peer.request('session/set_mode', { sessionId, modeId: input.mode });
                state.current_mode = input.mode;
            } catch {
                // Keep the agent's mode; the SESSION event below puts the UI back in step.
            }
        }
        // Tell the UI what this session offers (covers transports without getSessionInfo).
        if (state.modes || state.commands) ctx.emit({ type: 'SESSION', session: sessionInfo(state), provider: this.id });

        const text = [
            fresh ? input.request.system_prompt : undefined,
            fresh ? input.transcript : undefined,
            input.prompt,
        ]
            .filter(Boolean)
            .join('\n\n');

        const files = await acpAttachments(input.attachments, this.agentCapabilities.promptCapabilities);
        if (input.signal.aborted) return;

        this.active.set(sessionId, { ctx, mapper: new AcpUpdateMapper(this.id) });
        const onAbort = () => peer.notify('session/cancel', { sessionId });
        input.signal.addEventListener('abort', onAbort, { once: true });
        try {
            const result = await peer.request('session/prompt', { sessionId, prompt: [...(text || !files.length ? [{ type: 'text', text }] : []), ...files] });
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
