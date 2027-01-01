// ---------------------------------------------------------------------------
// ClaudeCodeAdapter — drives the `claude` CLI in print mode, as an SDK host.
//
// One process per turn: `claude -p --input-format stream-json --output-format
// stream-json --verbose --include-partial-messages --permission-prompt-tool
// stdio [--resume <session>]`. The prompt goes in as a stream-json user
// message, and stdin stays open for the turn so Claude Code can ask us
// things over its control protocol:
//   - `can_use_tool` for a tool call its permission mode does not cover,
//     which goes to the host's permission flow (policy or the user);
//   - `can_use_tool` for `AskUserQuestion`, whose questions are put to the
//     user in the chat and whose answers go back in `updatedInput.answers`.
// The session id from `system/init` binds the conversation, so the next turn
// resumes the same Claude Code session.
//
// Modes: "default" follows the host's access level; "plan" runs Claude Code's
// plan mode, and approving its ExitPlanMode request switches back. Slash
// commands come from the CLI's `initialize` response, which costs no tokens.
// ---------------------------------------------------------------------------

import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import type { AgentCommand, AgentMode, AgentSessionInfo, FileDiff, StreamEvent } from '@blue-orange-ai/foundations-llm-client';

import { AccessMode } from '../../protocol';
import { attachmentNote, readInlineImage } from '../attachments';
import { actionEvent, describeClaudeTool, toDisplayText, truncate } from '../actions';
import {
    collectTail,
    CommandSpec,
    parseJsonLine,
    probeCommand,
    readLines,
    spawnAgent,
    terminate,
    waitForExit,
} from '../process';
import { DescribeSessionInput, LocalModel, ProviderAdapter, TurnContext, TurnInput } from '../ProviderAdapter';
import type { AgentRequestQuestion } from '../../protocol';

export type ClaudePermissionMode = 'acceptEdits' | 'auto' | 'bypassPermissions' | 'manual' | 'dontAsk' | 'plan';

export interface ClaudeCodeAdapterOptions extends Partial<CommandSpec> {
    id?: string;
    displayName?: string;
    models?: LocalModel[];
    /** Force a permission mode instead of deriving one from the access mode. */
    permissionMode?: ClaudePermissionMode;
    /** Extra CLI arguments appended to every invocation (e.g. ["--add-dir", "…"]). */
    extraArgs?: string[];
}

export const DEFAULT_CLAUDE_MODELS: LocalModel[] = [
    { id: 'default', displayName: 'Claude Code', description: 'Your Claude Code default model.', default: true, images: true },
    { id: 'opus', displayName: 'Claude Code · Opus', description: 'Most capable Claude model.', images: true },
    { id: 'sonnet', displayName: 'Claude Code · Sonnet', description: 'Balanced speed and capability.', images: true },
    { id: 'haiku', displayName: 'Claude Code · Haiku', description: 'Fastest Claude model.', images: true },
];

const ACCESS_TO_PERMISSION_MODE: Record<AccessMode, ClaudePermissionMode> = {
    // Claude Code asks (through us) before any edit or non-trivial command.
    'read-only': 'manual',
    // Edits go ahead; commands and the like still ask.
    'workspace-write': 'acceptEdits',
    'full-access': 'bypassPermissions',
};

/** Claude Code tool → the ACP tool kind the host's access policy reasons about. */
export const claudeToolKind = (name: string): string => {
    switch (name) {
        case 'Read':
            return 'read';
        case 'Write':
        case 'Edit':
        case 'MultiEdit':
        case 'NotebookEdit':
            return 'edit';
        case 'Grep':
        case 'Glob':
            return 'search';
        case 'Bash':
        case 'PowerShell':
            return 'execute';
        case 'WebFetch':
        case 'WebSearch':
            return 'fetch';
        case 'TodoWrite':
            return 'think';
        default:
            return 'other';
    }
};

const ASK_USER_TOOL = 'AskUserQuestion';
const EXIT_PLAN_TOOL = 'ExitPlanMode';
/** Tools shown as a request card instead of a tool call. */
const REQUEST_TOOLS = new Set([ASK_USER_TOOL, EXIT_PLAN_TOOL]);

export const CLAUDE_MODES: AgentMode[] = [
    { id: 'default', name: 'Default', description: 'Works within the access level the app allows.' },
    { id: 'plan', name: 'Plan', description: 'Researches and proposes a plan before changing anything.' },
];

/** Claude Code's `initialize` command list → AgentCommand. */
export const claudeCommands = (list: any[] | undefined): AgentCommand[] =>
    (list || [])
        .filter((c) => c && typeof c.name === 'string')
        .map((c) => ({ name: c.name, description: c.description || null, hint: c.argumentHint || null }));

/** Largest file read to show what a Write replaces. */
const MAX_DIFF_SOURCE_BYTES = 512 * 1024;

/** Line where `snippet` first occurs in `content` (undefined when it does not). */
const lineOf = (content: string | null | undefined, snippet: string): number | undefined => {
    if (!content || !snippet) return undefined;
    const at = content.indexOf(snippet);
    return at < 0 ? undefined : content.slice(0, at).split('\n').length;
};

/**
 * The change an edit tool is about to make, from its input. Edit and MultiEdit
 * give the replaced snippets, placed in the file when `readFile` can find them;
 * Write gives the whole file, compared with what `readFile` returns for it
 * (null when it does not exist yet). Call before the tool runs.
 */
export const claudeToolDiffs = (name: string, input: any, readFile?: (path: string) => string | null): FileDiff[] | null => {
    const path = input?.file_path;
    if (typeof path !== 'string') return null;
    switch (name) {
        case 'Edit':
        case 'MultiEdit': {
            const edits: any[] = name === 'Edit' ? [input] : Array.isArray(input.edits) ? input.edits : [];
            const valid = edits.filter((e) => typeof e?.new_string === 'string');
            if (!valid.length) return null;
            const current = readFile ? readFile(path) : null;
            return valid.map((e) => {
                const start = lineOf(current, e.old_string ?? '');
                return { path, old_text: e.old_string ?? '', new_text: e.new_string, ...(start ? { start_line: start } : {}) };
            });
        }
        case 'Write':
            return typeof input.content === 'string'
                ? [{ path, old_text: readFile ? readFile(path) : null, new_text: input.content }]
                : null;
        default:
            return null;
    }
};

const readTextFile = (cwd: string) => (path: string): string | null => {
    try {
        const full = isAbsolute(path) ? path : resolve(cwd, path);
        if (statSync(full).size > MAX_DIFF_SOURCE_BYTES) return null;
        return readFileSync(full, 'utf8');
    } catch {
        return null;
    }
};

/** AskUserQuestion's input → questionnaire questions (with a free-text "Other"). */
export const askUserQuestions = (input: any): AgentRequestQuestion[] =>
    (input?.questions || []).map((q: any, i: number) => ({
        id: `q${i}`,
        prompt: q.question,
        header: q.header ?? null,
        multiple: Boolean(q.multiSelect),
        freeform: true,
        options: (q.options || []).map((o: any, j: number) => ({
            id: `o${j}`,
            label: o.label,
            description: o.description ?? null,
        })),
    }));

/**
 * Pure translation of Claude Code's stream-json lines into StreamEvents. Kept
 * separate from process handling so it can be tested against recorded output.
 */
export class ClaudeStreamMapper {
    /** Assistant message ids whose text/thinking already arrived as deltas. */
    private streamed = new Set<string>();
    private toolInputs = new Map<string, any>();
    sessionId?: string;
    model?: string;
    error?: string;
    finished = false;

    /** `readFile` gives the current text of a file a Write replaces, for its diff. */
    constructor(private readFile?: (path: string) => string | null) {}

    map(line: any): StreamEvent[] {
        if (!line || typeof line !== 'object') return [];
        // Subagent traffic (Task tool) is summarised by its parent tool call.
        if (line.parent_tool_use_id) return [];
        if (line.session_id && !this.sessionId) this.sessionId = line.session_id;

        switch (line.type) {
            case 'system':
                if (line.subtype === 'init') {
                    this.sessionId = line.session_id || this.sessionId;
                    this.model = line.model || this.model;
                }
                return [];
            case 'stream_event':
                return this.mapStreamEvent(line);
            case 'assistant':
                return this.mapAssistant(line.message);
            case 'user':
                return this.mapToolResults(line.message);
            case 'result':
                return this.mapResult(line);
            default:
                return [];
        }
    }

    private meta() {
        return { provider: 'claude-code', model: this.model };
    }

    private mapStreamEvent(line: any): StreamEvent[] {
        const ev = line.event || {};
        if (ev.type === 'message_start' && ev.message?.model) this.model = ev.message.model;
        if (ev.type !== 'content_block_delta') return [];
        const delta = ev.delta || {};
        if (line.api_message_id) this.streamed.add(line.api_message_id);
        if (delta.type === 'text_delta' && delta.text) {
            return [{ type: 'TEXT', content: delta.text, ...this.meta() }];
        }
        if (delta.type === 'thinking_delta' && delta.thinking) {
            return [{ type: 'THINKING', content: delta.thinking, ...this.meta() }];
        }
        return [];
    }

    private mapAssistant(message: any): StreamEvent[] {
        if (!message) return [];
        if (message.model) this.model = message.model;
        const alreadyStreamed = message.id && this.streamed.has(message.id);
        const events: StreamEvent[] = [];
        for (const block of message.content || []) {
            if (block.type === 'text' && !alreadyStreamed && block.text) {
                events.push({ type: 'TEXT', content: block.text, ...this.meta() });
            } else if (block.type === 'thinking' && !alreadyStreamed && block.thinking) {
                events.push({ type: 'THINKING', content: block.thinking, ...this.meta() });
            } else if (block.type === 'tool_use') {
                const diffs = claudeToolDiffs(block.name, block.input, this.readFile);
                this.toolInputs.set(block.id, { name: block.name, input: block.input, diffs });
                // Shown as a request card, not as a tool call.
                if (REQUEST_TOOLS.has(block.name)) continue;
                const { type, title } = describeClaudeTool(block.name, block.input);
                events.push(
                    actionEvent({
                        id: block.id,
                        action_type: type,
                        title,
                        status: 'RUNNING',
                        tool_name: block.name,
                        metadata: { arguments: block.input },
                        diffs,
                    }),
                );
            }
        }
        return events;
    }

    private mapToolResults(message: any): StreamEvent[] {
        const content = message?.content;
        if (!Array.isArray(content)) return [];
        const events: StreamEvent[] = [];
        for (const block of content) {
            if (block.type !== 'tool_result') continue;
            const call = this.toolInputs.get(block.tool_use_id);
            if (call && REQUEST_TOOLS.has(call.name)) continue;
            const { type, title } = describeClaudeTool(call?.name || 'Tool', call?.input);
            events.push(
                actionEvent({
                    id: block.tool_use_id,
                    action_type: type,
                    title,
                    status: block.is_error ? 'ERROR' : 'COMPLETE',
                    tool_name: call?.name,
                    detail: truncate(toDisplayText(block.content)),
                    metadata: call ? { arguments: call.input } : undefined,
                    diffs: call?.diffs,
                }),
            );
        }
        return events;
    }

    private mapResult(line: any): StreamEvent[] {
        this.finished = true;
        if (line.session_id) this.sessionId = line.session_id;
        if (line.is_error || (line.subtype && line.subtype !== 'success')) {
            this.error =
                (typeof line.result === 'string' && line.result) ||
                (Array.isArray(line.errors) && line.errors.join('\n')) ||
                `Claude Code ended with ${line.subtype || 'an error'}`;
        }
        const u = line.usage || {};
        const request =
            (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        const response = u.output_tokens || 0;
        return [
            {
                type: 'USAGE',
                usage: { request_tokens: request, response_tokens: response, total_tokens: request + response },
                ...this.meta(),
                metadata: { total_cost_usd: line.total_cost_usd, num_turns: line.num_turns },
            },
        ];
    }
}

/** Claude Code scales larger pictures down itself; beyond this one is only named by its path. */
const MAX_INLINE_IMAGE_BYTES = 20 * 1024 * 1024;

/**
 * The user message: attached pictures, then where every attached file is, then
 * the prompt. The prompt stays last and apart, which is where Claude Code
 * looks for a slash command.
 */
export const claudeContent = async (input: Pick<TurnInput, 'attachments' | 'cwd'>, prompt: string): Promise<unknown[]> => {
    const images = await Promise.all((input.attachments || []).map((a) => readInlineImage(a, MAX_INLINE_IMAGE_BYTES)));
    const note = attachmentNote(input.attachments, input.cwd);
    return [
        ...images.flatMap((i) => (i ? [{ type: 'image', source: { type: 'base64', media_type: i.mimeType, data: i.data } }] : [])),
        ...(note ? [{ type: 'text', text: note }] : []),
        // The API refuses an empty text block.
        ...(prompt.trim() || !note ? [{ type: 'text', text: prompt }] : []),
    ];
};

/** How long an `initialize` command list is reused for a folder. */
const COMMANDS_TTL_MS = 10 * 60 * 1000;

export class ClaudeCodeAdapter implements ProviderAdapter {
    readonly id: string;
    readonly displayName: string;
    private spec: CommandSpec;
    private commandCache = new Map<string, { at: number; commands: Promise<AgentCommand[]> }>();

    constructor(private options: ClaudeCodeAdapterOptions = {}) {
        this.id = options.id ?? 'claude-code';
        this.displayName = options.displayName ?? 'Claude Code';
        this.spec = { command: options.command ?? 'claude', prefixArgs: options.prefixArgs, env: options.env };
    }

    checkAvailability() {
        return probeCommand(this.spec);
    }

    async listModels() {
        return this.options.models ?? DEFAULT_CLAUDE_MODELS;
    }

    private accessMode(access: AccessMode): ClaudePermissionMode {
        return this.options.permissionMode ?? ACCESS_TO_PERMISSION_MODE[access];
    }

    /** The slash commands Claude Code offers in a folder (skills and custom commands vary by folder). */
    listCommands(cwd: string): Promise<AgentCommand[]> {
        const cached = this.commandCache.get(cwd);
        if (cached && Date.now() - cached.at < COMMANDS_TTL_MS) return cached.commands;
        const commands = this.probeCommands(cwd);
        this.commandCache.set(cwd, { at: Date.now(), commands });
        commands.catch(() => this.commandCache.delete(cwd));
        return commands;
    }

    private probeCommands(cwd: string): Promise<AgentCommand[]> {
        return new Promise((resolvePromise, reject) => {
            const child = spawnAgent(
                this.spec,
                ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio'],
                { cwd },
            );
            const stderr = collectTail(child.stderr);
            let done = false;
            const finish = (err: Error | null, commands?: AgentCommand[]) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                terminate(child);
                if (err) reject(err);
                else resolvePromise(commands!);
            };
            const timer = setTimeout(() => finish(new Error('Claude Code did not list its commands in time.')), 15000);
            child.stdin!.on('error', () => undefined);
            child.once('error', (err) => finish(err));
            child.once('close', (code) => finish(new Error(`Claude Code exited (code ${code}) before listing its commands.${stderr() ? `\n${stderr()}` : ''}`)));
            readLines(child.stdout!, (raw) => {
                const line = parseJsonLine(raw);
                if (line?.type === 'control_response' && line.response?.request_id === 'commands') {
                    finish(null, claudeCommands(line.response.response?.commands));
                }
            });
            child.stdin!.write(`${JSON.stringify({ type: 'control_request', request_id: 'commands', request: { subtype: 'initialize' } })}\n`);
        });
    }

    async describeSession(input: DescribeSessionInput): Promise<{ info: AgentSessionInfo }> {
        const commands = await this.listCommands(input.cwd).catch(() => null);
        return { info: { modes: CLAUDE_MODES, current_mode: 'default', commands } };
    }

    buildArgs(input: TurnInput): string[] {
        const args = [
            '-p',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--verbose',
            '--include-partial-messages',
            '--permission-prompt-tool',
            'stdio',
        ];
        if (input.model && input.model !== 'default') args.push('--model', input.model);
        if (input.threadId) args.push('--resume', input.threadId);
        args.push('--permission-mode', input.mode === 'plan' ? 'plan' : this.accessMode(input.access));
        if (input.request.system_prompt) args.push('--append-system-prompt', input.request.system_prompt);
        if (input.request.effort) args.push('--effort', input.request.effort);
        args.push(...(this.options.extraArgs || []));
        return args;
    }

    async runTurn(input: TurnInput, ctx: TurnContext): Promise<void> {
        const prompt = !input.threadId && input.transcript ? `${input.transcript}\n\n${input.prompt}` : input.prompt;
        const content = await claudeContent(input, prompt);
        if (input.signal.aborted) return;
        const child = spawnAgent(this.spec, this.buildArgs(input), { cwd: input.cwd });
        const stderr = collectTail(child.stderr);
        const mapper = new ClaudeStreamMapper(readTextFile(input.cwd));
        const mode = input.mode === 'plan' ? 'plan' : 'default';
        let boundSession: string | undefined;
        let stdinOpen = true;
        const write = (message: unknown) => {
            if (stdinOpen && child.stdin!.writable) child.stdin!.write(`${JSON.stringify(message)}\n`);
        };
        child.stdin!.on('error', () => undefined);

        readLines(child.stdout!, (raw) => {
            const line = parseJsonLine(raw);
            if (!line) return;
            if (line.type === 'control_request') {
                this.handleControlRequest(line, ctx, input).then(
                    (response) => write({ type: 'control_response', response: { subtype: 'success', request_id: line.request_id, response } }),
                    (err: Error) =>
                        write({ type: 'control_response', response: { subtype: 'error', request_id: line.request_id, error: err.message } }),
                );
                return;
            }
            if (line.type === 'control_response') {
                const commands = line.response?.request_id === 'init' ? line.response.response?.commands : undefined;
                if (Array.isArray(commands)) {
                    const list = claudeCommands(commands);
                    this.commandCache.set(input.cwd, { at: Date.now(), commands: Promise.resolve(list) });
                    ctx.emit({ type: 'SESSION', session: { modes: CLAUDE_MODES, current_mode: mode, commands: list }, provider: this.id });
                }
                return;
            }
            if (line.type === 'control_cancel_request') return;
            for (const event of mapper.map(line)) ctx.emit(event);
            if (mapper.sessionId && mapper.sessionId !== boundSession) {
                boundSession = mapper.sessionId;
                ctx.setThreadId(boundSession);
            }
            if (line.type === 'result') {
                // One turn per process: closing stdin lets Claude Code exit.
                stdinOpen = false;
                child.stdin!.end();
            }
        });

        write({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } });
        write({
            type: 'user',
            message: { role: 'user', content },
            parent_tool_use_id: null,
            session_id: input.threadId ?? '',
        });

        const onAbort = () => terminate(child);
        input.signal.addEventListener('abort', onAbort, { once: true });
        const exit = await waitForExit(child);
        input.signal.removeEventListener('abort', onAbort);

        if (input.signal.aborted) return;
        if (exit.error) throw new Error(`Could not start Claude Code (${this.spec.command}): ${exit.error.message}`);
        if (mapper.error) throw new Error(mapper.error);
        if (!mapper.finished) {
            throw new Error(`Claude Code exited (code ${exit.code}) before finishing the turn.${stderr() ? `\n${stderr()}` : ''}`);
        }
    }

    /** Answer one of Claude Code's control requests (tool permission or question). */
    private async handleControlRequest(line: any, ctx: TurnContext, input: TurnInput): Promise<unknown> {
        const request = line.request || {};
        if (request.subtype !== 'can_use_tool') {
            throw new Error(`Unsupported control request: ${request.subtype}`);
        }
        const name: string = request.tool_name;
        const toolInput = request.input ?? {};

        if (name === ASK_USER_TOOL) {
            const questions = askUserQuestions(toolInput);
            const answer = await ctx.ask({
                title: questions.length === 1 ? questions[0].prompt : 'Claude has a few questions',
                questions,
                toolCallId: request.tool_use_id,
            });
            if (!answer) return { behavior: 'deny', message: 'The user dismissed the question without answering.' };
            const answers: Record<string, string> = {};
            questions.forEach((q, i) => {
                const value = answer.answers[q.id];
                const labels = (value?.choices || []).map((id) => q.options.find((o) => o.id === id)?.label ?? id);
                if (value?.text) labels.push(value.text);
                answers[toolInput.questions[i].question] = labels.join(', ');
            });
            return { behavior: 'allow', updatedInput: { ...toolInput, answers } };
        }

        if (name === EXIT_PLAN_TOOL) {
            const decision = await ctx.requestPermission({
                title: 'Claude has a plan. Start working on it?',
                kind: 'other',
                input: toolInput,
                detail: typeof toolInput.plan === 'string' ? toolInput.plan : undefined,
                toolCallId: request.tool_use_id,
                options: [
                    { id: 'approve', name: 'Approve and start', kind: 'allow_once' },
                    { id: 'keep', name: 'Keep planning', kind: 'reject_once' },
                ],
            });
            if (decision !== 'approve') {
                return {
                    behavior: 'deny',
                    message: decision
                        ? 'The user wants to keep planning. Ask what they would like changed, or refine the plan.'
                        : 'The plan was not approved.',
                };
            }
            // Leave plan mode for the app's access level (Claude Code would otherwise drop to "default").
            ctx.emit({ type: 'SESSION', session: { current_mode: 'default' }, provider: this.id });
            return {
                behavior: 'allow',
                updatedInput: toolInput,
                updatedPermissions: [{ type: 'setMode', mode: this.accessMode(input.access), destination: 'session' }],
            };
        }

        const { title } = describeClaudeTool(name, toolInput);
        const suggestions = Array.isArray(request.permission_suggestions) ? request.permission_suggestions : [];
        const decision = await ctx.requestPermission({
            title,
            kind: claudeToolKind(name),
            input: toolInput,
            detail: name === 'Bash' ? toolInput.command : request.description || undefined,
            toolCallId: request.tool_use_id,
            options: [
                { id: 'allow', name: 'Allow', kind: 'allow_once' },
                ...(suggestions.length ? [{ id: 'always', name: 'Always allow in this session', kind: 'allow_always' }] : []),
                { id: 'deny', name: 'Deny', kind: 'reject_once' },
            ],
        });
        if (decision === 'allow' || decision === 'always') {
            return {
                behavior: 'allow',
                updatedInput: toolInput,
                ...(decision === 'always' ? { updatedPermissions: suggestions } : {}),
            };
        }
        return { behavior: 'deny', message: decision ? 'The user denied this tool call.' : 'The permission request was cancelled.' };
    }
}
