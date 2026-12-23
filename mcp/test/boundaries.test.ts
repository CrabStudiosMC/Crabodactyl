import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, test } from 'bun:test';

import { placeJar } from '../src/modrinth';
import { type Request as ApiRequest, Panel, settings } from '../src/panel';
import { createServer } from '../src/server';
import { issueTransfer, transfer } from '../src/transfers';

test('ambiguous names and restricted identifiers cannot reach server actions', async () => {
    const name = crypto.randomUUID().slice(0, 14);
    const data = Array.from({ length: 3 }, () => {
        const uuid = crypto.randomUUID();
        return { attributes: { uuid, identifier: uuid.slice(0, 8), name } };
    });
    const calls: string[] = [];
    const socket = '/tmp/' + crypto.randomUUID() + '.sock';
    const endpoint = Bun.serve({
        unix: socket,
        fetch(req) {
            calls.push(new URL(req.url).pathname);
            return Response.json({ data });
        },
    });
    try {
        const panel = new Panel({
            socket,
            peer: '127.0.0.1',
            forwarded: null,
            PANEL_API_KEY: crypto.randomUUID(),
            READ_ONLY: false,
            ALLOWED_SERVERS: data.slice(0, 2).map((row) => row.attributes.uuid),
        });
        for (const ref of [name, data[2]!.attributes.uuid, data[0]!.attributes.uuid + 'x']) {
            await expect(panel.server(ref)).rejects.toThrow();
        }
        expect(calls).toEqual(Array(3).fill('/api/client'));
        const allowed = data[0]!.attributes;
        await (
            await panel.server(allowed.identifier)
        )('resources');
        expect(calls.at(-1)).toBe('/api/client/servers/elytra/' + allowed.uuid + '/resources');
    } finally {
        endpoint.stop(true);
    }
});

test('read-only discovery and direct invocation both exclude mutations', async () => {
    const panel = new Panel({
        peer: '127.0.0.1',
        forwarded: null,
        PANEL_API_KEY: crypto.randomUUID(),
        ...settings.parse({ READ_ONLY: 'true' }),
    });
    panel.publicUrl = 'https://' + crypto.randomUUID() + '.invalid';
    const server = createServer(panel);
    const client = new Client({ name: crypto.randomUUID(), version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
    try {
        const { tools } = await client.listTools();
        expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
        expect(tools.some((t) => t.name === 'console')).toBe(true);
        for (const name of ['power', 'write_file', 'upload_file', 'send_command', 'manage_keys', 'share_log']) {
            expect(tools.some((t) => t.name === name)).toBe(false);
            const response = await client.callTool({ name, arguments: { server: crypto.randomUUID() } });
            expect(response.isError).toBe(true);
        }
    } finally {
        await client.close();
        await server.close();
    }
});

test('a failed JAR replacement puts the previous version back or identifies its recovery path', async () => {
    const source = '/' + crypto.randomUUID(),
        target = '/' + crypto.randomUUID();
    for (const rollbackFailed of [false, true]) {
        const paths = new Set([source, target]);
        const api: ApiRequest = async <T>(path: string, opts?: { body?: unknown }) => {
            expect(path).toBe('files/rename');
            const { from, to } = (opts!.body as { files: [{ from: string; to: string }] }).files[0];
            if (from === source || (rollbackFailed && to === target)) throw Error('Transfer failed');
            expect(paths.delete(from)).toBe(true);
            paths.add(to);
            return {} as T;
        };
        await expect(placeJar(api, source, target, true)).rejects.toThrow(
            rollbackFailed ? source + '.previous' : 'Transfer failed',
        );
        expect(paths.has(target)).toBe(!rollbackFailed);
        expect(paths.has(source + '.previous')).toBe(rollbackFailed);
    }
});

test('concurrent MCP calls keep their own personal key and peer address', async () => {
    const socket = '/tmp/' + crypto.randomUUID() + '.sock';
    const endpoint = Bun.serve({
        unix: socket,
        fetch(req) {
            return Response.json([req.headers.get('authorization'), req.headers.get('x-mcp-peer')]);
        },
    });
    try {
        await Promise.all(
            Array.from({ length: 4 }, async () => {
                const key = crypto.randomUUID();
                const peer = '192.0.2.' + (1 + Math.floor(Math.random() * 253));
                const panel = new Panel({ socket, peer, forwarded: null, PANEL_API_KEY: key, READ_ONLY: false });
                expect(await panel.request<string[]>('account')).toEqual(['Bearer ' + key, peer]);
            }),
        );
    } finally {
        endpoint.stop(true);
    }
});

test('one private transfer wins concurrent requests and never forwards client credentials', async () => {
    const token = crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(512));
    const node = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
            if (
                req.headers.has('authorization') ||
                req.headers.has('cookie') ||
                new URL(req.url).searchParams.get('token') !== token
            )
                return new Response(null, { status: 403 });
            return new Response(bytes, { headers: { 'Content-Type': 'text/html', 'Set-Cookie': crypto.randomUUID() } });
        },
    });
    try {
        const panel = 'https://' + crypto.randomUUID() + '.invalid';
        const { url } = issueTransfer(panel, node.url.href + 'download/file?token=' + token);
        expect(url.startsWith(panel + '/mcp/transfers/')).toBe(true);
        expect(url).not.toContain(token);
        const id = url.split('/').at(-1)!;
        const request = new Request(url, {
            headers: { Authorization: 'Bearer ' + crypto.randomUUID(), Cookie: crypto.randomUUID() },
        });
        const [first, replay] = await Promise.all([transfer(request, id), transfer(request, id)]);
        expect(replay.status).toBe(404);
        expect(first.headers.has('set-cookie')).toBe(false);
        expect(first.headers.get('content-type')).toBe('application/octet-stream');
        expect(new Uint8Array(await first.arrayBuffer())).toEqual(bytes);
    } finally {
        node.stop(true);
    }
});
