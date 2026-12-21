// ---------------------------------------------------------------------------
// LocalAgentHost — owns the local coding agents and serves the wire protocol.
//
// Runs in Node (an Electron main process, a CLI, a dev server). It routes each
// turn to the adapter that owns the selected model, keeps every UI
// conversation bound to the agent's own thread/session so follow-ups resume
// it, answers permission requests through an app-supplied policy, and fans
// the resulting StreamEvents out to whichever client started the turn.
// ---------------------------------------------------------------------------

import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';

import type { ChatMessageDto } from '@blue-orange-ai/foundations-llm-client';

import {
    AccessMode,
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
import { PermissionDecision, PermissionRequest, ProviderAdapter } from './ProviderAdapter';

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

/**
 * The default answer to an agent's permission request when the app supplies
 * none: allow what the access mode covers, refuse the rest. Apps that want to
 * ask the user (an Electron dialog, an in-app prompt) pass `onPermissionRequest`.
 */
export const accessPolicy: PermissionHandler = (request, access) => {
    const allowed =
        access === 'full-access' ||
        (access === 'workspace-write' ? WRITE_KINDS : READ_KINDS).has(request.kind ?? '');
    const pick = (kinds: string[]) => request.options.find((o) => kinds.includes(o.kind))?.id;
    return (allowed ? pick(['allow_once', 'allow_always']) : pick(['reject_once', 'reject_always'])) ?? null;
};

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
    /** Default access mode (default "workspace-write"). */
    access?: AccessMode;
    /** Let the client pick a turn's access mode (default false: host decides). */
    allowClientAccess?: boolean;
    onPermissionRequest?: PermissionHandler;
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

export interface HostConnection {
    receive(message: ClientMessage): void;
    /** The client went away: interrupt the turns it started. */
    close(): void;
}

const formatTranscript = (history: ChatMessageDto[] | undefined): string | undefined => {
    const lines = (history || [])
        .filter((m) => m.content?.trim())
        .map((m) => `${m.message_type === 'PROMPT' ? 'User' : 'Assistant'}: ${m.content.trim()}`);
    if (!lines.length) return undefined;
    return `<conversation_so_far>\n${lines.join('\n\n')}\n</conversation_so_far>\n\nContinue the conversation. The user's new message:`;
};

export class LocalAgentHost {
    readonly adapters: ProviderAdapter[];
    private turns = new Map<string, RunningTurn>();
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

        try {
            const { adapter, model } = await this.resolveAdapter(request.model);
            const key = conversationId ? `${adapter.id}:${conversationId}` : undefined;
            const threadId = key ? await this.threadStore.get(key) : undefined;

            await adapter.runTurn(
                {
                    conversationId,
                    prompt: request.prompt,
                    model,
                    cwd,
                    access,
                    threadId,
                    transcript: formatTranscript(request.history),
                    request,
                    signal: controller.signal,
                },
                {
                    emit: (event) => {
                        if (!controller.signal.aborted) emit(event);
                    },
                    setThreadId: (id) => {
                        if (key && id !== threadId) {
                            Promise.resolve(this.threadStore.set(key, id)).catch((e) => this.log('thread store write failed', e));
                        }
                    },
                    requestPermission: (req) =>
                        this.requestPermission(
                            { ...req, providerId: adapter.id, conversationId },
                            access,
                            controller.signal,
                        ),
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

    private async requestPermission(request: PermissionRequest, access: AccessMode, signal: AbortSignal) {
        if (signal.aborted) return null;
        const handler = this.options.onPermissionRequest ?? accessPolicy;
        const aborted = new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }));
        try {
            return await Promise.race([Promise.resolve(handler(request, access)), aborted]);
        } catch (err) {
            this.log('permission handler failed', err);
            return null;
        }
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
