// Modified by Crabodactyl.
import {
    ArrowDownToLine,
    ArrowUpRightFromSquare,
    ArrowsRotateRight,
    ChevronDown,
    CircleCheck,
} from '@gravity-ui/icons';
import { useRef, useState } from 'react';

import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';

import VersionPickerModal from './VersionPickerModal';
import { Mod } from './config';
import { useInstalledState } from './installedState';
import { ModrinthVersion, useInstallMod } from './useInstallMod';

interface ModCardProps {
    mod: Mod;
}

const formatDownloads = (num: number): string => {
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return String(num);
};

export const ModCard = ({ mod }: ModCardProps) => {
    const { install, installing } = useInstallMod();
    const { installed, refresh } = useInstalledState();
    const isInstalling = !!installing[mod.id];
    const [pickerOpen, setPickerOpen] = useState(false);
    const [conflict, setConflict] = useState<string[] | null>(null);
    const resolveRef = useRef<((ok: boolean) => void) | null>(null);

    const installedState = installed[mod.id];
    const isInstalled = !!installedState;
    const update = installedState?.update ?? null;

    const confirmReplace = (existing: string[]): Promise<boolean> => {
        return new Promise((resolve) => {
            resolveRef.current = resolve;
            setConflict(existing);
        });
    };

    const closeConflict = (ok: boolean) => {
        const r = resolveRef.current;
        resolveRef.current = null;
        setConflict(null);
        r?.(ok);
    };

    const handleInstall = async (version?: ModrinthVersion) => {
        const ok = await install(mod.id, mod.title, {
            version,
            confirmReplace,
            iconUrl: mod.icon_url,
            replaceFiles: installedState?.filenames ?? [],
        });
        if (ok) await refresh();
    };

    const handleUpdate = async () => {
        if (!update) return;
        const ok = await install(mod.id, mod.title, {
            version: update,
            iconUrl: mod.icon_url,
            autoReplace: true,
            replaceFiles: installedState?.filenames ?? [],
        });
        if (ok) await refresh();
    };

    return (
        <>
            <div className='group flex items-start gap-4 px-4 py-4 hover:bg-[#ffffff04] transition-colors'>
                <div className='shrink-0'>
                    {mod.icon_url ? (
                        <img
                            src={mod.icon_url}
                            alt=''
                            className='w-14 h-14 rounded-lg border border-[#ffffff12] object-cover bg-[#ffffff05]'
                        />
                    ) : (
                        <div className='w-14 h-14 rounded-lg border border-[#ffffff12] bg-[#ffffff05] flex items-center justify-center text-zinc-500 text-xs'>
                            ?
                        </div>
                    )}
                </div>

                <div className='flex-1 min-w-0'>
                    <div className='flex items-baseline gap-2'>
                        <a
                            href={`https://modrinth.com/mod/${mod.slug || mod.id}`}
                            target='_blank'
                            rel='noopener noreferrer'
                            className='text-sm font-semibold text-zinc-100 hover:text-brand transition-colors truncate'
                        >
                            {mod.title}
                        </a>
                        <span className='text-xs text-zinc-500 shrink-0'>by {mod.author}</span>
                    </div>

                    {mod.description && (
                        <p className='mt-1 text-xs text-zinc-400 line-clamp-2 leading-relaxed'>{mod.description}</p>
                    )}

                    <div className='mt-2 flex items-center gap-4 text-[11px] text-zinc-500'>
                        <span className='inline-flex items-center gap-1'>
                            <ArrowDownToLine width={12} height={12} fill='currentColor' />
                            {formatDownloads(mod.downloads)}
                        </span>
                        {mod.latest_version && <span className='font-mono text-zinc-400'>v{mod.latest_version}</span>}
                        <a
                            href={`https://modrinth.com/mod/${mod.slug || mod.id}`}
                            target='_blank'
                            rel='noopener noreferrer'
                            className='inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-300 transition-colors'
                        >
                            Modrinth
                            <ArrowUpRightFromSquare width={10} height={10} fill='currentColor' />
                        </a>
                    </div>
                </div>

                <div className='shrink-0 self-center inline-flex rounded-lg overflow-hidden border border-[#ffffff15]'>
                    {installedState?.pendingUpdate ? (
                        <span
                            title='This update will be applied at the next server start'
                            className='inline-flex items-center px-3 py-1.5 text-sm font-medium text-amber-300 bg-[#ffffff08]'
                        >
                            Awaiting restart
                        </span>
                    ) : update ? (
                        <button
                            type='button'
                            onClick={() => void handleUpdate()}
                            disabled={isInstalling}
                            title={`Update to ${update.version_number}`}
                            className='inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-zinc-200 bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'
                        >
                            {isInstalling ? (
                                <Spinner size='small' />
                            ) : (
                                <ArrowsRotateRight
                                    width={14}
                                    height={14}
                                    fill='currentColor'
                                    className='text-amber-300'
                                />
                            )}
                            {isInstalling ? 'Updating…' : 'Update'}
                        </button>
                    ) : isInstalled ? (
                        <button
                            type='button'
                            disabled
                            title='Already installed'
                            className='inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-zinc-500 bg-[#ffffff08] cursor-not-allowed'
                        >
                            {isInstalling ? (
                                <Spinner size='small' />
                            ) : (
                                <CircleCheck
                                    width={14}
                                    height={14}
                                    fill='currentColor'
                                    className='text-emerald-500/80'
                                />
                            )}
                            {isInstalling ? 'Installing…' : 'Installed'}
                        </button>
                    ) : (
                        <button
                            type='button'
                            onClick={() => void handleInstall()}
                            disabled={isInstalling}
                            className='inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-zinc-200 bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'
                        >
                            {isInstalling ? (
                                <Spinner size='small' />
                            ) : (
                                <ArrowDownToLine width={14} height={14} fill='currentColor' />
                            )}
                            {isInstalling ? 'Installing…' : 'Install'}
                        </button>
                    )}
                    <button
                        type='button'
                        onClick={() => setPickerOpen(true)}
                        disabled={isInstalling}
                        title='Pick a version'
                        aria-label='Pick a version'
                        className='px-1.5 text-zinc-300 bg-[#ffffff0d] hover:bg-[#ffffff14] transition-colors cursor-pointer border-l border-[#ffffff15] disabled:opacity-60 disabled:cursor-not-allowed'
                    >
                        <ChevronDown width={14} height={14} fill='currentColor' />
                    </button>
                </div>
            </div>

            {pickerOpen && (
                <VersionPickerModal
                    mod={mod}
                    onClose={() => setPickerOpen(false)}
                    onPick={(v) => {
                        setPickerOpen(false);
                        void handleInstall(v);
                    }}
                />
            )}

            <Dialog.Confirm
                open={conflict !== null}
                onClose={() => closeConflict(false)}
                onConfirmed={() => closeConflict(true)}
                title='Replace existing files?'
                confirm='Replace'
            >
                <div className='space-y-3'>
                    <p className='text-sm text-zinc-300'>These files look like older versions of {mod.title}:</p>
                    <ul className='text-xs text-zinc-400 font-mono bg-[#ffffff05] border border-[#ffffff12] rounded-lg p-3 max-h-40 overflow-y-auto space-y-1'>
                        {conflict?.map((f) => (
                            <li key={f} className='truncate'>
                                {f}
                            </li>
                        ))}
                    </ul>
                    <p className='text-sm text-zinc-300'>Install the selected version?</p>
                </div>
            </Dialog.Confirm>
        </>
    );
};
