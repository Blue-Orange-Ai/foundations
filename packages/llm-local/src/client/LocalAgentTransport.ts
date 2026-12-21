// ---------------------------------------------------------------------------
// LocalAgentTransport — an llm-client `AgentTransport` backed by a local host.
//
// Drop it into `<LlmAgentProvider transport={...}>` and the existing
// `<Assistant />` (or any of the composed building blocks) talks to Claude
// Code / Codex / ACP agents on the user's machine instead of the llm-agent
// HTTP service. The channel underneath is pluggable: Electron IPC, a localhost
// WebSocket, or in-process.
// ---------------------------------------------------------------------------

import type { AgentTransport, ChatHandle, ChatStreamHandlers } from '@blue-orange-ai/foundations-llm-client';

import {
    AccessMode,
    AgentRequestAnswer,
    AgentSessionInfo,
    ChatRequest,
    ConfigAgentDto,
    HostMessage,
    LocalAgentConnection,
    LocalProviderInfo,
    LocalTurnRequest,
    RpcMethod,
    RpcMethods,
    ToolDefinition,
} from '../protocol';

export interface LocalAgentTransportOptions {
    /** Working directory sent with every turn (the host may override it). */
    cwd?: string;
    /** Access mode sent with every turn (the host may override it). */
    access?: AccessMode;
    /** Reject an RPC that gets no answer within this many ms (default 30s). */
    requestTimeoutMs?: number;
    /** Close the connection when the transport is disposed (default false). */
    ownsConnection?: boolean;
}

interface PendingRequest {
    resolve: (value: any) => void;
    reject: (error: Error) => void;
    timer?: ReturnType<typeof setTimeout>;
}

interface ActiveTurn {
    handlers: ChatStreamHandlers;
    settled: boolean;
}

let counter = 0;
const nextId = (prefix: string) =>
    `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class LocalAgentTransport implements AgentTransport {
    private pending = new Map<string, PendingRequest>();
    private turns = new Map<string, ActiveTurn>();
    private unsubscribe: () => void;
    private unsubscribeClose?: () => void;
    private options: LocalAgentTransportOptions;

    constructor(
        private connection: LocalAgentConnection,
        options: LocalAgentTransportOptions = {},
    ) {
        this.options = { ...options };
        this.unsubscribe = connection.subscribe((message) => this.receive(message));
        this.unsubscribeClose = connection.onClose?.((reason) => this.failAll(reason));
    }

    /** Change the working directory used for subsequent turns. */
    setCwd(cwd: string | undefined) {
        this.options.cwd = cwd;
    }

    setAccess(access: AccessMode | undefined) {
        this.options.access = access;
    }

    // -- AgentTransport ---------------------------------------------------

    getModels(): Promise<ConfigAgentDto[]> {
        return this.call('listModels', undefined);
    }

    getTools(): Promise<ToolDefinition[]> {
        return this.call('listTools', undefined);
    }

    chat(request: ChatRequest, handlers: ChatStreamHandlers): ChatHandle {
        const turnId = nextId('turn');
        const turn: ActiveTurn = { handlers, settled: false };
        this.turns.set(turnId, turn);

        const local: LocalTurnRequest = {
            ...request,
            cwd: (request as LocalTurnRequest).cwd ?? this.options.cwd,
            access: (request as LocalTurnRequest).access ?? this.options.access,
        };

        this.call('startTurn', { turnId, request: local }).catch((err: Error) => {
            this.settle(turnId, () => handlers.onError?.(err));
        });

        return {
            abort: () => {
                if (!this.turns.has(turnId)) return;
                // Mirror AgentClient: an abort ends the stream with onDone right
                // away; the host is told to interrupt in the background.
                this.settle(turnId, () => handlers.onDone?.());
                this.call('interruptTurn', { turnId }).catch(() => undefined);
            },
        };
    }

    async respond(requestId: string, answer: AgentRequestAnswer | null): Promise<void> {
        const { accepted } = await this.call('respondToRequest', { requestId, answer });
        if (!accepted) throw new Error('The agent is no longer waiting for this answer.');
    }

    getSessionInfo(params: { model?: string; conversation_id?: string }): Promise<AgentSessionInfo> {
        return this.call('getSessionInfo', { ...params, cwd: this.options.cwd });
    }

    // -- Local extras -----------------------------------------------------

    /** Which local agents the host knows about, and whether they are installed. */
    getProviders(): Promise<LocalProviderInfo[]> {
        return this.call('listProviders', undefined);
    }

    /** Drop the agent thread bound to a chat session (e.g. after deleting it). */
    forgetConversation(conversationId: string): Promise<{ forgotten: boolean }> {
        return this.call('forgetConversation', { conversationId });
    }

    dispose() {
        this.unsubscribe();
        this.unsubscribeClose?.();
        this.failAll('Transport disposed');
        if (this.options.ownsConnection) this.connection.close?.();
    }

    // -- Internals --------------------------------------------------------

    private call<M extends RpcMethod>(method: M, params: RpcMethods[M]['params']): Promise<RpcMethods[M]['result']> {
        const id = nextId('rpc');
        return new Promise((resolve, reject) => {
            const timeoutMs = this.options.requestTimeoutMs ?? 30_000;
            const timer =
                timeoutMs > 0
                    ? setTimeout(() => {
                          this.pending.delete(id);
                          reject(new Error(`Local agent did not answer "${method}" within ${timeoutMs}ms`));
                      }, timeoutMs)
                    : undefined;
            this.pending.set(id, { resolve, reject, timer });
            try {
                this.connection.send({ kind: 'request', id, method, params });
            } catch (err) {
                if (timer) clearTimeout(timer);
                this.pending.delete(id);
                reject(err instanceof Error ? err : new Error(String(err)));
            }
        });
    }

    private receive(message: HostMessage) {
        switch (message.kind) {
            case 'response': {
                const pending = this.pending.get(message.id);
                if (!pending) return;
                this.pending.delete(message.id);
                if (pending.timer) clearTimeout(pending.timer);
                if (message.error) pending.reject(new Error(message.error.message));
                else pending.resolve(message.result);
                return;
            }
            case 'turn.event': {
                const turn = this.turns.get(message.turnId);
                if (turn && !turn.settled) turn.handlers.onEvent(message.event);
                return;
            }
            case 'turn.terminal': {
                const turn = this.turns.get(message.turnId);
                if (!turn) return;
                this.settle(message.turnId, () => {
                    if (message.status === 'failed') {
                        turn.handlers.onError?.(new Error(message.error || 'The local agent failed.'));
                    } else {
                        turn.handlers.onDone?.();
                    }
                });
                return;
            }
            default:
                return;
        }
    }

    private settle(turnId: string, fn: () => void) {
        const turn = this.turns.get(turnId);
        if (!turn || turn.settled) return;
        turn.settled = true;
        this.turns.delete(turnId);
        fn();
    }

    private failAll(reason: string) {
        const error = new Error(`Local agent connection closed: ${reason}`);
        for (const [id, pending] of this.pending) {
            if (pending.timer) clearTimeout(pending.timer);
            pending.reject(error);
            this.pending.delete(id);
        }
        for (const [turnId, turn] of [...this.turns]) {
            this.settle(turnId, () => turn.handlers.onError?.(error));
        }
    }
}
