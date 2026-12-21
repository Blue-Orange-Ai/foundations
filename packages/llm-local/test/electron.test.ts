import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { createIpcConnection } from '../src/client/connections';
import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { attachLocalAgentToIpc } from '../src/electron/main';
import { createLocalAgentBridge, DEFAULT_BRIDGE_KEY as PRELOAD_KEY, exposeLocalAgentBridge } from '../src/electron/preload';
import * as protocol from '../src/protocol';
import { ClaudeCodeAdapter } from '../src/server/adapters/ClaudeCodeAdapter';
import { LocalAgentHost } from '../src/server/LocalAgentHost';
import { fake, runChat } from './helpers';

/** A pretend Electron: one ipcMain, one renderer's ipcRenderer + webContents. */
const fakeElectron = () => {
    const main = new EventEmitter();
    const renderer = new EventEmitter();
    const webContents = Object.assign(new EventEmitter(), {
        id: 1,
        destroyed: false,
        isDestroyed() {
            return this.destroyed;
        },
        send: (channel: string, ...args: any[]) => setImmediate(() => renderer.emit(channel, {}, ...args)),
    });
    const ipcRenderer = {
        send: (channel: string, ...args: any[]) => setImmediate(() => main.emit(channel, { sender: webContents }, ...args)),
        on: (c: string, l: any) => renderer.on(c, l),
        removeListener: (c: string, l: any) => renderer.removeListener(c, l),
    };
    return { ipcMain: main as any, ipcRenderer, webContents };
};

describe('Electron glue', () => {
    it('keeps the preload constants in step with the protocol', () => {
        expect(PRELOAD_KEY).toBe(protocol.DEFAULT_BRIDGE_KEY);
        const sent: string[] = [];
        createLocalAgentBridge({ send: (c) => sent.push(c), on: () => undefined, removeListener: () => undefined }).send({} as any);
        expect(sent).toEqual([protocol.IPC_CHANNEL_TO_HOST]);
    });

    it('runs a turn main ⇄ preload ⇄ renderer', async () => {
        const { ipcMain, ipcRenderer, webContents } = fakeElectron();
        const host = new LocalAgentHost({ adapters: [new ClaudeCodeAdapter(fake('fake-claude.mjs'))] });
        const detach = attachLocalAgentToIpc(host, ipcMain);

        const exposed: Record<string, any> = {};
        exposeLocalAgentBridge({ exposeInMainWorld: (k, v) => (exposed[k] = v) }, ipcRenderer);
        const transport = new LocalAgentTransport(createIpcConnection(exposed[protocol.DEFAULT_BRIDGE_KEY]));

        expect(await transport.getModels()).toHaveLength(4);
        const out = await runChat(transport, { prompt: 'via ipc', conversation_id: 'e' });
        expect(out.error).toBeUndefined();
        expect(out.text).toContain('pineapple');

        // Closing the window interrupts its turns.
        transport.chat({ prompt: 'HANG', conversation_id: 'e2' } as any, { onEvent: () => undefined });
        await new Promise((r) => setTimeout(r, 200));
        expect((host as any).turns.size).toBe(1);
        webContents.destroyed = true;
        webContents.emit('destroyed');
        await new Promise((r) => setTimeout(r, 200));
        expect((host as any).turns.size).toBe(0);
        detach();
    });
});
