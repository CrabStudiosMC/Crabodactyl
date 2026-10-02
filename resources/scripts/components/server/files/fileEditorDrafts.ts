export const readEditorDraft = (key: string): { content: string; failed: boolean } => {
    try {
        return { content: sessionStorage.getItem(key) ?? '', failed: false };
    } catch {
        return { content: '', failed: true };
    }
};

export const writeEditorDraft = (key: string, content: string): boolean => {
    try {
        sessionStorage.setItem(key, content);
        return true;
    } catch {
        return false;
    }
};

export const removeEditorDraft = (key: string): boolean => {
    try {
        sessionStorage.removeItem(key);
        return true;
    } catch {
        return false;
    }
};
