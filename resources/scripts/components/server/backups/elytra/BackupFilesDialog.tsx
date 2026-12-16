import {
    Archive,
    ArrowDownToLine,
    ChevronLeft,
    ChevronRight,
    File,
    FolderFill,
    FolderOpen,
    House,
    Xmark,
} from '@gravity-ui/icons';
import { useState } from 'react';
import { toast } from 'sonner';
import useSWR from 'swr';

import ActionButton from '@/components/elements/ActionButton';
import { Checkbox } from '@/components/elements/CheckboxNew';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';

import { bytesToString } from '@/lib/formatters';

import { httpErrorToHuman } from '@/api/http';
import { downloadBackupFiles, listBackupFiles } from '@/api/server/backups';
import { ServerBackup } from '@/api/server/types';

interface Props {
    server: string;
    backup: Pick<ServerBackup, 'uuid' | 'name'>;
    onClose: () => void;
}

const selectionLimit = 100;
const pageSize = selectionLimit;
const iconButton =
    'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-default disabled:opacity-40';

export default function BackupFilesDialog({ server, backup, onClose }: Props) {
    const [directory, setDirectory] = useState('');
    const [page, setPage] = useState(0);
    const [selected, setSelected] = useState<string[]>([]);
    const [review, setReview] = useState(false);
    const [pending, setPending] = useState<string | null>(null);
    const { data, error, mutate } = useSWR(
        ['backup:files', server, backup.uuid, directory],
        () => listBackupFiles(server, backup.uuid, directory),
        { revalidateOnFocus: false, shouldRetryOnError: false },
    );

    const parts = directory.split('/').filter(Boolean);
    const parent = parts.slice(0, -1).join('/');
    const included = selected.some((path) => directory === path || directory.startsWith(path + '/'));
    const entries = data?.slice(page * pageSize, (page + 1) * pageSize) ?? [];
    const currentPaths = entries.map(({ name }) => (directory ? `${directory}/${name}` : name));
    const downloadLabel =
        selected.length > 1
            ? 'Download archive'
            : !selected.length && directory
              ? 'Download folder'
              : 'Download selected';
    const allChecked = currentPaths.length > 0 && currentPaths.every((path) => selected.includes(path));

    const open = (path: string) => {
        setPage(0);
        setDirectory(path);
    };

    const toggle = (paths: string[], checked: boolean) => {
        // A selected folder already covers everything beneath it.
        const remaining = selected.filter(
            (item) => !paths.some((path) => item === path || item.startsWith(path + '/')),
        );
        const next = checked ? [...remaining, ...paths] : remaining;
        if (next.length > selectionLimit) {
            toast.error(`Select up to ${selectionLimit} items at a time. Each folder counts as one item.`);
            return;
        }
        setSelected(next);
        if (!next.length) setReview(false);
    };

    const download = async (paths: string[], key: string) => {
        setPending(key);
        try {
            await downloadBackupFiles(server, backup.uuid, paths);
            toast.info('Preparing download…');
        } catch (error) {
            toast.error(httpErrorToHuman(error));
        } finally {
            setPending(null);
        }
    };

    return (
        <Dialog open onClose={onClose} title='Backup files' panelClassName='max-w-2xl!'>
            <div className='mb-5 flex items-center gap-2 text-sm text-zinc-400'>
                <Archive className='shrink-0' />
                <span className='truncate' title={backup.name}>
                    {backup.name}
                </span>
            </div>
            <div className='overflow-hidden rounded-xl border border-white/10 bg-black/20'>
                <div className='flex h-12 items-center gap-2 border-b border-white/10 bg-white/5 px-3 text-sm'>
                    {review ? (
                        <button
                            className='flex cursor-pointer items-center gap-2 hover:text-white'
                            onClick={() => setReview(false)}
                        >
                            <ChevronLeft /> Back to files
                        </button>
                    ) : (
                        <>
                            <Checkbox
                                aria-label='Select all on this page'
                                disabled={!entries.length || included}
                                checked={included || allChecked}
                                onCheckedChange={() => toggle(currentPaths, !allChecked)}
                                title='Select all on this page'
                                className='mr-1 cursor-pointer border-white/30'
                            />
                            <nav
                                aria-label='Backup path'
                                className='flex min-w-0 flex-1 items-center gap-1.5 text-zinc-400'
                            >
                                <button
                                    className='flex shrink-0 items-center gap-2 py-2 enabled:cursor-pointer hover:text-white disabled:text-white'
                                    disabled={!directory}
                                    onClick={() => open('')}
                                    aria-label='Backup root'
                                >
                                    <House /> <span className={directory ? 'hidden sm:inline' : ''}>Root</span>
                                </button>
                                {parts.length > 2 && <span>…</span>}
                                {parent && (
                                    <>
                                        <ChevronRight className='shrink-0 text-zinc-600' />
                                        <button
                                            className='max-w-[32%] cursor-pointer truncate py-2 hover:text-white'
                                            title={parent}
                                            onClick={() => open(parent)}
                                        >
                                            {parts.at(-2)}
                                        </button>
                                    </>
                                )}
                                {directory && (
                                    <>
                                        <ChevronRight className='shrink-0 text-zinc-600' />
                                        <span
                                            className='truncate font-medium text-zinc-100'
                                            title={directory}
                                            aria-current='page'
                                        >
                                            {parts.at(-1)}
                                        </span>
                                    </>
                                )}
                            </nav>
                            {data && data.length > pageSize ? (
                                <div className='flex items-center text-xs text-zinc-300'>
                                    <button
                                        className={iconButton}
                                        aria-label='Previous page'
                                        disabled={!page}
                                        onClick={() => setPage(page - 1)}
                                    >
                                        <ChevronLeft />
                                    </button>
                                    {page + 1}/{Math.ceil(data.length / pageSize)}
                                    <button
                                        className={iconButton}
                                        aria-label='Next page'
                                        disabled={(page + 1) * pageSize >= data.length}
                                        onClick={() => setPage(page + 1)}
                                    >
                                        <ChevronRight />
                                    </button>
                                </div>
                            ) : (
                                data && (
                                    <span className='shrink-0 text-xs text-zinc-400'>
                                        {data.length} {data.length === 1 ? 'item' : 'items'}
                                    </span>
                                )
                            )}
                        </>
                    )}
                </div>
                <div
                    key={review ? 'review' : directory + ':' + page}
                    className='h-[clamp(9rem,calc(70dvh_-_16rem),22rem)] sm:h-[clamp(9rem,calc(70dvh_-_14rem),22rem)] overflow-y-auto overscroll-contain text-sm'
                >
                    {review ? (
                        <ul className='divide-y divide-white/5'>
                            {selected.map((path) => (
                                <li key={path} className='flex items-center gap-3 px-3 py-1.5'>
                                    <span className='flex-1 break-all'>{path}</span>
                                    <button
                                        className={iconButton}
                                        aria-label={`Remove ${path}`}
                                        onClick={() => toggle([path], false)}
                                    >
                                        <Xmark />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : error || !data || !data.length ? (
                        <div
                            className='flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-zinc-400'
                            role='status'
                        >
                            {error ? (
                                <>
                                    <p>{httpErrorToHuman(error)}</p>
                                    <ActionButton size='sm' variant='secondary' onClick={() => mutate()}>
                                        Retry
                                    </ActionButton>
                                </>
                            ) : !data ? (
                                <Spinner />
                            ) : (
                                <>
                                    <FolderOpen width={28} height={28} />
                                    No downloadable items here
                                </>
                            )}
                        </div>
                    ) : (
                        <ul className='divide-y divide-white/5'>
                            {entries.map((entry, index) => {
                                const path = currentPaths[index]!;
                                const folder = entry.type === 'dir';
                                const checked = included || selected.includes(path);
                                return (
                                    <li
                                        key={path}
                                        className={`flex items-center gap-3 px-3 py-1 transition-colors ${checked ? 'bg-brand/10' : 'hover:bg-white/5'}`}
                                    >
                                        <Checkbox
                                            aria-label={`Select ${entry.name}`}
                                            className='cursor-pointer border-white/30'
                                            checked={checked}
                                            disabled={included}
                                            onCheckedChange={() => toggle([path], !checked)}
                                        />
                                        <button
                                            className='flex min-w-0 flex-1 items-center gap-2.5 py-2.5 text-left text-zinc-100 enabled:cursor-pointer'
                                            disabled={!folder && included}
                                            title={entry.name}
                                            onClick={() => (folder ? open(path) : toggle([path], !checked))}
                                        >
                                            {folder ? (
                                                <FolderFill
                                                    width={20}
                                                    height={20}
                                                    className='shrink-0 text-amber-400'
                                                />
                                            ) : (
                                                <File width={20} height={20} className='shrink-0 text-zinc-400' />
                                            )}
                                            {folder ? (
                                                <>
                                                    <span className='break-all sm:truncate'>{entry.name}</span>
                                                    <ChevronRight width={14} className='shrink-0 text-zinc-500' />
                                                </>
                                            ) : (
                                                <span className='flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2'>
                                                    <span className='break-all sm:truncate'>{entry.name}</span>
                                                    <span className='shrink-0 text-xs tabular-nums text-zinc-400 sm:ml-auto'>
                                                        {bytesToString(entry.size)}
                                                    </span>
                                                </span>
                                            )}
                                        </button>
                                        <button
                                            className={iconButton}
                                            title={folder ? 'Download folder as .tar.gz' : 'Download file'}
                                            aria-label={`Download ${entry.name}`}
                                            disabled={pending !== null}
                                            onClick={() => download([path], path)}
                                        >
                                            {pending === path ? (
                                                <Spinner size='small' />
                                            ) : (
                                                <ArrowDownToLine width={18} height={18} />
                                            )}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </div>
            <div className='mt-4 flex flex-wrap items-center justify-between gap-3'>
                {selected.length ? (
                    <div className='flex items-center gap-3 text-sm max-sm:w-full'>
                        <span aria-live='polite' className='font-medium text-zinc-100'>
                            {selected.length} selected
                        </span>
                        {!review && (
                            <button
                                className='cursor-pointer text-orange-300 hover:underline'
                                onClick={() => setReview(true)}
                            >
                                Review
                            </button>
                        )}
                        <button
                            className='cursor-pointer text-zinc-400 hover:text-white max-sm:ml-auto'
                            onClick={() => toggle(selected, false)}
                        >
                            Clear
                        </button>
                    </div>
                ) : (
                    <span className='text-xs text-zinc-400'>Folders download as .tar.gz archives.</span>
                )}
                <ActionButton
                    className='gap-2 max-sm:w-full'
                    disabled={pending !== null || (!selected.length && (!directory || !data || !!error))}
                    onClick={() => download(selected.length ? selected : [directory], '')}
                >
                    {pending === '' ? <Spinner size='small' isWhite /> : <ArrowDownToLine />}
                    {downloadLabel}
                </ActionButton>
            </div>
        </Dialog>
    );
}
