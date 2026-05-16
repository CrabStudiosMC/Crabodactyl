// Tracks the in-flight prune toast for a server so the loading toast
// shown when the user clicks "Prune Repository" only transitions to
// success once the daemon reports the prune is done via websocket.
// Keyed by server UUID because only one prune runs per server at a time
// (elytra acquires the backup lock for the duration).
import { toast } from 'sonner';

interface Pending {
    toastId: string | number;
}

const pending = new Map<string, Pending>();

export const trackPrune = (serverUuid: string, toastId: string | number): void => {
    pending.set(serverUuid, { toastId });
};

export const completePrune = (serverUuid: string, message = 'Repository pruned'): void => {
    const entry = pending.get(serverUuid);
    if (!entry) return;
    toast.success(message, { id: entry.toastId });
    pending.delete(serverUuid);
};

export const failPrune = (serverUuid: string, message: string): void => {
    const entry = pending.get(serverUuid);
    if (!entry) return;
    toast.error(message, { id: entry.toastId });
    pending.delete(serverUuid);
};

export const cancelPruneTrack = (serverUuid: string): void => {
    pending.delete(serverUuid);
};
