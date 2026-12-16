import { ChevronDown, FolderOpen, Magnifier } from '@gravity-ui/icons';
import { FormEvent, useEffect, useRef, useState } from 'react';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';

import { FileSearchMode, FileSearchOptions, FileSearchResponse } from '@/api/server/files/searchFiles';

import { ServerContext } from '@/state/server';

import { usePermissions } from '@/plugins/usePermissions';

import styles from './advancedSearch.module.css';

export interface AdvancedSearchView {
    searching: boolean;
    error: string | null;
    result: {
        data: FileSearchResponse;
        mode: FileSearchMode;
        query: string;
        matchCase: boolean;
        directory: string;
    } | null;
}

interface AdvancedFileSearchProps {
    search: AdvancedSearchView | null;
    onSearch: (options: FileSearchOptions) => void;
    onReset: () => void;
    open: boolean;
    onClose: () => void;
}

const SearchPanel = ({ search, onSearch, onReset, open, onClose }: AdvancedFileSearchProps) => {
    const directory = ServerContext.useStoreState((state) => state.files.directory);
    const [canReadContents] = usePermissions('file.read-content');
    const [query, setQuery] = useState('');
    const [mode, setMode] = useState<FileSearchMode>('name');
    const [scope, setScope] = useState('server');
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (open) inputRef.current?.focus({ preventScroll: true });
        else setScopeMenuOpen(false);
    }, [open]);

    const searching = search?.searching ?? false;
    const scopeLabel = scope === 'server' ? 'Entire server' : 'Current folder';

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (searching || query.length === 0) return;
        onSearch({ directory: scope === 'server' ? '/' : directory, query, mode, caseSensitive });
    };

    return (
        <section
            aria-label='Advanced search'
            className={styles.panel}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                }
            }}
        >
            <form onSubmit={submit} className={styles.form}>
                <div className={styles.queryRow}>
                    <div data-focus-field className={styles.queryField}>
                        <Magnifier width={20} height={20} aria-hidden='true' />
                        <label htmlFor='advanced-file-query' className='sr-only'>
                            Search for
                        </label>
                        <input
                            ref={inputRef}
                            id='advanced-file-query'
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={mode === 'name' ? 'Find a file or folder…' : 'Find text inside files…'}
                            disabled={searching}
                            required
                            maxLength={256}
                            autoComplete='off'
                            spellCheck={false}
                        />
                    </div>
                    {searching ? (
                        <button type='button' className={styles.searchButton} onClick={onReset}>
                            Cancel
                        </button>
                    ) : (
                        <button type='submit' className={styles.searchButton} disabled={query.length === 0}>
                            Search
                            <span className={styles.enterKey} aria-hidden='true'>
                                ↵
                            </span>
                        </button>
                    )}
                </div>
                <fieldset disabled={searching} className={styles.toolbar}>
                    <legend className='sr-only'>Search options</legend>
                    <div
                        className={styles.modes}
                        role='group'
                        aria-label='Search in'
                        style={{ width: canReadContents ? 260 : 130 }}
                    >
                        <span
                            aria-hidden='true'
                            className={styles.modeIndicator}
                            style={{
                                left: mode === 'content' ? 'calc(50% + 1px)' : '3px',
                                width: canReadContents ? 'calc(50% - 4px)' : 'calc(100% - 6px)',
                            }}
                        />
                        <button type='button' aria-pressed={mode === 'name'} onClick={() => setMode('name')}>
                            File names
                        </button>
                        {canReadContents && (
                            <button type='button' aria-pressed={mode === 'content'} onClick={() => setMode('content')}>
                                File contents
                            </button>
                        )}
                    </div>
                    <div className={styles.scopeControls}>
                        <DropdownMenu open={open && !searching && scopeMenuOpen} onOpenChange={setScopeMenuOpen}>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type='button'
                                    id='advanced-file-scope'
                                    className={styles.scope}
                                    aria-label={`Look inside: ${scopeLabel}`}
                                    disabled={searching}
                                >
                                    <FolderOpen width={16} height={16} aria-hidden='true' />
                                    <span>{scopeLabel}</span>
                                    <ChevronDown width={12} height={12} aria-hidden='true' />
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                align='end'
                                sideOffset={6}
                                aria-label='Search scope'
                                data-advanced-file-search
                                onKeyDown={(event) => event.stopPropagation()}
                                onEscapeKeyDown={(event) => event.stopPropagation()}
                                className='[width:var(--radix-dropdown-menu-trigger-width)] min-w-40 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5'
                            >
                                <DropdownMenuRadioGroup value={scope} onValueChange={setScope}>
                                    <DropdownMenuRadioItem value='server' className='cursor-pointer'>
                                        Entire server
                                    </DropdownMenuRadioItem>
                                    <DropdownMenuRadioItem value='folder' className='cursor-pointer'>
                                        Current folder
                                    </DropdownMenuRadioItem>
                                </DropdownMenuRadioGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <button
                            type='button'
                            className={styles.caseToggle}
                            aria-label='Match case'
                            aria-pressed={caseSensitive}
                            title='Match case'
                            onClick={() => setCaseSensitive((value) => !value)}
                        >
                            Aa
                        </button>
                    </div>
                </fieldset>
                {scope === 'folder' && (
                    <p className={styles.scopePath} title={directory}>
                        {directory} <span>and subfolders</span>
                    </p>
                )}
            </form>
        </section>
    );
};

const AdvancedFileSearch = (props: AdvancedFileSearchProps) => (
    <div
        id='advanced-file-search'
        className={`${styles.container} ${props.open ? styles.expanded : ''}`}
        aria-hidden={!props.open}
        inert={!props.open}
        data-advanced-file-search
    >
        <div className={styles.content}>
            <SearchPanel {...props} />
        </div>
    </div>
);

export default AdvancedFileSearch;
