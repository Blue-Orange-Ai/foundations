// ---------------------------------------------------------------------------
// AgentTransport — the seam between the chat UI and whatever runs the agent.
//
// The components only ever need three things from "the agent": the models it
// offers, the tools it offers, and a streaming chat turn that emits
// `StreamEvent`s. `AgentClient` implements this over HTTP + ndjson against the
// llm-agent service; other transports (e.g. a local coding agent such as Codex
// or Claude Code driven from an Electron main process, see
// `@blue-orange-ai/foundations-llm-local`) implement the same contract and can
// be handed to `<LlmAgentProvider transport={...}>` instead of a `uri`.
// ---------------------------------------------------------------------------

import {
    AgentRequestAnswer,
    AgentSessionInfo,
    ChatRequest,
    ConfigAgentDto,
    StreamEvent,
    ToolDefinition,
} from '../interfaces/AgentProtocol';

export interface ChatStreamHandlers {
    onEvent: (event: StreamEvent) => void;
    onError?: (error: Error) => void;
    onDone?: () => void;
}

export interface ChatHandle {
    /** Cancel the in-flight turn. `onDone` is still called once. */
    abort: () => void;
}

export interface AgentTransport {
    /** Models the agent can run, for the composer's model picker. */
    getModels(): Promise<ConfigAgentDto[]>;
    /** Tools the user can enable for a turn (may resolve to an empty list). */
    getTools(): Promise<ToolDefinition[]>;
    /**
     * Run one chat turn. Must return synchronously; events are delivered to
     * `handlers.onEvent` as they arrive, followed by exactly one of
     * `onDone` / `onError`.
     */
    chat(request: ChatRequest, handlers: ChatStreamHandlers): ChatHandle;
    /**
     * Answer a REQUEST event (a question or approval) the agent is waiting
     * on. `null` dismisses it. Optional: transports whose agents never ask
     * leave it out, and the UI then shows requests read-only.
     */
    respond?(requestId: string, answer: AgentRequestAnswer | null): Promise<void>;
    /**
     * The modes and slash commands available for a session, before its first
     * turn (later changes arrive as SESSION events). Optional.
     */
    getSessionInfo?(params: { model?: string; conversation_id?: string }): Promise<AgentSessionInfo>;
}
