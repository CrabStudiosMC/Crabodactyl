// Modified by Crabodactyl.
import { hashToPath } from '@/helpers';
import { ChevronDown, ChevronUp, FolderOpenFill } from '@gravity-ui/icons';
import { useVirtualizer } from '@tanstack/react-virtual';
import debounce from 'debounce';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

import Can from '@/components/elements/Can';
import { Checkbox } from '@/components/elements/CheckboxNew';
import ErrorBoundary from '@/components/elements/ErrorBoundary';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import { ServerError } from '@/components/elements/ScreenBlock';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import FileManagerBreadcrumbs from '@/components/server/files/FileManagerBreadcrumbs';
import FileManagerStatus from '@/components/server/files/FileManagerStatus';
import FileObjectRow from '@/components/server/files/FileObjectRow';
import MassActionsBar from '@/components/server/files/MassActionsBar';
import NewDirectoryButton from '@/components/server/files/NewDirectoryButton';
import UploadButton from '@/components/server/files/UploadButton';

import { httpErrorToHuman } from '@/api/http';
import { FileObject } from '@/api/server/files/loadDirectory';

import { useStoreActions } from '@/state/hooks';
import { ServerContext } from '@/state/server';

import useFileManagerSwr from '@/plugins/useFileManagerSwr';

import NewFileButton from './NewFileButton';
import { fileSelectionState } from './fileSelectionState';

type SortColumn = 'name' | 'size' | 'modified';
type SortDirection = 'asc' | 'desc';

const sortFiles = (files: FileObject[], column: SortColumn, direction: SortDirection): FileObject[] => {
    const sorted = [...files].sort((a, b) => {
        // Directories always come before files, regardless of sort column.
        if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;

        let cmp = 0;
        if (column === 'name') {
            cmp = a.name.localeCompare(b.name);
        } else if (column === 'size') {
            cmp = (a.size ?? 0) - (b.size ?? 0);
        } else {
            cmp = a.modifiedAt.getTime() - b.modifiedAt.getTime();
        }
        return direction === 'asc' ? cmp : -cmp;
    });
    return sorted.filter((file, index) => index === 0 || file.name !== sorted[index - 1]?.name);
};

const FileManagerContainer = () => {
    const parentRef = useRef<HTMLDivElement | null>(null);

    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const { hash, pathname } = useLocation();
    const { data: files, error, mutate } = useFileManagerSwr();

    const directory = ServerContext.useStoreState((state) => state.files.directory);
    const clearFlashes = useStoreActions((actions) => actions.flashes.clearFlashes);
    const setDirectory = ServerContext.useStoreActions((actions) => actions.files.setDirectory);

    const setSelectedFiles = ServerContext.useStoreActions((actions) => actions.files.setSelectedFiles);
    const selectedFilesLength = ServerContext.useStoreState((state) => state.files.selectedFiles.length);

    const searchInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        clearFlashes('files');
        setSelectedFiles([]);
        setDirectory(hashToPath(hash));
    }, [hash]);

    useEffect(() => {
        mutate();
    }, [directory]);

    // Ctrl/Cmd+F focuses the file search field instead of opening the
    // browser's native find dialog (which can't see our virtualized rows).
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                const el = searchInputRef.current;
                if (el) {
                    e.preventDefault();
                    el.focus();
                    el.select();
                }
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, []);

    const onSelectAllClick = () => {
        console.log('files', files);
        setSelectedFiles(
            selectedFilesLength === (files?.length === 0 ? -1 : files?.length)
                ? []
                : files?.map((file) => file.name) || [],
        );
    };

    const [searchTerm, setSearchTerm] = useState('');
    const debouncedSearchTerm = debounce(setSearchTerm, 50);

    const [sortColumn, setSortColumn] = useState<SortColumn>('name');
    const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

    const handleSort = (column: SortColumn) => {
        if (sortColumn === column) {
            setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortColumn(column);
            setSortDirection('asc');
        }
    };

    const filesArray = sortFiles(files ?? [], sortColumn, sortDirection).filter((file) =>
        file.name.toLowerCase().includes(searchTerm.toLowerCase()),
    );

    // Mirror the currently visible (sorted + filtered) order into the shared
    // selection state so shift-click in SelectFileCheckbox can compute a range.
    useEffect(() => {
        fileSelectionState.orderedNames = filesArray.map((f) => f.name);
    }, [filesArray]);

    // Reset the shift-click anchor whenever the current directory changes,
    // otherwise an anchor from a previous folder would still be applied.
    useEffect(() => {
        fileSelectionState.anchor = null;
    }, [directory]);

    const sortIcon = (column: SortColumn) =>
        sortColumn === column ? (
            sortDirection === 'asc' ? (
                <ChevronUp width={12} height={12} className='ml-1 flex-none' />
            ) : (
                <ChevronDown width={12} height={12} className='ml-1 flex-none' />
            )
        ) : null;

    useEffect(() => {
        setSearchTerm('');

        // Clean imput using a reference
        if (searchInputRef.current) {
            searchInputRef.current.value = '';
        }
    }, [hash, pathname, directory]);
    const rowVirtualizer = useVirtualizer({
        // count: 10000,
        count: filesArray.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 54,
        // scrollMargin: 54,
    });

    if (error) {
        return <ServerError title={'Something went wrong.'} message={httpErrorToHuman(error)} />;
    }

    return (
        <ServerContentBlock className='p-0!' title={'File Manager'} showFlashKey={'files'}>
            <div className='px-2 sm:px-14 pt-2 h-full sm:pt-14'>
                <ErrorBoundary>
                    <MainPageHeader
                        direction='column'
                        title={'Files'}
                        titleChildren={
                            <Can action={'file.create'}>
                                <div className='flex flex-row gap-1'>
                                    <FileManagerStatus />
                                    <NewDirectoryButton />
                                    <NewFileButton id={id} />
                                    <UploadButton />
                                </div>
                            </Can>
                        }
                    >
                        <p className='text-sm text-neutral-400 leading-relaxed'>
                            Manage your server files and directories. Upload, download, edit, and organize your
                            server&apos;s file system with our integrated file manager.
                        </p>
                    </MainPageHeader>
                </ErrorBoundary>
            </div>
            {!files ? null : (
                <>
                    <>
                        <div
                            data-pyro-file-manager-files
                            className='border-[1px] border-[#ffffff12] rounded-xl sm:ml-12 sm:mr-12 mx-2 bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)] overflow-hidden'
                        >
                            {/* Breadcrumb + search header */}
                            <div className='flex items-center gap-3 px-3 py-2 border-b border-[#ffffff08]'>
                                <div className='flex-1 min-w-0'>
                                    <FileManagerBreadcrumbs
                                        renderLeft={
                                            <FolderOpenFill
                                                width={18}
                                                height={18}
                                                fill='currentColor'
                                                className='ml-3 mr-4 text-zinc-400 flex-none'
                                            />
                                        }
                                    />
                                </div>
                                <div className='relative flex-shrink-0 w-48 sm:w-64'>
                                    <div className='absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none'>
                                        <svg
                                            xmlns='http://www.w3.org/2000/svg'
                                            fill='none'
                                            viewBox='0 0 24 24'
                                            strokeWidth={1.5}
                                            stroke='currentColor'
                                            className='w-4 h-4 opacity-40'
                                        >
                                            <path
                                                strokeLinecap='round'
                                                strokeLinejoin='round'
                                                d='m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z'
                                            />
                                        </svg>
                                    </div>
                                    <input
                                        ref={searchInputRef}
                                        className='pl-9 pr-3 py-1.5 w-full rounded-md bg-[#ffffff0f] text-sm outline-none focus:bg-[#ffffff15] transition-colors'
                                        type='text'
                                        placeholder='Search...'
                                        onChange={(event) => debouncedSearchTerm(event.target.value)}
                                    />
                                </div>
                            </div>

                            {/* Scrollable file table */}
                            <div ref={parentRef} className='px-1 max-h-screen overflow-auto [scrollbar-gutter:stable]'>
                                <div className='sticky top-0 z-10 flex items-center w-full mb-1 px-1 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                                    <Checkbox
                                        className='ml-4 flex-none'
                                        checked={selectedFilesLength === (files?.length === 0 ? -1 : files?.length)}
                                        onCheckedChange={() => onSelectAllClick()}
                                    />
                                    <div className='flex flex-1 items-center pl-7 pr-4'>
                                        <button
                                            type='button'
                                            onClick={() => handleSort('name')}
                                            className='flex flex-1 items-center text-left truncate uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                        >
                                            Name
                                            {sortIcon('name')}
                                        </button>
                                        <button
                                            type='button'
                                            onClick={() => handleSort('size')}
                                            className='w-1/6 mr-4 hidden sm:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                        >
                                            Size
                                            {sortIcon('size')}
                                        </button>
                                        <button
                                            type='button'
                                            onClick={() => handleSort('modified')}
                                            className='w-1/5 mr-4 hidden md:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                        >
                                            Modified At
                                            {sortIcon('modified')}
                                        </button>
                                    </div>
                                    {/* spacer to match per-row three-dots menu button */}
                                    <div className='flex-none w-10' aria-hidden />
                                </div>
                                {filesArray.length === 0 ? (
                                    <p className='text-sm text-zinc-500 italic text-center py-12'>
                                        {files.length === 0 ? 'This folder is empty.' : 'No files match your search.'}
                                    </p>
                                ) : (
                                    <div
                                        className='w-full overflow-hidden rounded-lg gap-0.5 flex flex-col'
                                        style={{
                                            height: `${rowVirtualizer.getTotalSize()}px`,
                                            width: '100%',
                                            position: 'relative',
                                        }}
                                    >
                                        {rowVirtualizer.getVirtualItems().map((item) => {
                                            if (filesArray[item.index] !== undefined) {
                                                return (
                                                    <div
                                                        key={item.key}
                                                        className='w-full absolute left-0 top-0 pb-1'
                                                        style={{
                                                            height: `${item.size}px`,
                                                            transform: `translateY(${item.start}px)`,
                                                        }}
                                                    >
                                                        <FileObjectRow
                                                            // @ts-expect-error - Legacy type suppression
                                                            file={filesArray[item.index]}
                                                            key={filesArray[item.index]?.name}
                                                            isFirst={item.index === 0}
                                                            isLast={item.index === filesArray.length - 1}
                                                        />
                                                    </div>
                                                );
                                            }
                                            return <></>;
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                        <MassActionsBar />
                    </>
                </>
            )}
        </ServerContentBlock>
    );
};

export default FileManagerContainer;
