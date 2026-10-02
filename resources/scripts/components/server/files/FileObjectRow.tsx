// Modified by Crabodactyl.
import { encodePathSegments, joinServerPath } from '@/helpers';
import {
    Cube,
    CurlyBrackets,
    EllipsisVertical,
    File,
    FileCode,
    FileText,
    FileZipper,
    FolderOpenFill,
    MusicNote,
    Picture,
    Video,
} from '@gravity-ui/icons';
import { differenceInHours, format, formatDistanceToNow } from 'date-fns';
import * as React from 'react';
import { ReactNode, SVGProps, memo, useCallback, useRef, useState } from 'react';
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
import FilePreviewModal from './FilePreviewModal';
import { getFilePreviewType } from './previewType';
import styles from './style.module.css';
import { ColumnVisibility } from './useColumnVisibility';

// Render the same relative/absolute date formatting the Modified column has
// always used, reused for the Created column.
const formatDate = (date: Date): string =>
    Math.abs(differenceInHours(date, new Date())) > 48
        ? format(date, 'MMM do, yyyy h:mma')
        : formatDistanceToNow(date, { addSuffix: true });

// Tidy short label for the Type column: directories read "Folder", otherwise
// fall back to the raw mimetype (or a dash when none is available).
const typeLabel = (file: FileObject): string => {
    if (!file.isFile) return 'Folder';
    // Drop mimetype parameters like "; charset=utf-8" so the column shows just
    // the base type (e.g. "text/plain" instead of "text/plain; charset=utf-8").
    const semicolon = file.mimetype.indexOf(';');
    const base = (semicolon >= 0 ? file.mimetype.slice(0, semicolon) : file.mimetype).trim();
    return base || '—';
};

// Icons from @gravity-ui/icons are plain SVG components.
type IconComponent = (props: SVGProps<SVGSVGElement>) => React.JSX.Element;

// Map common file extensions to a distinct icon. Extension is more reliable
// than the backend mimetype (which is frequently a generic
// application/octet-stream), so we key primarily off the filename extension.
const EXTENSION_ICONS: Record<string, IconComponent> = {
    // Images
    png: Picture,
    jpg: Picture,
    jpeg: Picture,
    gif: Picture,
    webp: Picture,
    svg: Picture,
    bmp: Picture,
    ico: Picture,
    // Archives
    zip: FileZipper,
    tar: FileZipper,
    gz: FileZipper,
    tgz: FileZipper,
    rar: FileZipper,
    '7z': FileZipper,
    bz2: FileZipper,
    xz: FileZipper,
    // Code / scripts
    js: FileCode,
    ts: FileCode,
    jsx: FileCode,
    tsx: FileCode,
    sh: FileCode,
    bash: FileCode,
    py: FileCode,
    java: FileCode,
    rb: FileCode,
    go: FileCode,
    rs: FileCode,
    php: FileCode,
    c: FileCode,
    cpp: FileCode,
    h: FileCode,
    lua: FileCode,
    // Config / data
    json: CurlyBrackets,
    yml: CurlyBrackets,
    yaml: CurlyBrackets,
    toml: CurlyBrackets,
    properties: CurlyBrackets,
    cfg: CurlyBrackets,
    conf: CurlyBrackets,
    ini: CurlyBrackets,
    env: CurlyBrackets,
    xml: CurlyBrackets,
    // Documents / text
    txt: FileText,
    md: FileText,
    log: FileText,
    pdf: FileText,
    doc: FileText,
    docx: FileText,
    // Audio
    mp3: MusicNote,
    wav: MusicNote,
    ogg: MusicNote,
    flac: MusicNote,
    // Video
    mp4: Video,
    mkv: Video,
    mov: Video,
    webm: Video,
    avi: Video,
    // Executables / jars (Minecraft server jars live here)
    jar: Cube,
    exe: Cube,
    bin: Cube,
};

// Pick an icon for a file based on (case-insensitive) extension, falling back
// to the archive helper and finally the generic File icon.
const getFileIcon = (file: FileObject): IconComponent => {
    const dot = file.name.lastIndexOf('.');
    if (dot > 0) {
        const extension = file.name.slice(dot + 1).toLowerCase();
        const icon = EXTENSION_ICONS[extension];
        if (icon) return icon;
    }

    if (file.isArchiveType()) return FileZipper;

    return File;
};

// million-ignore — Million's block compiler rewrites this component's DOM,
// rendering `.details` through a block portal rather than as a literal child of
// `.file_row`. That broke the row's column layout. Opt out so it renders as
// plain React with the authored DOM.
function Clickable({ file, onPreview, children }: { file: FileObject; onPreview?: () => void; children: ReactNode }) {
    const [canRead] = usePermissions(['file.read']);
    const [canReadContents] = usePermissions(['file.read-content']);
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    if (file.isFile) {
        // Previewable media (image/video/audio) opens an inline viewer instead
        // of the code editor. `onPreview` is only supplied by the parent when
        // the file is previewable and the user may read its contents.
        if (onPreview) {
            return (
                <div
                    role='button'
                    tabIndex={0}
                    onClick={onPreview}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPreview();
                        }
                    }}
                    className={styles.details}
                    style={{ cursor: 'pointer' }}
                >
                    {children}
                </div>
            );
        }

        if (file.isEditable() && canReadContents) {
            return (
                <NavLink
                    className={styles.details}
                    to={`/server/${id}/files/edit${encodePathSegments(joinServerPath(directory, file.name))}`}
                >
                    {children}
                </NavLink>
            );
        }

        return <div className={styles.details}>{children}</div>;
    }

    if (!canRead) {
        return <div className={styles.details}>{children}</div>;
    }

    return (
        <NavLink
            className={styles.details}
            to={`/server/${id}/files#${encodePathSegments(joinServerPath(directory, file.name))}`}
        >
            {children}
        </NavLink>
    );
}

const MemoizedClickable = memo(Clickable, isEqual);

// million-ignore — keep the whole row (the `.file_row` element and its direct
// `.details` child) as plain React so the block compiler can't restructure the
// row/column DOM.
const FileObjectRow = ({
    file,
    isFirst = false,
    isLast = false,
    visibleColumns,
}: {
    file: FileObject;
    isFirst?: boolean;
    isLast?: boolean;
    visibleColumns: ColumnVisibility;
}) => {
    const rowRef = useRef<HTMLDivElement>(null);
    const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    const [canReadContents] = usePermissions(['file.read-content']);
    const [previewOpen, setPreviewOpen] = useState(false);
    const openPreview = useCallback(() => setPreviewOpen(true), []);

    // Image/video/audio files open an inline preview rather than the editor.
    // Gated on read-content so users who can only list files don't trigger a
    // content fetch.
    const previewType = getFilePreviewType(file);
    const canPreview = previewType !== null && canReadContents;

    // Debounced hover prefetch — when the cursor lingers on a folder for ~100ms
    // we ask SWR to fetch that folder's listing into its cache. A subsequent
    // click then resolves instantly. Files are skipped (clicking opens an editor
    // route, not another directory listing).
    const onRowEnter = () => {
        if (file.isFile) return;
        if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = setTimeout(() => {
            prefetchDirectory(uuid, joinServerPath(directory, file.name));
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

    // Resolve the type-specific icon component once per render. Capitalised so
    // it can be used as a JSX element below.
    const FileIcon = getFileIcon(file);

    return (
        <>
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
                        <MemoizedClickable file={file} onPreview={canPreview ? openPreview : undefined}>
                            <div className={`flex-none text-zinc-400 mr-4 text-lg pl-3 mb-0.5`}>
                                {file.isFile ? (
                                    <div>
                                        <FileIcon width={22} height={22} />
                                    </div>
                                ) : (
                                    <div>
                                        <FolderOpenFill width={22} height={22} />
                                    </div>
                                )}
                            </div>
                            <div className='flex-1 min-w-0 flex items-center gap-2'>
                                <span className='truncate font-bold text-sm'>{file.name}</span>
                                {file.isSymlink && (
                                    <span className='flex-none px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide font-semibold text-zinc-400 bg-[#ffffff12]'>
                                        Symlink
                                    </span>
                                )}
                            </div>
                            {visibleColumns.type && (
                                <div
                                    className='w-28 text-right mr-8 hidden md:block text-xs text-zinc-400 truncate'
                                    title={typeLabel(file)}
                                >
                                    {typeLabel(file)}
                                </div>
                            )}
                            {visibleColumns.permissions && (
                                <div className='w-28 text-right mr-8 hidden md:block text-xs text-zinc-400 font-mono truncate'>
                                    {file.mode}
                                </div>
                            )}
                            {visibleColumns.size && (
                                <div className='w-24 text-right mr-8 hidden sm:block text-xs'>
                                    {file.isFile ? bytesToString(file.size) : ''}
                                </div>
                            )}
                            {visibleColumns.created && (
                                <div
                                    className='w-40 text-right mr-8 hidden md:block text-xs'
                                    title={file.createdAt.toString()}
                                >
                                    {formatDate(file.createdAt)}
                                </div>
                            )}
                            {visibleColumns.modified && (
                                <div
                                    className='w-40 text-right mr-8 hidden md:block text-xs'
                                    title={file.modifiedAt.toString()}
                                >
                                    {formatDate(file.modifiedAt)}
                                </div>
                            )}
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
                <FileDropdownMenu file={file} onPreview={canPreview ? openPreview : undefined} />
            </ContextMenu>
            {canPreview && previewType && (
                <FilePreviewModal
                    file={file}
                    type={previewType}
                    visible={previewOpen}
                    onDismissed={() => setPreviewOpen(false)}
                />
            )}
        </>
    );
};

export default memo(FileObjectRow, (prevProps, nextProps) => {
    /* eslint-disable @typescript-eslint/no-unused-vars */
    const { isArchiveType, isEditable, ...prevFile } = prevProps.file;
    const { isArchiveType: nextIsArchiveType, isEditable: nextIsEditable, ...nextFile } = nextProps.file;
    /* eslint-enable @typescript-eslint/no-unused-vars */

    return isEqual(prevFile, nextFile) && isEqual(prevProps.visibleColumns, nextProps.visibleColumns);
});
