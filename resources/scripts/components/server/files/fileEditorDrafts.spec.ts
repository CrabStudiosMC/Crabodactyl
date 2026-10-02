import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { readEditorDraft, removeEditorDraft, writeEditorDraft } from './fileEditorDrafts';

const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const draftKey = 'pyro:editor:draft:test';

describe('file editor draft storage', () => {
    let contents: Map<string, string>;
    let storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

    beforeEach(() => {
        contents = new Map();
        storage = {
            getItem: (key) => contents.get(key) ?? null,
            setItem: (key, value) => {
                contents.set(key, value);
            },
            removeItem: (key) => {
                contents.delete(key);
            },
        };
        Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    });

    afterEach(() => {
        if (originalSessionStorage) {
            Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage);
        } else {
            Reflect.deleteProperty(globalThis, 'sessionStorage');
        }
    });

    it('returns an empty document for a missing draft', () => {
        expect(readEditorDraft(draftKey)).toEqual({ content: '', failed: false });
    });

    it('preserves an explicitly empty draft', () => {
        expect(writeEditorDraft(draftKey, '')).toBe(true);
        expect(contents.has(draftKey)).toBe(true);
        expect(readEditorDraft(draftKey)).toEqual({ content: '', failed: false });
    });

    it('writes, reads and removes a draft without changing other servers', () => {
        contents.set('another-server', 'another draft');
        expect(writeEditorDraft(draftKey, 'current draft')).toBe(true);
        expect(readEditorDraft(draftKey)).toEqual({ content: 'current draft', failed: false });
        expect(removeEditorDraft(draftKey)).toBe(true);
        expect(contents.has(draftKey)).toBe(false);
        expect(contents.get('another-server')).toBe('another draft');
    });

    it('reports a failed read', () => {
        storage.getItem = () => {
            throw new DOMException('Storage is blocked', 'SecurityError');
        };
        expect(readEditorDraft(draftKey)).toEqual({ content: '', failed: true });
    });

    it('reports quota exhaustion and preserves the previous recoverable draft', () => {
        contents.set(draftKey, 'previous draft');
        storage.setItem = () => {
            throw new DOMException('Storage is full', 'QuotaExceededError');
        };
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(false);
        expect(readEditorDraft(draftKey)).toEqual({ content: 'previous draft', failed: false });
    });

    it('reports failed draft removal', () => {
        contents.set(draftKey, 'current draft');
        storage.removeItem = () => {
            throw new DOMException('Storage is blocked', 'SecurityError');
        };
        expect(removeEditorDraft(draftKey)).toBe(false);
        expect(contents.get(draftKey)).toBe('current draft');
    });

    it('handles failure while accessing session storage itself', () => {
        Object.defineProperty(globalThis, 'sessionStorage', {
            configurable: true,
            get: () => {
                throw new DOMException('Storage is blocked', 'SecurityError');
            },
        });
        expect(readEditorDraft(draftKey)).toEqual({ content: '', failed: true });
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(false);
        expect(removeEditorDraft(draftKey)).toBe(false);
    });

    it('reports successful persistence after a temporary failure', () => {
        const setItem = storage.setItem;
        storage.setItem = () => {
            throw new DOMException('Storage is full', 'QuotaExceededError');
        };
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(false);
        storage.setItem = setItem;
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(true);
        expect(readEditorDraft(draftKey)).toEqual({ content: 'new edits', failed: false });
    });
});
