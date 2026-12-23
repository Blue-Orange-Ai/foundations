// ---------------------------------------------------------------------------
// ProviderAdapter — the boundary between the host and one local coding agent.
//
// Modelled on T3 Code's provider adapters: the host never branches on provider
// names, it only routes a turn to the adapter that owns the selected model and
// forwards whatever `StreamEvent`s that adapter emits. Each adapter owns the
// native protocol (Claude Code stream-json, Codex exec JSONL, ACP JSON-RPC) and
// the native notion of a thread/session, which it hands back to the host so a
// conversation keeps talking to the same agent thread across turns.
// ---------------------------------------------------------------------------

import type {
    AccessMode,
    AgentRequestAnswer,
    AgentRequestQuestion,
    AgentSessionInfo,
    ChatRequest,
    StreamEvent,
} from '../protocol';
import type { TurnAttachment } from './attachments';

export interface LocalModel {
    /** Native model id passed to the agent (e.g. "sonnet", "gpt-5-codex"). */
    id: string;
    displayName: string;
    description?: string;
    default?: boolean;
    images?: boolean;
}

export interface PermissionRequest {
    providerId: string;
    conversationId?: string;
    /** Human-readable title of the tool call asking for permission. */
    title: string;
    /**
     * The tool's kind, in ACP's vocabulary: read, edit, delete, move, search,
     * execute, think, fetch or other. The access policy decides on it.
     */
    kind?: string;
    input?: unknown;
    /** Extra context shown to the user (the command, the file, …). */
    detail?: string;
    toolCallId?: string;
    options: { id: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string }[];
}

/** The option id to answer with, or `null` to cancel the request. */
export type PermissionDecision = string | null;

/** A question for the user, as an adapter poses it (the host assigns the id). */
export interface UserQuestion {
    title: string;
    detail?: string;
    questions: AgentRequestQuestion[];
    toolCallId?: string;
}

export interface TurnInput {
    conversationId?: string;
    prompt: string;
    /**
     * Files the user attached, already on this machine. Hand over what the agent
     * can take, and name the rest by path (see `attachmentNote`).
     */
    attachments?: TurnAttachment[];
    /** The native model id (already stripped of the provider prefix). */
    model?: string;
    cwd: string;
    access: AccessMode;
    /**
     * The agent thread this conversation was bound to on a previous turn, as
     * returned through `TurnContext.setThreadId`. Undefined for a new
     * conversation, or when the host lost the binding.
     */
    threadId?: string;
    /**
     * The conversation's earlier messages as a transcript, when it has any.
     * Adapters prepend it only when they start a *fresh* agent thread (no
     * `threadId`, or the thread could not be resumed) so the agent keeps the
     * context the user sees in the UI.
     */
    transcript?: string;
    /** The agent mode the user selected (an id from `describeSession`'s modes). */
    mode?: string;
    request: ChatRequest;
    signal: AbortSignal;
}

export interface DescribeSessionInput {
    conversationId?: string;
    threadId?: string;
    model?: string;
    cwd: string;
    access: AccessMode;
}

export interface TurnContext {
    emit(event: StreamEvent): void;
    /** Bind the conversation to the agent's native thread / session id. */
    setThreadId(threadId: string): void;
    /**
     * Ask whether a tool call may proceed. The host answers it from its access
     * policy, from the app's `onPermissionRequest`, or by asking the user in the
     * chat. Resolves to the chosen option id, or null when cancelled.
     */
    requestPermission(request: Omit<PermissionRequest, 'providerId' | 'conversationId'>): Promise<PermissionDecision>;
    /**
     * Put questions to the user in the chat (shown as a questionnaire). Resolves
     * with the answers, or null when the user dismissed them or the turn ended.
     */
    ask(question: UserQuestion): Promise<AgentRequestAnswer | null>;
}

export interface ProviderAdapter {
    /** Stable instance id; also the model-name prefix ("claude-code/sonnet"). */
    readonly id: string;
    readonly displayName: string;
    /** Resolve whether the agent can run here (binary on PATH, etc.). */
    checkAvailability(): Promise<{ available: boolean; reason?: string }>;
    listModels(): Promise<LocalModel[]>;
    /**
     * Run one turn to completion. Resolve when the turn ends normally, reject
     * with an Error when it fails. When `input.signal` aborts, stop the agent
     * and resolve.
     */
    runTurn(input: TurnInput, context: TurnContext): Promise<void>;
    /**
     * Modes and slash commands for a conversation, before its first turn.
     * Return `threadId` when this opened the agent's session early, so the
     * host binds it and the first turn reuses it. Mid-turn changes are emitted
     * as SESSION events instead. Optional.
     */
    describeSession?(input: DescribeSessionInput): Promise<{ info: AgentSessionInfo; threadId?: string }>;
    /** Forget any per-conversation state (optional). */
    forgetThread?(threadId: string): void;
    dispose?(): Promise<void> | void;
}
