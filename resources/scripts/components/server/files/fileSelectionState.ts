/**
 * Module-level shared state for shift-click range selection in the file manager.
 *
 * FileManagerContainer writes the current sorted/filtered list of file names
 * (in display order) to `orderedNames`. SelectFileCheckbox reads that order
 * to compute a contiguous range when the user shift-clicks, and updates
 * `anchor` to the most recently plain-clicked name (the shift-click pivot).
 */
export const fileSelectionState: {
    orderedNames: string[];
    anchor: string | null;
} = {
    orderedNames: [],
    anchor: null,
};

export const areAllVisibleFilesSelected = (visibleNames: string[], selectedNames: string[]): boolean => {
    const selected = new Set(selectedNames);
    return visibleNames.length > 0 && visibleNames.every((name) => selected.has(name));
};

export const toggleVisibleFileSelection = (visibleNames: string[], selectedNames: string[]): string[] =>
    areAllVisibleFilesSelected(visibleNames, selectedNames) ? [] : visibleNames;
