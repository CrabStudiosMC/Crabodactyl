import { randomBytes } from 'node:crypto';

// Store only node-issued capabilities. Neither the personal key nor a caller-
// supplied destination can be used by the public transfer endpoint.
const pending = new Map<string, URL>();
const ttl = 120;

export function issueTransfer(panel: string, signed: string) {
    const node = new URL(signed);
    if (
        !['http:', 'https:'].includes(node.protocol) ||
        !node.searchParams.has('token') ||
        !['/download/file', '/download/backup', '/download/backup/files', '/upload/file'].includes(node.pathname)
    )
        throw Error('Invalid node transfer link.');
    if (pending.size >= 512) throw Error('Too many pending transfers. Try again shortly.');
    const ticket = randomBytes(32).toString('hex');
    pending.set(ticket, node);
    setTimeout(() => pending.delete(ticket), ttl * 1000).unref();
    return {
        method: node.pathname === '/upload/file' ? 'POST' : 'GET',
        url: panel + '/mcp/transfers/' + ticket,
        expires_in_seconds: ttl,
        single_use: true,
    };
}

export async function transfer(request: Request, ticket: string) {
    const node = pending.get(ticket);
    if (!node) return new Response(null, { status: 404 });
    const upload = node.pathname === '/upload/file';
    const method = upload ? 'POST' : 'GET';
    if (request.method !== method) return new Response(null, { status: 405, headers: { Allow: method } });

    const headers = new Headers({ 'Accept-Encoding': 'identity' });
    let body: RequestInit['body'] = null;
    if (upload) {
        const type = request.headers.get('content-type') ?? '';
        if (!/^multipart\/form-data;\s*boundary=/i.test(type) || !request.body)
            return new Response(null, { status: 415 });
        headers.set('Content-Type', type);
        body = request.body;
    } else if (node.pathname === '/download/backup/files') {
        // A large selection can exceed HTTP request line limits.
        body = new URLSearchParams({ token: node.searchParams.get('token')! });
        node.search = '';
    }

    pending.delete(ticket);
    const response = await fetch(node, {
        method: body ? 'POST' : 'GET',
        headers,
        body,
        redirect: 'error',
        signal: request.signal,
        decompress: false,
    }).catch(() => null);
    if (!response) return new Response('Node unavailable', { status: 502 });
    if (!response.ok || upload) {
        await response.body?.cancel();
        return new Response(null, { status: response.status });
    }

    // Never serve game files as active content on the panel origin.
    return new Response(response.body, {
        headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition':
                response.headers.get('content-disposition')?.replace(/^.*?(?=;|$)/, 'attachment') || 'attachment',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': 'sandbox',
        },
    });
}
