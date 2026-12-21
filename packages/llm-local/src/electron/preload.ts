// ---------------------------------------------------------------------------
// Electron preload glue: expose a minimal, typed bridge to the renderer.
//
//   // preload.ts
//   import { contextBridge, ipcRenderer } from 'electron';
//   import { exposeLocalAgentBridge } from '@blue-orange-ai/foundations-llm-local/electron/preload';
//   exposeLocalAgentBridge(contextBridge, ipcRenderer);
//
// The renderer then calls `createIpcConnection()` (main entry). Only the two
// local-agent channels are reachable through the bridge — never raw ipcRenderer.
// This file imports nothing at runtime, so its built output works as (or in)
// a sandboxed preload.
// ---------------------------------------------------------------------------

import type { ClientMessage, HostMessage, LocalAgentBridge } from '../protocol';

// Duplicated from protocol.ts on purpose (a test keeps them equal): a
// sandboxed preload cannot require() sibling chunks, so this entry must not
// import any runtime value.
export const DEFAULT_BRIDGE_KEY = 'blueOrangeLocalAgent';
const IPC_CHANNEL_TO_HOST = 'blue-orange-llm-local:to-host';
const IPC_CHANNEL_TO_CLIENT = 'blue-orange-llm-local:to-client';

export interface ContextBridgeLike {
    exposeInMainWorld(key: string, api: unknown): void;
}

export interface IpcRendererLike {
    send(channel: string, ...args: any[]): void;
    on(channel: string, listener: (event: unknown, ...args: any[]) => void): unknown;
    removeListener(channel: string, listener: (...args: any[]) => void): unknown;
}

export const createLocalAgentBridge = (ipcRenderer: IpcRendererLike): LocalAgentBridge => ({
    send: (message: ClientMessage) => ipcRenderer.send(IPC_CHANNEL_TO_HOST, message),
    onMessage: (listener: (message: HostMessage) => void) => {
        const wrapped = (_event: unknown, message: HostMessage) => listener(message);
        ipcRenderer.on(IPC_CHANNEL_TO_CLIENT, wrapped);
        return () => {
            ipcRenderer.removeListener(IPC_CHANNEL_TO_CLIENT, wrapped);
        };
    },
});

export const exposeLocalAgentBridge = (
    contextBridge: ContextBridgeLike,
    ipcRenderer: IpcRendererLike,
    key: string = DEFAULT_BRIDGE_KEY,
) => {
    contextBridge.exposeInMainWorld(key, createLocalAgentBridge(ipcRenderer));
};

