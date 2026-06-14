import { join } from 'pathe';

/**
 * A single file queued for upload, paired with the directory it should land in
 * relative to the file manager's current directory ('' for files at the root of
 * the gesture, 'MyWorld/region' for nested folder uploads).
 */
interface UploadEntry {
    file: File;
    relativeDir: string;
}

/** One POST to the daemon: N files sharing a destination directory. */
interface UploadBatch {
    directory: string;
    files: File[];
    bytes: number;
}

interface UploadFailure {
    path: string;
    message: string;
}

type UploadOperationStatus = 'uploading' | 'complete' | 'partial' | 'cancelled';

/** Gesture-scoped upload state surfaced in the file manager status dialog. */
interface UploadOperation {
    id: string;
    label: string;
    totalFiles: number;
    completedFiles: number;
    totalBytes: number;
    loadedBytes: number;
    failures: UploadFailure[];
    status: UploadOperationStatus;
    readonly abort: AbortController;
}

interface BatchCaps {
    maxFiles: number;
    maxBytes: number;
}

/**
 * Batch caps sized so even a multi-thousand-file world upload stays well under
 * the panel's global 720 req/min client API throttle (one signed-URL GET and
 * one POST per batch).
 */
const DEFAULT_BATCH_CAPS: BatchCaps = { maxFiles: 50, maxBytes: 64 * 1024 * 1024 };

/** Ask the user to confirm above these per-gesture totals (accidental node_modules drops). */
const GUARDRAIL_MAX_FILES = 1_000;
const GUARDRAIL_MAX_BYTES = 1024 * 1024 * 1024;

/** crypto.randomUUID is unavailable on panels served over plain http. */
const newOperationId = (): string =>
    typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `upload-${Math.random().toString(36).slice(2)}`;

/**
 * Collects entries from either hidden input: a plain multi-file input yields no
 * webkitRelativePath (relativeDir ''), a webkitdirectory input yields paths like
 * 'MyWorld/region/r.0.0.mca' from which the directory is derived.
 */
function collectFromFileList(files: FileList | File[]): UploadEntry[] {
    return Array.from(files).map((file) => {
        const relative = file.webkitRelativePath;
        const index = relative ? relative.lastIndexOf('/') : -1;

        return { file, relativeDir: index === -1 ? '' : relative.slice(0, index) };
    });
}

/** Chrome returns at most 100 entries per readEntries() call; drain until empty. */
function readAllEntries(directory: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
    const reader = directory.createReader();

    return new Promise((resolve, reject) => {
        const collected: FileSystemEntry[] = [];
        const read = () =>
            reader.readEntries((batch) => {
                if (batch.length === 0) {
                    return resolve(collected);
                }

                collected.push(...batch);
                read();
            }, reject);

        read();
    });
}

async function walkEntry(
    entry: FileSystemEntry,
    dirPath: string,
    out: { entries: UploadEntry[]; emptyDirs: string[] },
): Promise<void> {
    if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
        out.entries.push({ file, relativeDir: dirPath });
        return;
    }

    if (!entry.isDirectory) {
        return;
    }

    const path = dirPath ? `${dirPath}/${entry.name}` : entry.name;
    const children = await readAllEntries(entry as FileSystemDirectoryEntry);
    if (children.length === 0) {
        out.emptyDirs.push(path);
        return;
    }

    for (const child of children) {
        await walkEntry(child, path, out);
    }
}

/**
 * Recursively collects files (and empty directories) from a drop gesture,
 * preserving directory structure. Handles mixed drops of files and folders.
 *
 * Must be called synchronously from the drop handler: the DataTransferItemList
 * is neutered once the handler yields, so the webkitGetAsEntry() snapshot below
 * has to run before the first await.
 */
async function collectFromDataTransfer(
    items: DataTransferItemList,
): Promise<{ entries: UploadEntry[]; emptyDirs: string[] }> {
    const roots: (FileSystemEntry | File)[] = [];
    for (const item of Array.from(items)) {
        if (item.kind !== 'file') {
            continue;
        }

        const entry = item.webkitGetAsEntry();
        if (entry) {
            roots.push(entry);
            continue;
        }

        // Rare fallback for environments without entry support.
        const file = item.getAsFile();
        if (file) {
            roots.push(file);
        }
    }

    const out = { entries: [] as UploadEntry[], emptyDirs: [] as string[] };
    for (const root of roots) {
        if (root instanceof File) {
            out.entries.push({ file: root, relativeDir: '' });
        } else {
            await walkEntry(root, '', out);
        }
    }

    return out;
}

/**
 * Groups entries by destination directory and chunks each group by the file and
 * byte caps. A file larger than the byte cap still ships — alone — and the
 * daemon rejects it with a per-file-attributable error.
 */
function planBatches(entries: UploadEntry[], baseDir: string, caps: BatchCaps = DEFAULT_BATCH_CAPS): UploadBatch[] {
    const groups = new Map<string, File[]>();
    for (const { file, relativeDir } of entries) {
        const directory = join(baseDir || '/', relativeDir);
        const group = groups.get(directory);
        if (group) {
            group.push(file);
        } else {
            groups.set(directory, [file]);
        }
    }

    const batches: UploadBatch[] = [];
    for (const [directory, files] of groups) {
        let current: File[] = [];
        let bytes = 0;
        for (const file of files) {
            if (current.length >= caps.maxFiles || (current.length > 0 && bytes + file.size > caps.maxBytes)) {
                batches.push({ directory, files: current, bytes });
                current = [];
                bytes = 0;
            }

            current.push(file);
            bytes += file.size;
        }

        if (current.length > 0) {
            batches.push({ directory, files: current, bytes });
        }
    }

    return batches;
}

/** 'MyWorld/' for a single folder, 'server.jar' for a single file, '5 files' otherwise. */
function deriveOperationLabel(entries: UploadEntry[], emptyDirs: string[]): string {
    const tops = new Set<string>();
    for (const entry of entries) {
        tops.add(entry.relativeDir ? `${entry.relativeDir.split('/')[0]}/` : entry.file.name);
    }
    for (const dir of emptyDirs) {
        tops.add(`${dir.split('/')[0]}/`);
    }

    if (tops.size === 1) {
        const [top] = tops;
        if (top && (top.endsWith('/') || entries.length === 1)) {
            return top;
        }
    }

    return `${entries.length} files`;
}

export type { BatchCaps, UploadBatch, UploadEntry, UploadFailure, UploadOperation, UploadOperationStatus };
export {
    DEFAULT_BATCH_CAPS,
    GUARDRAIL_MAX_BYTES,
    GUARDRAIL_MAX_FILES,
    collectFromDataTransfer,
    collectFromFileList,
    deriveOperationLabel,
    newOperationId,
    planBatches,
};
