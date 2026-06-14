import axios from 'axios';
import { join } from 'pathe';
import { toast } from 'sonner';

import type { UploadBatch, UploadEntry, UploadFailure, UploadOperation } from '@/lib/uploads';
import { deriveOperationLabel, newOperationId, planBatches } from '@/lib/uploads';

import { httpErrorToHuman } from '@/api/http';
import createDirectory from '@/api/server/files/createDirectory';
import getFileUploadUrl from '@/api/server/files/getFileUploadUrl';

/** Minimal store surface the executor needs; wired to easy-peasy actions by the caller. */
interface UploadStoreBridge {
    push: (operation: UploadOperation) => void;
    patch: (id: string, patch: Partial<Omit<UploadOperation, 'id' | 'abort'>>) => void;
    remove: (id: string) => void;
}

interface ExecuteUploadOptions {
    uuid: string;
    /** The file manager directory the gesture targets. */
    baseDir: string;
    entries: UploadEntry[];
    /** Empty directories detected by drag-drop traversal (the folder picker can't see them). */
    emptyDirs?: string[];
    bridge: UploadStoreBridge;
    /** SWR revalidation for the current listing; throttled internally. */
    refreshListing: () => unknown;
}

const BATCH_CONCURRENCY = 3;
const LISTING_REFRESH_MS = 2_000;
const PROGRESS_PATCH_MS = 150;
const COMPLETED_LINGER_MS = 500;

/**
 * Runs one upload operation per user gesture: capped directory batches with a
 * fresh single-use signed URL each, at most three in flight, per-file fallback
 * retry when a batch fails, and a progressively refreshed file listing. The
 * operation never hard-stops on file errors — failures are collected and
 * summarized at the end.
 */
async function executeUpload({
    uuid,
    baseDir,
    entries,
    emptyDirs = [],
    bridge,
    refreshListing,
}: ExecuteUploadOptions): Promise<void> {
    const abort = new AbortController();
    const operation: UploadOperation = {
        id: newOperationId(),
        label: deriveOperationLabel(entries, emptyDirs),
        totalFiles: entries.length,
        completedFiles: 0,
        totalBytes: entries.reduce((sum, entry) => sum + entry.file.size, 0),
        loadedBytes: 0,
        failures: [],
        status: 'uploading',
        abort,
    };
    bridge.push(operation);

    let completedFiles = 0;
    let completedBytes = 0;
    const failures: UploadFailure[] = [];
    const inflight = new Map<number, number>();
    let lastPatch = 0;
    let lastRefresh = 0;

    const patchProgress = (force = false) => {
        const now = Date.now();
        if (!force && now - lastPatch < PROGRESS_PATCH_MS) {
            return;
        }
        lastPatch = now;

        let inflightBytes = 0;
        inflight.forEach((loaded) => (inflightBytes += loaded));
        bridge.patch(operation.id, {
            completedFiles,
            loadedBytes: Math.min(completedBytes + inflightBytes, operation.totalBytes),
            failures: [...failures],
        });
    };

    const refreshThrottled = () => {
        const now = Date.now();
        if (now - lastRefresh < LISTING_REFRESH_MS) {
            return;
        }
        lastRefresh = now;
        void Promise.resolve(refreshListing()).catch(() => undefined);
    };

    const postBatch = async (batch: UploadBatch, slot: number) => {
        // Upload tokens are single-use, so every POST needs a fresh signed URL.
        const url = await getFileUploadUrl(uuid);
        const form = new FormData();
        for (const file of batch.files) {
            form.append('files', file, file.name);
        }

        await axios.post(url, form, {
            signal: abort.signal,
            params: { directory: batch.directory },
            onUploadProgress: (event) => {
                // event.loaded includes multipart framing overhead; clamp so the
                // operation total can't overshoot.
                inflight.set(slot, Math.min(event.loaded, batch.bytes));
                patchProgress();
            },
        });
    };

    const runBatch = async (batch: UploadBatch, slot: number) => {
        try {
            await postBatch(batch, slot);
            completedFiles += batch.files.length;
            completedBytes += batch.bytes;
        } catch (error) {
            if (abort.signal.aborted) {
                return;
            }

            if (batch.files.length === 1) {
                const file = batch.files[0]!;
                failures.push({ path: join(batch.directory, file.name), message: httpErrorToHuman(error) });
            } else {
                // The daemon stops a batch on its first failing file (earlier parts
                // are already written). Retry the files one-by-one so a bad file only
                // costs itself; re-writing the survivors is a harmless overwrite.
                for (const file of batch.files) {
                    if (abort.signal.aborted) {
                        return;
                    }

                    try {
                        await postBatch({ directory: batch.directory, files: [file], bytes: file.size }, slot);
                        completedFiles += 1;
                        completedBytes += file.size;
                    } catch (fileError) {
                        if (abort.signal.aborted) {
                            return;
                        }
                        failures.push({
                            path: join(batch.directory, file.name),
                            message: httpErrorToHuman(fileError),
                        });
                    }
                }
            }
        } finally {
            inflight.delete(slot);
            patchProgress(true);
            refreshThrottled();
        }
    };

    // Create empty directories first (drop gestures only). Failures are recorded
    // but never fatal.
    for (const dir of emptyDirs) {
        if (abort.signal.aborted) {
            break;
        }

        try {
            await createDirectory(uuid, baseDir || '/', dir);
        } catch (error) {
            failures.push({ path: join(baseDir || '/', dir), message: httpErrorToHuman(error) });
        }
    }

    const batches = planBatches(entries, baseDir);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, batches.length) }, async (_, slot) => {
        for (;;) {
            if (abort.signal.aborted) {
                return;
            }

            const index = cursor;
            cursor += 1;
            if (index >= batches.length) {
                return;
            }

            await runBatch(batches[index]!, slot);
        }
    });
    await Promise.all(workers);

    const cancelled = abort.signal.aborted;
    const status = cancelled ? 'cancelled' : failures.length > 0 ? 'partial' : 'complete';
    bridge.patch(operation.id, {
        status,
        completedFiles,
        loadedBytes: status === 'complete' ? operation.totalBytes : Math.min(completedBytes, operation.totalBytes),
        failures: [...failures],
    });

    // Always end on a fresh listing, bypassing the throttle window.
    void Promise.resolve(refreshListing()).catch(() => undefined);

    if (status === 'complete') {
        if (operation.totalFiles === 0) {
            toast.success(emptyDirs.length === 1 ? 'Folder created.' : `${emptyDirs.length} folders created.`);
        } else if (operation.totalFiles === 1) {
            toast.success(`Uploaded ${operation.label}`);
        } else {
            toast.success(`${operation.totalFiles.toLocaleString()} files uploaded.`);
        }
    } else if (status === 'partial') {
        toast.warning(
            completedFiles < operation.totalFiles
                ? `${completedFiles.toLocaleString()} of ${operation.totalFiles.toLocaleString()} files uploaded.`
                : `Upload finished, but ${failures.length} folder${failures.length === 1 ? '' : 's'} could not be created.`,
        );
    }

    // Clean and cancelled operations remove themselves; operations with failures
    // persist in the status dialog until dismissed.
    if (status !== 'partial') {
        setTimeout(() => bridge.remove(operation.id), COMPLETED_LINGER_MS);
    }
}

export type { ExecuteUploadOptions, UploadStoreBridge };
export default executeUpload;
