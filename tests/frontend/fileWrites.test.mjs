import axios, { AxiosError, isAxiosError } from 'axios';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const apiPath = new URL('../../resources/scripts/api/server/files/saveFileContents.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(apiPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});

// Exercise the actual API and Axios request/error transforms with no global module mocks.
const writer = (outcomes) => {
    const requests = [];
    const failures = [];
    const http = axios.create({
        adapter: async (config) => {
            const outcome = outcomes[requests.length];
            requests.push({ ...config, uri: http.getUri(config) });
            if (outcome === undefined) throw new Error('Unexpected additional write request.');
            if (outcome instanceof Error) {
                failures.push(outcome);
                throw outcome;
            }

            const response = { config, data: '', status: outcome, statusText: '', headers: {} };
            if (outcome >= 400) {
                const error = new AxiosError(
                    `Request failed with status code ${outcome}`,
                    AxiosError.ERR_BAD_REQUEST,
                    config,
                    null,
                    response,
                );
                failures.push(error);
                throw error;
            }

            return response;
        },
    });
    const exports = {};
    new Function('require', 'exports', outputText)((name) => (name === 'axios' ? { isAxiosError } : http), exports);

    return { save: exports.default, requests, failures };
};

const modes = (requests) => requests.map((request) => request.params.mode);

describe('file write API permissions', () => {
    test.each(['create', 'update'])('sends explicit %s exactly once', async (mode) => {
        const { save, requests } = writer([200]);

        await save('server', '/sample.txt', '# comment\n', mode);

        expect(modes(requests)).toEqual([mode]);
    });

    test.each([
        ['create', 409],
        ['update', 404],
    ])('never falls back from explicit %s failure %i', async (mode, status) => {
        const { save, requests, failures } = writer([status]);

        const rejection = await save('server', '/sample.txt', '# comment\n', mode).catch((error) => error);

        expect(rejection).toBe(failures[0]);
        expect(rejection.response.status).toBe(status);
        expect(modes(requests)).toEqual([mode]);
    });

    test.each([
        ['default', 200, undefined, ['update']],
        ['explicit upsert', 200, 'upsert', ['update']],
        ['default', 403, undefined, ['update', 'create']],
        ['explicit upsert', 403, 'upsert', ['update', 'create']],
        ['default', 404, undefined, ['update', 'create']],
        ['explicit upsert', 404, 'upsert', ['update', 'create']],
    ])('%s handles initial update status %i', async (_name, updateStatus, mode, expectedModes) => {
        const { save, requests } = writer(updateStatus === 200 ? [200] : [updateStatus, 200]);

        await save('server', '/sample.txt', '# comment\n', mode);

        expect(modes(requests)).toEqual(expectedModes);
    });

    test.each([
        ['create-only user with an existing file', 403, 409],
        ['update-only user with a missing file', 404, 403],
    ])('propagates the create rejection for %s', async (_name, updateStatus, createStatus) => {
        const { save, requests, failures } = writer([updateStatus, createStatus]);

        const rejection = await save('server', '/sample.txt', '# comment\n').catch((error) => error);

        expect(rejection).toBe(failures[1]);
        expect(rejection.response.status).toBe(createStatus);
        expect(modes(requests)).toEqual(['update', 'create']);
    });

    test.each([401, 409, 422, 500])('does not retry unexpected update status %i', async (status) => {
        const { save, requests, failures } = writer([status]);

        const rejection = await save('server', '/sample.txt', '# comment\n').catch((error) => error);

        expect(rejection).toBe(failures[0]);
        expect(rejection.response.status).toBe(status);
        expect(modes(requests)).toEqual(['update']);
    });

    test.each([
        ['network failure', new AxiosError('Network Error', AxiosError.ERR_NETWORK)],
        ['non-Axios failure', new Error('Request failed before reaching the transport.')],
    ])('does not retry %s', async (_name, failure) => {
        const { save, requests } = writer([failure]);

        const rejection = await save('server', '/sample.txt', '# comment\n').catch((error) => error);

        expect(rejection).toBe(failure);
        expect(modes(requests)).toEqual(['update']);
    });
});

describe('file write content preservation', () => {
    test.each([
        ['create', [200]],
        ['update', [200]],
        ['upsert', [403, 200]],
    ])('preserves comments, CRLF, BOM and the literal path during %s', async (mode, outcomes) => {
        const { save, requests } = writer(outcomes);
        const content = '\uFEFF# café comment\r\nvalue=日本語 # keep this too\r\n';
        const file = '/configs/sample%25.txt ';

        await save('server', file, content, mode);

        for (const request of requests) {
            expect(request.method).toBe('post');
            expect(request.url).toBe('/api/client/servers/elytra/server/files/write');
            expect(request.params.file).toBe(file);
            expect(new URL(request.uri, 'https://panel.example.test').searchParams.get('file')).toBe(file);
            expect(request.data).toBe(content);
            expect(request.headers.get('Content-Type')).toBe('text/plain');
        }
    });
});
