// Modified by Crabodactyl.
import { encodePathSegments } from '@/helpers';
import { EllipsisVertical, File, FolderOpenFill } from '@gravity-ui/icons';
import { differenceInHours, format, formatDistanceToNow } from 'date-fns';
import { join } from 'pathe';
import { ReactNode, memo, useRef } from 'react';
import isEqual from 'react-fast-compare';
import { NavLink } from 'react-router-dom';

import { ContextMenu, ContextMenuTrigger } from '@/components/elements/ContextMenu';
import SelectFileCheckbox from '@/components/server/files/SelectFileCheckbox';

import { bytesToString } from '@/lib/formatters';

import { FileObject } from '@/api/server/files/loadDirectory';
import prefetchDirectory from '@/api/server/files/prefetchDirectory';

// import FileDropdownMenu from '@/components/server/files/FileDropdownMenu';
import { ServerContext } from '@/state/server';

import { usePermissions } from '@/plugins/usePermissions';

import FileDropdownMenu from './FileDropdownMenu';
import styles from './style.module.css';

function Clickable({ file, children }: { file: FileObject; children: ReactNode }) {
    const [canRead] = usePermissions(['file.read']);
    const [canReadContents] = usePermissions(['file.read-content']);
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    return (file.isFile && (!file.isEditable() || !canReadContents)) || (!file.isFile && !canRead) ? (
        <div className={styles.details}>{children}</div>
    ) : (
        <NavLink
            className={styles.details}
            to={`/server/${id}/files${file.isFile ? '/edit' : '#'}${encodePathSegments(join(directory, file.name))}`}
        >
            {children}
        </NavLink>
    );
}

const MemoizedClickable = memo(Clickable, isEqual);

const FileObjectRow = ({
    file,
    isFirst = false,
    isLast = false,
}: {
    file: FileObject;
    isFirst?: boolean;
    isLast?: boolean;
}) => {
    const rowRef = useRef<HTMLDivElement>(null);
    const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    // Debounced hover prefetch — when the cursor lingers on a folder for ~100ms
    // we ask SWR to fetch that folder's listing into its cache. A subsequent
    // click then resolves instantly. Files are skipped (clicking opens an editor
    // route, not another directory listing).
    const onRowEnter = () => {
        if (file.isFile) return;
        if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = setTimeout(() => {
            prefetchDirectory(uuid, join(directory, file.name));
        }, 100);
    };

    const onRowLeave = () => {
        if (prefetchTimerRef.current) {
            clearTimeout(prefetchTimerRef.current);
            prefetchTimerRef.current = null;
        }
    };

    const openMenuFromButton = (e: React.MouseEvent) => {
        // Reuse the existing right-click ContextMenu by synthetically firing
        // a contextmenu event on the row trigger, so we don't have to duplicate
        // the menu items in a second DropdownMenu.
        e.preventDefault();
        e.stopPropagation();
        const target = rowRef.current;
        if (!target) return;
        target.dispatchEvent(
            new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                view: window,
                button: 2,
                clientX: e.clientX,
                clientY: e.clientY,
            }),
        );
    };

    const cornerClass = [isFirst ? 'rounded-t-md' : '', isLast ? 'rounded-b-md' : ''].filter(Boolean).join(' ');

    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>
                <div
                    ref={rowRef}
                    className={`${styles.file_row} ${cornerClass}`}
                    key={file.name}
                    onMouseEnter={onRowEnter}
                    onMouseLeave={onRowLeave}
                >
                    <SelectFileCheckbox name={file.name} />
                    <MemoizedClickable file={file}>
                        <div className={`flex-none text-zinc-400 mr-4 text-lg pl-3 mb-0.5`}>
                            {file.isFile ? (
                                <div>
                                    <File width={22} height={22} />
                                </div>
                            ) : (
                                <div>
                                    <FolderOpenFill width={22} height={22} />
                                </div>
                            )}
                        </div>
                        <div className='flex-1 truncate font-bold text-sm'>{file.name}</div>
                        {file.isFile && (
                            <div className='w-24 text-right mr-8 hidden sm:block text-xs'>
                                {bytesToString(file.size)}
                            </div>
                        )}
                        <div
                            className='w-40 text-right mr-8 hidden md:block text-xs'
                            title={file.modifiedAt.toString()}
                        >
                            {Math.abs(differenceInHours(file.modifiedAt, new Date())) > 48
                                ? format(file.modifiedAt, 'MMM do, yyyy h:mma')
                                : formatDistanceToNow(file.modifiedAt, { addSuffix: true })}
                        </div>
                    </MemoizedClickable>
                    <button
                        type='button'
                        onClick={openMenuFromButton}
                        aria-label='File options'
                        className='flex-none mr-2 ml-1 p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#ffffff15] transition-colors cursor-pointer'
                    >
                        <EllipsisVertical width={16} height={16} />
                    </button>
                </div>
            </ContextMenuTrigger>
            <FileDropdownMenu file={file} />
        </ContextMenu>
    );
};

export default memo(FileObjectRow, (prevProps, nextProps) => {
    /* eslint-disable @typescript-eslint/no-unused-vars */
    const { isArchiveType, isEditable, ...prevFile } = prevProps.file;
    const { isArchiveType: nextIsArchiveType, isEditable: nextIsEditable, ...nextFile } = nextProps.file;
    /* eslint-enable @typescript-eslint/no-unused-vars */

    return isEqual(prevFile, nextFile);
});
