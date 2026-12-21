// ---------------------------------------------------------------------------
// ClaudeCodeAdapter — drives the `claude` CLI in print mode.
//
// One process per turn: `claude -p --output-format stream-json --verbose
// --include-partial-messages [--resume <session>]`, prompt on stdin. The
// session id from the `system/init` line binds the conversation, so the next
// turn resumes the same Claude Code session (its own transcript, tools, cwd).
// ---------------------------------------------------------------------------

import type { StreamEvent } from '@blue-orange-ai/foundations-llm-client';

import { AccessMode } from '../../protocol';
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
import { LocalModel, ProviderAdapter, TurnContext, TurnInput } from '../ProviderAdapter';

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
    // Print mode cannot prompt, so anything not pre-approved is refused.
    'read-only': 'dontAsk',
    'workspace-write': 'acceptEdits',
    'full-access': 'bypassPermissions',
};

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
                this.toolInputs.set(block.id, { name: block.name, input: block.input });
                const { type, title } = describeClaudeTool(block.name, block.input);
                events.push(
                    actionEvent({
                        id: block.id,
                        action_type: type,
                        title,
                        status: 'RUNNING',
                        tool_name: block.name,
                        metadata: { arguments: block.input },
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

export class ClaudeCodeAdapter implements ProviderAdapter {
    readonly id: string;
    readonly displayName: string;
    private spec: CommandSpec;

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

    buildArgs(input: TurnInput): string[] {
        const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
        if (input.model && input.model !== 'default') args.push('--model', input.model);
        if (input.threadId) args.push('--resume', input.threadId);
        args.push('--permission-mode', this.options.permissionMode ?? ACCESS_TO_PERMISSION_MODE[input.access]);
        if (input.request.system_prompt) args.push('--append-system-prompt', input.request.system_prompt);
        if (input.request.effort) args.push('--effort', input.request.effort);
        args.push(...(this.options.extraArgs || []));
        return args;
    }

    async runTurn(input: TurnInput, ctx: TurnContext): Promise<void> {
        const child = spawnAgent(this.spec, this.buildArgs(input), { cwd: input.cwd });
        const stderr = collectTail(child.stderr);
        const mapper = new ClaudeStreamMapper();
        let boundSession: string | undefined;

        readLines(child.stdout!, (raw) => {
            const line = parseJsonLine(raw);
            if (!line) return;
            for (const event of mapper.map(line)) ctx.emit(event);
            if (mapper.sessionId && mapper.sessionId !== boundSession) {
                boundSession = mapper.sessionId;
                ctx.setThreadId(boundSession);
            }
        });

        const prompt = !input.threadId && input.transcript ? `${input.transcript}\n\n${input.prompt}` : input.prompt;
        child.stdin!.on('error', () => undefined);
        child.stdin!.end(prompt);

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
}
