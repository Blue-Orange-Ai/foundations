// ---------------------------------------------------------------------------
// serveLocalAgent — expose a LocalAgentHost on a localhost WebSocket.
//
// For a browser UI (or an Electron renderer that prefers sockets over IPC),
// like T3 Code's local server. Binds to 127.0.0.1 and requires a random token
// in the URL by default, because the agents it drives can run commands on the
// machine: any page the user visits could otherwise connect to the port.
// ---------------------------------------------------------------------------

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { IncomingMessage } from 'node:http';
import { AddressInfo } from 'node:net';

import { WebSocketServer } from 'ws';

import { ClientMessage } from '../protocol';
import { LocalAgentHost } from './LocalAgentHost';

export interface ServeLocalAgentOptions {
    /** Port to listen on (default 0: any free port). */
    port?: number;
    /** Interface to bind (default "127.0.0.1"). */
    hostname?: string;
    /** Shared secret clients pass as `?token=`. Default: random. `false` disables (do not, outside tests). */
    token?: string | false;
    /** Allowed `Origin` headers (exact match). Default: any origin with a valid token. */
    allowedOrigins?: string[];
}

export interface LocalAgentServer {
    /** ws:// URL including the token, ready for `createWebSocketConnection`. */
    url: string;
    port: number;
    token?: string;
    close(): Promise<void>;
}

const sameSecret = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
};

export const serveLocalAgent = (host: LocalAgentHost, options: ServeLocalAgentOptions = {}): Promise<LocalAgentServer> => {
    const hostname = options.hostname ?? '127.0.0.1';
    const token = options.token === false ? undefined : (options.token ?? randomBytes(24).toString('hex'));

    const verifyClient = (info: { origin: string; req: IncomingMessage }) => {
        if (options.allowedOrigins && !options.allowedOrigins.includes(info.origin)) return false;
        if (!token) return true;
        const supplied = new URL(info.req.url || '/', 'http://localhost').searchParams.get('token') || '';
        return sameSecret(supplied, token);
    };

    return new Promise((resolve, reject) => {
        const wss = new WebSocketServer({ port: options.port ?? 0, host: hostname, verifyClient });
        wss.once('error', reject);
        wss.on('connection', (socket) => {
            const connection = host.connect((message) => {
                if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
            });
            socket.on('message', (data) => {
                let message: ClientMessage;
                try {
                    message = JSON.parse(data.toString());
                } catch {
                    return;
                }
                connection.receive(message);
            });
            socket.on('close', () => connection.close());
        });
        wss.once('listening', () => {
            const { port } = wss.address() as AddressInfo;
            const display = hostname.includes(':') ? `[${hostname}]` : hostname;
            resolve({
                url: `ws://${display}:${port}/${token ? `?token=${token}` : ''}`,
                port,
                token,
                close: () =>
                    new Promise<void>((done) => {
                        for (const client of wss.clients) client.terminate();
                        wss.close(() => done());
                    }),
            });
        });
    });
};
