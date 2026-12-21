import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

import { LlmAgentProvider } from './LlmAgentProvider';
import { Assistant } from '../assistant/Assistant';
import { AgentTransport } from '../../services/AgentTransport';

describe('LlmAgentProvider transport', () => {
    beforeEach(() => {
        localStorage.clear();
        // jsdom has no layout; the thread scrolls to the newest message.
        Element.prototype.scrollIntoView = vi.fn();
    });

    it('drives the Assistant through a custom transport instead of HTTP', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const chat = vi.fn<AgentTransport['chat']>((_request, handlers) => {
            setTimeout(() => {
                handlers.onEvent({ type: 'TEXT', content: 'hello from a local agent' });
                handlers.onDone?.();
            });
            return { abort: () => undefined };
        });
        const transport: AgentTransport = {
            getModels: vi.fn(async () => [
                { name: 'local/default', provider: 'local', display_name: 'Local', description: '', text: true, images: false, default: true },
            ]),
            getTools: vi.fn(async () => []),
            chat,
        };

        render(
            <LlmAgentProvider transport={transport}>
                <Assistant />
            </LlmAgentProvider>,
        );

        await waitFor(() => expect(transport.getModels).toHaveBeenCalled());
        const box = screen.getByPlaceholderText(/message/i);
        fireEvent.change(box, { target: { value: 'hi' } });
        fireEvent.keyDown(box, { key: 'Enter' });

        await waitFor(() => expect(chat).toHaveBeenCalledTimes(1));
        // Markdown renders asynchronously; match on the thread's text content.
        await waitFor(() => expect(document.body.textContent).toContain('hello from a local agent'), { timeout: 5000 });
        const request = chat.mock.calls[0][0];
        expect(request).toMatchObject({ prompt: 'hi', model: 'local/default' });
        // The session id travels with the turn so stateful agents can resume.
        expect(typeof request.conversation_id).toBe('string');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('requires a uri or a transport', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(() => render(<LlmAgentProvider><div /></LlmAgentProvider>)).toThrow(/uri.*transport/);
    });

    it('shows an agent question in the thread and sends the answer back', async () => {
        const respond = vi.fn(async () => undefined);
        let handlers: any;
        const transport: AgentTransport = {
            getModels: vi.fn(async () => []),
            getTools: vi.fn(async () => []),
            chat: vi.fn((_request, h) => {
                handlers = h;
                setTimeout(() =>
                    h.onEvent({
                        type: 'REQUEST',
                        request: {
                            id: 'req-1',
                            kind: 'PERMISSION',
                            title: 'Run the tests',
                            status: 'PENDING',
                            questions: [
                                { id: 'decision', prompt: 'Run the tests', options: [{ id: 'yes', label: 'Allow' }, { id: 'no', label: 'Deny' }] },
                            ],
                        },
                    }),
                );
                return { abort: () => undefined };
            }),
            respond,
        };
        render(
            <LlmAgentProvider transport={transport}>
                <Assistant />
            </LlmAgentProvider>,
        );
        const box = screen.getByPlaceholderText(/message/i);
        fireEvent.change(box, { target: { value: 'test it' } });
        fireEvent.keyDown(box, { key: 'Enter' });

        fireEvent.click(await screen.findByText('Allow'));
        await waitFor(() => expect(respond).toHaveBeenCalledWith('req-1', { answers: { decision: { choices: ['yes'] } } }));
        // Marked answered straight away, before the agent confirms.
        await waitFor(() => expect(screen.getByText('Allow', { selector: '.blue-orange-llm-request-summary' })).toBeInTheDocument());

        handlers.onEvent({ type: 'TEXT', content: 'Tests pass.' });
        handlers.onDone();
        await waitFor(() => expect(document.body.textContent).toContain('Tests pass.'));
    });

    it('offers the agent\'s modes and commands, sends the mode, and follows mode changes from the agent', async () => {
        let handlers: any;
        const chat = vi.fn<AgentTransport['chat']>((_request, h) => {
            handlers = h;
            return { abort: () => undefined };
        });
        const transport: AgentTransport = {
            getModels: vi.fn(async () => [
                { name: 'local/default', provider: 'local', display_name: 'Local', description: '', text: true, images: false, default: true },
            ]),
            getTools: vi.fn(async () => []),
            chat,
            getSessionInfo: vi.fn(async () => ({
                modes: [
                    { id: 'default', name: 'Default' },
                    { id: 'plan', name: 'Plan' },
                ],
                current_mode: 'default',
                commands: [{ name: 'review', description: 'Review the changes' }],
            })),
        };
        render(
            <LlmAgentProvider transport={transport}>
                <Assistant />
            </LlmAgentProvider>,
        );

        await waitFor(() => expect(transport.getSessionInfo).toHaveBeenCalledWith(expect.objectContaining({ model: 'local/default' })));
        const chip = await screen.findByLabelText('Mode: Default');
        // Core's ContextMenu ignores clicks for its first 500ms.
        await new Promise((r) => setTimeout(r, 550));
        fireEvent.click(chip);
        fireEvent.click(await screen.findByText('Plan'));
        await screen.findByLabelText('Mode: Plan');

        const box = screen.getByPlaceholderText(/message/i);
        fireEvent.change(box, { target: { value: '/' } });
        expect(screen.getByRole('option')).toHaveTextContent('/review');
        fireEvent.change(box, { target: { value: 'make a plan' } });
        fireEvent.keyDown(box, { key: 'Enter' });

        await waitFor(() => expect(chat).toHaveBeenCalledTimes(1));
        expect(chat.mock.calls[0][0]).toMatchObject({ prompt: 'make a plan', mode: 'plan' });

        // The agent leaves plan mode (e.g. the plan was approved).
        handlers.onEvent({ type: 'SESSION', session: { current_mode: 'default' } });
        handlers.onEvent({ type: 'TEXT', content: 'Done.' });
        handlers.onDone();
        await screen.findByLabelText('Mode: Default');
    });
});
