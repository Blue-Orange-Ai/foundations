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

import type { AccessMode, ChatRequest, StreamEvent } from '../protocol';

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
    /** Native tool kind if the agent reports one (ACP: read, edit, execute, …). */
    kind?: string;
    input?: unknown;
    options: { id: string; name: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string }[];
}

/** The option id to answer with, or `null` to cancel the request. */
export type PermissionDecision = string | null;

export interface TurnInput {
    conversationId?: string;
    prompt: string;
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
    request: ChatRequest;
    signal: AbortSignal;
}

export interface TurnContext {
    emit(event: StreamEvent): void;
    /** Bind the conversation to the agent's native thread / session id. */
    setThreadId(threadId: string): void;
    /** Ask the host (and through it, the app) whether a tool call may proceed. */
    requestPermission(request: Omit<PermissionRequest, 'providerId' | 'conversationId'>): Promise<PermissionDecision>;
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
    /** Forget any per-conversation state (optional). */
    forgetThread?(threadId: string): void;
    dispose?(): Promise<void> | void;
}
