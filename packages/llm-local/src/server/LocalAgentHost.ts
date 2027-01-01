// ---------------------------------------------------------------------------
// LocalAgentHost — owns the local coding agents and serves the wire protocol.
//
// Runs in Node (an Electron main process, a CLI, a dev server). It routes each
// turn to the adapter that owns the selected model, keeps every UI
// conversation bound to the agent's own thread/session so follow-ups resume
// it, answers permission requests through an app-supplied policy, and fans
// the resulting StreamEvents out to whichever client started the turn.
// ---------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';

import type { ChatMessageDto } from '@blue-orange-ai/foundations-llm-client';

import {
    AccessMode,
    AgentRequest,
    AgentRequestAnswer,
    AgentSessionInfo,
    ClientMessage,
    ConfigAgentDto,
    HostMessage,
    LocalProviderInfo,
    LocalTurnRequest,
    qualifyModel,
    RpcMethods,
    splitModel,
    StreamEvent,
    ToolDefinition,
    TurnTerminalStatus,
} from '../protocol';
import { ClaudeCodeAdapter } from './adapters/ClaudeCodeAdapter';
import { CodexAdapter } from './adapters/CodexAdapter';
import { attachmentNote, TurnAttachment } from './attachments';
import { PermissionDecision, PermissionRequest, ProviderAdapter, UserQuestion } from './ProviderAdapter';

// -- Thread bindings --------------------------------------------------------

/** Remembers which agent thread each UI conversation is bound to. */
export interface ThreadStore {
    get(key: string): Promise<string | undefined> | string | undefined;
    set(key: string, threadId: string): Promise<void> | void;
    delete(key: string): Promise<void> | void;
    /** Keys for a conversation across providers (for forgetConversation). */
    keys(): Promise<string[]> | string[];
}

export const createMemoryThreadStore = (): ThreadStore => {
    const map = new Map<string, string>();
    return {
        get: (k) => map.get(k),
        set: (k, v) => void map.set(k, v),
        delete: (k) => void map.delete(k),
        keys: () => [...map.keys()],
    };
};

/**
 * A JSON-file thread store, so conversations keep resuming their agent
 * threads across app restarts (e.g. `app.getPath('userData')/threads.json`).
 */
export const createFileThreadStore = (file: string): ThreadStore => {
    let cache: Record<string, string> | undefined;
    let writing = Promise.resolve();
    const load = async () => {
        if (cache) return cache;
        try {
            cache = JSON.parse(await fs.readFile(file, 'utf8'));
        } catch {
            cache = {};
        }
        return cache!;
    };
    const save = () => {
        writing = writing.then(async () => {
            await fs.mkdir(dirname(file), { recursive: true });
            await fs.writeFile(file, JSON.stringify(cache, null, 2));
        });
        return writing;
    };
    return {
        get: async (k) => (await load())[k],
        set: async (k, v) => {
            (await load())[k] = v;
            await save();
        },
        delete: async (k) => {
            delete (await load())[k];
            await save();
        },
        keys: async () => Object.keys(await load()),
    };
};

// -- Permissions ------------------------------------------------------------

export type PermissionHandler = (
    request: PermissionRequest,
    access: AccessMode,
) => Promise<PermissionDecision> | PermissionDecision;

const READ_KINDS = new Set(['read', 'search', 'think', 'fetch']);
const WRITE_KINDS = new Set([...READ_KINDS, 'edit', 'move']);

/** Whether the access mode covers a tool call of this kind without asking. */
export const isWithinAccess = (request: Pick<PermissionRequest, 'kind'>, access: AccessMode) =>
    access === 'full-access' || (access === 'workspace-write' ? WRITE_KINDS : READ_KINDS).has(request.kind ?? '');

const pickOption = (request: PermissionRequest, kinds: string[]) =>
    request.options.find((o) => kinds.includes(o.kind))?.id ?? null;

/**
 * A non-interactive policy: allow what the access mode covers, refuse the
 * rest. Pass it as `onPermissionRequest` to never ask the user.
 */
export const accessPolicy: PermissionHandler = (request, access) =>
    isWithinAccess(request, access)
        ? pickOption(request, ['allow_once', 'allow_always'])
        : pickOption(request, ['reject_once', 'reject_always']);

// -- Host -------------------------------------------------------------------

export interface LocalAgentHostOptions {
    /** Agents to offer. Default: Claude Code and Codex. */
    adapters?: ProviderAdapter[];
    /** Working directory when the client sends none (default: process.cwd()). */
    cwd?: string;
    /**
     * Decide the directory a turn runs in. Receives the client's requested cwd.
     * Default: honour the client's request, else `cwd`. Restrict this when the
     * UI is not fully trusted.
     */
    resolveCwd?: (requested: string | undefined, request: LocalTurnRequest) => string;
    /**
     * Find the files behind a message's attachment ids (`ChatRequest.attachments`:
     * whatever uuid the app's upload gave them). The ids come from the client, so
     * check that each one names a file the user really attached. Throw when a file
     * is missing: the turn then fails with that message. Without this option local
     * agents get no attachments.
     */
    resolveAttachments?: (ids: string[], request: LocalTurnRequest) => Promise<TurnAttachment[]> | TurnAttachment[];
    /** Default access mode (default "workspace-write"). */
    access?: AccessMode;
    /** Let the client pick a turn's access mode (default false: host decides). */
    allowClientAccess?: boolean;
    /**
     * Decide every permission request yourself (e.g. an Electron dialog, or
     * `accessPolicy` to never ask). When omitted, calls the access mode covers
     * are allowed and the rest follow `whenOutsideAccess`.
     */
    onPermissionRequest?: PermissionHandler;
    /**
     * What happens to a tool call the access mode does not cover, when there is
     * no `onPermissionRequest`: "ask" the user in the chat (default) or "deny" it.
     */
    whenOutsideAccess?: 'ask' | 'deny';
    threadStore?: ThreadStore;
    /** Cache adapter availability probes for this long (default 60s). */
    availabilityTtlMs?: number;
    /** Log host-side failures (default: console.error). */
    log?: (message: string, error?: unknown) => void;
}

export interface TurnResult {
    status: TurnTerminalStatus;
    error?: string;
}

interface RunningTurn {
    controller: AbortController;
    conversationId?: string;
    connection?: object;
}

interface PendingRequest {
    turnId: string;
    request: AgentRequest;
    settle: (answer: AgentRequestAnswer | null) => void;
}

export interface HostConnection {
    receive(message: ClientMessage): void;
    /** The client went away: interrupt the turns it started. */
    close(): void;
}

const formatTranscript = (history: { message: ChatMessageDto; files?: string }[]): string | undefined => {
    const lines = history
        .map(({ message: m, files }) => ({ who: m.message_type === 'PROMPT' ? 'User' : 'Assistant', text: [m.content?.trim(), files].filter(Boolean).join('\n') }))
        .filter((m) => m.text)
        .map((m) => `${m.who}: ${m.text}`);
    if (!lines.length) return undefined;
    return `<conversation_so_far>\n${lines.join('\n\n')}\n</conversation_so_far>\n\nContinue the conversation. The user's new message:`;
};

export class LocalAgentHost {
    readonly adapters: ProviderAdapter[];
    private turns = new Map<string, RunningTurn>();
    private requests = new Map<string, PendingRequest>();
    private threadStore: ThreadStore;
    private availability = new Map<string, { at: number; value: { available: boolean; reason?: string } }>();
    private log: NonNullable<LocalAgentHostOptions['log']>;

    constructor(private options: LocalAgentHostOptions = {}) {
        this.adapters = options.adapters ?? [new ClaudeCodeAdapter(), new CodexAdapter()];
        const ids = new Set<string>();
        for (const a of this.adapters) {
            if (ids.has(a.id)) throw new Error(`Duplicate adapter id "${a.id}"`);
            if (a.id.includes('/')) throw new Error(`Adapter id "${a.id}" must not contain "/"`);
            ids.add(a.id);
        }
        this.threadStore = options.threadStore ?? createMemoryThreadStore();
        this.log = options.log ?? ((m, e) => console.error(`[llm-local] ${m}`, e ?? ''));
    }

    // -- Discovery --------------------------------------------------------

    private async checkAvailability(adapter: ProviderAdapter) {
        const ttl = this.options.availabilityTtlMs ?? 60_000;
        const cached = this.availability.get(adapter.id);
        if (cached && Date.now() - cached.at < ttl) return cached.value;
        let value: { available: boolean; reason?: string };
        try {
            value = await adapter.checkAvailability();
        } catch (err) {
            value = { available: false, reason: (err as Error).message };
        }
        this.availability.set(adapter.id, { at: Date.now(), value });
        return value;
    }

    async listProviders(): Promise<LocalProviderInfo[]> {
        return Promise.all(
            this.adapters.map(async (a) => {
                const { available, reason } = await this.checkAvailability(a);
                return { id: a.id, displayName: a.displayName, available, reason };
            }),
        );
    }

    /** Models of every installed agent, as llm-client `ConfigAgentDto`s. */
    async listModels(): Promise<ConfigAgentDto[]> {
        const out: ConfigAgentDto[] = [];
        let defaultTaken = false;
        for (const adapter of this.adapters) {
            if (!(await this.checkAvailability(adapter)).available) continue;
            for (const m of await adapter.listModels()) {
                const isDefault = Boolean(m.default) && !defaultTaken;
                if (isDefault) defaultTaken = true;
                out.push({
                    name: qualifyModel(adapter.id, m.id),
                    provider: adapter.id,
                    display_name: m.displayName,
                    description: m.description ?? '',
                    text: true,
                    images: Boolean(m.images),
                    default: isDefault,
                });
            }
        }
        return out;
    }

    async listTools(): Promise<ToolDefinition[]> {
        // Local agents bring their own tools; nothing to toggle per turn.
        return [];
    }

    private async resolveAdapter(model: string | undefined) {
        if (model) {
            const { providerId, model: native } = splitModel(model);
            const adapter = this.adapters.find((a) => a.id === providerId);
            if (adapter) return { adapter, model: native };
        }
        for (const adapter of this.adapters) {
            if ((await this.checkAvailability(adapter)).available) {
                const models = await adapter.listModels();
                return { adapter, model: (models.find((m) => m.default) ?? models[0])?.id };
            }
        }
        throw new Error('No local agent is installed. Install Claude Code or Codex, or configure an ACP agent.');
    }

    // -- Attachments ------------------------------------------------------

    private async resolveAttachments(request: LocalTurnRequest): Promise<TurnAttachment[]> {
        const ids = request.attachments || [];
        if (!ids.length) return [];
        if (!this.options.resolveAttachments) {
            this.log('a message has attachments, but the host has no resolveAttachments; the agent does not get them');
            return [];
        }
        return this.options.resolveAttachments(ids, request);
    }

    /** The conversation so far, with the files that came with each message as far as they are still there. */
    private async transcriptOf(request: LocalTurnRequest, cwd: string): Promise<string | undefined> {
        const { resolveAttachments } = this.options;
        return formatTranscript(
            await Promise.all(
                (request.history || []).map(async (message) => {
                    if (!message.attachments?.length || !resolveAttachments) return { message };
                    const files = await Promise.resolve()
                        .then(() => resolveAttachments(message.attachments!, request))
                        .catch(() => []);
                    return { message, files: attachmentNote(files, cwd) };
                }),
            ),
        );
    }

    // -- Turns ------------------------------------------------------------

    /**
     * Run one turn, streaming events to `emit`. Resolves with how it ended;
     * never rejects. `turnId` must be unique among running turns.
     */
    async runTurn(
        turnId: string,
        request: LocalTurnRequest,
        emit: (event: StreamEvent) => void,
        connection?: object,
    ): Promise<TurnResult> {
        if (this.turns.has(turnId)) return { status: 'failed', error: `Turn ${turnId} is already running.` };
        const conversationId = request.conversation_id;
        if (conversationId) {
            for (const t of this.turns.values()) {
                if (t.conversationId === conversationId) {
                    return { status: 'failed', error: 'This conversation already has a turn running.' };
                }
            }
        }

        const controller = new AbortController();
        this.turns.set(turnId, { controller, conversationId, connection });
        const access: AccessMode =
            (this.options.allowClientAccess && request.access) || this.options.access || 'workspace-write';
        const cwd = this.options.resolveCwd
            ? this.options.resolveCwd(request.cwd, request)
            : request.cwd || this.options.cwd || process.cwd();

        const guardedEmit = (event: StreamEvent) => {
            if (!controller.signal.aborted) emit(event);
        };

        try {
            const { adapter, model } = await this.resolveAdapter(request.model);
            const ask = (kind: AgentRequest['kind'], question: UserQuestion) =>
                this.askUser(turnId, adapter.id, kind, question, guardedEmit, controller.signal);
            const key = conversationId ? `${adapter.id}:${conversationId}` : undefined;
            const threadId = key ? await this.threadStore.get(key) : undefined;
            const attachments = await this.resolveAttachments(request);
            const transcript = await this.transcriptOf(request, cwd);
            if (controller.signal.aborted) return { status: 'interrupted' };

            await adapter.runTurn(
                {
                    conversationId,
                    prompt: request.prompt,
                    attachments,
                    model,
                    cwd,
                    access,
                    threadId,
                    transcript,
                    mode: request.mode,
                    request,
                    signal: controller.signal,
                },
                {
                    emit: guardedEmit,
                    setThreadId: (id) => {
                        if (key && id !== threadId) {
                            Promise.resolve(this.threadStore.set(key, id)).catch((e) => this.log('thread store write failed', e));
                        }
                    },
                    requestPermission: (req) =>
                        this.requestPermission({ ...req, providerId: adapter.id, conversationId }, access, controller.signal, ask),
                    ask: (question) => ask('QUESTION', question),
                },
            );
            return { status: controller.signal.aborted ? 'interrupted' : 'completed' };
        } catch (err) {
            if (controller.signal.aborted) return { status: 'interrupted' };
            const message = err instanceof Error ? err.message : String(err);
            return { status: 'failed', error: message };
        } finally {
            this.turns.delete(turnId);
        }
    }

    private async requestPermission(
        request: PermissionRequest,
        access: AccessMode,
        signal: AbortSignal,
        ask: (kind: AgentRequest['kind'], question: UserQuestion) => Promise<AgentRequestAnswer | null>,
    ): Promise<PermissionDecision> {
        if (signal.aborted) return null;
        const handler = this.options.onPermissionRequest;
        if (handler) {
            const aborted = new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }));
            try {
                return await Promise.race([Promise.resolve(handler(request, access)), aborted]);
            } catch (err) {
                this.log('permission handler failed', err);
                return null;
            }
        }
        if (isWithinAccess(request, access)) return pickOption(request, ['allow_once', 'allow_always']);
        if (this.options.whenOutsideAccess === 'deny') return pickOption(request, ['reject_once', 'reject_always']);

        const answer = await ask('PERMISSION', {
            title: request.title,
            detail: request.detail,
            toolCallId: request.toolCallId,
            questions: [
                {
                    id: 'decision',
                    prompt: request.title,
                    options: request.options.map((o) => ({ id: o.id, label: o.name, kind: o.kind })),
                },
            ],
        });
        return answer?.answers.decision?.choices[0] ?? null;
    }

    /**
     * Show questions in the chat and wait for the answer. The request goes out
     * as a PENDING REQUEST event and is re-emitted as ANSWERED / CANCELLED, so
     * every window showing the turn stays in step.
     */
    private askUser(
        turnId: string,
        providerId: string,
        kind: AgentRequest['kind'],
        question: UserQuestion,
        emit: (event: StreamEvent) => void,
        signal: AbortSignal,
    ): Promise<AgentRequestAnswer | null> {
        if (signal.aborted) return Promise.resolve(null);
        const request: AgentRequest = {
            id: `req-${randomUUID()}`,
            kind,
            title: question.title,
            detail: question.detail ?? null,
            questions: question.questions,
            status: 'PENDING',
            tool_call_id: question.toolCallId ?? null,
            provider: providerId,
        };
        return new Promise((resolve) => {
            const settle = (answer: AgentRequestAnswer | null) => {
                if (!this.requests.has(request.id)) return;
                this.requests.delete(request.id);
                signal.removeEventListener('abort', onAbort);
                emit({
                    type: 'REQUEST',
                    request: { ...request, status: answer ? 'ANSWERED' : 'CANCELLED', answer },
                    provider: providerId,
                });
                resolve(answer);
            };
            const onAbort = () => settle(null);
            signal.addEventListener('abort', onAbort, { once: true });
            this.requests.set(request.id, { turnId, request, settle });
            emit({ type: 'REQUEST', request, provider: providerId });
        });
    }

    /** Answer a pending request. Returns false when nothing was waiting for it. */
    respondToRequest(requestId: string, answer: AgentRequestAnswer | null): boolean {
        const pending = this.requests.get(requestId);
        if (!pending) return false;
        pending.settle(answer);
        return true;
    }

    /** Requests currently waiting for the user (e.g. to show a badge or notification). */
    pendingRequests(): AgentRequest[] {
        return [...this.requests.values()].map((p) => p.request);
    }

    /** Modes and slash commands for a conversation (empty when the agent has none). */
    async getSessionInfo(params: { model?: string; conversation_id?: string; cwd?: string }): Promise<AgentSessionInfo> {
        const { adapter, model } = await this.resolveAdapter(params.model);
        if (!adapter.describeSession) return {};
        if (!(await this.checkAvailability(adapter)).available) return {};
        const conversationId = params.conversation_id;
        const key = conversationId ? `${adapter.id}:${conversationId}` : undefined;
        const threadId = key ? await this.threadStore.get(key) : undefined;
        const fakeRequest = { prompt: '', cwd: params.cwd } as LocalTurnRequest;
        const cwd = this.options.resolveCwd
            ? this.options.resolveCwd(params.cwd, fakeRequest)
            : params.cwd || this.options.cwd || process.cwd();
        const { info, threadId: opened } = await adapter.describeSession({
            conversationId,
            threadId,
            model,
            cwd,
            access: this.options.access || 'workspace-write',
        });
        if (key && opened && opened !== threadId) await this.threadStore.set(key, opened);
        return info;
    }

    interruptTurn(turnId: string): boolean {
        const turn = this.turns.get(turnId);
        if (!turn) return false;
        turn.controller.abort();
        return true;
    }

    async forgetConversation(conversationId: string): Promise<boolean> {
        let forgotten = false;
        for (const key of await this.threadStore.keys()) {
            if (!key.endsWith(`:${conversationId}`)) continue;
            const providerId = key.slice(0, key.length - conversationId.length - 1);
            const threadId = await this.threadStore.get(key);
            if (threadId) this.adapters.find((a) => a.id === providerId)?.forgetThread?.(threadId);
            await this.threadStore.delete(key);
            forgotten = true;
        }
        return forgotten;
    }

    // -- Wire protocol ----------------------------------------------------

    /**
     * Attach one client. `send` delivers host messages to it; feed its
     * messages to `receive`. Used by the IPC, WebSocket and in-process glue.
     */
    connect(send: (message: HostMessage) => void): HostConnection {
        const token = {};
        let open = true;
        const safeSend = (message: HostMessage) => {
            if (!open) return;
            try {
                send(message);
            } catch (err) {
                this.log('failed to deliver a message to the client', err);
            }
        };
        const respond = (id: string, work: () => Promise<unknown>) => {
            work().then(
                (result) => safeSend({ kind: 'response', id, result }),
                (err) => safeSend({ kind: 'response', id, error: { message: err instanceof Error ? err.message : String(err) } }),
            );
        };

        return {
            receive: (message) => {
                if (!message || message.kind !== 'request') return;
                const { id, method } = message;
                const params: any = message.params;
                switch (method) {
                    case 'listModels':
                        return respond(id, () => this.listModels());
                    case 'listTools':
                        return respond(id, () => this.listTools());
                    case 'listProviders':
                        return respond(id, () => this.listProviders());
                    case 'startTurn': {
                        const { turnId, request } = params as RpcMethods['startTurn']['params'];
                        if (!turnId || !request || typeof request.prompt !== 'string') {
                            return safeSend({ kind: 'response', id, error: { message: 'startTurn needs a turnId and a request' } });
                        }
                        safeSend({ kind: 'response', id, result: { turnId } });
                        this.runTurn(turnId, request, (event) => safeSend({ kind: 'turn.event', turnId, event }), token).then(
                            (result) => safeSend({ kind: 'turn.terminal', turnId, ...result }),
                        );
                        return;
                    }
                    case 'interruptTurn':
                        return respond(id, async () => ({ interrupted: this.interruptTurn(params?.turnId) }));
                    case 'getSessionInfo':
                        return respond(id, () => this.getSessionInfo(params || {}));
                    case 'respondToRequest':
                        return respond(id, async () => ({
                            accepted: this.respondToRequest(params?.requestId, params?.answer ?? null),
                        }));
                    case 'forgetConversation':
                        return respond(id, async () => ({ forgotten: await this.forgetConversation(params?.conversationId) }));
                    default:
                        return safeSend({ kind: 'response', id, error: { message: `Unknown method "${method}"` } });
                }
            },
            close: () => {
                open = false;
                for (const [turnId, turn] of this.turns) {
                    if (turn.connection === token) this.interruptTurn(turnId);
                }
            },
        };
    }

    async dispose() {
        for (const turnId of [...this.turns.keys()]) this.interruptTurn(turnId);
        await Promise.all(this.adapters.map((a) => a.dispose?.()));
    }
}
