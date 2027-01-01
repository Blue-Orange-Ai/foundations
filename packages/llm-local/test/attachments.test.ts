import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { acpAttachments } from '../src/server/adapters/AcpAdapter';
import { claudeContent } from '../src/server/adapters/ClaudeCodeAdapter';
import { CodexAdapter } from '../src/server/adapters/CodexAdapter';
import { attachmentNote, sniffImageType, TurnAttachment } from '../src/server/attachments';
import { createInProcessConnection } from '../src/server/inProcess';
import { LocalAgentHost } from '../src/server/LocalAgentHost';
import { echoOf, fake, runChat } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let cwd = '';
const files: Record<string, TurnAttachment> = {};
const add = (name: string, contentType: string, content: Buffer | string) => {
    writeFileSync(join(cwd, name), content);
    files[name] = { path: join(cwd, name), name, contentType, size: Buffer.byteLength(content) };
};

beforeAll(() => {
    cwd = mkdtempSync(join(tmpdir(), 'llm-local-attachments-'));
    add('shot.png', 'image/png', PNG);
    // Named as one type, really another.
    add('wrong.jpg', 'image/jpeg', PNG);
    add('fake.png', 'image/png', 'not a picture');
    add('a,b.png', 'image/png', PNG);
    add('clip.mp4', 'video/mp4', 'video');
    add('note.wav', 'audio/wav', 'sound');
});
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

describe('attachments', () => {
    it('knows pictures by what is in them', () => {
        expect(sniffImageType(PNG)).toBe('image/png');
        expect(sniffImageType(Buffer.from('ffd8ffe0', 'hex'))).toBe('image/jpeg');
        expect(sniffImageType(Buffer.from('GIF89a....'))).toBe('image/gif');
        expect(sniffImageType(Buffer.from('RIFF....WEBPVP8 '))).toBe('image/webp');
        expect(sniffImageType(Buffer.from('<svg/>'))).toBeNull();
        expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    });

    it('names files from the agent\'s folder, and in full outside it', () => {
        const note = attachmentNote([files['clip.mp4'], { ...files['clip.mp4'], path: '/elsewhere/x.mp4', size: 3 * 1024 * 1024 }], cwd)!;
        expect(note).toContain('- clip.mp4 (video/mp4, 5 B)');
        expect(note).toContain('- /elsewhere/x.mp4 (video/mp4, 3.0 MB)');
        expect(attachmentNote([], cwd)).toBeUndefined();
    });

    it('gives Claude Code pictures by their real type, and the prompt last', async () => {
        const content: any[] = await claudeContent({ cwd, attachments: [files['wrong.jpg'], files['fake.png'], files['clip.mp4']] }, '/review it');
        expect(content.map((c) => c.type)).toEqual(['image', 'text', 'text']);
        expect(content[0].source).toEqual({ type: 'base64', media_type: 'image/png', data: PNG.toString('base64') });
        expect(content[1].text).toMatch(/wrong\.jpg[\s\S]*fake\.png[\s\S]*clip\.mp4/);
        expect(content[2].text).toBe('/review it');
        // Only files: the API refuses an empty text block.
        expect((await claudeContent({ cwd, attachments: [files['shot.png']] }, '')).at(-1)).toMatchObject({ text: expect.stringContaining('shot.png') });
        expect(await claudeContent({ cwd }, 'hi')).toEqual([{ type: 'text', text: 'hi' }]);
    });

    it('gives an ACP agent what it says it takes, and links to the rest', async () => {
        const all = [files['shot.png'], files['note.wav'], files['clip.mp4']];
        const types = async (capabilities: any) => (await acpAttachments(all, capabilities)).map((b: any) => b.type);
        expect(await types({ image: true, audio: true })).toEqual(['image', 'audio', 'resource_link']);
        expect(await types({ image: true })).toEqual(['image', 'resource_link', 'resource_link']);
        expect(await types(undefined)).toEqual(['resource_link', 'resource_link', 'resource_link']);
        const [, , link] = await acpAttachments(all, {});
        expect(link).toEqual({ type: 'resource_link', uri: pathToFileURL(files['clip.mp4'].path).href, name: 'clip.mp4', mimeType: 'video/mp4', size: 5 });
    });

    const setup = (options: ConstructorParameters<typeof LocalAgentHost>[0] = {}) => {
        const resolveAttachments = vi.fn((ids: string[]) =>
            ids.map((id) => {
                if (!files[id]) throw new Error(`${id} is gone`);
                return files[id];
            }),
        );
        const host = new LocalAgentHost({ adapters: [new CodexAdapter(fake('fake-codex.mjs'))], cwd, resolveAttachments, ...options });
        return new LocalAgentTransport(createInProcessConnection(host));
    };

    it('passes Codex its pictures before the other options, and names every file', async () => {
        const out = await runChat(setup(), { prompt: 'look', attachments: ['shot.png', 'a,b.png', 'clip.mp4'] });
        const { args, stdin } = echoOf(out.text);
        expect(args.slice(0, 4)).toEqual(['exec', '-i', 'shot.png', '--json']);
        expect(args.filter((a) => a === '-i')).toHaveLength(1);
        expect(stdin).toMatch(/shot\.png[\s\S]*a,b\.png[\s\S]*clip\.mp4[\s\S]*look$/);
    });

    it('fails the turn when a file is missing, but not for one of an earlier message', async () => {
        const gone = await runChat(setup(), { prompt: 'look', attachments: ['nowhere.png'] });
        expect(gone.error?.message).toBe('nowhere.png is gone');
        const later = await runChat(setup(), {
            prompt: 'and now?',
            history: [
                { content: 'first', attachments: ['nowhere.png'], message_type: 'PROMPT', created_at: '' },
                { content: '', attachments: ['clip.mp4'], message_type: 'PROMPT', created_at: '' },
            ],
        });
        expect(later.error).toBeUndefined();
        const { stdin } = echoOf(later.text);
        expect(stdin).toContain('User: first');
        expect(stdin).toMatch(/User: <attached_files>[\s\S]*clip\.mp4/);
    });

    it('goes on without attachments when the app cannot find them, and says so in the log', async () => {
        const log = vi.fn();
        const out = await runChat(setup({ resolveAttachments: undefined, log }), { prompt: 'look', attachments: ['shot.png'] });
        expect(echoOf(out.text).stdin).toBe('look');
        expect(log).toHaveBeenCalled();
    });
});
