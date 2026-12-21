// ---------------------------------------------------------------------------
// Agent protocol types — a 1:1 mapping of the llm-agent server contract.
//
// These mirror the pydantic models the `llm-agent` FastAPI service emits /
// accepts (see entities/stream_event.py, entities/display_action.py,
// entities/chat_request.py, entities/media_reference.py, ...). Keeping them
// isolated from the UI model means the wire format can evolve without touching
// component code — the StreamParser is the single translation layer between
// this protocol and the richer `ChatInterfaces` UI model.
// ---------------------------------------------------------------------------

/** Discriminator for the different kinds of events emitted in a chat stream. */
export type StreamEventType =
    | 'TEXT'
    | 'THINKING'
    | 'ACTION'
    | 'MEDIA'
    | 'USAGE'
    | 'ERROR'
    | 'COMPLETE'
    | 'REQUEST'
    | 'SESSION';

/** The category of a display action surfaced in the chat stream. */
export type DisplayActionType =
    | 'READ_FILE'
    | 'WRITE_FILE'
    | 'GREP'
    | 'GLOB'
    | 'WEB_SEARCH'
    | 'WEB_FETCH'
    | 'RUN_COMMAND'
    | 'DATABASE'
    | 'THINKING'
    | 'CUSTOM';

export type ActionStatus = 'RUNNING' | 'COMPLETE' | 'ERROR';

/**
 * A change to one file made (or proposed) by a tool call. `old_text` is null
 * for a new file. For agents that only report the edited snippet (Claude
 * Code's Edit), the texts are that snippet rather than the whole file.
 */
export interface FileDiff {
    path: string;
    old_text?: string | null;
    new_text: string;
    /** Line in the file where `old_text` starts, when the diff covers only part of it (default 1). */
    start_line?: number | null;
}

/** A single user-facing action (tool call) rendered within the response stream. */
export interface DisplayAction {
    id: string;
    action_type: DisplayActionType;
    title: string;
    detail?: string | null;
    status: ActionStatus;
    tool_name?: string | null;
    metadata?: Record<string, any>;
    /** File changes this action makes, rendered as diffs. */
    diffs?: FileDiff[] | null;
    created_at?: string;
}

/** A lightweight, serialisable reference to an uploaded media object. */
export interface MediaReference {
    uuid: string;
    filename?: string | null;
    content_type?: string | null;
    media_type?: string | null;
    url?: string | null;
    size?: number | null;
    media_id?: number | null;
}

export interface Usage {
    request_tokens?: number | null;
    response_tokens?: number | null;
    total_tokens?: number | null;
}

// -- Agent requests (questions / approvals) ----------------------------------
//
// Some agents stop mid-turn to ask the user something: approve a tool call, or
// answer a question ("which framework should I use?"). The agent emits a
// REQUEST event with status PENDING; the UI renders it as a questionnaire and
// sends the answer back through `AgentTransport.respond`. The transport then
// re-emits the same request (same id) as ANSWERED or CANCELLED. The stateless
// llm-agent service never sends these; local agents (llm-local) do.

export type AgentRequestKind = 'PERMISSION' | 'QUESTION';
export type AgentRequestStatus = 'PENDING' | 'ANSWERED' | 'CANCELLED';

export interface AgentRequestOption {
    id: string;
    label: string;
    description?: string | null;
    /**
     * For permission options, ACP's option kind: "allow_once",
     * "allow_always", "reject_once" or "reject_always". Used to style the row.
     */
    kind?: string | null;
}

export interface AgentRequestQuestion {
    id: string;
    prompt: string;
    /** Short label for the question (e.g. "Framework"). */
    header?: string | null;
    description?: string | null;
    options: AgentRequestOption[];
    /** More than one option may be picked. */
    multiple?: boolean;
    /** Offer a free-text answer alongside the options. */
    freeform?: boolean;
    optional?: boolean;
}

export interface AgentRequestAnswerValue {
    /** Ids of the options picked. */
    choices: string[];
    /** The free-text answer, if one was written. */
    text?: string;
}

export interface AgentRequestAnswer {
    /** Keyed by question id. */
    answers: Record<string, AgentRequestAnswerValue>;
}

export interface AgentRequest {
    id: string;
    kind: AgentRequestKind;
    /** One line describing what is being asked, e.g. "Run npm install?". */
    title: string;
    /** Supporting detail, e.g. the command or the file being edited. */
    detail?: string | null;
    questions: AgentRequestQuestion[];
    status: AgentRequestStatus;
    answer?: AgentRequestAnswer | null;
    /** The tool call this request is about, when it is about one. */
    tool_call_id?: string | null;
    /** Which agent asked. */
    provider?: string | null;
}

// -- Agent session state (modes, slash commands) ----------------------------
//
// Coding agents carry state per session: an operating *mode* (e.g. "plan" or
// "code") the user can switch, and *slash commands* the user can type
// ("/review", "/compact"). A transport reports them up front through
// `AgentTransport.getSessionInfo` and updates them mid-turn with SESSION
// events. The llm-agent service has neither.

export interface AgentMode {
    id: string;
    name: string;
    description?: string | null;
}

export interface AgentCommand {
    /** Without the leading slash. */
    name: string;
    description?: string | null;
    /** What to type after the command, e.g. "<file>". */
    hint?: string | null;
}

/** Fields that are present replace what the UI knows; absent ones are kept. */
export interface AgentSessionInfo {
    modes?: AgentMode[] | null;
    current_mode?: string | null;
    commands?: AgentCommand[] | null;
}

/** A single newline-delimited-JSON event in the chat response stream. */
export interface StreamEvent {
    type: StreamEventType;
    content?: string | null;
    action?: DisplayAction | null;
    /** Set on REQUEST events. */
    request?: AgentRequest | null;
    /** Set on SESSION events. */
    session?: AgentSessionInfo | null;
    media?: MediaReference | null;
    usage?: Usage | null;
    provider?: string | null;
    model?: string | null;
    metadata?: Record<string, any>;
    timestamp?: string;
}

export type MessageType = 'PROMPT' | 'RESPONSE';

/** A single historical turn, as the server expects it back in `history`. */
export interface ChatMessageDto {
    content: string;
    attachments?: string[];
    created_at: string;
    message_type: MessageType;
    request_tokens?: number | null;
    reponse_tokens?: number | null;
    total_tokens?: number | null;
    provider?: string | null;
    model?: string | null;
}

/** Body of `POST /chat` and `POST /jobs/chat`. */
export interface ChatRequest {
    prompt: string;
    model?: string;
    /** Media UUIDs (resolved server-side via MediaService.download_with_uuid). */
    attachments?: string[];
    history?: ChatMessageDto[];
    /** Enable extended "thinking" output for models that support it. */
    thinking?: boolean;
    /** Ids of registered tools the turn is permitted to use. */
    tool_ids?: string[];
    /** A full agent declaration in the agent DSL. */
    agent_dsl?: string;
    /** Optional system prompt override applied to the turn. */
    system_prompt?: string;
    /**
     * Sampling temperature. Client hint — only sent when the UI sets it, and
     * ignored by a service that does not declare the field.
     */
    temperature?: number;
    /** Reasoning-effort hint ("low" | "medium" | "high"), same caveat as above. */
    effort?: string;
    /** UI-selected modes (e.g. "research") forwarded verbatim, same caveat. */
    modes?: string[];
    /**
     * Id of the client-side session this turn belongs to. The stateless
     * llm-agent service ignores it; stateful transports (local coding agents)
     * use it to resume the same agent thread instead of replaying `history`.
     */
    conversation_id?: string;
    /** The agent mode selected for the session (see AgentSessionInfo). */
    mode?: string;
}

/** `GET /config/models` item. */
export interface ConfigAgentDto {
    name: string;
    provider: string;
    display_name: string;
    description: string;
    text: boolean;
    images: boolean;
    default: boolean;
}

/** `GET /config/embedders` item. */
export interface ConfigEmbedderDto {
    name: string;
    provider: string;
    display_name: string;
    description: string;
    dimensions: number;
    default: boolean;
}

export interface ActionParameter {
    name: string;
    type_expr?: string;
    description?: string | null;
    required?: boolean;
}

/** `GET /tools` item — a registered, access-controlled tool. */
export interface ToolDefinition {
    id: string;
    name: string;
    description?: string | null;
    parameters: ActionParameter[];
    groups: string[];
    display_type: DisplayActionType;
    title_template?: string | null;
    enabled: boolean;
    created_at?: string;
    updated_at?: string;
}

export type WorkflowStatus = 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED';

/** Terminal `STATE` line emitted after a `POST /workflows/{id}/advance` turn. */
export interface WorkflowState {
    workflow: string;
    conversation_id: string;
    current_node: string;
    status: WorkflowStatus;
    slots: Record<string, any>;
    error?: string | null;
    last_reply?: string | null;
}

/** `GET /workflows` item (subset the UI needs for selection/rendering). */
export interface WorkflowDefinition {
    id?: string;
    name?: string;
    group?: string;
    start?: string;
    description?: string | null;
    [key: string]: any;
}

export interface WorkflowAdvanceRequest {
    conversation_id: string;
    prompt?: string;
    reset?: boolean;
}
