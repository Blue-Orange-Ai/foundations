// React convenience: one LocalAgentTransport for the component's lifetime,
// over Electron IPC when the preload bridge is present, else a WebSocket.
//
//   const transport = useLocalAgentTransport({ url, cwd });
//   if (!transport) return null;
//   return <LlmAgentProvider transport={transport}><Assistant /></LlmAgentProvider>;

import { useEffect, useState } from 'react';

import { LocalAgentBridge } from '../protocol';
import { createIpcConnection, createWebSocketConnection, hasIpcBridge } from './connections';
import { LocalAgentTransport, LocalAgentTransportOptions } from './LocalAgentTransport';

export interface UseLocalAgentTransportOptions extends Omit<LocalAgentTransportOptions, 'ownsConnection'> {
    /** ws:// URL of a `serveLocalAgent` host; used when no IPC bridge is available. */
    url?: string;
    /** Explicit Electron bridge (default: `window.blueOrangeLocalAgent`). */
    bridge?: LocalAgentBridge;
}

/**
 * Returns `null` until the connection is set up (the first effect), then the
 * transport. It is created in an effect, not during render, so StrictMode's
 * mount → unmount → mount cycle disposes and recreates it cleanly.
 */
export const useLocalAgentTransport = (options: UseLocalAgentTransportOptions): LocalAgentTransport | null => {
    const { url, bridge, cwd, access, requestTimeoutMs } = options;
    const [transport, setTransport] = useState<LocalAgentTransport | null>(null);

    useEffect(() => {
        const connection =
            bridge || hasIpcBridge()
                ? createIpcConnection(bridge)
                : url
                  ? createWebSocketConnection(url)
                  : undefined;
        if (!connection) {
            throw new Error('useLocalAgentTransport needs an Electron preload bridge or a `url`.');
        }
        const next = new LocalAgentTransport(connection, { cwd, access, requestTimeoutMs, ownsConnection: true });
        setTransport(next);
        return () => {
            next.dispose();
            setTransport((current) => (current === next ? null : current));
        };
        // cwd/access are applied below without rebuilding the connection.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, bridge, requestTimeoutMs]);

    useEffect(() => {
        transport?.setCwd(cwd);
        transport?.setAccess(access);
    }, [transport, cwd, access]);

    return transport;
};
