// Tracks in-flight backup-delete toasts so the loading toast a user sees
// at click time transitions to "Deleted" only when the daemon reports the
// deletion complete via websocket — not when the HTTP request returns
// (which only acknowledges the job was accepted).
import { toast } from 'sonner';

interface Pending {
    toastId: string | number;
    name: string;
}

const pending = new Map<string, Pending>();

export const trackDelete = (backupUuid: string, toastId: string | number, name: string): void => {
    pending.set(backupUuid, { toastId, name });
};

export const completeDelete = (backupUuid: string): void => {
    const entry = pending.get(backupUuid);
    if (!entry) return;
    toast.success(`Deleted ${entry.name}`, { id: entry.toastId });
    pending.delete(backupUuid);
};

export const failDelete = (backupUuid: string, message: string): void => {
    const entry = pending.get(backupUuid);
    if (!entry) return;
    toast.error(message, { id: entry.toastId });
    pending.delete(backupUuid);
};

export const cancelTrack = (backupUuid: string): void => {
    pending.delete(backupUuid);
};
