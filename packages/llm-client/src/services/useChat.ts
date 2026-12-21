// ---------------------------------------------------------------------------
// useChat — the stateful bridge between a ChatSession and the streaming agent.
//
// Owns the send / stop / regenerate lifecycle for the active session: it builds
// the wire `ChatRequest` (prompt + history + attachments + model + thinking +
// tools), opens the ndjson stream via AgentClient, folds events through a
// StreamAccumulator into the assistant message's parts, and hands the updated
// session back to the caller (which persists it and refreshes the sidebar).
// ---------------------------------------------------------------------------

import { useCallback, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

import { AgentRequestAnswer, ChatMessageDto, ChatRequest } from '../interfaces/AgentProtocol';
import {
    Attachment,
    ChatMessage,
    ChatSession,
    mergeAgentInfo,
    messageText,
} from '../interfaces/ChatInterfaces';
import { AgentTransport } from './AgentTransport';
import { StreamAccumulator } from './StreamAccumulator';
import { deriveTitle } from './SessionStore';

export interface SendOptions {
    thinking?: boolean;
    toolIds?: string[];
    systemPrompt?: string;
    model?: string;
    /** Sampling temperature, when the composer exposes one. */
    temperature?: number;
    /** Reasoning-effort hint ("low" | "medium" | "high"). */
    effort?: string;
    /** Highlighted modes selected in the composer, e.g. ["research"]. */
    modes?: string[];
    /** Agent mode for the turn (defaults to the session's `mode`). */
    mode?: string;
    /** Any further fields to merge into the request body verbatim. */
    extra?: Record<string, any>;
}

const now = () => Date.now();

/**
 * Assemble the wire request for one turn. `extra` is merged first so the named
 * fields always win, and unset options drop out of the JSON entirely.
 */
const buildRequest = (
    prompt: string,
    attachmentUuids: string[],
    history: ChatMessageDto[],
    model: string | undefined,
    opts: SendOptions,
    conversationId?: string,
): ChatRequest => ({
    ...(opts.extra || {}),
    prompt,
    model,
    attachments: attachmentUuids,
    history,
    thinking: opts.thinking,
    tool_ids: opts.toolIds,
    system_prompt: opts.systemPrompt,
    temperature: opts.temperature,
    effort: opts.effort,
    modes: opts.modes && opts.modes.length > 0 ? opts.modes : undefined,
    conversation_id: conversationId,
    mode: opts.mode,
});

/** Project the completed messages of a session into the server `history` shape. */
export const buildHistory = (messages: ChatMessage[]): ChatMessageDto[] =>
    messages
        .filter((m) => m.status !== 'error' && m.status !== 'cancelled')
        .map((m) => ({
            content: messageText(m),
            attachments: (m.attachments || []).map((a) => a.uuid),
            created_at: new Date(m.createdAt).toISOString(),
            message_type: m.role === 'user' ? 'PROMPT' : 'RESPONSE',
            provider: m.provider ?? undefined,
            model: m.model ?? undefined,
        }));

interface UseChatArgs {
    /** Any AgentTransport — the HTTP AgentClient or a local transport. */
    client: AgentTransport;
    session: ChatSession;
    /**
     * Receives every session update. `persist` is false for the high-frequency
     * streaming deltas (update React state only) and true at commit points
     * (first message, turn end, stop) where the session should be written to
     * durable storage — so we don't serialise the whole history per token.
     */
    onSessionChange: (session: ChatSession, persist: boolean) => void;
    defaults?: SendOptions;
}

export interface UseChatResult {
    isRunning: boolean;
    send: (text: string, attachments?: Attachment[], options?: SendOptions) => void;
    stop: () => void;
    regenerate: (assistantMessageId: string, options?: SendOptions) => void;
    /**
     * Answer (or with `null`, dismiss) a request the agent is waiting on.
     * Undefined when the transport cannot take answers.
     */
    respond?: (requestId: string, answer: AgentRequestAnswer | null) => void;
}

export const useChat = ({ client, session, onSessionChange, defaults }: UseChatArgs): UseChatResult => {
    const [isRunning, setIsRunning] = useState(false);
    const abortRef = useRef<(() => void) | null>(null);
    const accumulatorRef = useRef<{ accumulator: StreamAccumulator; assistantId: string } | null>(null);
    // Always read the freshest session inside async callbacks.
    const sessionRef = useRef(session);
    sessionRef.current = session;

    const patchSession = useCallback(
        (updater: (s: ChatSession) => ChatSession, persist = false) => {
            const next = updater(sessionRef.current);
            sessionRef.current = next;
            onSessionChange(next, persist);
        },
        [onSessionChange],
    );

    const runTurn = useCallback(
        (priorMessages: ChatMessage[], request: ChatRequest, assistantId: string) => {
            const accumulator = new StreamAccumulator();
            accumulatorRef.current = { accumulator, assistantId };
            setIsRunning(true);

            const finish = (status: ChatMessage['status']) => {
                setIsRunning(false);
                abortRef.current = null;
                if (accumulatorRef.current?.accumulator === accumulator) accumulatorRef.current = null;
                patchSession((s) => ({
                    ...s,
                    updatedAt: now(),
                    messages: s.messages.map((m) =>
                        m.id === assistantId
                            ? {
                                  ...m,
                                  parts: accumulator.finalise(),
                                  status: accumulator.getError() ? 'error' : status,
                                  error: accumulator.getError() || undefined,
                                  usage: accumulator.getUsage(),
                                  provider: accumulator.getProvider(),
                                  model: accumulator.getModel() || m.model,
                              }
                            : m,
                    ),
                }), true);
            };

            const handle = client.chat(request, {
                onEvent: (event) => {
                    if (event.type === 'SESSION') {
                        // The agent's modes / commands changed (e.g. it left plan mode).
                        patchSession(
                            (s) => {
                                const agent = mergeAgentInfo(s.agent, event.session);
                                return { ...s, agent, mode: event.session?.current_mode ?? s.mode };
                            },
                            true,
                        );
                        return;
                    }
                    const parts = accumulator.apply(event);
                    patchSession((s) => ({
                        ...s,
                        messages: s.messages.map((m) =>
                            m.id === assistantId
                                ? {
                                      ...m,
                                      parts,
                                      usage: accumulator.getUsage(),
                                      provider: accumulator.getProvider() || m.provider,
                                      model: accumulator.getModel() || m.model,
                                  }
                                : m,
                        ),
                    }));
                },
                onDone: () => finish('complete'),
                onError: (err) => {
                    accumulator.apply({ type: 'ERROR', content: err.message });
                    finish('error');
                },
            });
            abortRef.current = handle.abort;
        },
        [client, patchSession],
    );

    const send = useCallback(
        (text: string, attachments?: Attachment[], options?: SendOptions) => {
            const trimmed = text.trim();
            const readyAttachments = (attachments || []).filter((a) => a.uuid && !a.error);
            if ((!trimmed && readyAttachments.length === 0) || isRunning) return;

            const opts = { ...defaults, ...options };
            opts.mode = opts.mode ?? sessionRef.current.mode;
            const model = opts.model || sessionRef.current.model;
            const userMessage: ChatMessage = {
                id: uuidv4(),
                role: 'user',
                parts: trimmed ? [{ type: 'text', text: trimmed }] : [],
                attachments: readyAttachments,
                status: 'complete',
                createdAt: now(),
            };
            const assistantMessage: ChatMessage = {
                id: uuidv4(),
                role: 'assistant',
                parts: [],
                status: 'streaming',
                createdAt: now(),
                model,
            };

            const priorMessages = sessionRef.current.messages;
            const isFirst = priorMessages.length === 0;

            patchSession(
                (s) => ({
                    ...s,
                    title: isFirst && trimmed ? deriveTitle(trimmed) : s.title,
                    updatedAt: now(),
                    messages: [...s.messages, userMessage, assistantMessage],
                }),
                true,
            );

            const request = buildRequest(
                trimmed,
                readyAttachments.map((a) => a.uuid),
                buildHistory(priorMessages),
                model,
                opts,
                sessionRef.current.id,
            );
            runTurn(priorMessages, request, assistantMessage.id);
        },
        [defaults, isRunning, patchSession, runTurn],
    );

    const stop = useCallback(() => {
        abortRef.current?.();
        abortRef.current = null;
        setIsRunning(false);
        patchSession(
            (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                    m.status === 'streaming' ? { ...m, status: 'cancelled' } : m,
                ),
            }),
            true,
        );
    }, [patchSession]);

    const regenerate = useCallback(
        (assistantMessageId: string, options?: SendOptions) => {
            if (isRunning) return;
            const messages = sessionRef.current.messages;
            const idx = messages.findIndex((m) => m.id === assistantMessageId);
            if (idx < 0) return;

            // The prompt that produced this assistant turn is the message before it.
            const priorMessages = messages.slice(0, idx - 1 >= 0 ? idx - 1 : 0);
            const userMessage = idx > 0 ? messages[idx - 1] : undefined;
            if (!userMessage || userMessage.role !== 'user') return;

            const opts = { ...defaults, ...options };
            opts.mode = opts.mode ?? sessionRef.current.mode;
            const model = opts.model || sessionRef.current.model;

            // Reset the assistant message to a fresh streaming placeholder and
            // drop anything after it.
            patchSession(
                (s) => ({
                    ...s,
                    updatedAt: now(),
                    messages: s.messages.slice(0, idx + 1).map((m) =>
                        m.id === assistantMessageId
                            ? { ...m, parts: [], status: 'streaming', error: undefined, usage: null, model }
                            : m,
                    ),
                }),
                true,
            );

            const request = buildRequest(
                messageText(userMessage),
                (userMessage.attachments || []).map((a) => a.uuid),
                buildHistory(priorMessages),
                model,
                opts,
                sessionRef.current.id,
            );
            runTurn(priorMessages, request, assistantMessageId);
        },
        [defaults, isRunning, patchSession, runTurn],
    );

    const respondToRequest = useCallback(
        (requestId: string, answer: AgentRequestAnswer | null) => {
            if (!client.respond) return;
            const status = answer ? 'ANSWERED' : 'CANCELLED';
            const active = accumulatorRef.current;
            if (active) {
                // Keep the accumulator in step so later deltas don't revert it.
                const parts = active.accumulator.markRequest(requestId, status, answer);
                patchSession((s) => ({
                    ...s,
                    messages: s.messages.map((m) => (m.id === active.assistantId ? { ...m, parts } : m)),
                }));
            }
            client.respond(requestId, answer).catch((err: Error) => {
                // The agent never got the answer: offer the question again.
                const current = accumulatorRef.current;
                if (!current) return;
                const parts = current.accumulator.markRequest(requestId, 'PENDING', null);
                patchSession((s) => ({
                    ...s,
                    messages: s.messages.map((m) => (m.id === current.assistantId ? { ...m, parts } : m)),
                }));
                console.error('Failed to answer the agent request', err);
            });
        },
        [client, patchSession],
    );

    return { isRunning, send, stop, regenerate, respond: client.respond ? respondToRequest : undefined };
};
