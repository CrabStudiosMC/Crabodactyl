import { describe, expect, test } from 'bun:test';

import { buildFileSearchTree } from '../../resources/scripts/components/server/files/fileSearchTree';

const file = (path, extra = {}) => ({
    path,
    name: path.split('/').at(-1),
    is_file: true,
    ...extra,
});

describe('buildFileSearchTree', () => {
    test('omits the root when there are no in-scope matches', () => {
        expect(buildFileSearchTree([], '/')).toEqual([]);
        expect(buildFileSearchTree([file('/outside/config.yml')], '/plugins')).toEqual([]);
    });

    test('shares ancestor folders without merging files with the same basename', () => {
        const rows = buildFileSearchTree([file('/plugins/Alpha/config.yml'), file('/plugins/Beta/config.yml')], '/');

        expect(rows.map((row) => row.path)).toEqual([
            '/',
            '/plugins',
            '/plugins/Alpha',
            '/plugins/Alpha/config.yml',
            '/plugins/Beta',
            '/plugins/Beta/config.yml',
        ]);
        expect(rows.map((row) => row.depth)).toEqual([0, 1, 2, 3, 2, 3]);
        expect(rows[0]?.name).toBe('/');
        expect(rows.filter((row) => row.match)).toHaveLength(2);
    });

    test('merges a matching folder with an ancestor created by a child result', () => {
        const folder = file('/plugins/Essentials', { is_file: false });
        const child = file('/plugins/Essentials/config.yml');
        const rows = buildFileSearchTree([child, folder, folder], '/');

        expect(rows.map((row) => row.name)).toEqual(['/', 'plugins', 'Essentials', 'config.yml']);
        expect(rows.find((row) => row.path === folder.path)?.match).toBe(folder);
        expect(rows.find((row) => row.path === child.path)?.match).toBe(child);
        expect(rows.find((row) => row.path === folder.path)?.isFile).toBe(false);
    });

    test('uses a scoped root and filters by path segments rather than a string prefix', () => {
        const rows = buildFileSearchTree(
            [
                file('/plugins/Essentials/config.yml'),
                file('/plugins/Essentials/lang/en.yml'),
                file('/plugins/Essentials-old/config.yml'),
                file('/plugins/Other/config.yml'),
            ],
            '/plugins/Essentials/',
        );

        expect(rows.map((row) => row.path)).toEqual([
            '/plugins/Essentials',
            '/plugins/Essentials/lang',
            '/plugins/Essentials/lang/en.yml',
            '/plugins/Essentials/config.yml',
        ]);
        expect(rows[0]?.name).toBe('/plugins/Essentials');
        expect(rows[1]?.depth).toBe(1);
    });

    test('retains literal spaces, percent escapes and backslashes', () => {
        const path = '/ folder %2F\\ / config#?.yml ';
        const match = file(path, { line: 2, preview: 'message: café' });
        const rows = buildFileSearchTree([match], '/');

        expect(rows.map((row) => row.name)).toEqual(['/', ' folder %2F\\ ', ' config#?.yml ']);
        expect(rows.at(-1)?.path).toBe(path);
        expect(rows.at(-1)?.match).toBe(match);
    });

    test('sorts sibling directories before files, then by name', () => {
        const rows = buildFileSearchTree(
            [file('/z.txt'), file('/z-folder/leaf.txt'), file('/a.txt'), file('/a-folder/leaf.txt')],
            '/',
        );

        expect(rows.filter((row) => row.depth === 1).map((row) => row.name)).toEqual([
            'a-folder',
            'z-folder',
            'a.txt',
            'z.txt',
        ]);
    });

    test('records continuing ancestor branches at the compacted depth', () => {
        const rows = buildFileSearchTree([file('/a/x/file.txt'), file('/b/file.txt')], '/');

        expect(
            rows.map(({ name, depth, isLast, ancestorHasNext }) => ({ name, depth, isLast, ancestorHasNext })),
        ).toEqual([
            { name: '/', depth: 0, isLast: true, ancestorHasNext: [] },
            { name: 'a/x', depth: 1, isLast: false, ancestorHasNext: [] },
            { name: 'file.txt', depth: 2, isLast: true, ancestorHasNext: [true] },
            { name: 'b', depth: 1, isLast: true, ancestorHasNext: [] },
            { name: 'file.txt', depth: 2, isLast: true, ancestorHasNext: [false] },
        ]);
        expect(rows.every((row) => row.ancestorHasNext.length === Math.max(0, row.depth - 1))).toBe(true);
    });

    test('compacts a deep unmatched directory chain without consuming its file', () => {
        const directories = Array.from({ length: 100 }, (_, index) => `dir-${index}`);
        const folderPath = `/${directories.join('/')}`;
        const target = `${folderPath}/config.yml`;
        const match = file(target, { line: 7, preview: 'server: CrabCraft' });
        const rows = buildFileSearchTree([match], '/');

        expect(rows).toHaveLength(3);
        expect(rows[1]).toEqual(
            expect.objectContaining({ path: folderPath, name: directories.join('/'), depth: 1, isFile: false }),
        );
        expect(rows[2]).toEqual(
            expect.objectContaining({ path: target, name: 'config.yml', depth: 2, isFile: true, match }),
        );
    });

    test('never compacts the root or combines matched directories', () => {
        const root = file('/plugins', { is_file: false });
        const folder = file('/plugins/a/matched', { is_file: false });
        const rows = buildFileSearchTree([root, folder, file('/plugins/a/matched/x/y/config.yml')], '/plugins');

        expect(rows.map((row) => row.name)).toEqual(['/plugins', 'a', 'matched', 'x/y', 'config.yml']);
        expect(rows[0]?.match).toBe(root);
        expect(rows[2]?.match).toBe(folder);
        expect(rows.at(-1)?.path).toBe('/plugins/a/matched/x/y/config.yml');
    });
});
