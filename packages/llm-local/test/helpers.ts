import { fileURLToPath } from 'node:url';

import type { ChatRequest, StreamEvent } from '@blue-orange-ai/foundations-llm-client';

import { LocalAgentTransport } from '../src/client/LocalAgentTransport';

export const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** Spawn spec that runs a fixture script with the current Node binary. */
export const fake = (name: string) => ({ command: process.execPath, prefixArgs: [fixture(name)] });

export interface TurnOutcome {
    events: StreamEvent[];
    text: string;
    error?: Error;
    done: boolean;
}

/** Run one chat turn through a transport and wait for it to settle. */
export const runChat = (
    transport: LocalAgentTransport,
    request: Partial<ChatRequest> & { prompt: string },
    onEvent?: (event: StreamEvent) => void | Promise<void>,
) =>
    new Promise<TurnOutcome>((resolve) => {
        const events: StreamEvent[] = [];
        const text = () => events.filter((e) => e.type === 'TEXT').map((e) => e.content).join('');
        transport.chat(request as ChatRequest, {
            onEvent: (e) => {
                events.push(e);
                void onEvent?.(e);
            },
            onDone: () => resolve({ events, text: text(), done: true }),
            onError: (error) => resolve({ events, text: text(), error, done: false }),
        });
    });

/** Pull the {args, stdin} echo a fake CLI wrote into its answer. */
export const echoOf = (text: string): { args: string[]; stdin: string; control?: any } => {
    const m = text.match(/ECHO(\{.*\})\s*$/s) || text.match(/(\{"args".*\})/s);
    if (!m) throw new Error(`no echo in: ${text}`);
    return JSON.parse(m[1]);
};
