import axios from 'axios';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(
    readFileSync(new URL('../../resources/scripts/api/server/files/searchFiles.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText;

const searchClient = (adapter) => {
    const http = axios.create({ adapter });
    const exports = {};
    new Function('require', 'exports', code)(() => http, exports);

    return exports.default;
};

describe('advanced file search transport', () => {
    test.each(['name', 'content'])('sends one node search for %s with literal paths and query', async (mode) => {
        const requests = [];
        const result = {
            results: [{ path: '/config/space %2F\\file.yml ', name: 'space %2F\\file.yml ', is_file: true }],
            truncated: true,
            reason: 'time',
            scanned_entries: 5000,
            scanned_files: 40,
            skipped_files: 12,
            skipped_directories: 1,
            bytes_read: 1024,
        };
        const search = searchClient(async (config) => {
            requests.push(config);
            return { config, data: result, status: 200, statusText: 'OK', headers: {} };
        });
        const controller = new AbortController();

        expect(
            await search(
                'server',
                { directory: '/config/ space %2F\\ ', query: ' literal .* & + %2F ', mode, caseSensitive: true },
                controller.signal,
            ),
        ).toEqual(result);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toEqual(
            expect.objectContaining({
                url: '/api/client/servers/elytra/server/files/search',
                params: {
                    directory: '/config/ space %2F\\ ',
                    query: ' literal .* & + %2F ',
                    mode,
                    case_sensitive: 1,
                },
                signal: controller.signal,
            }),
        );
    });

    test('can abort an in-flight search', async () => {
        let started;
        const ready = new Promise((resolve) => (started = resolve));
        const search = searchClient(
            (config) =>
                new Promise((_resolve, reject) => {
                    config.signal.addEventListener('abort', () => reject(new axios.CanceledError()));
                    started();
                }),
        );
        const controller = new AbortController();
        const request = search(
            'server',
            { directory: '/', query: 'config', mode: 'name', caseSensitive: false },
            controller.signal,
        );
        await ready;
        controller.abort();

        await expect(request).rejects.toBeInstanceOf(axios.CanceledError);
    });

    test('preserves node upgrade errors for the UI', async () => {
        const failure = new axios.AxiosError('Node must be updated');
        const search = searchClient(async () => {
            throw failure;
        });

        await expect(
            search(
                'server',
                { directory: '/', query: 'config', mode: 'name', caseSensitive: false },
                new AbortController().signal,
            ),
        ).rejects.toBe(failure);
    });
});
