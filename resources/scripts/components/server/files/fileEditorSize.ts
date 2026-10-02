export const exceedsEditorLimit = (content: string, limit?: number): boolean => {
    if (!limit) return false;

    return new TextEncoder().encode(content).byteLength > limit;
};
