import { ArrowsRotateRight, Box, CircleCheck, CircleQuestion } from '@gravity-ui/icons';

import Spinner from '@/components/elements/Spinner';

import type { ModrinthVersion } from './useInstallMod';

export interface InstalledRow {
    /** Unique key for React — server-root-relative path. */
    path: string;
    directory: string;
    filename: string;
    name: string;
    iconUrl: string | null;
    /** Modrinth project id, when the jar could be identified. */
    projectId: string | null;
    /** Current installed version number (display), when known. */
    currentVersionNumber: string | null;
    /** The newer version to install, present only when an update is available. */
    update: ModrinthVersion | null;
    /** True when the jar isn't backed by a known Modrinth project. */
    unmanaged: boolean;
    pendingUpdate?: boolean;
}

interface Props {
    row: InstalledRow;
    updating: boolean;
    onUpdate: (row: InstalledRow) => void;
}

const InstalledModRow = ({ row, updating, onUpdate }: Props) => {
    const hasUpdate = row.update !== null;

    return (
        <div className='group flex items-center gap-3 px-4 py-2 hover:bg-[#ffffff04] transition-colors'>
            {row.iconUrl ? (
                <img
                    src={row.iconUrl}
                    alt=''
                    className='shrink-0 w-8 h-8 rounded-md border border-[#ffffff12] object-cover bg-[#ffffff05]'
                />
            ) : (
                <div className='shrink-0 w-8 h-8 rounded-md border border-[#ffffff12] bg-[#ffffff05] flex items-center justify-center text-zinc-500'>
                    <Box width={15} height={15} fill='currentColor' />
                </div>
            )}

            <span className='shrink-0 max-w-[45%] truncate text-sm font-medium text-zinc-100'>{row.name}</span>
            {row.currentVersionNumber && (
                <span className='shrink-0 font-mono text-[11px] text-zinc-500'>v{row.currentVersionNumber}</span>
            )}
            <span className='flex-1 min-w-0 truncate font-mono text-[11px] text-zinc-600'>
                {row.directory}/{row.filename}
            </span>

            <div className='shrink-0 flex items-center gap-2'>
                {row.pendingUpdate ? (
                    <span
                        className='text-xs text-amber-300'
                        title='This update will be applied at the next server start'
                    >
                        Awaiting restart
                    </span>
                ) : row.unmanaged ? (
                    <span className='text-zinc-500' title='Not tracked by Modrinth'>
                        <CircleQuestion width={15} height={15} fill='currentColor' />
                    </span>
                ) : hasUpdate ? (
                    <>
                        <span className='hidden sm:inline font-mono text-[11px] text-amber-300'>
                            → {row.update?.version_number}
                        </span>
                        <button
                            type='button'
                            onClick={() => onUpdate(row)}
                            disabled={updating}
                            className='inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-400/30 text-xs font-medium text-amber-200 bg-amber-400/10 hover:bg-amber-400/20 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'
                        >
                            {updating ? (
                                <Spinner size='small' />
                            ) : (
                                <ArrowsRotateRight width={13} height={13} fill='currentColor' />
                            )}
                            {updating ? 'Updating…' : 'Update'}
                        </button>
                    </>
                ) : (
                    <span className='text-emerald-500/80' title='Up to date'>
                        <CircleCheck width={15} height={15} fill='currentColor' />
                    </span>
                )}
            </div>
        </div>
    );
};

export default InstalledModRow;
