import { dirnameServerPath, encodePathSegments } from '@/helpers';
import { File, FolderOpen, FolderOpenFill, Magnifier } from '@gravity-ui/icons';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';

import Spinner from '@/components/elements/Spinner';

import { ServerContext } from '@/state/server';

import { usePermissions } from '@/plugins/usePermissions';

import type { AdvancedSearchView } from './AdvancedFileSearch';
import fileSearchResultsStyles from './fileSearchResults.module.css';
import { buildFileSearchTree } from './fileSearchTree';

const LIMIT_MESSAGES = {
    results: 'Reached the 200-result limit.',
    entries: 'Reached the 100,000-entry limit.',
    bytes: 'Reached the 64 MiB content-read limit.',
    time: 'Reached the 8-second search limit.',
};

const Highlight = ({ text, query, matchCase }: { text: string; query: string; matchCase: boolean }) => {
    // Keep case folding consistent with the daemon's literal search.
    const lower = (value: string) =>
        Array.from(value, (character) => (character === 'İ' ? 'i' : character.toLowerCase())).join('');
    const index = (matchCase ? text : lower(text)).indexOf(matchCase ? query : lower(query));
    if (index < 0) return <>{text}</>;

    return (
        <>
            {text.slice(0, index)}
            <mark className={fileSearchResultsStyles.match}>{text.slice(index, index + query.length)}</mark>
            {text.slice(index + query.length)}
        </>
    );
};

const FileSearchResults = ({ search, onNavigate }: { search: AdvancedSearchView; onNavigate: () => void }) => {
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const [canReadContents] = usePermissions('file.read-content');
    const { result, searching, error } = search;
    const rows = useMemo(() => (result ? buildFileSearchTree(result.data.results, result.directory) : []), [result]);

    return (
        <section className={fileSearchResultsStyles.results} aria-label='Search results' aria-busy={searching}>
            <div className={fileSearchResultsStyles.heading}>
                <div className={fileSearchResultsStyles.summary} role='status' aria-live='polite'>
                    <span>
                        {searching
                            ? 'Searching…'
                            : result
                              ? `${result.data.results.length} ${result.data.results.length === 1 ? 'match' : 'matches'}`
                              : 'Search results'}
                    </span>
                    {result && (
                        <span className={fileSearchResultsStyles.checked}>
                            {result.data.scanned_entries.toLocaleString()}{' '}
                            {result.data.scanned_entries === 1 ? 'entry' : 'entries'} checked
                        </span>
                    )}
                </div>
                <button type='button' onClick={onNavigate} className={fileSearchResultsStyles.clear}>
                    Clear search
                </button>
            </div>
            {error && (
                <p role='alert' className={fileSearchResultsStyles.error}>
                    {error}
                </p>
            )}
            {result?.data.truncated && (
                <p className={fileSearchResultsStyles.notice}>
                    Partial results · {result.data.reason && LIMIT_MESSAGES[result.data.reason]} Try a smaller folder or
                    a more specific search.
                </p>
            )}
            {result && (result.data.skipped_files > 0 || result.data.skipped_directories > 0) && (
                <p className={fileSearchResultsStyles.skipped}>
                    Skipped {result.data.skipped_files.toLocaleString()} file
                    {result.data.skipped_files === 1 ? '' : 's'}
                    {' and '}
                    {result.data.skipped_directories.toLocaleString()} folder
                    {result.data.skipped_directories === 1 ? '' : 's'} that were ineligible or unreadable.
                </p>
            )}
            {searching ? (
                <div className={fileSearchResultsStyles.empty}>
                    <Spinner size='small' />
                    <p>Searching your server</p>
                    <span>You can cancel at any time</span>
                </div>
            ) : rows.length > 0 && result ? (
                <ul className={fileSearchResultsStyles.tree}>
                    {rows.map((row) => {
                        const parent = dirnameServerPath(row.path);
                        const folder = row.isFile ? parent : row.path;
                        const folderUrl = `/server/${id}/files#${encodePathSegments(folder)}`;
                        const showContent = result.mode === 'content' && row.isFile && canReadContents;
                        const url = showContent ? `/server/${id}/files/edit${encodePathSegments(row.path)}` : folderUrl;
                        const Icon = row.isFile ? File : FolderOpenFill;
                        const preview = showContent ? row.match?.preview : undefined;
                        const depth = Math.min(row.depth, 8);

                        return (
                            <li
                                key={row.path}
                                className={fileSearchResultsStyles.row}
                                data-structural={!row.match}
                                title={row.path}
                            >
                                <Link to={url} onClick={onNavigate} className={fileSearchResultsStyles.link}>
                                    {depth > 0 && (
                                        <span className={fileSearchResultsStyles.branches} aria-hidden='true'>
                                            {row.ancestorHasNext.slice(0, depth - 1).map((continues, index) => (
                                                <span
                                                    key={index}
                                                    className={fileSearchResultsStyles.ancestor}
                                                    data-continues={continues}
                                                />
                                            ))}
                                            <span className={fileSearchResultsStyles.branch} data-last={row.isLast} />
                                        </span>
                                    )}
                                    <span className={fileSearchResultsStyles.icon}>
                                        <Icon width={18} height={18} aria-hidden='true' />
                                    </span>
                                    <span className={fileSearchResultsStyles.body}>
                                        <span className={fileSearchResultsStyles.name}>
                                            {row.match && result.mode === 'name' ? (
                                                <Highlight
                                                    text={row.name}
                                                    query={result.query}
                                                    matchCase={result.matchCase}
                                                />
                                            ) : (
                                                row.name
                                            )}
                                        </span>
                                        {preview !== undefined && (
                                            <span className={fileSearchResultsStyles.preview}>
                                                {row.match?.line !== undefined && (
                                                    <span
                                                        className={fileSearchResultsStyles.line}
                                                        aria-label={`Line ${row.match.line}`}
                                                    >
                                                        {row.match.line}
                                                    </span>
                                                )}
                                                <code>
                                                    <Highlight
                                                        text={preview}
                                                        query={result.query}
                                                        matchCase={result.matchCase}
                                                    />
                                                </code>
                                            </span>
                                        )}
                                    </span>
                                </Link>
                                {row.isFile && (
                                    <Link
                                        to={folderUrl}
                                        onClick={onNavigate}
                                        className={fileSearchResultsStyles.reveal}
                                        aria-label={`Open ${row.name} in its folder`}
                                        title='Open containing folder'
                                    >
                                        <FolderOpen width={16} height={16} aria-hidden='true' />
                                    </Link>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                !error && (
                    <div className={fileSearchResultsStyles.empty}>
                        <Magnifier width={24} height={24} aria-hidden='true' />
                        <p>{result ? 'No matches in the files checked' : 'No search results to show'}</p>
                        <span>Try another term or change the search scope</span>
                    </div>
                )
            )}
        </section>
    );
};

export default FileSearchResults;
