// ---------------------------------------------------------------------------
// CodexAdapter — drives the OpenAI `codex` CLI non-interactively.
//
// One process per turn: `codex exec [-i image] --json [-m model] -s <sandbox> -C <cwd>
// [resume <thread>] -`, prompt on stdin. The JSONL stream reports
// `thread.started` (bound to the conversation so the next turn resumes it),
// `item.*` lifecycle events for messages, reasoning, commands, file changes,
// MCP calls, web searches and plans, and `turn.completed` / `turn.failed`.
// `codex exec` never prompts for approval; the sandbox is the access control.
// ---------------------------------------------------------------------------

import type { StreamEvent } from '@blue-orange-ai/foundations-llm-client';

import { AccessMode } from '../../protocol';
import { attachmentNote, imageTypeOf, pathFrom } from '../attachments';
import { actionEvent, truncate } from '../actions';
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

export type CodexSandbox = 'read-only' | 'workspace-write' | 'danger-full-access';

export interface CodexAdapterOptions extends Partial<CommandSpec> {
    id?: string;
    displayName?: string;
    models?: LocalModel[];
    /** Force a sandbox instead of deriving one from the access mode. */
    sandbox?: CodexSandbox;
    /** Pass --skip-git-repo-check (default true, so any folder works). */
    skipGitRepoCheck?: boolean;
    extraArgs?: string[];
}

export const DEFAULT_CODEX_MODELS: LocalModel[] = [
    { id: 'default', displayName: 'Codex', description: 'Your Codex default model (config.toml).', default: true, images: true },
];

const ACCESS_TO_SANDBOX: Record<AccessMode, CodexSandbox> = {
    'read-only': 'read-only',
    'workspace-write': 'workspace-write',
    'full-access': 'danger-full-access',
};

/** Pure translation of `codex exec --json` lines into StreamEvents. */
export class CodexEventMapper {
    threadId?: string;
    error?: string;
    finished = false;

    constructor(private model?: string) {}

    map(line: any): StreamEvent[] {
        if (!line || typeof line !== 'object') return [];
        switch (line.type) {
            case 'thread.started':
                this.threadId = line.thread_id;
                return [];
            case 'item.started':
            case 'item.updated':
            case 'item.completed':
                return this.mapItem(line.item, line.type === 'item.completed');
            case 'turn.completed': {
                this.finished = true;
                this.error = undefined; // earlier `error` lines were transient
                const u = line.usage || {};
                const request = u.input_tokens || 0;
                const response = u.output_tokens || 0;
                return [
                    {
                        type: 'USAGE',
                        usage: { request_tokens: request, response_tokens: response, total_tokens: request + response },
                        ...this.meta(),
                        metadata: { cached_input_tokens: u.cached_input_tokens },
                    },
                ];
            }
            case 'turn.failed':
                this.finished = true;
                this.error = line.error?.message || 'Codex turn failed.';
                return [];
            case 'error':
                // Transient (e.g. reconnecting) errors are followed by turn.failed when fatal.
                this.error = line.message || this.error;
                return [];
            default:
                return [];
        }
    }

    private meta() {
        return { provider: 'codex', model: this.model };
    }

    private mapItem(item: any, completed: boolean): StreamEvent[] {
        if (!item) return [];
        const failed = item.status === 'failed' || item.status === 'declined';
        const status = failed ? 'ERROR' : completed ? 'COMPLETE' : 'RUNNING';
        switch (item.type) {
            case 'agent_message':
                // exec does not stream message deltas; the text lands on completion.
                return completed && item.text ? [{ type: 'TEXT', content: item.text, ...this.meta() }] : [];
            case 'reasoning':
                return completed && item.text ? [{ type: 'THINKING', content: item.text, ...this.meta() }] : [];
            case 'command_execution': {
                const exitFailed = completed && typeof item.exit_code === 'number' && item.exit_code !== 0;
                return [
                    actionEvent({
                        id: item.id,
                        action_type: 'RUN_COMMAND',
                        title: item.command || 'Run command',
                        status: exitFailed ? 'ERROR' : status,
                        tool_name: 'shell',
                        detail: item.aggregated_output ? truncate(item.aggregated_output) : null,
                        metadata: { arguments: { command: item.command }, exit_code: item.exit_code },
                    }),
                ];
            }
            case 'file_change': {
                const changes: { path: string; kind: string }[] = item.changes || [];
                return [
                    actionEvent({
                        id: item.id,
                        action_type: 'WRITE_FILE',
                        title:
                            changes.length === 1
                                ? `${capitalise(changes[0].kind)} ${changes[0].path}`
                                : `Change ${changes.length} files`,
                        status,
                        tool_name: 'apply_patch',
                        detail: changes.map((c) => `${c.kind}  ${c.path}`).join('\n') || null,
                        metadata: { arguments: { changes } },
                    }),
                ];
            }
            case 'mcp_tool_call':
                return [
                    actionEvent({
                        id: item.id,
                        action_type: 'CUSTOM',
                        title: `${item.server}.${item.tool}`,
                        status,
                        tool_name: item.tool,
                        detail: item.error?.message
                            ? item.error.message
                            : item.result
                              ? truncate(JSON.stringify(item.result.content ?? item.result, null, 2))
                              : null,
                        metadata: { arguments: item.arguments },
                    }),
                ];
            case 'web_search':
                return [
                    actionEvent({
                        id: item.id,
                        action_type: 'WEB_SEARCH',
                        title: item.query ? `Search the web for ${item.query}` : 'Search the web',
                        status,
                        tool_name: 'web_search',
                        metadata: { arguments: { query: item.query } },
                    }),
                ];
            case 'todo_list':
                return [
                    actionEvent({
                        id: item.id,
                        action_type: 'THINKING',
                        title: 'Update plan',
                        status: completed ? 'COMPLETE' : 'RUNNING',
                        tool_name: 'todo_list',
                        detail: (item.items || [])
                            .map((t: any) => `${t.completed ? '[x]' : '[ ]'} ${t.text}`)
                            .join('\n'),
                    }),
                ];
            case 'error':
                return completed ? [{ type: 'TEXT', content: `\n\n> ⚠️ ${item.message}\n\n`, ...this.meta() }] : [];
            default:
                return [];
        }
    }
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export class CodexAdapter implements ProviderAdapter {
    readonly id: string;
    readonly displayName: string;
    private spec: CommandSpec;

    constructor(private options: CodexAdapterOptions = {}) {
        this.id = options.id ?? 'codex';
        this.displayName = options.displayName ?? 'Codex';
        this.spec = { command: options.command ?? 'codex', prefixArgs: options.prefixArgs, env: options.env };
    }

    checkAvailability() {
        return probeCommand(this.spec);
    }

    async listModels() {
        return this.options.models ?? DEFAULT_CODEX_MODELS;
    }

    /** `images` are paths from the agent's folder, or absolute. */
    buildArgs(input: TurnInput, images: string[] = []): string[] {
        // Options belong to `exec`, before the `resume` subcommand. `-i` takes every
        // word up to the next option, so it must not come last.
        const args = ['exec', ...images.flatMap((path) => ['-i', path]), '--json', '-s', this.options.sandbox ?? ACCESS_TO_SANDBOX[input.access], '-C', input.cwd];
        if (this.options.skipGitRepoCheck !== false) args.push('--skip-git-repo-check');
        if (input.model && input.model !== 'default') args.push('-m', input.model);
        if (input.request.effort) args.push('-c', `model_reasoning_effort="${input.request.effort}"`);
        args.push(...(this.options.extraArgs || []));
        if (input.threadId) args.push('resume', input.threadId);
        args.push('-'); // prompt from stdin
        return args;
    }

    async runTurn(input: TurnInput, ctx: TurnContext): Promise<void> {
        const attached = input.attachments || [];
        const types = await Promise.all(attached.map(imageTypeOf));
        const images = attached
            .filter((_, i) => types[i])
            .map((a) => pathFrom(input.cwd, a.path))
            // Codex splits the option at commas; such a picture is still named in the note.
            .filter((path) => !path.includes(','));
        if (input.signal.aborted) return;
        const child = spawnAgent(this.spec, this.buildArgs(input, images), { cwd: input.cwd });
        const stderr = collectTail(child.stderr);
        const mapper = new CodexEventMapper(input.model && input.model !== 'default' ? input.model : undefined);

        readLines(child.stdout!, (raw) => {
            const line = parseJsonLine(raw);
            if (!line) return;
            const before = mapper.threadId;
            for (const event of mapper.map(line)) ctx.emit(event);
            if (mapper.threadId && mapper.threadId !== before) ctx.setThreadId(mapper.threadId);
        });

        // Codex has no system-prompt flag: prefix it on the first turn of a thread.
        const systemPrompt = input.threadId ? undefined : input.request.system_prompt;
        const transcript = input.threadId ? undefined : input.transcript;
        const parts = [systemPrompt, transcript, attachmentNote(attached, input.cwd), input.prompt].filter(Boolean);
        child.stdin!.on('error', () => undefined);
        child.stdin!.end(parts.join('\n\n'));

        const onAbort = () => terminate(child);
        input.signal.addEventListener('abort', onAbort, { once: true });
        const exit = await waitForExit(child);
        input.signal.removeEventListener('abort', onAbort);

        if (input.signal.aborted) return;
        if (exit.error) throw new Error(`Could not start Codex (${this.spec.command}): ${exit.error.message}`);
        if (mapper.error) throw new Error(mapper.error);
        if (!mapper.finished) {
            throw new Error(`Codex exited (code ${exit.code}) before finishing the turn.${stderr() ? `\n${stderr()}` : ''}`);
        }
    }
}
