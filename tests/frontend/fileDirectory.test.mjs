import axios from 'axios';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const transpile = (path) =>
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
const loaderCode = transpile('../../resources/scripts/api/server/files/loadDirectory.ts');
const transformerCode = transpile('../../resources/scripts/api/transformers.ts');
const transformers = {};
new Function('exports', transformerCode)(transformers);

// Exercise the actual loader, transformer and Axios transport without global module mocks.
const directoryLoader = (entries) => {
    const requests = [];
    const http = axios.create({
        adapter: async (config) => {
            requests.push(config);
            return { config, data: { data: entries }, status: 200, statusText: 'OK', headers: {} };
        },
    });
    const exports = {};
    new Function('require', 'exports', loaderCode)((name) => (name === '@/api/http' ? http : transformers), exports);

    return { loadDirectory: exports.default, requests };
};

const entry = (name) => ({
    object: 'file_object',
    attributes: {
        name,
        mode: '-rw-r--r--',
        mode_bits: '0644',
        size: '42',
        is_file: true,
        is_symlink: false,
        mimetype: 'text/plain',
        created_at: '2026-09-01T00:00:00Z',
        modified_at: '2026-09-02T00:00:00Z',
    },
});

describe('directory listings', () => {
    test.each([501, 1200])('returns all %i entries from the daemon', async (count) => {
        const entries = Array.from({ length: count }, (_, index) => entry(`file-${index}.txt`));
        const { loadDirectory, requests } = directoryLoader(entries);

        const files = await loadDirectory('server', '/configs');

        expect(files).toHaveLength(count);
        expect(files.at(-1)?.name).toBe(`file-${count - 1}.txt`);
        expect(files.at(-1)?.size).toBe(42);
        expect(files.at(-1)?.modifiedAt).toEqual(new Date('2026-09-02T00:00:00Z'));
        expect(requests).toEqual([
            expect.objectContaining({
                url: '/api/client/servers/elytra/server/files/list',
                params: { directory: '/configs' },
            }),
        ]);
    });

    test('keeps a later config available to name sorting and search', async () => {
        const entries = Array.from({ length: 500 }, (_, index) => entry(`z-file-${index}.txt`));
        entries.push(entry('app.yaml'));
        const { loadDirectory, requests } = directoryLoader(entries);

        const files = await loadDirectory('server');

        expect([...files].sort((a, b) => a.name.localeCompare(b.name))[0]?.name).toBe('app.yaml');
        expect(files.filter((file) => file.name.toLowerCase().includes('app.yaml'))).toHaveLength(1);
        expect(requests).toEqual([
            expect.objectContaining({
                url: '/api/client/servers/elytra/server/files/list',
                params: { directory: '/' },
            }),
        ]);
    });
});
