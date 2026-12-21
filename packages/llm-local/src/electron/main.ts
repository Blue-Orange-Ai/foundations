// ---------------------------------------------------------------------------
// Electron main-process glue: serve a LocalAgentHost to renderer windows over
// IPC. Pair with `exposeLocalAgentBridge` in the preload script and
// `createIpcConnection()` in the renderer.
//
//   import { app, ipcMain } from 'electron';
//   import { LocalAgentHost } from '@blue-orange-ai/foundations-llm-local/server';
//   import { attachLocalAgentToIpc } from '@blue-orange-ai/foundations-llm-local/electron/main';
//
//   const host = new LocalAgentHost({ cwd: projectDir });
//   attachLocalAgentToIpc(host, ipcMain);
//   app.on('before-quit', () => host.dispose());
//
// Electron is not a dependency: the parameters are typed structurally.
// ---------------------------------------------------------------------------

import { ClientMessage, IPC_CHANNEL_TO_CLIENT, IPC_CHANNEL_TO_HOST } from '../protocol';
import type { HostConnection, LocalAgentHost } from '../server/LocalAgentHost';

/** The bits of Electron's `WebContents` this glue uses. */
export interface WebContentsLike {
    id: number;
    send(channel: string, ...args: any[]): void;
    isDestroyed(): boolean;
    once(event: 'destroyed', listener: () => void): unknown;
}

export interface IpcMainEventLike {
    sender: WebContentsLike;
    /** Present on Electron >= 28: the frame that sent the message. */
    senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
    on(channel: string, listener: (event: IpcMainEventLike, ...args: any[]) => void): unknown;
    removeListener(channel: string, listener: (...args: any[]) => void): unknown;
}

export interface AttachIpcOptions {
    /**
     * Only serve renderers this returns true for (e.g. check the sender
     * frame's URL is your app). Default: every renderer.
     */
    allowSender?: (event: IpcMainEventLike) => boolean;
}

/** Serve `host` over IPC. Returns a function that detaches it again. */
export const attachLocalAgentToIpc = (
    host: LocalAgentHost,
    ipcMain: IpcMainLike,
    options: AttachIpcOptions = {},
): (() => void) => {
    const connections = new Map<number, HostConnection>();

    const listener = (event: IpcMainEventLike, message: ClientMessage) => {
        if (options.allowSender && !options.allowSender(event)) return;
        const sender = event.sender;
        let connection = connections.get(sender.id);
        if (!connection) {
            connection = host.connect((out) => {
                if (!sender.isDestroyed()) sender.send(IPC_CHANNEL_TO_CLIENT, out);
            });
            connections.set(sender.id, connection);
            sender.once('destroyed', () => {
                connections.get(sender.id)?.close();
                connections.delete(sender.id);
            });
        }
        connection.receive(message);
    };

    ipcMain.on(IPC_CHANNEL_TO_HOST, listener);
    return () => {
        ipcMain.removeListener(IPC_CHANNEL_TO_HOST, listener as any);
        for (const c of connections.values()) c.close();
        connections.clear();
    };
};

export { IPC_CHANNEL_TO_CLIENT, IPC_CHANNEL_TO_HOST };
