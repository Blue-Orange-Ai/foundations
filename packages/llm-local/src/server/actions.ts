// ---------------------------------------------------------------------------
// Shared helpers that turn native tool calls into llm-client DisplayActions.
// ---------------------------------------------------------------------------

import type { DisplayAction, DisplayActionType, StreamEvent } from '@blue-orange-ai/foundations-llm-client';

const MAX_DETAIL = 8000;

export const truncate = (text: string, max = MAX_DETAIL) =>
    text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text;

/** Flatten the many shapes a tool result can take into display text. */
export const toDisplayText = (value: unknown): string => {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
        return value
            .map((item) => {
                if (typeof item === 'string') return item;
                if (item && typeof item === 'object') {
                    if (typeof (item as any).text === 'string') return (item as any).text;
                    if ((item as any).content) return toDisplayText((item as any).content);
                    if ((item as any).type === 'image') return '[image]';
                }
                return JSON.stringify(item);
            })
            .join('\n');
    }
    if (typeof value === 'object' && typeof (value as any).text === 'string') return (value as any).text;
    try {
        return JSON.stringify(value, null, 2);
    } catch {
        return String(value);
    }
};

const short = (s: unknown, max = 80) => {
    const text = String(s ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
};

/** Claude Code tool name → display type + a one-line title. */
export const describeClaudeTool = (name: string, input: any): { type: DisplayActionType; title: string } => {
    const i = input || {};
    switch (name) {
        case 'Read':
            return { type: 'READ_FILE', title: `Read ${short(i.file_path)}` };
        case 'Write':
            return { type: 'WRITE_FILE', title: `Write ${short(i.file_path)}` };
        case 'Edit':
        case 'MultiEdit':
            return { type: 'WRITE_FILE', title: `Edit ${short(i.file_path)}` };
        case 'NotebookEdit':
            return { type: 'WRITE_FILE', title: `Edit ${short(i.notebook_path)}` };
        case 'Grep':
            return { type: 'GREP', title: `Search for ${short(i.pattern)}` };
        case 'Glob':
            return { type: 'GLOB', title: `Find ${short(i.pattern)}` };
        case 'Bash':
            return { type: 'RUN_COMMAND', title: short(i.description || i.command) || 'Run command' };
        case 'WebSearch':
            return { type: 'WEB_SEARCH', title: `Search the web for ${short(i.query)}` };
        case 'WebFetch':
            return { type: 'WEB_FETCH', title: `Fetch ${short(i.url)}` };
        case 'TodoWrite':
            return { type: 'THINKING', title: 'Update plan' };
        case 'Task':
        case 'Agent':
            return { type: 'CUSTOM', title: short(i.description) || 'Run subagent' };
        default:
            return { type: 'CUSTOM', title: name };
    }
};

/** ACP tool kind → display type. */
export const acpKindToDisplayType = (kind: string | undefined): DisplayActionType => {
    switch (kind) {
        case 'read':
            return 'READ_FILE';
        case 'edit':
        case 'delete':
        case 'move':
            return 'WRITE_FILE';
        case 'search':
            return 'GREP';
        case 'execute':
            return 'RUN_COMMAND';
        case 'fetch':
            return 'WEB_FETCH';
        case 'think':
            return 'THINKING';
        default:
            return 'CUSTOM';
    }
};

export const actionEvent = (action: DisplayAction): StreamEvent => ({ type: 'ACTION', action });
