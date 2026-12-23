import React from 'react';
import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { AttachmentStore } from '../../interfaces/AttachmentStore';
import { MediaView } from '../messages/MediaView';
import { LlmAgentProvider } from '../providers/LlmAgentProvider';
import { Composer } from './Composer';

const file = (name: string, type: string) => new File(['x'], name, { type });

const makeStore = (patch: Partial<AttachmentStore> = {}): AttachmentStore => ({
    upload: vi.fn(async (f: File) => ({ uuid: `kept/${f.name}` })),
    remove: vi.fn(),
    getUrl: vi.fn(async (a) => `app-media://${a.uuid}`),
    ...patch,
});

const renderComposer = (store: AttachmentStore, props: Partial<React.ComponentProps<typeof Composer>> = {}) => {
    const onSend = vi.fn();
    const utils = render(
        <LlmAgentProvider uri="http://agent.test" autoLoadModels={false} attachmentStore={store}>
            <div className="blue-orange-llm-thread">
                <Composer onSend={onSend} isRunning={false} {...props} />
            </div>
        </LlmAgentProvider>,
    );
    return { ...utils, onSend };
};

const pick = (container: HTMLElement, ...files: File[]) =>
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files } });

const canSend = () => waitFor(() => expect(screen.getByLabelText('Send')).toBeEnabled());

beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:thumb');
    URL.revokeObjectURL = vi.fn();
});

describe('attachments with a store of the app\'s own', () => {
    it('keeps a picked file in the store and sends what it returned, without any text', async () => {
        const store = makeStore();
        const { container, onSend } = renderComposer(store);
        pick(container, file('shot.png', 'image/png'));
        await canSend();
        expect(container.querySelector('.blue-orange-llm-attach-thumb')).toHaveAttribute('src', 'blob:thumb');
        fireEvent.click(screen.getByLabelText('Send'));
        expect(onSend).toHaveBeenCalledWith('', [
            expect.objectContaining({ uuid: 'kept/shot.png', filename: 'shot.png', contentType: 'image/png' }),
        ]);
        expect(onSend.mock.calls[0][1][0]).not.toHaveProperty('thumbnail');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumb');
        expect(store.remove).not.toHaveBeenCalled();
    });

    it('can have a button of its own for picking files', async () => {
        const { container } = renderComposer(makeStore(), { attachments: { button: true } });
        const click = vi.spyOn(container.querySelector<HTMLInputElement>('input[type=file]')!, 'click');
        fireEvent.click(screen.getByLabelText('Add photos and files'));
        expect(click).toHaveBeenCalled();
        expect(screen.queryByLabelText('Add files, tools and skills')).not.toBeInTheDocument();
    });

    it('takes pasted files, but leaves pasted text alone', async () => {
        const store = makeStore();
        renderComposer(store);
        const box = screen.getByRole('textbox');
        const paste = (text: string) => {
            const event = createEvent.paste(box, { clipboardData: { files: [file('a.png', 'image/png')], getData: () => text } });
            fireEvent(box, event);
            return event.defaultPrevented;
        };
        expect(paste('words from an office app')).toBe(false);
        expect(store.upload).not.toHaveBeenCalled();
        expect(paste('')).toBe(true);
        expect(store.upload).toHaveBeenCalledTimes(1);
        await canSend();
    });

    it('takes files dropped anywhere on the chat', async () => {
        const store = makeStore();
        const { container } = renderComposer(store);
        const thread = container.querySelector('.blue-orange-llm-thread')!;
        const dataTransfer = { types: ['Files'], files: [file('clip.mp4', 'video/mp4')], dropEffect: 'none' };
        fireEvent.dragOver(thread, { dataTransfer });
        expect(screen.getByText('Drop to attach')).toBeInTheDocument();
        fireEvent.drop(thread, { dataTransfer });
        expect(screen.queryByText('Drop to attach')).not.toBeInTheDocument();
        expect(store.upload).toHaveBeenCalledTimes(1);
        await canSend();
    });

    it('lets go of a file taken off the message, also while it uploads', async () => {
        let finish: (stored: { uuid: string }) => void = () => undefined;
        const store = makeStore({ upload: () => new Promise((resolve) => { finish = resolve; }) });
        const { container } = renderComposer(store);
        pick(container, file('a.pdf', 'application/pdf'));
        fireEvent.click(screen.getByLabelText('Remove'));
        await act(async () => finish({ uuid: 'kept/a.pdf' }));
        expect(store.remove).toHaveBeenCalledWith({ uuid: 'kept/a.pdf' });
        expect(screen.queryByText('a.pdf')).not.toBeInTheDocument();
    });

    it('says why a file was not kept, and what to know about the ones that were', async () => {
        const store = makeStore({ upload: async (f) => { if (f.name === 'bad.bin') throw new Error('The disk is full'); return { uuid: f.name }; } });
        const hint = (list: { contentType?: string }[]) => (list.some((a) => a.contentType === 'video/mp4') ? 'It cannot watch videos' : undefined);
        const { container } = renderComposer(store, { attachments: { hint } });
        pick(container, file('bad.bin', ''), file('clip.mp4', 'video/mp4'));
        expect(await screen.findByLabelText('The disk is full')).toBeInTheDocument();
        expect(screen.getByText('It cannot watch videos')).toBeInTheDocument();
    });
});

describe('MediaView with a store', () => {
    const show = (contentType: string, store: AttachmentStore) =>
        render(
            <LlmAgentProvider uri="http://agent.test" attachmentStore={store}>
                <MediaView compact media={{ uuid: 'kept/f', filename: 'f', contentType }} />
            </LlmAgentProvider>,
        );

    it('shows pictures and plays videos and sounds from the store', async () => {
        const open = vi.fn();
        const image = show('image/png', makeStore({ open }));
        const picture = await image.findByRole('img');
        expect(picture).toHaveAttribute('src', 'app-media://kept/f');
        fireEvent.click(picture);
        expect(open).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'kept/f' }));
        image.unmount();

        const video = show('video/mp4', makeStore());
        await waitFor(() => expect(video.container.querySelector('video')).toHaveAttribute('src', 'app-media://kept/f'));
        fireEvent.error(video.container.querySelector('video')!);
        // It cannot be played here: a file like any other.
        expect(video.container.querySelector('.blue-orange-llm-media-chip')).toBeInTheDocument();
        video.unmount();

        const audio = show('audio/mpeg', makeStore());
        await waitFor(() => expect(audio.container.querySelector('audio')).toHaveAttribute('src', 'app-media://kept/f'));
    });
});
