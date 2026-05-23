import { useCallback, useEffect, useState } from 'react';

// Toggleable columns in the file manager listing. The Name column is always
// shown and is intentionally not part of this set.
export type ToggleableColumn = 'size' | 'modified' | 'permissions' | 'created' | 'type';

export type ColumnVisibility = Record<ToggleableColumn, boolean>;

// Persisted globally (not per-server) so a user's column preference follows
// them everywhere in the file manager.
export const COLUMN_VISIBILITY_STORAGE_KEY = 'pyro:fileManager:visibleColumns';

const DEFAULT_VISIBILITY: ColumnVisibility = {
    size: true,
    modified: true,
    permissions: false,
    created: false,
    type: false,
};

const COLUMN_KEYS = Object.keys(DEFAULT_VISIBILITY) as ToggleableColumn[];

const readInitialVisibility = (): ColumnVisibility => {
    try {
        const raw = localStorage.getItem(COLUMN_VISIBILITY_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_VISIBILITY };

        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_VISIBILITY };

        // Merge onto defaults so unknown/missing keys can never produce a
        // partially-shaped object, and only boolean values are honored.
        const merged = { ...DEFAULT_VISIBILITY };
        const record = parsed as Record<string, unknown>;
        for (const key of COLUMN_KEYS) {
            if (typeof record[key] === 'boolean') {
                merged[key] = record[key] as boolean;
            }
        }
        return merged;
    } catch (e) {
        console.warn('Failed to read persisted file manager column visibility.', e);
        return { ...DEFAULT_VISIBILITY };
    }
};

export interface UseColumnVisibility {
    visibleColumns: ColumnVisibility;
    toggleColumn: (column: ToggleableColumn) => void;
}

export const useColumnVisibility = (): UseColumnVisibility => {
    const [visibleColumns, setVisibleColumns] = useState<ColumnVisibility>(readInitialVisibility);

    useEffect(() => {
        try {
            localStorage.setItem(COLUMN_VISIBILITY_STORAGE_KEY, JSON.stringify(visibleColumns));
        } catch (e) {
            console.warn('Failed to persist file manager column visibility.', e);
        }
    }, [visibleColumns]);

    const toggleColumn = useCallback((column: ToggleableColumn) => {
        setVisibleColumns((prev) => ({ ...prev, [column]: !prev[column] }));
    }, []);

    return { visibleColumns, toggleColumn };
};
