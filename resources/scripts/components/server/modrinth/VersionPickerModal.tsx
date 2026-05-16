import { formatDistanceToNow } from 'date-fns';
import { useEffect, useMemo, useState } from 'react';

import ActionButton from '@/components/elements/ActionButton';
import Modal from '@/components/elements/Modal';

import { Mod, ModrinthService } from './config';
import { useInstallMod, ModrinthVersion } from './useInstallMod';

interface Props {
    mod: Mod;
    onClose: () => void;
    onPick: (version: ModrinthVersion) => void;
}

const formatSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
};

const typeStyles: Record<string, string> = {
    release: 'bg-green-500/15 border-green-500/30 text-green-300',
    beta: 'bg-yellow-500/15 border-yellow-500/30 text-yellow-300',
    alpha: 'bg-orange-500/15 border-orange-500/30 text-orange-300',
};

const VersionPickerModal = ({ mod, onClose, onPick }: Props) => {
    const { autoLoaders, autoVersion } = useInstallMod();
    const [versions, setVersions] = useState<ModrinthVersion[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(false);
    const [query, setQuery] = useState('');

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        (async () => {
            try {
                const data = await ModrinthService.fetchProjectVersions(mod.id);
                if (cancelled) return;
                setVersions(data as ModrinthVersion[]);
            } catch (err) {
                if (cancelled) return;
                setError(err instanceof Error ? err.message : 'Failed to load versions');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [mod.id]);

    const filtered = useMemo(() => {
        let list = versions;
        if (!showAll) {
            list = list.filter((v) => {
                const loaderOk = autoLoaders.length === 0 || v.loaders.some((l) => autoLoaders.includes(l));
                const versionOk = !autoVersion || v.game_versions.includes(autoVersion);
                return loaderOk && versionOk;
            });
        }
        if (query) {
            const q = query.toLowerCase();
            list = list.filter(
                (v) =>
                    v.version_number.toLowerCase().includes(q) ||
                    v.name.toLowerCase().includes(q) ||
                    v.game_versions.some((g) => g.toLowerCase().includes(q)) ||
                    v.loaders.some((l) => l.toLowerCase().includes(q)),
            );
        }
        // Dedupe by version_number — some authors upload one Modrinth version
        // per loader, which looks like duplicates to the user. Keep the first
        // (newest by date_published) and merge loaders/game_versions for display.
        const seen = new Map<string, ModrinthVersion>();
        for (const v of list) {
            const existing = seen.get(v.version_number);
            if (!existing) {
                seen.set(v.version_number, v);
            } else {
                seen.set(v.version_number, {
                    ...existing,
                    loaders: Array.from(new Set([...existing.loaders, ...v.loaders])),
                    game_versions: Array.from(new Set([...existing.game_versions, ...v.game_versions])),
                });
            }
        }
        return Array.from(seen.values());
    }, [versions, showAll, query, autoLoaders, autoVersion]);

    return (
        <Modal visible onDismissed={onClose} title={`Install version — ${mod.title}`}>
            <div className='w-full space-y-3'>
                <div className='flex items-center gap-2'>
                    <input
                        type='text'
                        autoFocus
                        placeholder='Filter by version, loader, or MC version…'
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        className='flex-1 px-3 py-2 rounded-lg bg-[#ffffff0d] border border-[#ffffff15] text-sm text-zinc-100 placeholder-zinc-500 focus:outline-hidden focus:border-brand transition-colors'
                    />
                    <label className='inline-flex items-center gap-1.5 text-xs text-zinc-400 select-none cursor-pointer'>
                        <input
                            type='checkbox'
                            checked={showAll}
                            onChange={(e) => setShowAll(e.target.checked)}
                            className='cursor-pointer accent-brand'
                        />
                        Show all
                    </label>
                </div>

                {loading ? (
                    <div className='flex items-center justify-center py-10'>
                        <div className='animate-spin rounded-full h-6 w-6 border-2 border-zinc-700 border-t-brand'></div>
                    </div>
                ) : error ? (
                    <p className='text-sm text-red-400 py-6 text-center'>{error}</p>
                ) : filtered.length === 0 ? (
                    <p className='text-sm text-zinc-500 py-6 text-center'>
                        {showAll ? 'No versions match your filter' : 'No compatible versions — toggle "Show all"'}
                    </p>
                ) : (
                    <div className='max-h-[420px] overflow-y-auto rounded-lg border border-[#ffffff12] divide-y divide-[#ffffff08]'>
                        {filtered.map((v) => {
                            const file = v.files.find((f) => f.primary) || v.files[0];
                            return (
                                <button
                                    key={v.id}
                                    type='button'
                                    onClick={() => onPick(v)}
                                    className='w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-[#ffffff05] transition-colors cursor-pointer'
                                >
                                    <div className='flex-1 min-w-0'>
                                        <div className='flex items-center gap-2'>
                                            <span className='text-sm font-medium text-zinc-100 font-mono'>
                                                {v.version_number}
                                            </span>
                                            <span
                                                className={`text-[10px] px-1.5 py-0.5 rounded font-medium border ${typeStyles[v.version_type] || typeStyles.release}`}
                                            >
                                                {v.version_type}
                                            </span>
                                        </div>
                                        <p className='text-[11px] text-zinc-500 mt-0.5 truncate'>{v.name}</p>
                                        <div className='text-[11px] text-zinc-500 mt-1 flex flex-wrap gap-x-3'>
                                            <span>{v.loaders.join(', ')}</span>
                                            <span>
                                                MC {v.game_versions.slice(0, 4).join(', ')}
                                                {v.game_versions.length > 4 ? '…' : ''}
                                            </span>
                                            {file?.size ? <span>{formatSize(file.size)}</span> : null}
                                        </div>
                                    </div>
                                    <span className='shrink-0 text-[11px] text-zinc-500 mt-0.5'>
                                        {formatDistanceToNow(new Date(v.date_published), { addSuffix: true })}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className='flex justify-end pb-6 pt-1'>
                    <ActionButton variant='secondary' onClick={onClose}>
                        Cancel
                    </ActionButton>
                </div>
            </div>
        </Modal>
    );
};

export default VersionPickerModal;
