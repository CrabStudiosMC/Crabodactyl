// Modified by Crabodactyl.
import { hashToPath, joinServerPath } from '@/helpers';
import { ChevronDown, ChevronUp, FolderOpenFill, LayoutColumns3, Sliders } from '@gravity-ui/icons';
import { useVirtualizer } from '@tanstack/react-virtual';
import debounce from 'debounce';
import { OverlayScrollbarsComponent, OverlayScrollbarsComponentRef } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';

import Can from '@/components/elements/Can';
import { Checkbox } from '@/components/elements/CheckboxNew';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import ErrorBoundary from '@/components/elements/ErrorBoundary';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import { ServerError } from '@/components/elements/ScreenBlock';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import { Dialog } from '@/components/elements/dialog';
import AdvancedFileSearch, { AdvancedSearchView } from '@/components/server/files/AdvancedFileSearch';
import FileManagerBreadcrumbs from '@/components/server/files/FileManagerBreadcrumbs';
import FileObjectRow from '@/components/server/files/FileObjectRow';
import FileSearchResults from '@/components/server/files/FileSearchResults';
import MassActionsBar from '@/components/server/files/MassActionsBar';
import NewDirectoryButton from '@/components/server/files/NewDirectoryButton';
import UploadButton from '@/components/server/files/UploadButton';

import { httpErrorToHuman } from '@/api/http';
import copyFile from '@/api/server/files/copyFile';
import { FileObject } from '@/api/server/files/loadDirectory';
import renameFiles from '@/api/server/files/renameFiles';
import searchFiles, { FileSearchOptions } from '@/api/server/files/searchFiles';

import { useStoreActions } from '@/state/hooks';
import { ServerContext } from '@/state/server';

import useFileManagerSwr from '@/plugins/useFileManagerSwr';

import NewFileButton from './NewFileButton';
import searchStyles from './advancedSearch.module.css';
import { areAllVisibleFilesSelected, fileSelectionState, toggleVisibleFileSelection } from './fileSelectionState';
import { ToggleableColumn, useColumnVisibility } from './useColumnVisibility';

type SortColumn = 'name' | 'size' | 'modified' | 'created';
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
        } else if (column === 'created') {
            cmp = a.createdAt.getTime() - b.createdAt.getTime();
        } else {
            cmp = a.modifiedAt.getTime() - b.modifiedAt.getTime();
        }
        return direction === 'asc' ? cmp : -cmp;
    });
    return sorted.filter((file, index) => index === 0 || file.name !== sorted[index - 1]?.name);
};

// Labels for the toggleable columns shown in the "Columns" picker.
const COLUMN_LABELS: Record<ToggleableColumn, string> = {
    size: 'Size',
    modified: 'Modified At',
    permissions: 'Permissions',
    created: 'Created At',
    type: 'Type',
};

const COLUMN_OPTIONS = Object.keys(COLUMN_LABELS) as ToggleableColumn[];

const FileManagerContainer = () => {
    const parentRef = useRef<HTMLDivElement | null>(null);
    const osRef = useRef<OverlayScrollbarsComponentRef | null>(null);

    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const { hash, pathname } = useLocation();
    const { data: files, error, mutate } = useFileManagerSwr();

    const directory = ServerContext.useStoreState((state) => state.files.directory);
    const clearFlashes = useStoreActions((actions) => actions.flashes.clearFlashes);
    const setDirectory = ServerContext.useStoreActions((actions) => actions.files.setDirectory);

    const setSelectedFiles = ServerContext.useStoreActions((actions) => actions.files.setSelectedFiles);
    const selectedFiles = ServerContext.useStoreState((state) => state.files.selectedFiles);

    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchTerm, setSearchTerm] = useState('');
    // useMemo so the debounce timer/identity is stable across renders.
    const debouncedSearchTerm = useMemo(() => debounce(setSearchTerm, 50), []);

    const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
    const advancedSearchToggleRef = useRef<HTMLButtonElement>(null);
    const [advancedSearch, setAdvancedSearch] = useState<AdvancedSearchView | null>(null);
    const activeSearch = useRef<AbortController | null>(null);
    const clearAdvancedSearch = useCallback(() => {
        activeSearch.current?.abort();
        activeSearch.current = null;
        setAdvancedSearch(null);
    }, []);

    const closeAdvancedSearch = useCallback(() => {
        clearAdvancedSearch();
        setAdvancedSearchOpen(false);
        advancedSearchToggleRef.current?.focus();
    }, [clearAdvancedSearch]);

    const runAdvancedSearch = useCallback(
        async (options: FileSearchOptions) => {
            if (activeSearch.current) return;
            const controller = new AbortController();
            activeSearch.current = controller;
            setSelectedFiles([]);
            debouncedSearchTerm.clear();
            setSearchTerm('');
            if (searchInputRef.current) searchInputRef.current.value = '';
            setAdvancedSearch({ searching: true, error: null, result: null });
            try {
                const data = await searchFiles(uuid, options, controller.signal);
                if (activeSearch.current === controller && !controller.signal.aborted) {
                    setAdvancedSearch({
                        searching: false,
                        error: null,
                        result: {
                            data,
                            mode: options.mode,
                            query: options.query,
                            matchCase: options.caseSensitive,
                            directory: options.directory,
                        },
                    });
                }
            } catch (error) {
                if (activeSearch.current === controller && !controller.signal.aborted) {
                    setAdvancedSearch({ searching: false, error: httpErrorToHuman(error), result: null });
                }
            } finally {
                if (activeSearch.current === controller) activeSearch.current = null;
            }
        },
        [uuid, setSelectedFiles, debouncedSearchTerm],
    );

    useEffect(() => {
        clearAdvancedSearch();
        setAdvancedSearchOpen(false);
        return () => activeSearch.current?.abort();
    }, [directory, uuid, clearAdvancedSearch]);

    const [sortColumn, setSortColumn] = useState<SortColumn>('name');
    const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

    const { visibleColumns, toggleColumn } = useColumnVisibility();

    // Avoid resorting + refiltering the full directory listing on every render
    // (e.g. each keystroke in the search input rebuilds it ~once now instead of
    // on every parent re-render that bubbles through).
    const filesArray = useMemo(
        () =>
            sortFiles(files ?? [], sortColumn, sortDirection).filter((file) =>
                file.name.toLowerCase().includes(searchTerm.toLowerCase()),
            ),
        [files, sortColumn, sortDirection, searchTerm],
    );
    const visibleFileNames = useMemo(
        () => (advancedSearch ? [] : filesArray.map((file) => file.name)),
        [advancedSearch, filesArray],
    );
    const allVisibleFilesSelected = areAllVisibleFilesSelected(visibleFileNames, selectedFiles);

    useEffect(() => {
        clearFlashes('files');
        setSelectedFiles([]);
        setDirectory(joinServerPath('/', hashToPath(hash)));
    }, [hash]);

    useEffect(() => {
        mutate();
    }, [directory]);

    // Keep file search shortcuts in the file manager, including rows hidden by virtualisation.
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => {
            if (document.querySelector('[role="dialog"]')) return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                if (e.shiftKey) {
                    if (!advancedSearchToggleRef.current) return;
                    e.preventDefault();
                    setAdvancedSearchOpen(true);
                    if (advancedSearchOpen) {
                        const query = document.getElementById('advanced-file-query');
                        query?.focus();
                        query?.scrollIntoView({ block: 'nearest' });
                    } else {
                        advancedSearchToggleRef.current.scrollIntoView({ block: 'center' });
                    }
                    return;
                }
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
    }, [advancedSearchOpen]);

    // In-component clipboard for the Ctrl/Cmd+C/X/V shortcuts below. Lives in
    // a ref because it never affects rendering — it is only read from within
    // the keydown handler.
    const clipboardRef = useRef<{ directory: string; names: string[]; cut: boolean } | null>(null);
    // Guards against a held-down (auto-repeating) shortcut firing the same
    // network operation multiple times before the first one resolves.
    const shortcutBusyRef = useRef(false);

    // Bulk duplicate/paste of more than this many files asks for confirmation
    // first, since it silently creates a copy of every selected file.
    const BULK_CONFIRM_THRESHOLD = 3;
    const [duplicateConfirm, setDuplicateConfirm] = useState<string[] | null>(null);

    // File manager keyboard shortcuts: Ctrl/Cmd+A select all, Ctrl/Cmd+D
    // duplicate, Ctrl/Cmd+C/X copy/cut, Ctrl/Cmd+V paste, Escape deselect.
    // Unlike the Ctrl/Cmd+F effect above this one re-registers whenever its
    // dependencies change so the handler never closes over stale state.
    const duplicateFiles = useCallback(
        async (names: string[]) => {
            if (shortcutBusyRef.current) return;
            shortcutBusyRef.current = true;
            try {
                await Promise.all(names.map((name) => copyFile(uuid, joinServerPath(directory, name))));
                await mutate();
                toast.success(`Duplicated ${names.length} file${names.length === 1 ? '' : 's'}`);
            } catch (error) {
                await mutate();
                toast.error(httpErrorToHuman(error) || 'Failed to duplicate files.');
            } finally {
                shortcutBusyRef.current = false;
            }
        },
        [uuid, directory, mutate],
    );

    // Duplicate immediately for a handful of files, but confirm first past the
    // threshold so a Ctrl+A + Ctrl+D can't fan out into hundreds of copies.
    const requestDuplicate = useCallback(
        (names: string[]) => {
            if (names.length === 0) return;
            if (names.length > BULK_CONFIRM_THRESHOLD) {
                setDuplicateConfirm(names);
            } else {
                void duplicateFiles(names);
            }
        },
        [duplicateFiles],
    );

    useEffect(() => {
        const isTypingTarget = (target: EventTarget | null): boolean =>
            target instanceof HTMLElement &&
            (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.isContentEditable);

        const moveFiles = async (fromDirectory: string, names: string[]) => {
            if (shortcutBusyRef.current) return;
            shortcutBusyRef.current = true;
            try {
                await renameFiles(
                    uuid,
                    '/',
                    names.map((name) => ({
                        from: joinServerPath(fromDirectory, name),
                        to: joinServerPath(directory, name),
                    })),
                );
                clipboardRef.current = null;
                await mutate();
                toast.success(`Moved ${names.length} file${names.length === 1 ? '' : 's'}`);
            } catch (error) {
                await mutate();
                toast.error(httpErrorToHuman(error) || 'Failed to move files.');
            } finally {
                shortcutBusyRef.current = false;
            }
        };

        const handleKey = (e: KeyboardEvent) => {
            // Leave shortcuts alone while typing, using advanced search, or interacting with a dialog.
            if (isTypingTarget(e.target)) return;
            if (e.target instanceof Element && e.target.closest('[data-advanced-file-search]')) return;
            if (document.querySelector('[role="dialog"]')) return;
            if (advancedSearch) {
                if (e.key === 'Escape') clearAdvancedSearch();
                return;
            }

            if (e.key === 'Escape') {
                if (selectedFiles.length > 0) setSelectedFiles([]);
                return;
            }

            if (!(e.metaKey || e.ctrlKey)) return;

            const key = e.key.toLowerCase();
            if (key === 'a') {
                e.preventDefault();
                setSelectedFiles(visibleFileNames);
            } else if (key === 'd') {
                if (selectedFiles.length === 0) return;
                e.preventDefault();
                requestDuplicate(selectedFiles);
            } else if (key === 'c' || key === 'x') {
                // Leave the browser's copy/cut behavior alone when nothing is
                // selected or the user is copying highlighted text.
                if (selectedFiles.length === 0 || window.getSelection()?.toString()) return;
                e.preventDefault();
                clipboardRef.current = { directory, names: [...selectedFiles], cut: key === 'x' };
                toast.success(
                    `${key === 'x' ? 'Cut' : 'Copied'} ${selectedFiles.length} file${
                        selectedFiles.length === 1 ? '' : 's'
                    }`,
                );
            } else if (key === 'v') {
                const clipboard = clipboardRef.current;
                if (!clipboard || clipboard.names.length === 0) return;
                e.preventDefault();
                if (clipboard.cut) {
                    // Pasting cut files into the folder they came from is a no-op.
                    if (clipboard.directory === directory) return;
                    void moveFiles(clipboard.directory, clipboard.names);
                } else if (clipboard.directory === directory) {
                    requestDuplicate(clipboard.names);
                } else {
                    // The daemon has no cross-directory copy endpoint.
                    toast.error(`Pasting into a different folder isn't supported yet.`);
                }
            }
        };

        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [
        visibleFileNames,
        directory,
        selectedFiles,
        uuid,
        mutate,
        setSelectedFiles,
        requestDuplicate,
        advancedSearch,
        clearAdvancedSearch,
    ]);

    const onSelectAllClick = () => {
        setSelectedFiles(toggleVisibleFileSelection(visibleFileNames, selectedFiles));
    };

    const handleSort = (column: SortColumn) => {
        if (sortColumn === column) {
            setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortColumn(column);
            setSortDirection('asc');
        }
    };

    // Mirror the currently visible (sorted + filtered) order into the shared
    // selection state so shift-click in SelectFileCheckbox can compute a range.
    useEffect(() => {
        fileSelectionState.orderedNames = visibleFileNames;
    }, [visibleFileNames]);

    // Reset the shift-click anchor whenever the current directory changes,
    // otherwise an anchor from a previous folder would still be applied.
    useEffect(() => {
        fileSelectionState.anchor = null;
    }, [directory]);

    // Delay-show + min-duration the loading spinner so quick directory loads
    // don't flash a spinner for a few frames. The spinner only renders if
    // loading actually takes >150 ms, and once shown it stays for at least
    // 300 ms so it never feels like a flicker.
    const [showLoadingSpinner, setShowLoadingSpinner] = useState(false);
    const spinnerShownAtRef = useRef<number>(0);
    useEffect(() => {
        if (files === undefined) {
            const showTimer = setTimeout(() => {
                setShowLoadingSpinner(true);
                spinnerShownAtRef.current = Date.now();
            }, 150);
            return () => clearTimeout(showTimer);
        }
        if (showLoadingSpinner) {
            const elapsed = Date.now() - spinnerShownAtRef.current;
            const remaining = Math.max(0, 300 - elapsed);
            const hideTimer = setTimeout(() => setShowLoadingSpinner(false), remaining);
            return () => clearTimeout(hideTimer);
        }
        return undefined;
    }, [files, showLoadingSpinner]);

    // The virtualizer keeps its scroll position across directory changes, which
    // means navigating into a new folder while scrolled down leaves the viewport
    // landed at coordinates past the start of the new (shorter) list — rows
    // exist but are off-screen until the user scrolls back up. Snap to top
    // every time the directory changes so the new folder's contents are
    // immediately visible. We re-fire after the SWR fetch likely resolved
    // because OverlayScrollbars + the virtualizer occasionally need a second
    // pass once the new totalSize is known.
    useEffect(() => {
        parentRef.current?.scrollTo({ top: 0 });
        rowVirtualizer.scrollToOffset(0);
        const t1 = setTimeout(() => {
            parentRef.current?.scrollTo({ top: 0 });
            rowVirtualizer.scrollToOffset(0);
            rowVirtualizer.measure();
        }, 80);
        const t2 = setTimeout(() => {
            parentRef.current?.scrollTo({ top: 0 });
            rowVirtualizer.scrollToOffset(0);
        }, 400);
        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
        };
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
        count: advancedSearch ? 0 : filesArray.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 54,
        // scrollMargin: 54,
    });

    useEffect(() => {
        parentRef.current?.scrollTo({ top: 0 });
    }, [advancedSearch]);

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
            <>
                <div
                    data-pyro-file-manager-files
                    className='border-[1px] border-[#ffffff12] rounded-xl sm:ml-14 sm:mr-14 mx-2 bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)] overflow-hidden'
                >
                    {/* Breadcrumb + search header */}
                    <div className='flex flex-wrap items-center gap-3 px-3 py-2 border-b border-[#ffffff08]'>
                        <div className='w-full min-w-0 sm:w-auto sm:flex-1'>
                            <FileManagerBreadcrumbs
                                renderLeft={
                                    <FolderOpenFill
                                        width={18}
                                        height={18}
                                        fill='currentColor'
                                        className='ml-[12px] mr-4 text-zinc-400 flex-none'
                                    />
                                }
                            />
                        </div>
                        <div className='relative min-w-0 flex-1 sm:flex-none sm:w-72'>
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
                                className={`${searchStyles.folderQuery} pl-9 pr-11 py-1.5 w-full rounded-md bg-[#ffffff0f] text-sm outline-none focus:bg-[#ffffff15] transition-colors`}
                                type='text'
                                aria-label='Search current folder'
                                placeholder='Search current folder…'
                                onChange={(event) => {
                                    clearAdvancedSearch();
                                    debouncedSearchTerm(event.target.value);
                                }}
                            />
                            <Can action={'file.read'}>
                                <button
                                    ref={advancedSearchToggleRef}
                                    type='button'
                                    className={searchStyles.toggle}
                                    aria-label='Advanced search'
                                    aria-expanded={advancedSearchOpen}
                                    aria-controls='advanced-file-search'
                                    title='Advanced search (Ctrl/⌘ + Shift + F)'
                                    data-advanced-file-search
                                    onClick={() =>
                                        advancedSearchOpen ? closeAdvancedSearch() : setAdvancedSearchOpen(true)
                                    }
                                >
                                    <Sliders width={16} height={16} aria-hidden='true' />
                                </button>
                            </Can>
                        </div>
                        {!advancedSearch && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type='button'
                                        aria-label='Columns'
                                        title='Columns'
                                        className='h-8 w-8 flex-shrink-0 flex items-center justify-center rounded-md bg-[#ffffff0f] text-sm text-zinc-300 hover:bg-[#ffffff15] hover:text-zinc-100 transition-colors cursor-pointer'
                                    >
                                        <LayoutColumns3 width={16} height={16} />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align='end'
                                    className='flex flex-col gap-1 bg-[#181818] bg-none border border-[#ffffff14] ring-1 ring-inset ring-[#ffffff06] backdrop-blur-none shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)]'
                                >
                                    <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    {COLUMN_OPTIONS.map((column) => (
                                        <DropdownMenuCheckboxItem
                                            key={column}
                                            className='font-bold cursor-pointer rounded-lg focus:bg-[#ffffff10]'
                                            checked={visibleColumns[column]}
                                            onSelect={(event) => event.preventDefault()}
                                            onCheckedChange={() => toggleColumn(column)}
                                        >
                                            {COLUMN_LABELS[column]}
                                        </DropdownMenuCheckboxItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>

                    <Can action={'file.read'}>
                        <AdvancedFileSearch
                            key={`${uuid}:${directory}`}
                            open={advancedSearchOpen}
                            onClose={closeAdvancedSearch}
                            search={advancedSearch}
                            onSearch={runAdvancedSearch}
                            onReset={clearAdvancedSearch}
                        />
                    </Can>

                    {/* Scrollable file table */}
                    <OverlayScrollbarsComponent
                        ref={osRef}
                        element='div'
                        options={{
                            overflow: { x: 'hidden', y: 'scroll' },
                            paddingAbsolute: true,
                            scrollbars: {
                                autoHide: 'leave',
                                autoHideDelay: 600,
                                theme: 'os-theme-light',
                            },
                        }}
                        events={{
                            initialized: (instance) => {
                                // Hand the virtualizer the OS viewport element so it listens
                                // for scroll events on the right node and reads its dimensions.
                                parentRef.current = instance.elements().viewport as HTMLDivElement;
                            },
                        }}
                        className='max-h-screen'
                    >
                        {advancedSearch ? (
                            <FileSearchResults search={advancedSearch} onNavigate={clearAdvancedSearch} />
                        ) : (
                            <>
                                <div className='sticky top-0 z-10 flex items-center w-full mb-1 pl-[11px] pr-1.5 py-2.5 text-xs uppercase tracking-wide font-semibold text-zinc-400 bg-[#0a0a0a] border-b border-[#ffffff08]'>
                                    <Checkbox
                                        className='ml-4 flex-none'
                                        checked={allVisibleFilesSelected}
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
                                        {visibleColumns.type && (
                                            <div className='w-28 mr-8 hidden md:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400'>
                                                Type
                                            </div>
                                        )}
                                        {visibleColumns.permissions && (
                                            <div className='w-28 mr-8 hidden md:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400'>
                                                Permissions
                                            </div>
                                        )}
                                        {visibleColumns.size && (
                                            <button
                                                type='button'
                                                onClick={() => handleSort('size')}
                                                className='w-24 mr-8 hidden sm:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                            >
                                                Size
                                                {sortIcon('size')}
                                            </button>
                                        )}
                                        {visibleColumns.created && (
                                            <button
                                                type='button'
                                                onClick={() => handleSort('created')}
                                                className='w-40 mr-8 hidden md:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                            >
                                                Created At
                                                {sortIcon('created')}
                                            </button>
                                        )}
                                        {visibleColumns.modified && (
                                            <button
                                                type='button'
                                                onClick={() => handleSort('modified')}
                                                className='w-40 mr-8 hidden md:flex items-center justify-end uppercase tracking-wide font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors'
                                            >
                                                Modified At
                                                {sortIcon('modified')}
                                            </button>
                                        )}
                                    </div>
                                    {/* spacer to match per-row three-dots menu button */}
                                    <div className='flex-none w-10' aria-hidden />
                                </div>
                                {!files ? (
                                    showLoadingSpinner ? (
                                        <div className='flex items-center justify-center py-16 text-zinc-400'>
                                            <Spinner size='base' />
                                        </div>
                                    ) : null
                                ) : filesArray.length === 0 ? (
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
                                                        className='w-full absolute left-0 top-0 pb-1 px-1.5'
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
                                                            visibleColumns={visibleColumns}
                                                        />
                                                    </div>
                                                );
                                            }
                                            return <></>;
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </OverlayScrollbarsComponent>
                </div>
                {!advancedSearch && <MassActionsBar />}
                <Dialog.Confirm
                    open={duplicateConfirm !== null}
                    onClose={() => setDuplicateConfirm(null)}
                    title={`Duplicate ${duplicateConfirm?.length ?? 0} files`}
                    confirm={'Duplicate'}
                    onConfirmed={() => {
                        const names = duplicateConfirm;
                        setDuplicateConfirm(null);
                        if (names) void duplicateFiles(names);
                    }}
                >
                    This will create a copy of each of the {duplicateConfirm?.length ?? 0} selected items in this
                    folder.
                </Dialog.Confirm>
            </>
        </ServerContentBlock>
    );
};

export default FileManagerContainer;
