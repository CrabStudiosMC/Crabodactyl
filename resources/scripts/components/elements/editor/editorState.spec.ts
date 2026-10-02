import { history, indentMore, insertNewlineAndIndent, isolateHistory, undo } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { yaml } from '@codemirror/lang-yaml';
import { ensureSyntaxTree, indentUnit } from '@codemirror/language';
import type { Transaction } from '@codemirror/state';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'bun:test';

import {
    contentUpdate,
    detectIndentation,
    detectLineSeparator,
    findLanguageByFilename,
    json5Language,
} from './editorState';

describe('editor language and indentation', () => {
    it.each([
        ['/plugins/CONFIG.YML', 'YAML'],
        ['/plugins/CONFIG.JSON', 'JSON'],
        ['/plugins/CONFIG.JSON5', 'JSON5'],
        ['/scripts/main.PY', 'Python'],
        ['/build/Dockerfile', 'Dockerfile'],
        ['/build/BUILD', 'Python'],
        ['C:\\build\\Dockerfile', 'Dockerfile'],
    ])('recognises the basename and extension of %s', (filename, language) => {
        expect(findLanguageByFilename(filename)?.name).toBe(language);
    });

    it('clears detection for an unknown extension', () => {
        expect(findLanguageByFilename('/config/custom.unknown')).toBeUndefined();
    });

    it('supports JSON5 comments, unquoted keys and trailing commas without a strict JSON linter', async () => {
        const support = await json5Language.load();
        const state = EditorState.create({
            doc: "{\n// Server settings\nport: 25565,\nname: 'server',\n}",
            extensions: support,
        });
        const tree = ensureSyntaxTree(state, state.doc.length, 100);
        expect(tree).not.toBeNull();
        expect(tree?.toString()).toContain('comment');
        expect(tree?.toString()).not.toContain('⚠');
        expect(state.languageDataAt('commentTokens', 0)).toContainEqual({
            line: '//',
            block: { open: '/*', close: '*/' },
        });
        expect(support.support).toEqual([]);
    });

    it.each([
        ['root:\n  child:\n    value: true\n', 'YAML', '  '],
        ['root:\n\tchild: true\n', 'YAML', '  '],
        ['if ready:\n    start()\n        nested()\n', 'Python', '    '],
        ['if ready:\n  start()\n    nested()\n', 'Python', '  '],
        ['if ready:\n\tstart()\n\t\tnested()\n', 'Python', '\t'],
        ['', 'YAML', '  '],
        ['', 'Python', '    '],
        ['', undefined, '    '],
    ])('retains valid indentation for %s', (content, language, expected) => {
        const state = EditorState.create({ extensions: indentUnit.of(detectIndentation(content, language)) });
        expect(state.facet(indentUnit)).toBe(expected);
    });

    it('inserts spaces when indenting YAML', () => {
        let state = EditorState.create({
            doc: 'port: 25565',
            extensions: [yaml(), indentUnit.of(detectIndentation('', 'YAML'))],
        });
        indentMore({
            state,
            dispatch: (transaction) => {
                state = transaction.state;
            },
        });
        expect(state.sliceDoc()).toBe('  port: 25565');
    });

    it('keeps space indentation when inserting a newline in Python', () => {
        const content = 'if ready:\n    start()';
        let state = EditorState.create({
            doc: content,
            selection: EditorSelection.cursor(content.length),
            extensions: [python(), indentUnit.of(detectIndentation(content, 'Python'))],
        });
        insertNewlineAndIndent({
            state,
            dispatch: (transaction) => {
                state = transaction.state;
            },
        });
        expect(state.sliceDoc()).toBe(content + '\n    ');
    });

    it('rejects indentation commands in a read-only document', () => {
        let state = EditorState.create({ doc: 'port: 25565', extensions: EditorState.readOnly.of(true) });
        expect(
            indentMore({
                state,
                dispatch: (transaction) => {
                    state = transaction.state;
                },
            }),
        ).toBe(false);
        expect(state.sliceDoc()).toBe('port: 25565');
    });
});

describe('editor line endings', () => {
    it.each(['\n', '\r\n', '\r'])('preserves %j through reading and document edits', (separator) => {
        const content = `first${separator}second${separator}`;
        const state = EditorState.create({
            doc: content,
            extensions: EditorState.lineSeparator.of(detectLineSeparator(content)),
        });
        expect(state.sliceDoc()).toBe(content);
        const edited = state.update({ changes: { from: 0, insert: `new${separator}` } }).state;
        expect(edited.sliceDoc()).toBe(`new${separator}${content}`);
    });

    it('retains mixed endings without normalising existing bytes', () => {
        const content = 'first\r\nsecond\nthird\rfourth';
        const state = EditorState.create({
            doc: content,
            extensions: EditorState.lineSeparator.of(detectLineSeparator(content)),
        });
        expect(state.sliceDoc()).toBe(content);
    });

    it('defaults an empty document to LF', () => {
        expect(detectLineSeparator('')).toBe('\n');
    });
});

describe('formatted document updates', () => {
    const before = '{"first":1,"second":2}';
    const after = '{\n    "first": 1,\n    "second": 2\n}';

    it('keeps a cursor inside the same token', () => {
        const state = EditorState.create({
            doc: before,
            selection: EditorSelection.cursor(before.indexOf('second') + 3),
        });
        const updated = state.update(contentUpdate(state, after)).state;
        expect(updated.sliceDoc()).toBe(after);
        expect(updated.selection.main.head).toBe(after.indexOf('second') + 3);
    });

    it('retains the selected token and backwards selection direction', () => {
        const start = before.indexOf('second');
        const state = EditorState.create({
            doc: before,
            selection: EditorSelection.range(start + 6, start),
        });
        const updated = state.update(contentUpdate(state, after)).state;
        const { from, to, anchor, head } = updated.selection.main;
        expect(updated.sliceDoc(from, to)).toBe('second');
        expect(anchor).toBeGreaterThan(head);
    });

    it('retains multiple cursors and the main selection', () => {
        const state = EditorState.create({
            doc: before,
            selection: EditorSelection.create(
                [
                    EditorSelection.cursor(before.indexOf('first') + 2),
                    EditorSelection.cursor(before.indexOf('second') + 3),
                ],
                1,
            ),
            extensions: EditorState.allowMultipleSelections.of(true),
        });
        const updated = state.update(contentUpdate(state, after)).state;
        expect(updated.selection.ranges.map((range) => range.head)).toEqual([
            after.indexOf('first') + 2,
            after.indexOf('second') + 3,
        ]);
        expect(updated.selection.mainIndex).toBe(1);
    });

    it('preserves CRLF when applying formatting', () => {
        const content = '{\r\n"first":1\r\n}';
        const formatted = '{\r\n    "first": 1\r\n}';
        const state = EditorState.create({ doc: content, extensions: EditorState.lineSeparator.of('\r\n') });
        expect(state.update(contentUpdate(state, formatted)).state.sliceDoc()).toBe(formatted);
    });

    it.each(['\r\n', '\r'])('preserves inserted %j line breaks when formatting creates lines', (separator) => {
        const content = ['{', '"first":{"nested":1}', '}'].join(separator);
        const formatted = ['{', '    "first": {', '        "nested": 1', '    }', '}'].join(separator);
        const state = EditorState.create({ doc: content, extensions: EditorState.lineSeparator.of(separator) });
        const updated = state.update(contentUpdate(state, formatted)).state;
        expect(updated.sliceDoc()).toBe(formatted);
        expect(updated.doc.lines).toBe(5);
    });

    it('retains inserted CRLF whitespace when a mixed-ending file is formatted', () => {
        const content = '{"first":1,\r\n"second":2,\n"third":3}';
        const formatted = '{\r\n    "first": 1,\r\n    "second": 2,\r\n    "third": 3\r\n}';
        const state = EditorState.create({
            doc: content,
            extensions: EditorState.lineSeparator.of(detectLineSeparator(content)),
        });
        expect(state.update(contentUpdate(state, formatted)).state.sliceDoc()).toBe(formatted);
    });

    it('retains undo history and separates formatting from the preceding edit', () => {
        const original = '{"first":0,"second":2}';
        let state = EditorState.create({ doc: original, extensions: history() });
        const digit = original.indexOf('0');
        state = state.update({ changes: { from: digit, to: digit + 1, insert: '1' }, userEvent: 'input.type' }).state;
        state = state.update({ ...contentUpdate(state, after), annotations: isolateHistory.of('full') }).state;
        const dispatch = (transaction: Transaction) => {
            state = transaction.state;
        };
        expect(undo({ state, dispatch })).toBe(true);
        expect(state.sliceDoc()).toBe(before);
        expect(undo({ state, dispatch })).toBe(true);
        expect(state.sliceDoc()).toBe(original);
    });

    it('replaces changed values without changing the unaffected suffix', () => {
        const content = 'port: 1\nname: server\n';
        const state = EditorState.create({
            doc: content,
            selection: EditorSelection.cursor(content.indexOf('server') + 2),
        });
        const updated = state.update(contentUpdate(state, 'port: 25565\nname: server\n')).state;
        expect(updated.selection.main.head).toBe(updated.sliceDoc().indexOf('server') + 2);
    });

    it.each([
        ['', '   '],
        ['   ', ''],
        ['same', 'same'],
        ['prefix suffix', 'prefix changed suffix'],
    ])('handles empty and unchanged replacement documents', (content, next) => {
        const state = EditorState.create({ doc: content });
        expect(state.update(contentUpdate(state, next)).state.sliceDoc()).toBe(next);
    });
});
