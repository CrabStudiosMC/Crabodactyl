import { describe, expect, it } from 'bun:test';

import { exceedsEditorLimit } from './fileEditorSize';

describe('file editor size warning', () => {
    it('does not warn when the configured limit is missing or disabled', () => {
        expect(exceedsEditorLimit('some content')).toBe(false);
        expect(exceedsEditorLimit('some content', 0)).toBe(false);
    });

    it.each([
        ['', 1, false],
        ['abcd', 4, false],
        ['abcde', 4, true],
        ['é', 1, true],
        ['é', 2, false],
        ['漢', 2, true],
        ['漢', 3, false],
        ['🐚', 3, true],
        ['🐚', 4, false],
        ['a\r\n', 3, false],
    ] as const)('counts UTF-8 bytes for %j with a %d-byte limit', (content, limit, expected) => {
        expect(exceedsEditorLimit(content, limit)).toBe(expected);
    });

    it('includes the UTF-8 BOM in the file size', () => {
        expect(exceedsEditorLimit('\uFEFFa', 3)).toBe(true);
        expect(exceedsEditorLimit('\uFEFFa', 4)).toBe(false);
    });
});
