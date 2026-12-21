// ---------------------------------------------------------------------------
// A minimal newline-delimited JSON-RPC 2.0 peer over a child's stdio.
// ---------------------------------------------------------------------------

import { ChildProcess } from 'node:child_process';

import { parseJsonLine, readLines } from './process';

type RequestHandler = (params: any) => Promise<any> | any;
type NotificationHandler = (params: any) => void;

export class JsonRpcError extends Error {
    constructor(
        message: string,
        public code: number,
        public data?: unknown,
    ) {
        super(message);
    }
}

export class JsonRpcPeer {
    private nextId = 1;
    private pending = new Map<number | string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
    private requestHandlers = new Map<string, RequestHandler>();
    private notificationHandlers = new Map<string, NotificationHandler>();
    private closedError?: Error;

    constructor(private child: ChildProcess) {
        readLines(child.stdout!, (raw) => {
            const msg = parseJsonLine(raw);
            if (msg && msg.jsonrpc === '2.0') this.dispatch(msg);
        });
        child.stdin!.on('error', () => undefined);
        child.once('close', (code) => this.closeAll(new Error(`Agent process exited (code ${code})`)));
        child.once('error', (err) => this.closeAll(err));
    }

    onRequest(method: string, handler: RequestHandler) {
        this.requestHandlers.set(method, handler);
    }

    onNotification(method: string, handler: NotificationHandler) {
        this.notificationHandlers.set(method, handler);
    }

    request<T = any>(method: string, params?: unknown): Promise<T> {
        if (this.closedError) return Promise.reject(this.closedError);
        const id = this.nextId++;
        return new Promise<T>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.write({ jsonrpc: '2.0', id, method, params });
        });
    }

    notify(method: string, params?: unknown) {
        if (!this.closedError) this.write({ jsonrpc: '2.0', method, params });
    }

    get closed() {
        return Boolean(this.closedError);
    }

    private write(message: unknown) {
        this.child.stdin!.write(`${JSON.stringify(message)}\n`);
    }

    private async dispatch(msg: any) {
        // Response to one of ours.
        if (msg.id !== undefined && msg.method === undefined) {
            const pending = this.pending.get(msg.id);
            if (!pending) return;
            this.pending.delete(msg.id);
            if (msg.error) pending.reject(new JsonRpcError(msg.error.message, msg.error.code, msg.error.data));
            else pending.resolve(msg.result);
            return;
        }
        // Request from the agent.
        if (msg.id !== undefined) {
            const handler = this.requestHandlers.get(msg.method);
            if (!handler) {
                this.write({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
                return;
            }
            try {
                const result = await handler(msg.params);
                this.write({ jsonrpc: '2.0', id: msg.id, result: result ?? null });
            } catch (err) {
                this.write({
                    jsonrpc: '2.0',
                    id: msg.id,
                    error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
                });
            }
            return;
        }
        // Notification.
        this.notificationHandlers.get(msg.method)?.(msg.params);
    }

    private closeAll(error: Error) {
        if (this.closedError) return;
        this.closedError = error;
        for (const { reject } of this.pending.values()) reject(error);
        this.pending.clear();
    }
}
