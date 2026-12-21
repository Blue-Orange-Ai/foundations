// In-process connection: UI and host in the same JS context (tests, Node-side
// rendering, or an Electron renderer with nodeIntegration — not recommended).

import { HostMessage, LocalAgentConnection } from '../protocol';
import { LocalAgentHost } from './LocalAgentHost';

export const createInProcessConnection = (host: LocalAgentHost): LocalAgentConnection => {
    const listeners = new Set<(m: HostMessage) => void>();
    const connection = host.connect((message) => {
        // Deliver asynchronously, like a real channel would.
        queueMicrotask(() => listeners.forEach((l) => l(message)));
    });
    return {
        send: (message) => queueMicrotask(() => connection.receive(message)),
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        close: () => connection.close(),
    };
};
