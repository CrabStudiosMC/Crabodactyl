import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import {
    editorDraftKey,
    persistEditorDraft,
    readEditorDraft,
    removeEditorDraft,
    writeEditorDraft,
} from './fileEditorDrafts';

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
        storage.removeItem = (key) => contents.delete(key);
        Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
        removeEditorDraft(draftKey);
        if (originalSessionStorage) {
            Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage);
        } else {
            Reflect.deleteProperty(globalThis, 'sessionStorage');
        }
    });

    it('distinguishes a missing draft from an explicitly empty document', () => {
        expect(readEditorDraft(draftKey)).toEqual({ content: null, failed: false });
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
        expect(readEditorDraft(draftKey)).toEqual({ content: null, failed: true });
    });

    it('retains the latest draft during navigation when storage quota is exhausted', () => {
        contents.set(draftKey, 'previous draft');
        storage.setItem = () => {
            throw new DOMException('Storage is full', 'QuotaExceededError');
        };
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(false);
        expect(readEditorDraft(draftKey)).toEqual({ content: 'new edits', failed: true });
    });

    it('reports failed draft removal', () => {
        contents.set(draftKey, 'current draft');
        storage.removeItem = () => {
            throw new DOMException('Storage is blocked', 'SecurityError');
        };
        expect(removeEditorDraft(draftKey)).toBe(false);
        expect(contents.get(draftKey)).toBe('current draft');
        expect(readEditorDraft(draftKey)).toEqual({ content: null, failed: true });
    });

    it('handles failure while accessing session storage itself', () => {
        Object.defineProperty(globalThis, 'sessionStorage', {
            configurable: true,
            get: () => {
                throw new DOMException('Storage is blocked', 'SecurityError');
            },
        });
        expect(readEditorDraft(draftKey)).toEqual({ content: null, failed: true });
        expect(writeEditorDraft(draftKey, 'new edits')).toBe(false);
        expect(readEditorDraft(draftKey)).toEqual({ content: 'new edits', failed: true });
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

    it('recovers existing-file drafts independently of other files, servers and new-file drafts', () => {
        const keys = [
            editorDraftKey('server-a', '/server.properties'),
            editorDraftKey('server-a', '/config/server.properties'),
            editorDraftKey('server-b', '/server.properties'),
            editorDraftKey('server-a'),
        ];
        keys.forEach((key, index) => writeEditorDraft(key, `draft ${index}`));
        keys.forEach((key, index) => expect(readEditorDraft(key).content).toBe(`draft ${index}`));
        expect(editorDraftKey('server-a')).toBe('pyro:editor:draft:server-a');
    });

    it('retains an emptied existing file instead of falling back to its server contents', () => {
        expect(persistEditorDraft(draftKey, '', 'server contents')).toBe(true);
        expect(readEditorDraft(draftKey).content ?? 'server contents').toBe('');
    });

    it('clears drafts after saving or undoing back to the saved document', () => {
        persistEditorDraft(draftKey, 'edited', 'original');
        expect(persistEditorDraft(draftKey, 'edited', 'edited')).toBe(true);
        expect(readEditorDraft(draftKey).content).toBeNull();
        persistEditorDraft(draftKey, 'more edits', 'edited');
        expect(persistEditorDraft(draftKey, 'edited', 'edited')).toBe(true);
        expect(readEditorDraft(draftKey).content).toBeNull();
    });

    it('preserves edits made while an earlier snapshot is being saved', () => {
        persistEditorDraft(draftKey, 'saved snapshot', 'original');
        persistEditorDraft(draftKey, 'newer typing', 'original');
        expect(persistEditorDraft(draftKey, 'newer typing', 'saved snapshot')).toBe(true);
        expect(readEditorDraft(draftKey).content).toBe('newer typing');
    });
});
