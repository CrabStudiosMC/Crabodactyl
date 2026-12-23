import { beforeEach, describe, expect, mock, test } from 'bun:test';

const getFileContents = mock(async () => '');
const saveFileContents = mock(async () => {});
const loadDirectory = mock(async () => []);
const hashFiles = mock(async () => ({ hashes: {}, failed: [] }));

mock.module('../../resources/scripts/api/server/files/getFileContents', () => ({ default: getFileContents }));
mock.module('../../resources/scripts/api/server/files/saveFileContents', () => ({ default: saveFileContents }));
mock.module('../../resources/scripts/api/server/files/loadDirectory', () => ({ default: loadDirectory }));
mock.module('../../resources/scripts/api/server/files/hashFiles', () => ({ default: hashFiles }));

const { readManifest, readReconciledManifest, reconcilePendingUpdates } = await import(
    '../../resources/scripts/components/server/modrinth/pluginManifest'
);

const active = {
    projectId: 'example',
    versionId: 'v1',
    filename: 'Example-1.jar',
    directory: '/plugins',
    sha1: 'old-sha1',
    size: 10,
    mtime: '2026-09-25T00:00:00.000Z',
    loader: 'paper',
    gameVersion: '1.21.8',
    name: 'Example',
    iconUrl: null,
    installedAt: '2026-09-25T00:00:00.000Z',
};

const pending = {
    ...active,
    versionId: 'v2',
    directory: '/plugins/custom-updates',
    sha1: 'new-sha1',
    size: null,
    mtime: null,
    pendingUpdate: true,
};

const manifest = () => ({ version: 1, mods: [{ ...active }, { ...pending }] });
const missingDirectory = { isAxiosError: true, response: { status: 404 } };

beforeEach(() => {
    getFileContents.mockReset();
    saveFileContents.mockReset();
    loadDirectory.mockReset();
    hashFiles.mockReset();
    getFileContents.mockResolvedValue(JSON.stringify(manifest()));
    saveFileContents.mockResolvedValue(undefined);
    loadDirectory.mockResolvedValue([]);
    hashFiles.mockResolvedValue({ hashes: {}, failed: [] });
});

describe('pending plugin updates', () => {
    test('keeps a staged update pending without hashing the active JAR', async () => {
        loadDirectory.mockResolvedValue([{ name: pending.filename, isFile: true }]);
        const original = manifest();

        expect(await reconcilePendingUpdates('server', original)).toBe(original);
        expect(loadDirectory).toHaveBeenCalledWith('server', '/plugins/custom-updates');
        expect(hashFiles).not.toHaveBeenCalled();
    });

    test('promotes metadata only after Paper moved the matching JAR into plugins', async () => {
        hashFiles.mockResolvedValue({ hashes: { '/plugins/Example-1.jar': pending.sha1 }, failed: [] });

        const result = await reconcilePendingUpdates('server', manifest());

        expect(result.mods).toEqual([
            { ...pending, directory: '/plugins', pendingUpdate: undefined, size: null, mtime: null },
        ]);
        expect(hashFiles).toHaveBeenCalledWith('server', ['/plugins/Example-1.jar']);
    });

    test('retains the active version when a queued JAR was removed by hand', async () => {
        hashFiles.mockResolvedValue({ hashes: { '/plugins/Example-1.jar': active.sha1 }, failed: [] });

        expect((await reconcilePendingUpdates('server', manifest())).mods).toEqual([active]);
    });

    test('handles a removed staging directory as missing files', async () => {
        loadDirectory.mockRejectedValue(missingDirectory);
        hashFiles.mockResolvedValue({ hashes: { '/plugins/Example-1.jar': pending.sha1 }, failed: [] });

        const result = await reconcilePendingUpdates('server', manifest());

        expect(result.mods).toHaveLength(1);
        expect(result.mods[0]?.versionId).toBe('v2');
        expect(result.mods[0]?.directory).toBe('/plugins');
    });

    test('preserves pending metadata when the directory cannot be read', async () => {
        loadDirectory.mockRejectedValue(new Error('Connection failed'));
        const original = manifest();

        expect(await reconcilePendingUpdates('server', original)).toBe(original);
        expect(hashFiles).not.toHaveBeenCalled();
    });

    test('preserves pending metadata when hashing fails or returns no active hash', async () => {
        const original = manifest();
        hashFiles.mockRejectedValueOnce(new Error('Connection failed'));
        expect(await reconcilePendingUpdates('server', original)).toBe(original);

        hashFiles.mockResolvedValue({ hashes: {}, failed: ['/plugins/Example-1.jar'] });
        expect(await reconcilePendingUpdates('server', original)).toBe(original);
    });

    test('persists a confirmed update during the lightweight Browse refresh', async () => {
        hashFiles.mockResolvedValue({ hashes: { '/plugins/Example-1.jar': pending.sha1 }, failed: [] });

        const result = await readReconciledManifest('server');

        expect(saveFileContents).toHaveBeenCalledWith(
            'server',
            '/.crab/versions.json',
            JSON.stringify(result, null, 2),
        );
        expect(result.mods[0]?.versionId).toBe('v2');
    });
});

describe('manifest read failures', () => {
    test('does not treat an unreadable manifest as empty', async () => {
        getFileContents.mockRejectedValue(new Error('Connection failed'));

        await expect(readManifest('server')).rejects.toThrow('Connection failed');
        expect(saveFileContents).not.toHaveBeenCalled();
    });

    test('still permits a first install when the manifest is missing', async () => {
        getFileContents.mockRejectedValue(missingDirectory);

        expect(await readManifest('server')).toEqual({ version: 1, mods: [] });
    });
});
