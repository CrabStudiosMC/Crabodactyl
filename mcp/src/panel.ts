import { z } from 'zod';

export const settings = z.object({
    READ_ONLY: z.stringbool().default(false),
    ALLOWED_SERVERS: z
        .string()
        .optional()
        .transform((list) => list?.split(',').map((id) => id.trim().toLowerCase()))
        .pipe(z.array(z.union([z.uuid(), z.string().regex(/^[a-z0-9]{8}$/)])).optional()),
});
type Settings = z.output<typeof settings> & {
    PANEL_API_KEY: string;
    peer: string;
    forwarded: string | null;
    socket?: string;
};
export type Query = Record<string, string | number | boolean | undefined>;
type Options = { method?: 'POST' | 'PUT' | 'DELETE'; query?: Query; body?: unknown };
export type Request = <T = unknown>(path: string, options?: Options) => Promise<T>;
export type Item<T> = { attributes: T };
export type List<T> = { data: Item<T>[]; meta?: { pagination?: { total_pages: number } } };
export type Summary = {
    name: string;
    identifier: string;
    uuid: string;
    server_owner: boolean;
    node: string;
    is_suspended: boolean;
    status: string | null;
    limits: unknown;
    backup_integrity: unknown;
};

export function withQuery(url: URL, query: Query = {}) {
    for (const [key, value] of Object.entries(query)) {
        if (value !== undefined)
            url.searchParams.set(key, typeof value === 'boolean' ? String(Number(value)) : String(value));
    }
    return url;
}

export class Panel {
    publicUrl = '';
    oauth = false;

    constructor(readonly config: Settings) {}

    async challenge() {
        // Use the panel's configured issuer, never a caller-supplied Host.
        const response = await this.fetchClient('mcp/challenge');
        await response.body?.cancel();
        return new Response(null, {
            status: 401,
            headers: { 'WWW-Authenticate': response.headers.get('www-authenticate') ?? 'Bearer' },
        });
    }

    async authenticate() {
        const response = await this.fetchClient('mcp/context');
        if (!response.ok) {
            await response.body?.cancel();
            if (response.status === 401) return this.challenge();
            return new Response(null, { status: [403, 429].includes(response.status) ? response.status : 502 });
        }
        const { url, oauth } = (await response.json()) as { url: string; oauth: boolean };
        this.oauth = oauth;
        this.publicUrl = z
            .url({ protocol: /^https?$/ })
            .parse(url)
            .replace(/\/+$/, '');
        return null;
    }

    // Only static route fragments and validated identifiers reach this method.
    // Game file paths always travel in the query or request body.
    private fetchClient(path: string, { method, query, body }: Options = {}) {
        if (!/^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/.test(path)) throw Error('Invalid client route.');
        const url = withQuery(new URL('http://localhost/api/client' + (path ? '/' + path : '')), query);
        const raw = typeof body === 'string';
        return fetch(url, {
            unix: this.config.socket ?? '/var/run/nginx/mcp-api.sock',
            method: method ?? 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(path.endsWith('/files/pull') ? 900000 : 30000),
            headers: {
                'X-MCP-Peer': this.config.peer,
                ...(this.config.forwarded && { 'X-Forwarded-For': this.config.forwarded }),
                ...(path !== 'mcp/challenge' && { Authorization: 'Bearer ' + this.config.PANEL_API_KEY }),
                Accept: path.endsWith('/files/contents') ? 'text/plain' : 'application/json',
                ...(body !== undefined && { 'Content-Type': raw ? 'text/plain' : 'application/json' }),
            },
            body: raw ? body : JSON.stringify(body),
        });
    }

    async request<T = unknown>(path: string, options?: Options): Promise<T> {
        const response = await this.fetchClient(path, options);
        if (!response.ok) {
            const problem = (await response.json().catch(() => null)) as {
                errors?: { detail?: string }[];
                message?: string;
                error?: string;
            } | null;
            const reason = problem?.errors?.[0]?.detail || problem?.message || problem?.error || response.statusText;
            throw Error('Panel ' + response.status + ': ' + String(reason).slice(0, 600));
        }
        const text = await response.text();
        if (path.endsWith('/files/contents')) return text as T;
        if (!text) return { ok: true, status: response.status } as T;
        try {
            return JSON.parse(text);
        } catch {
            throw Error('Expected JSON from the panel.');
        }
    }

    async servers() {
        const result: Summary[] = [];
        const allowed = this.config.ALLOWED_SERVERS;
        for (let page = 1; ; page++) {
            const list = await this.request<List<Summary>>('', {
                query: { view: 'summary', type: 'all', per_page: 100, page },
            });
            for (const { attributes: s } of list.data) {
                if (!allowed || allowed.includes(s.uuid) || allowed.includes(s.identifier)) result.push(s);
            }
            if (page >= (list.meta?.pagination?.total_pages ?? 1) || !list.data.length) return result;
        }
    }

    // Resolve each call against the user's own/shared servers, even for a client
    // key whose owner could otherwise look up arbitrary servers as an admin.
    async server(ref: string): Promise<Request> {
        const servers = await this.servers();
        const value = ref.trim().toLowerCase();
        const matches = servers.filter(
            (s) => s.uuid === value || s.identifier === value || s.name.toLowerCase() === value,
        );
        if (matches.length !== 1)
            throw Error(
                matches.length ? 'Ambiguous server name. Use a UUID.' : 'Server unavailable. Check list_servers.',
            );
        const base = 'servers/elytra/' + matches[0]!.uuid;
        return (path, options) => this.request(base + (path ? '/' + path : ''), options);
    }
}

// Signed links are issued by the panel for Elytra. Never send the panel key to the node.
export async function signedRequest(signed: string, form?: FormData) {
    const url = new URL(signed);
    if (!['https:', 'http:'].includes(url.protocol)) throw Error('Unsupported signed URL.');
    const response = await fetch(url, {
        redirect: 'error',
        method: form ? 'POST' : 'GET',
        body: form,
        signal: AbortSignal.timeout(30000),
    }).catch(() => {
        throw Error('Could not reach the node using the signed link.');
    });
    if (!response.ok)
        throw Error(
            'Node returned HTTP ' + response.status + (response.status === 503 ? '. The repository may be busy.' : '.'),
        );
    return response;
}
