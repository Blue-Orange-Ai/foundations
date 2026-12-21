// ---------------------------------------------------------------------------
// The local-agent wire protocol.
//
// A *host* (Node: an Electron main process, a CLI, a dev server) owns the
// coding-agent processes on the user's machine. A *client* (the browser /
// Electron renderer running the llm-client UI) talks to it with the small
// message set below, over any duplex channel: Electron IPC, a localhost
// WebSocket, or a direct in-process hook-up. Every message is plain JSON, so
// the same contract works across all three.
//
// The turn stream reuses llm-client's `StreamEvent` verbatim, so everything the
// UI already renders (text, thinking, tool actions, usage, errors) works for
// local agents without a second rendering path.
// ---------------------------------------------------------------------------

import type {
    AgentCommand,
    AgentMode,
    AgentSessionInfo,
    AgentRequest,
    AgentRequestAnswer,
    AgentRequestQuestion,
    ChatRequest,
    ConfigAgentDto,
    StreamEvent,
    ToolDefinition,
} from '@blue-orange-ai/foundations-llm-client';

export type { AgentCommand, AgentMode, AgentSessionInfo, AgentRequest, AgentRequestAnswer, AgentRequestQuestion, ChatRequest, ConfigAgentDto, StreamEvent, ToolDefinition };

export const LOCAL_AGENT_PROTOCOL_VERSION = 1;

/**
 * How much the agent may do on the user's machine without asking. Each
 * adapter maps this onto its own native setting (Claude Code permission mode,
 * Codex sandbox, ACP permission answers).
 */
export type AccessMode = 'read-only' | 'workspace-write' | 'full-access';

/** A chat turn as sent by the client — the llm-client request plus local bits. */
export interface LocalTurnRequest extends ChatRequest {
    /** Working directory the agent runs in. The host decides whether to honour it. */
    cwd?: string;
    /** Per-turn access override. The host decides whether to honour it. */
    access?: AccessMode;
}

/** A local agent the host can drive (one per adapter instance). */
export interface LocalProviderInfo {
    id: string;
    displayName: string;
    available: boolean;
    /** Why it is unavailable (e.g. "claude not found on PATH"). */
    reason?: string;
}

// -- Client → host ----------------------------------------------------------

export interface RpcMethods {
    listModels: { params: void; result: ConfigAgentDto[] };
    listTools: { params: void; result: ToolDefinition[] };
    listProviders: { params: void; result: LocalProviderInfo[] };
    /** Start a turn. Events for it are pushed as `turn.event` / `turn.terminal`. */
    startTurn: { params: { turnId: string; request: LocalTurnRequest }; result: { turnId: string } };
    interruptTurn: { params: { turnId: string }; result: { interrupted: boolean } };
    /** Forget the agent thread bound to a conversation (e.g. the chat was deleted). */
    forgetConversation: { params: { conversationId: string }; result: { forgotten: boolean } };
    /**
     * Answer a request (question / approval) the agent is waiting on, which
     * arrived as a REQUEST `turn.event`. `answer: null` dismisses it.
     * `accepted` is false when nothing was waiting (already answered, the turn
     * ended, or another window answered first).
     */
    /**
     * Modes and slash commands for a conversation before its first turn. May
     * open the agent's session early (ACP), which the first turn then reuses.
     */
    getSessionInfo: {
        params: { model?: string; conversation_id?: string; cwd?: string };
        result: AgentSessionInfo;
    };
    respondToRequest: { params: { requestId: string; answer: AgentRequestAnswer | null }; result: { accepted: boolean } };
}

export type RpcMethod = keyof RpcMethods;

export interface RpcRequestMessage<M extends RpcMethod = RpcMethod> {
    kind: 'request';
    id: string;
    method: M;
    params: RpcMethods[M]['params'];
}

export type ClientMessage = RpcRequestMessage;

// -- Host → client ----------------------------------------------------------

export interface RpcResponseMessage {
    kind: 'response';
    id: string;
    result?: unknown;
    error?: { message: string };
}

export interface TurnEventMessage {
    kind: 'turn.event';
    turnId: string;
    event: StreamEvent;
}

export type TurnTerminalStatus = 'completed' | 'interrupted' | 'failed';

export interface TurnTerminalMessage {
    kind: 'turn.terminal';
    turnId: string;
    status: TurnTerminalStatus;
    error?: string;
}

export type HostMessage = RpcResponseMessage | TurnEventMessage | TurnTerminalMessage;

// -- Transport-agnostic channel ---------------------------------------------

/**
 * The client end of a duplex channel to a host. Implementations exist for
 * Electron IPC (`createIpcConnection`), WebSocket (`createWebSocketConnection`)
 * and in-process (`createInProcessConnection`, from the server entry).
 */
export interface LocalAgentConnection {
    send(message: ClientMessage): void;
    /** Receive every host message. Returns an unsubscribe function. */
    subscribe(listener: (message: HostMessage) => void): () => void;
    /** Optional: notified when the channel drops, so pending work can fail fast. */
    onClose?(listener: (reason: string) => void): () => void;
    close?(): void;
}

/** The object an Electron preload exposes on `window` (see electron/preload). */
export interface LocalAgentBridge {
    send(message: ClientMessage): void;
    onMessage(listener: (message: HostMessage) => void): () => void;
}

export const IPC_CHANNEL_TO_HOST = 'blue-orange-llm-local:to-host';
export const IPC_CHANNEL_TO_CLIENT = 'blue-orange-llm-local:to-client';
export const DEFAULT_BRIDGE_KEY = 'blueOrangeLocalAgent';

/** Model names are namespaced by provider: `claude-code/sonnet`, `codex/gpt-5-codex`. */
export const MODEL_SEPARATOR = '/';

export const qualifyModel = (providerId: string, model: string) => `${providerId}${MODEL_SEPARATOR}${model}`;

export const splitModel = (qualified: string): { providerId: string; model?: string } => {
    const i = qualified.indexOf(MODEL_SEPARATOR);
    if (i < 0) return { providerId: qualified };
    const model = qualified.slice(i + 1);
    return { providerId: qualified.slice(0, i), model: model || undefined };
};
