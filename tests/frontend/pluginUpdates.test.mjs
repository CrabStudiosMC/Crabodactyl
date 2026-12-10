import { AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';

import http from '../../resources/scripts/api/http';

const listFiles = mock(async () => []);
const readFile = mock(async () => 'settings:\n  update-folder: update\n');
const makeDirectory = mock(async () => undefined);
const removeFiles = mock(async () => undefined);
const pullFile = mock(async () => ({}));
const moveFiles = mock(async () => undefined);

mock.module('@/api/server/files/createDirectory', () => ({ default: makeDirectory }));
mock.module('@/api/server/files/deleteFiles', () => ({ default: removeFiles }));
mock.module('@/api/server/files/getFileContents', () => ({ default: readFile }));
mock.module('@/api/server/files/loadDirectory', () => ({ default: listFiles }));
mock.module('@/api/server/files/renameFiles', () => ({ default: moveFiles }));

const { getPluginUpdateDirectory, installModFile, supportsPaperUpdates } =
    await import('../../resources/scripts/components/server/modrinth/pluginUpdates');

const installedFile = 'ExamplePlugin-1.0.jar';
const options = {
    uuid: 'server-uuid',
    directory: '/plugins',
    eggFeatures: ['plugin/paper'],
    file: { url: 'https://cdn.modrinth.com/example-2.0.jar', filename: 'ExamplePlugin-2.0.jar' },
    autoReplace: true,
};
const httpError = (status) => new AxiosError('Request failed', undefined, undefined, undefined, { status });
const temporaryDirectory = '/.pyro/plugin-updates';
const installedFiles = (entries) =>
    listFiles.mockImplementation(async (_uuid, directory) =>
        directory === '/plugins' || directory === '/mods' ? entries : [],
    );
const expectStagedFile = (
    filename = installedFile,
    directory = '/plugins/update',
    callIndex = 0,
    moveIndex = callIndex,
) => {
    const download = pullFile.mock.calls[callIndex][1];
    expect(pullFile).toHaveBeenNthCalledWith(
        callIndex + 1,
        `/api/client/servers/elytra/${options.uuid}/files/pull`,
        {
            url: expect.any(String),
            directory: temporaryDirectory,
            filename: expect.stringMatching(/^[0-9a-f-]{36}\.jar$/),
            foreground: true,
        },
        { timeout: 16 * 60 * 1000 },
    );
    expect(moveFiles).toHaveBeenNthCalledWith(moveIndex + 1, options.uuid, '/', [
        {
            from: `${temporaryDirectory}/${download.filename}`,
            to: `${directory}/${filename}`,
        },
    ]);
};
const expectNoFileChanges = () => {
    expect(makeDirectory).not.toHaveBeenCalled();
    expect(removeFiles).not.toHaveBeenCalled();
    expect(pullFile).not.toHaveBeenCalled();
    expect(moveFiles).not.toHaveBeenCalled();
};

let postSpy;

beforeEach(() => {
    for (const operation of [listFiles, readFile, makeDirectory, removeFiles, pullFile, moveFiles])
        operation.mockReset();
    installedFiles([{ name: installedFile, isFile: true }]);
    readFile.mockResolvedValue('settings:\n  update-folder: update\n');
    makeDirectory.mockResolvedValue(undefined);
    removeFiles.mockResolvedValue(undefined);
    pullFile.mockResolvedValue({});
    moveFiles.mockResolvedValue(undefined);
    postSpy = spyOn(http, 'post').mockImplementation(pullFile);
});

afterEach(() => postSpy.mockRestore());

describe('Paper update support', () => {
    test.each([
        'paper',
        'purpur',
        'pufferfish',
        'folia',
        'plugin/paper',
        'plugin/purpur',
        'plugin/pufferfish',
        'plugin/folia',
        ' PAPER ',
    ])('recognises %s', (feature) => expect(supportsPaperUpdates([feature])).toBe(true));

    test.each([
        'spigot',
        'bukkit',
        'vanilla',
        'fabric',
        'forge',
        'neoforge',
        'plugin/spigot',
        'mod/paper',
        'paperclip',
        '',
    ])('does not assume support for %s', (feature) => expect(supportsPaperUpdates([feature])).toBe(false));

    test('requires an explicit supported server feature', () => {
        expect(supportsPaperUpdates([])).toBe(false);
        expect(supportsPaperUpdates(['java', 'plugin/purpur'])).toBe(true);
    });
});

describe('Paper plugin installation', () => {
    test.each(['plugin/paper', 'plugin/purpur', 'plugin/pufferfish', 'plugin/folia'])(
        'stages an existing plugin on %s without deleting the live JAR',
        async (feature) => {
            const result = await installModFile({ ...options, eggFeatures: [feature] });

            expect(result).toEqual({
                directory: '/plugins/update',
                filename: installedFile,
                pendingUpdate: true,
                replaced: 1,
            });
            expect(makeDirectory).toHaveBeenCalledWith(options.uuid, '/plugins', 'update');
            expect(makeDirectory).toHaveBeenCalledWith(options.uuid, '/.pyro', 'plugin-updates');
            expectStagedFile();
            expect(pullFile.mock.calls[0][1].url).toBe(options.file.url);
            expect(removeFiles).not.toHaveBeenCalled();
        },
    );

    test('stages an update when the downloaded filename is unchanged', async () => {
        await installModFile({ ...options, file: { ...options.file, filename: installedFile } });

        expectStagedFile();
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test('repeated updates replace the queued destination using the installed filename', async () => {
        let queued = false;
        listFiles.mockImplementation(async (_uuid, directory) =>
            directory === '/plugins' || queued ? [{ name: installedFile, isFile: true }] : [],
        );
        moveFiles.mockImplementation(async () => {
            queued = true;
        });
        await installModFile(options);
        let finishDownload;
        const downloadStarted = new Promise((started) => {
            pullFile.mockImplementation(() => {
                started();
                return new Promise((resolve) => {
                    finishDownload = resolve;
                });
            });
        });
        const retry = installModFile({
            ...options,
            file: { url: 'https://cdn.modrinth.com/example-3.0.jar', filename: 'ExamplePlugin-3.0.jar' },
        });
        await downloadStarted;
        expect(removeFiles).not.toHaveBeenCalled();
        expect(moveFiles).toHaveBeenCalledTimes(1);
        finishDownload({});
        await retry;

        expect(pullFile).toHaveBeenCalledTimes(2);
        expectStagedFile();
        expectStagedFile(installedFile, '/plugins/update', 1, 2);
        expect(pullFile.mock.calls[0][1].filename).not.toBe(pullFile.mock.calls[1][1].filename);
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(moveFiles).toHaveBeenNthCalledWith(2, options.uuid, '/', [
            {
                from: `/plugins/update/${installedFile}`,
                to: `${temporaryDirectory}/${pullFile.mock.calls[1][1].filename}.previous`,
            },
        ]);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [
            `${pullFile.mock.calls[1][1].filename}.previous`,
        ]);
    });

    test('uses an explicitly identified installed plugin even when its filename has changed', async () => {
        installedFiles([{ name: 'old-plugin-name.jar', isFile: true }]);
        await installModFile({ ...options, replaceFiles: ['old-plugin-name.jar'] });

        expectStagedFile('old-plugin-name.jar');
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test('installs a new plugin directly into plugins and ignores directories ending in .jar', async () => {
        installedFiles([
            { name: installedFile, isFile: false },
            { name: 'OtherPlugin.jar', isFile: true },
        ]);
        const result = await installModFile(options);

        expect(result).toEqual({
            directory: '/plugins',
            filename: options.file.filename,
            pendingUpdate: false,
            replaced: 0,
        });
        expect(pullFile).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                directory: '/plugins',
                filename: options.file.filename,
                foreground: false,
            }),
        );
        expect(readFile).not.toHaveBeenCalled();
        expect(makeDirectory).not.toHaveBeenCalled();
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test('allows a fresh installation when the plugins directory does not exist', async () => {
        listFiles.mockRejectedValue(httpError(404));
        await installModFile(options);

        expect(pullFile).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ directory: '/plugins' }));
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test.each([403, 500])(
        'aborts on a directory listing failure (%s) without overwriting the live JAR',
        async (status) => {
            listFiles.mockRejectedValue(httpError(status));
            await expect(
                installModFile({ ...options, file: { ...options.file, filename: installedFile } }),
            ).rejects.toThrow();
            expectNoFileChanges();
        },
    );

    test('aborts on a directory listing network failure', async () => {
        listFiles.mockRejectedValue(new Error('Network disconnected'));
        await expect(installModFile(options)).rejects.toThrow('Network disconnected');
        expectNoFileChanges();
    });

    test('cancelled replacement confirmation changes no plugin files', async () => {
        const confirmReplace = mock(async () => false);
        expect(await installModFile({ ...options, autoReplace: false, confirmReplace })).toBeNull();
        expect(confirmReplace).toHaveBeenCalledWith([installedFile]);
        expectNoFileChanges();
    });

    test('requires confirmation when automatic replacement is not enabled', async () => {
        await expect(installModFile({ ...options, autoReplace: false })).rejects.toThrow('Open the version picker');
        expectNoFileChanges();
    });

    test('moves the staged JAR into the update folder only after the download completes', async () => {
        let finishDownload;
        const downloadStarted = new Promise((started) => {
            pullFile.mockImplementation(() => {
                started();
                return new Promise((resolve) => {
                    finishDownload = resolve;
                });
            });
        });
        const installation = installModFile(options);
        await downloadStarted;

        expect(moveFiles).not.toHaveBeenCalled();
        expect(pullFile.mock.calls[0][1].directory).toBe(temporaryDirectory);
        finishDownload({});
        await installation;
        expectStagedFile();
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test('a failed download cleans up only the temporary JAR without moving or deleting the live plugin', async () => {
        pullFile.mockRejectedValue(new Error('Download failed'));
        await expect(installModFile(options)).rejects.toThrow('Download failed');

        const download = pullFile.mock.calls[0][1];
        expect(download.directory).toBe(temporaryDirectory);
        expect(moveFiles).not.toHaveBeenCalled();
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [download.filename]);
    });

    test('a failed retry preserves the previously queued update and the live plugin', async () => {
        let queued = false;
        listFiles.mockImplementation(async (_uuid, directory) =>
            directory === '/plugins' || queued ? [{ name: installedFile, isFile: true }] : [],
        );
        moveFiles.mockImplementation(async () => {
            queued = true;
        });
        await installModFile(options);
        expectStagedFile();
        pullFile.mockRejectedValue(new Error('Retry failed'));
        await expect(
            installModFile({
                ...options,
                file: { url: 'https://cdn.modrinth.com/example-3.0.jar', filename: 'ExamplePlugin-3.0.jar' },
            }),
        ).rejects.toThrow('Retry failed');

        const firstDownload = pullFile.mock.calls[0][1];
        const failedDownload = pullFile.mock.calls[1][1];
        expect(firstDownload.directory).toBe(temporaryDirectory);
        expect(failedDownload.directory).toBe(temporaryDirectory);
        expect(firstDownload.filename).not.toBe(failedDownload.filename);
        expect(moveFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [failedDownload.filename]);
    });

    test('a failed move cleans up only the temporary JAR', async () => {
        moveFiles.mockRejectedValue(new Error('Move failed'));
        await expect(installModFile(options)).rejects.toThrow('Move failed');

        expectStagedFile();
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [
            pullFile.mock.calls[0][1].filename,
        ]);
    });

    test('a failed update-directory listing preserves queued and live JARs and cleans up the temporary file', async () => {
        listFiles.mockImplementation(async (_uuid, directory) => {
            if (directory === '/plugins') return [{ name: installedFile, isFile: true }];
            throw new Error('Could not list update folder');
        });
        await expect(installModFile(options)).rejects.toThrow('Could not list update folder');

        expect(moveFiles).not.toHaveBeenCalled();
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [
            pullFile.mock.calls[0][1].filename,
        ]);
    });

    test('reports the original download error if temporary-file cleanup also fails', async () => {
        pullFile.mockRejectedValue(new Error('Download failed'));
        removeFiles.mockRejectedValue(new Error('Cleanup failed'));
        await expect(installModFile(options)).rejects.toThrow('Download failed');

        expect(moveFiles).not.toHaveBeenCalled();
        expect(removeFiles).toHaveBeenCalledTimes(1);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, temporaryDirectory, [
            pullFile.mock.calls[0][1].filename,
        ]);
    });

    test('refuses ambiguous duplicate installed JARs', async () => {
        listFiles.mockResolvedValue([
            { name: installedFile, isFile: true },
            { name: 'ExamplePlugin-1.1.jar', isFile: true },
        ]);
        await expect(installModFile(options)).rejects.toThrow('Multiple installed JARs');
        expectNoFileChanges();
    });
});

describe('Bukkit update-folder configuration', () => {
    test.each(['', 'settings: {}', 'settings:\n  update-folder: update'])(
        'uses the default folder for %j',
        async (config) => {
            readFile.mockResolvedValue(config);
            expect(await getPluginUpdateDirectory(options.uuid)).toBe('/plugins/update');
            expect(readFile).toHaveBeenCalledWith(options.uuid, '/bukkit.yml');
        },
    );

    test('uses the default when bukkit.yml is absent', async () => {
        readFile.mockRejectedValue(httpError(404));
        await installModFile(options);
        expectStagedFile();
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test('respects a custom update folder', async () => {
        readFile.mockResolvedValue('settings:\n  update-folder: pending/plugins\n');
        await installModFile(options);
        expect(makeDirectory).toHaveBeenCalledWith(options.uuid, '/plugins', 'pending/plugins');
        expectStagedFile(installedFile, '/plugins/pending/plugins');
        expect(removeFiles).not.toHaveBeenCalled();
    });

    test.each(['', '   '])('falls back to legacy replacement when update-folder is blank (%j)', async (folder) => {
        readFile.mockResolvedValue(`settings:\n  update-folder: ${JSON.stringify(folder)}\n`);
        const result = await installModFile(options);
        expect(result?.pendingUpdate).toBe(false);
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, '/plugins', [installedFile]);
        expect(pullFile).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ directory: '/plugins', filename: options.file.filename }),
        );
        expect(makeDirectory).not.toHaveBeenCalled();
    });

    test.each([403, 500])('does not fall back when bukkit.yml is unreadable (%s)', async (status) => {
        readFile.mockRejectedValue(httpError(status));
        await expect(installModFile(options)).rejects.toThrow('Could not read bukkit.yml');
        expectNoFileChanges();
    });

    test('does not fall back on a malformed YAML document', async () => {
        readFile.mockResolvedValue('settings: [unterminated');
        await expect(installModFile(options)).rejects.toThrow();
        expectNoFileChanges();
    });

    test.each([
        'false',
        '42',
        '[]',
        '"/outside"',
        '"../outside"',
        '"pending/../outside"',
        '"."',
        '"./"',
        '"pending\\\\outside"',
    ])('rejects an unsafe or invalid update-folder value %s', async (value) => {
        readFile.mockResolvedValue(`settings:\n  update-folder: ${value}\n`);
        await expect(installModFile(options)).rejects.toThrow();
        expectNoFileChanges();
    });
});

describe('legacy plugin and mod replacement', () => {
    test.each(['plugin/spigot', 'bukkit', 'vanilla', 'fabric', 'forge'])(
        'retains live replacement for %s',
        async (feature) => {
            const result = await installModFile({ ...options, eggFeatures: [feature] });
            expect(result?.pendingUpdate).toBe(false);
            expect(removeFiles).toHaveBeenCalledWith(options.uuid, '/plugins', [installedFile]);
            expect(pullFile).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ directory: '/plugins', filename: options.file.filename }),
            );
            expect(readFile).not.toHaveBeenCalled();
            expect(makeDirectory).not.toHaveBeenCalled();
        },
    );

    test('does not stage files installed in the mods directory even with a Paper feature', async () => {
        await installModFile({ ...options, directory: '/mods' });
        expect(removeFiles).toHaveBeenCalledWith(options.uuid, '/mods', [installedFile]);
        expect(pullFile).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ directory: '/mods', filename: options.file.filename }),
        );
        expect(readFile).not.toHaveBeenCalled();
        expect(makeDirectory).not.toHaveBeenCalled();
    });
});

describe('replacing an already queued update', () => {
    const livePath = `/plugins/${installedFile}`;
    const queuedPath = `/plugins/update/${installedFile}`;

    // Model Elytra's refusal to overwrite destinations and inject rename failures.
    const queuedFilesystem = (failedMoves = []) => {
        const files = new Map([
            [livePath, 'active'],
            [queuedPath, 'queued'],
        ]);
        let moveCount = 0;
        listFiles.mockImplementation(async (_uuid, directory) =>
            [...files.keys()]
                .filter((path) => path.slice(0, path.lastIndexOf('/')) === directory)
                .map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), isFile: true })),
        );
        pullFile.mockImplementation(async (_url, download) => {
            files.set(`${download.directory}/${download.filename}`, 'replacement');
            return {};
        });
        moveFiles.mockImplementation(async (_uuid, _root, moves) => {
            moveCount += 1;
            if (failedMoves.includes(moveCount)) throw new Error(`Rename ${moveCount} failed`);
            for (const { from, to } of moves) {
                if (!files.has(from)) throw new Error('Source does not exist');
                if (files.has(to)) throw new Error('Destination already exists');
                files.set(to, files.get(from));
                files.delete(from);
            }
        });
        removeFiles.mockImplementation(async (_uuid, directory, names) => {
            for (const name of names) files.delete(`${directory}/${name}`);
        });
        return files;
    };

    test('restores the previous queued JAR when installing its replacement fails', async () => {
        const files = queuedFilesystem([2]);

        await expect(installModFile(options)).rejects.toThrow('Rename 2 failed');

        expect(files).toEqual(
            new Map([
                [livePath, 'active'],
                [queuedPath, 'queued'],
            ]),
        );
    });

    test('keeps the queued JAR when permission to move it aside is denied', async () => {
        const files = queuedFilesystem([1]);

        await expect(installModFile(options)).rejects.toThrow('Rename 1 failed');

        expect(files).toEqual(
            new Map([
                [livePath, 'active'],
                [queuedPath, 'queued'],
            ]),
        );
    });

    test('removes the backup only after the new queued JAR is in place', async () => {
        const files = queuedFilesystem();

        const result = await installModFile(options);

        expect(result.pendingUpdate).toBe(true);
        expect(files).toEqual(
            new Map([
                [livePath, 'active'],
                [queuedPath, 'replacement'],
            ]),
        );
        expect(removeFiles.mock.calls.every((call) => call[1] === temporaryDirectory)).toBe(true);
    });

    test('preserves the backup and reports its location if restoring it also fails', async () => {
        const files = queuedFilesystem([2, 3]);

        let failure;
        try {
            await installModFile(options);
        } catch (error) {
            failure = error;
        }

        expect(failure).toBeInstanceOf(Error);
        const backupPath = [...files.keys()].find((path) => files.get(path) === 'queued');
        expect(backupPath).toStartWith(`${temporaryDirectory}/`);
        expect(failure.message).toContain(backupPath);
        expect(files.get(livePath)).toBe('active');
        expect(files.size).toBe(2);
    });

    test('does not report a successful replacement as failed if backup cleanup fails', async () => {
        const files = queuedFilesystem();
        removeFiles.mockRejectedValue(new Error('Cleanup failed'));

        expect((await installModFile(options)).pendingUpdate).toBe(true);
        expect(files.get(livePath)).toBe('active');
        expect(files.get(queuedPath)).toBe('replacement');
        expect([...files.values()].filter((value) => value === 'queued')).toHaveLength(1);
    });
});
