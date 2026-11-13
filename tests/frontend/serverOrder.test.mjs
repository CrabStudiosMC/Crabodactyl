import axios from 'axios';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const transpile = (path) =>
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;

const codes = {
    '@/api/http': transpile('../../resources/scripts/api/http.ts'),
    '@/api/getServers': transpile('../../resources/scripts/api/getServers.ts'),
    '@/api/server/getServer': transpile('../../resources/scripts/api/server/getServer.ts'),
    '@/api/transformers': transpile('../../resources/scripts/api/transformers.ts'),
    serverOrder: transpile('../../resources/scripts/api/serverOrder.ts'),
};

const deferred = () => {
    let resolve;
    const promise = new Promise((done) => {
        resolve = done;
    });
    return { promise, resolve };
};

// Load the real API helpers and Axios transport without shared module mocks.
const serverOrderApi = ({
    count = 0,
    beforePage = async () => {},
    beforePut = async () => {},
    completed = () => {},
} = {}) => {
    const requests = [];
    const modules = {
        axios,
        '@/state': {
            store: {
                getActions: () => ({ progress: { startContinuous() {}, setComplete() {} } }),
            },
        },
    };
    const requireModule = (name) => {
        if (modules[name]) return modules[name];
        const exports = {};
        new Function('require', 'exports', codes[name])(requireModule, exports);
        modules[name] = exports;
        return exports;
    };
    const http = requireModule('@/api/http').default;
    http.defaults.adapter = async (config) => {
        requests.push(config);
        if (config.method === 'put') {
            await beforePut(config);
            return { config, data: null, status: 204, statusText: 'No Content', headers: {} };
        }

        const { page, per_page: perPage } = config.params;
        await beforePage(page);
        const first = (page - 1) * perPage;
        const entries = Array.from({ length: Math.max(0, Math.min(perPage, count - first)) }, (_, index) => ({
            object: 'server',
            attributes: {
                identifier: `server-${first + index}`,
                uuid: `uuid-${first + index}`,
                name: `Server ${first + index}`,
                sftp_details: { ip: '127.0.0.1', port: 2022 },
            },
        }));
        completed(page);
        return {
            config,
            data: {
                data: entries,
                meta: {
                    pagination: {
                        total: count,
                        count: entries.length,
                        per_page: perPage,
                        current_page: page,
                        total_pages: Math.max(1, Math.ceil(count / perPage)),
                    },
                },
            },
            status: 200,
            statusText: 'OK',
            headers: {},
        };
    };

    return { ...requireModule('serverOrder'), requests };
};

describe('server order API', () => {
    test('loads every page and preserves the saved order when later pages finish first', async () => {
        const secondPage = deferred();
        const thirdPage = deferred();
        const completedPages = [];
        const { getServersForReordering, requests } = serverOrderApi({
            count: 250,
            beforePage: (page) => (page === 2 ? secondPage.promise : Promise.resolve()),
            completed: (page) => {
                completedPages.push(page);
                if (page === 3) thirdPage.resolve();
            },
        });

        const loading = getServersForReordering(false);
        await thirdPage.promise;
        expect(completedPages).toEqual([1, 3]);
        secondPage.resolve();
        const servers = await loading;

        expect(servers.map(({ uuid }) => uuid)).toEqual(Array.from({ length: 250 }, (_, index) => `uuid-${index}`));
        expect(requests.map(({ params }) => params.page)).toEqual([1, 2, 3]);
        expect(completedPages).toEqual([1, 3, 2]);
    });

    test.each([false, true])('uses the correct server scope for rootAdmin=%s on every page', async (rootAdmin) => {
        const { getServersForReordering, requests } = serverOrderApi({ count: 101 });

        expect(await getServersForReordering(rootAdmin)).toHaveLength(101);
        expect(requests).toHaveLength(2);
        for (const request of requests) {
            expect(request.url).toBe('/api/client');
            expect(request.params).toMatchObject({
                view: 'summary',
                per_page: 100,
                type: rootAdmin ? 'admin-all' : undefined,
            });
        }
    });

    test('returns an empty list without requesting extra pages', async () => {
        const { getServersForReordering, requests } = serverOrderApi();

        expect(await getServersForReordering(false)).toEqual([]);
        expect(requests).toHaveLength(1);
    });

    test('rejects a failed later page instead of returning a partial order', async () => {
        const failure = new Error('Could not load page 2');
        const { getServersForReordering } = serverOrderApi({
            count: 101,
            beforePage: async (page) => {
                if (page === 2) throw failure;
            },
        });

        await expect(getServersForReordering(false)).rejects.toBe(failure);
    });

    test('sends the UUID order to the personal-order endpoint', async () => {
        const { updateServerOrder, requests } = serverOrderApi();
        const order = ['third-server-uuid', 'first-server-uuid', 'second-server-uuid'];

        expect(await updateServerOrder(order)).toBeUndefined();
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ method: 'put', url: '/api/client/servers/order' });
        expect(JSON.parse(requests[0].data)).toEqual({ order });
    });

    test('serialises rapid moves without overlapping saves', async () => {
        const firstStarted = deferred();
        const releaseFirst = deferred();
        let active = 0;
        let maxActive = 0;
        const { createServerOrderSaver, requests } = serverOrderApi({
            beforePut: async (config) => {
                active += 1;
                maxActive = Math.max(maxActive, active);
                if (JSON.parse(config.data).order[0] === 'first') {
                    firstStarted.resolve();
                    await releaseFirst.promise;
                }
                active -= 1;
            },
        });
        const save = createServerOrderSaver();

        const first = save(['first']);
        const second = save(['second']);
        const third = save(['third']);
        await firstStarted.promise;
        expect(requests).toHaveLength(1);
        releaseFirst.resolve();
        await Promise.all([first, second, third]);

        expect(maxActive).toBe(1);
        expect(requests.map(({ data }) => JSON.parse(data).order)).toEqual([['first'], ['second'], ['third']]);
    });

    test('reports a failed save and still processes the next move', async () => {
        const failure = new Error('Save failed');
        const { createServerOrderSaver, requests } = serverOrderApi({
            beforePut: async (config) => {
                if (JSON.parse(config.data).order[0] === 'first') throw failure;
            },
        });
        const save = createServerOrderSaver();

        const first = save(['first']);
        const second = save(['second']);
        await expect(first).rejects.toBe(failure);
        await expect(second).resolves.toBeUndefined();

        expect(requests.map(({ data }) => JSON.parse(data).order)).toEqual([['first'], ['second']]);
    });

    test('captures an immutable snapshot when a move is queued', async () => {
        const { createServerOrderSaver, requests } = serverOrderApi();
        const save = createServerOrderSaver();
        const order = ['first', 'second'];

        const saving = save(order);
        order.reverse();
        order.push('third');
        await saving;

        expect(JSON.parse(requests[0].data)).toEqual({ order: ['first', 'second'] });
    });
});
