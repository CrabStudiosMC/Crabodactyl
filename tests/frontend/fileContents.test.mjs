import axios, { AxiosError } from 'axios';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const apiPath = new URL('../../resources/scripts/api/server/files/getFileContents.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(apiPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});

// Run the API module with a real Axios instance and a deterministic transport.
// This also exercises response transforms on failed requests without making HTTP calls.
const reader = (adapter) => {
    const http = axios.create({ adapter });
    const exports = {};
    new Function('require', 'exports', outputText)(() => http, exports);
    return exports.default;
};

const response = (config, data, status = 200) => ({
    config,
    data: config.responseType === 'arraybuffer' ? data : new TextDecoder().decode(data),
    status,
    statusText: '',
    headers: {},
});

describe('file contents API', () => {
    test.each([
        ['empty file', ''],
        ['Unicode comments', '# café 😀\nname: 日本語\n'],
        ['UTF-8 BOM', '\uFEFF# comment\r\nvalue=1\r\n'],
        ['line endings', 'one\r\ntwo\rthree\n'],
    ])('preserves %s verbatim', async (_name, contents) => {
        const read = reader(async (config) => response(config, new TextEncoder().encode(contents).buffer));

        expect(await read('server', '/sample.txt')).toBe(contents);
    });

    test('requests bytes without changing the literal filename', async () => {
        let request;
        const read = reader(async (config) => {
            request = config;
            return response(config, new ArrayBuffer(0));
        });

        await read('server', '/sample%.txt ');

        expect(request.responseType).toBe('arraybuffer');
        expect(request.url).toBe('/api/client/servers/elytra/server/files/contents');
        expect(request.params.file).toBe('/sample%.txt ');
    });

    test('rejects invalid UTF-8 instead of inserting replacement characters', async () => {
        const read = reader(async (config) => response(config, Uint8Array.from([0x63, 0x61, 0x66, 0xe9]).buffer));

        await expect(read('server', '/sample.txt')).rejects.toThrow();
    });

    test('keeps backend validation errors readable by the shared HTTP error handler', async () => {
        const detail = 'The file editor only supports UTF-8 text. Download this file to preserve its contents.';
        const body = JSON.stringify({ errors: [{ detail }] });
        const read = reader(async (config) => {
            const rejected = response(config, new TextEncoder().encode(body).buffer, 400);
            throw new AxiosError(
                'Request failed with status code 400',
                AxiosError.ERR_BAD_REQUEST,
                config,
                null,
                rejected,
            );
        });

        try {
            await read('server', '/sample.txt');
            throw new Error('Unsupported file unexpectedly opened.');
        } catch (error) {
            expect(error.response.status).toBe(400);
            expect(JSON.parse(error.response.data).errors[0].detail).toBe(detail);
        }
    });
});
