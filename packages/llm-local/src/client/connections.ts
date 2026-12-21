// ---------------------------------------------------------------------------
// Client-side channels to a local-agent host. All browser-safe (no Node APIs).
// ---------------------------------------------------------------------------

import {
    ClientMessage,
    DEFAULT_BRIDGE_KEY,
    HostMessage,
    LocalAgentBridge,
    LocalAgentConnection,
} from '../protocol';

type Listener<T> = (value: T) => void;

class ListenerSet<T> {
    private listeners = new Set<Listener<T>>();
    add(listener: Listener<T>) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
    emit(value: T) {
        for (const listener of [...this.listeners]) listener(value);
    }
}

// -- Electron IPC -----------------------------------------------------------

/**
 * Connect through the bridge an Electron preload exposed with
 * `exposeLocalAgentBridge` (from `@blue-orange-ai/foundations-llm-local/electron/preload`).
 * Pass the bridge itself, or leave it out to read `window.blueOrangeLocalAgent`.
 */
export const createIpcConnection = (bridge?: LocalAgentBridge): LocalAgentConnection => {
    const resolved =
        bridge ?? (typeof window !== 'undefined' ? ((window as any)[DEFAULT_BRIDGE_KEY] as LocalAgentBridge) : undefined);
    if (!resolved) {
        throw new Error(
            `No local-agent bridge found on window.${DEFAULT_BRIDGE_KEY}. ` +
                'Call exposeLocalAgentBridge() in your Electron preload script.',
        );
    }
    return {
        send: (message) => resolved.send(message),
        subscribe: (listener) => resolved.onMessage(listener),
    };
};

/** True when running inside an Electron renderer whose preload exposed the bridge. */
export const hasIpcBridge = (key: string = DEFAULT_BRIDGE_KEY): boolean =>
    typeof window !== 'undefined' && Boolean((window as any)[key]);

// -- WebSocket --------------------------------------------------------------

export interface WebSocketConnectionOptions {
    /** Reconnect after the socket drops (default true). */
    reconnect?: boolean;
    /** Initial reconnect delay in ms, doubled per attempt up to 10s (default 500). */
    reconnectDelayMs?: number;
    /** WebSocket constructor override (tests, Node < 22). */
    WebSocketImpl?: typeof WebSocket;
}

/**
 * Connect to a host served with `serveLocalAgent` (from the `/server` entry),
 * e.g. `ws://127.0.0.1:7421/?token=…`. Messages sent while the socket is
 * connecting are queued. If the socket drops, in-flight turns fail (the
 * transport is notified through `onClose`) and the socket reconnects.
 */
export const createWebSocketConnection = (
    url: string,
    options: WebSocketConnectionOptions = {},
): LocalAgentConnection => {
    const Impl = options.WebSocketImpl ?? (globalThis as any).WebSocket;
    if (!Impl) throw new Error('No WebSocket implementation available.');

    const messages = new ListenerSet<HostMessage>();
    const closes = new ListenerSet<string>();
    const queue: string[] = [];
    let socket: WebSocket;
    let closed = false;
    let delay = options.reconnectDelayMs ?? 500;

    const open = () => {
        socket = new Impl(url);
        socket.onopen = () => {
            delay = options.reconnectDelayMs ?? 500;
            while (queue.length) socket.send(queue.shift()!);
        };
        socket.onmessage = (ev: MessageEvent) => {
            try {
                messages.emit(JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)));
            } catch {
                // ignore malformed frames
            }
        };
        socket.onclose = (ev: CloseEvent) => {
            closes.emit(ev.reason || `socket closed (${ev.code})`);
            if (closed || options.reconnect === false) return;
            setTimeout(open, delay);
            delay = Math.min(delay * 2, 10_000);
        };
    };
    open();

    return {
        send(message: ClientMessage) {
            const frame = JSON.stringify(message);
            if (socket.readyState === 1 /* OPEN */) socket.send(frame);
            else queue.push(frame);
        },
        subscribe: (listener) => messages.add(listener),
        onClose: (listener) => closes.add(listener),
        close() {
            closed = true;
            socket.close();
        },
    };
};
