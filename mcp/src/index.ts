import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isIP } from 'node:net';

import { Panel, settings } from './panel';
import { createServer } from './server';
import { transfer } from './transfers';

const maxRequestBodySize = 16 * 1024 * 1024;
const policy = settings.parse({
    READ_ONLY: process.env.MCP_READ_ONLY,
    ALLOWED_SERVERS: process.env.MCP_ALLOWED_SERVERS,
});

Bun.serve({
    hostname: '127.0.0.1',
    port: 8787,
    maxRequestBodySize: 100 * 1024 * 1024,
    idleTimeout: 90,
    async fetch(request, listener) {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith('/mcp/transfers/')) {
            listener.timeout(request, 0);
            return transfer(request, pathname.slice('/mcp/transfers/'.length));
        }
        if (pathname !== '/mcp') return new Response(null, { status: 404 });
        if (request.headers.has('origin')) return new Response(null, { status: 403 });
        const key = /^Bearer ([a-zA-Z0-9_-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
        if (!key) return new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
        if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

        // Nginx overwrites this header with the actual peer. Laravel still decides
        // whether to trust any forwarded addresses from that peer.
        const peer = request.headers.get('x-mcp-peer') ?? '';
        if (!isIP(peer)) return new Response(null, { status: 400 });
        const panel = new Panel({
            ...policy,
            PANEL_API_KEY: key,
            peer,
            forwarded: request.headers.get('x-forwarded-for'),
        });
        const auth = await panel.authenticate();
        if (auth) return auth;

        listener.timeout(request, 0);
        const transport = new WebStandardStreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            enableJsonResponse: true,
            maxRequestBodySize,
        });
        const server = createServer(panel);
        try {
            await server.connect(transport);
            return await transport.handleRequest(request);
        } finally {
            await server.close();
        }
    },
    error() {
        return new Response('MCP request failed', { status: 502 });
    },
});
