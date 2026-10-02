import { describe, expect, it } from 'bun:test';

import { dirnameServerPath, encodePathSegments, getEditorFilename, hashToPath, joinServerPath } from './helpers';

describe('server file paths', () => {
    const filenames = [
        '100%.yml',
        'settings%20backup.yml',
        'settings%2Fbackup.yml',
        'config#backup?.yml',
        'config\\old.yml',
        ' config.yml ',
        'plugins/example/config%20backup.yml ',
    ];

    it.each(filenames)('decodes the editor URL once for %s', (filename: string) => {
        const pathname = `/server/test/files/edit/${encodePathSegments(filename)}`;
        expect(getEditorFilename(pathname)).toBe(filename);
    });

    it('preserves the absolute path used after creating a file', () => {
        expect(getEditorFilename('/server/test/files/edit//plugins/config%252Fbackup.yml')).toBe(
            '/plugins/config%2Fbackup.yml',
        );
    });

    it('does not retain a previous filename when the location changes', () => {
        expect(getEditorFilename('/server/test/files/edit/first.yml')).toBe('first.yml');
        expect(getEditorFilename('/server/test/files/edit/second.yml')).toBe('second.yml');
        expect(getEditorFilename('/server/test/files/new')).toBe('');
    });

    it('handles malformed URL escapes without throwing', () => {
        expect(getEditorFilename('/server/test/files/edit/plugins/100%.yml')).toBe('plugins/100%.yml');
        expect(getEditorFilename('/server/test/files')).toBe('');
    });

    it.each(filenames)('preserves filename characters when joining %s', (filename: string) => {
        expect(joinServerPath('/configs', filename)).toBe(`/configs/${filename}`);
    });

    it.each([
        [['/', 'config.yml'], '/config.yml'],
        [['/plugins', '../config.yml'], '/config.yml'],
        [['/plugins//', './example', 'config.yml'], '/plugins/example/config.yml'],
        [['../plugins', '../config.yml'], '../config.yml'],
        [['/plugins', '../../config.yml'], '/config.yml'],
        [['plugins', '../../config.yml'], '../config.yml'],
        [['/plugins', '/example/config.yml'], '/plugins/example/config.yml'],
        [['', ''], '.'],
        [['plugins/'], 'plugins/'],
    ])('normalises POSIX path segments %j', (segments: string[], expected: string) => {
        expect(joinServerPath(...segments)).toBe(expected);
    });

    it.each([
        ['config\\old.yml', '.'],
        ['/config\\old.yml', '/'],
        ['/plugins/config\\old.yml', '/plugins'],
        ['plugins/example/config.yml ', 'plugins/example'],
        ['/', '/'],
        ['//config.yml', '//'],
        ['plugins//config.yml', 'plugins/'],
    ])('finds the POSIX parent of %s', (path: string, expected: string) => {
        expect(dirnameServerPath(path)).toBe(expected);
    });

    it('keeps directory hash round trips unchanged', () => {
        const path = '/plugins/folder\\backup%20 ';
        expect(hashToPath(`#${encodePathSegments(path)}`)).toBe(path);
    });
});
