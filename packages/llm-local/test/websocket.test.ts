import { afterEach, describe, expect, it } from 'vitest';

import { createWebSocketConnection } from '../src/client/connections';
import { LocalAgentTransport } from '../src/client/LocalAgentTransport';
import { ClaudeCodeAdapter } from '../src/server/adapters/ClaudeCodeAdapter';
import { LocalAgentHost } from '../src/server/LocalAgentHost';
import { LocalAgentServer, serveLocalAgent } from '../src/server/websocket';
import { fake, runChat } from './helpers';

let server: LocalAgentServer | undefined;
afterEach(async () => {
    await server?.close();
    server = undefined;
});

describe('serveLocalAgent', () => {
    it('serves the protocol on localhost behind a token', async () => {
        const host = new LocalAgentHost({ adapters: [new ClaudeCodeAdapter(fake('fake-claude.mjs'))] });
        server = await serveLocalAgent(host);
        expect(server.url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/\?token=[0-9a-f]{48}$/);

        const connection = createWebSocketConnection(server.url, { reconnect: false });
        const transport = new LocalAgentTransport(connection, { ownsConnection: true });
        expect((await transport.getModels()).length).toBe(4);
        const out = await runChat(transport, { prompt: 'over the wire' });
        expect(out.error).toBeUndefined();
        expect(out.text).toContain('pineapple');
        transport.dispose();
    });

    it('refuses a connection without the token', async () => {
        const host = new LocalAgentHost({ adapters: [] });
        server = await serveLocalAgent(host);
        const bad = server.url.replace(/token=.*/, 'token=nope');
        const transport = new LocalAgentTransport(createWebSocketConnection(bad, { reconnect: false }), { requestTimeoutMs: 2000 });
        await expect(transport.getModels()).rejects.toThrow(/closed|did not answer/);
    });
});
