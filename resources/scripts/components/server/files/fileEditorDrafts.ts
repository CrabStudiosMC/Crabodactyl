// Retain the latest edits during in-app navigation even when browser storage is full or blocked.
const transientDrafts = new Map<string, string | null>();
let unloadProtected = false;

const preventUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
};

const protectTransientDrafts = () => {
    if (typeof window === 'undefined') return;
    const needed = Array.from(transientDrafts.values()).some((content) => content !== null);
    if (needed && !unloadProtected) window.addEventListener('beforeunload', preventUnload);
    if (!needed && unloadProtected) window.removeEventListener('beforeunload', preventUnload);
    unloadProtected = needed;
};

export const editorDraftKey = (uuid: string, filename?: string): string =>
    filename === undefined ? `pyro:editor:draft:${uuid}` : `pyro:editor:draft:v1:${uuid}:${filename}`;

export const readEditorDraft = (key: string): { content: string | null; failed: boolean } => {
    if (transientDrafts.has(key)) return { content: transientDrafts.get(key) ?? null, failed: true };
    try {
        return { content: sessionStorage.getItem(key), failed: false };
    } catch {
        return { content: null, failed: true };
    }
};

export const writeEditorDraft = (key: string, content: string): boolean => {
    try {
        sessionStorage.setItem(key, content);
        transientDrafts.delete(key);
        protectTransientDrafts();
        return true;
    } catch {
        transientDrafts.set(key, content);
        protectTransientDrafts();
        return false;
    }
};

export const removeEditorDraft = (key: string): boolean => {
    try {
        sessionStorage.removeItem(key);
        transientDrafts.delete(key);
        protectTransientDrafts();
        return true;
    } catch {
        transientDrafts.set(key, null);
        protectTransientDrafts();
        return false;
    }
};

export const persistEditorDraft = (key: string, content: string, savedContent: string | null): boolean =>
    content === savedContent ? removeEditorDraft(key) : writeEditorDraft(key, content);
