// Modified by Crabodactyl.
import { dirnameServerPath, encodePathSegments, getEditorFilename, hashToPath, joinServerPath } from '@/helpers';
import type { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { FolderOpenFill, Gear } from '@gravity-ui/icons';
import { lazy } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Can from '@/components/elements/Can';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/elements/DropdownMenu';
import ErrorBoundary from '@/components/elements/ErrorBoundary';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import ServerContentBlock from '@/components/elements/ServerContentBlock';
import Spinner from '@/components/elements/Spinner';
import { hoconLanguage, json5Language } from '@/components/elements/editor/editorState';
import FileManagerBreadcrumbs from '@/components/server/files/FileManagerBreadcrumbs';
import FileNameModal from '@/components/server/files/FileNameModal';
import {
    editorDraftKey,
    persistEditorDraft,
    readEditorDraft,
    removeEditorDraft,
} from '@/components/server/files/fileEditorDrafts';
import { exceedsEditorLimit } from '@/components/server/files/fileEditorSize';
import { formatFileContents } from '@/components/server/files/formatFileContents';

import { httpErrorToHuman } from '@/api/http';
import getFileContents from '@/api/server/files/getFileContents';
import saveFileContents from '@/api/server/files/saveFileContents';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

const Editor = lazy(() => import('@/components/elements/editor/Editor'));
const editorLanguages = [...languages, json5Language, hoconLanguage].sort((a, b) => a.name.localeCompare(b.name));

const isMac =
    typeof navigator !== 'undefined' && (/Mac|iPhone|iPad/.test(navigator.platform) || /Mac/.test(navigator.userAgent));

interface SessionProps {
    action: 'edit' | 'new';
    filename: string;
    inheritedContent?: string;
    inheritedSavedContent?: string;
}

const readPreference = (key: string): boolean => {
    try {
        return localStorage.getItem(key) === '1';
    } catch {
        return false;
    }
};

const SaveLabel = ({ dirty, saving }: { dirty: boolean; saving: boolean }) => {
    const label = useRef<HTMLSpanElement>(null);
    const [width, setWidth] = useState<number>();

    useLayoutEffect(() => {
        const element = label.current!;
        const measure = () => setWidth(element.offsetWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [dirty]);

    return (
        <span
            className='relative overflow-hidden transition-[width] duration-300 ease-out motion-reduce:transition-none'
            style={{ width }}
        >
            <span ref={label} className='block w-max'>
                <span
                    key={String(dirty)}
                    className={
                        saving
                            ? 'invisible'
                            : 'block motion-safe:animate-in fade-in slide-in-from-bottom-1 duration-200'
                    }
                >
                    {dirty ? 'Unsaved changes' : 'Save'}
                </span>
            </span>
            {saving && (
                <span className='absolute inset-0 flex items-center justify-center'>
                    <Spinner size='small' />
                </span>
            )}
        </span>
    );
};

const FileEditorSession = ({ action, filename, inheritedContent, inheritedSavedContent }: SessionProps) => {
    const location = useLocation();
    const [initialLocation] = useState(location);
    const [inheritedBuffer] = useState(inheritedContent);
    const maxEditSize = typeof window === 'undefined' ? undefined : window.SiteConfiguration?.maxFileEditorSize;
    const [exceedsReadLimit, setExceedsReadLimit] = useState(() =>
        exceedsEditorLimit(inheritedBuffer ?? '', maxEditSize),
    );
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(action === 'edit' && inheritedBuffer === undefined);
    const [content, setContent] = useState(inheritedBuffer ?? '');
    const [modalVisible, setModalVisible] = useState(false);
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const aliveRef = useRef(true);
    const fetchFileContentRef = useRef<(() => Promise<string>) | null>(null);
    const setEditorContentRef = useRef<((content: string) => void) | null>(null);
    const [draftRecoveryFailed, setDraftRecoveryFailed] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [recoveredDraft, setRecoveredDraft] = useState(false);
    const savedContentRef = useRef<string | null>(
        action === 'new' ? '' : (inheritedSavedContent ?? inheritedBuffer ?? null),
    );

    const [wordWrap, setWordWrap] = useState(() => readPreference('pyro:editor:word-wrap'));
    const [formatOnSave, setFormatOnSave] = useState(() => readPreference('pyro:editor:format-on-save'));
    useEffect(() => {
        try {
            localStorage.setItem('pyro:editor:word-wrap', wordWrap ? '1' : '0');
            localStorage.setItem('pyro:editor:format-on-save', formatOnSave ? '1' : '0');
        } catch {
            // View preferences remain usable when browser storage is unavailable.
        }
    }, [wordWrap, formatOnSave]);

    const [language, setLanguage] = useState<LanguageDescription>();
    const [detectedLanguage, setDetectedLanguage] = useState<LanguageDescription>();
    const navigate = useNavigate();
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const setDirectory = ServerContext.useStoreActions((actions) => actions.files.setDirectory);
    const { addError, clearFlashes } = useFlash();
    const draftKey = editorDraftKey(uuid, action === 'edit' ? filename : undefined);

    useEffect(() => {
        if (!hasUnsavedChanges && !saving) return;
        const preventUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', preventUnload);
        return () => window.removeEventListener('beforeunload', preventUnload);
    }, [hasUnsavedChanges, saving]);

    useEffect(() => {
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        setDirectory(
            action === 'new' ? joinServerPath('/', hashToPath(initialLocation.hash)) : dirnameServerPath(filename),
        );
        if (action === 'new') {
            const draft = readEditorDraft(draftKey);
            const text = draft.content ?? '';
            setContent(text);
            setHasUnsavedChanges(text.length > 0);
            setRecoveredDraft(text.length > 0);
            setExceedsReadLimit(exceedsEditorLimit(text, maxEditSize));
            const persisted = persistEditorDraft(draftKey, text, '');
            setDraftRecoveryFailed(draft.failed || !persisted);
            setLoading(false);
        } else if (inheritedBuffer !== undefined) {
            setHasUnsavedChanges(inheritedBuffer !== savedContentRef.current);
            setDraftRecoveryFailed(!persistEditorDraft(draftKey, inheritedBuffer, savedContentRef.current));
            // Consume transferred edits once so history navigation loads fresh server content.
            navigate(initialLocation.pathname + initialLocation.hash, {
                replace: true,
                state: { ...initialLocation.state, fileEditor: undefined },
            });
        } else {
            getFileContents(uuid, filename)
                .then((text) => {
                    if (!cancelled) {
                        const draft = readEditorDraft(draftKey);
                        const next = draft.content ?? text;
                        savedContentRef.current = text;
                        setContent(next);
                        setHasUnsavedChanges(next !== text);
                        setRecoveredDraft(next !== text);
                        const persisted = persistEditorDraft(draftKey, next, text);
                        setDraftRecoveryFailed(draft.failed || !persisted);
                        setExceedsReadLimit(exceedsEditorLimit(next, maxEditSize));
                    }
                })
                .catch((error) => {
                    if (!cancelled) setError(httpErrorToHuman(error));
                })
                .finally(() => {
                    if (!cancelled) setLoading(false);
                });
        }
        return () => {
            cancelled = true;
        };
    }, [action, filename, uuid, setDirectory, initialLocation, inheritedBuffer, navigate, maxEditSize, draftKey]);

    const handleContentChanged = useCallback(
        (value: string) => {
            setExceedsReadLimit(exceedsEditorLimit(value, maxEditSize));
            setHasUnsavedChanges(action === 'new' ? value.length > 0 : value !== savedContentRef.current);
            // A pending save can replace the old baseline even after the user has undone back to it.
            setDraftRecoveryFailed(
                !persistEditorDraft(draftKey, value, savingRef.current ? null : savedContentRef.current),
            );
        },
        [action, draftKey, maxEditSize],
    );

    const save = async (name?: string): Promise<void> => {
        if (savingRef.current) return;
        const getContent = fetchFileContentRef.current;
        if (loading || !getContent) throw new Error('Wait for the file to finish loading before saving.');
        savingRef.current = true;
        setSaving(true);
        clearFlashes('files:view');
        try {
            const snapshot = await getContent();
            const finalName = name ?? filename;
            const payload = formatOnSave ? await formatFileContents(snapshot, finalName) : snapshot;
            await saveFileContents(uuid, finalName, payload, action === 'new' ? 'create' : 'update');
            if (!aliveRef.current) return;

            let latest = await getContent();
            if (!aliveRef.current) return;
            if (latest === snapshot && payload !== snapshot) {
                setEditorContentRef.current?.(payload);
                latest = payload;
            }
            savedContentRef.current = payload;
            setHasUnsavedChanges(latest !== payload);
            setRecoveredDraft(false);
            setDraftRecoveryFailed(!persistEditorDraft(draftKey, latest, payload));
            toast.success(`Saved ${finalName}`);
            if (name) {
                persistEditorDraft(editorDraftKey(uuid, finalName), latest, payload);
                setDraftRecoveryFailed(!removeEditorDraft(draftKey));
                navigate(`/server/${id}/files/edit${encodePathSegments(finalName)}`, {
                    state: { fileEditor: { uuid, filename: finalName, content: latest, savedContent: payload } },
                });
            }
        } catch (error) {
            if (aliveRef.current) addError({ message: httpErrorToHuman(error), key: 'files:view' });
            throw error;
        } finally {
            savingRef.current = false;
            if (aliveRef.current) setSaving(false);
        }
    };

    if (error) {
        return <div role='alert'>{error}</div>;
    }

    return (
        <ServerContentBlock className='p-0!' title={action === 'edit' ? `Editing ${filename}` : `New File`}>
            <FlashMessageRender byKey={'files:view'} />
            {hasUnsavedChanges && (
                <p role='status' className={action === 'edit' ? 'sr-only' : 'px-4 py-3 text-sm text-amber-200'}>
                    {recoveredDraft ? 'Recovered unsaved changes.' : 'Unsaved changes.'}{' '}
                    {!draftRecoveryFailed && 'Your draft is kept in this tab until you save.'}
                </p>
            )}
            {draftRecoveryFailed && (
                <p role='alert' className='px-4 py-3 text-amber-200'>
                    Browser draft storage is unavailable. Save your file before refreshing or closing this tab.
                </p>
            )}
            {exceedsReadLimit && (
                <p role='alert' className='px-4 py-3 text-amber-200'>
                    This file is larger than the editor can reopen. You can still save it, then download it to continue
                    editing.
                </p>
            )}

            <div className='px-2 sm:px-14 pt-2 sm:pt-14'>
                <MainPageHeader direction='column' title={'Files'}>
                    <p className='text-sm text-neutral-400 leading-relaxed'>
                        Manage your server files and directories. Upload, download, edit, and organize your
                        server&apos;s file system with our integrated file manager.
                    </p>
                </MainPageHeader>
            </div>

            <FileNameModal
                visible={modalVisible}
                onDismissed={() => setModalVisible(false)}
                onFileNamed={async (name) => {
                    await save(name);
                    if (aliveRef.current) setModalVisible(false);
                }}
            />

            <div className='sm:ml-14 sm:mr-14 mx-2 border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
                {/* Breadcrumb + Save header — mirrors the file list's breadcrumb + search row */}
                <div className='flex flex-wrap items-center gap-3 px-3 py-2 border-b border-[#ffffff08]'>
                    <ErrorBoundary>
                        <div className='w-full sm:w-auto sm:flex-1 min-w-0'>
                            <FileManagerBreadcrumbs
                                withinFileEditor
                                filename={filename}
                                isNewFile={action !== 'edit'}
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
                    </ErrorBoundary>

                    <div className='ml-auto flex flex-wrap justify-end gap-1 items-center max-sm:[&>button]:px-2'>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    className='gap-2'
                                    aria-label='Select file language'
                                >
                                    <svg
                                        xmlns='http://www.w3.org/2000/svg'
                                        width='16'
                                        height='16'
                                        viewBox='0 0 24 24'
                                        fill='none'
                                    >
                                        <path
                                            d='M8 12H8.00897M11.9955 12H12.0045M15.991 12H16'
                                            stroke='currentColor'
                                            strokeWidth='2'
                                            strokeLinecap='round'
                                            strokeLinejoin='round'
                                        />
                                        <path
                                            d='M18 21C19.2322 21 20.231 19.8487 20.231 18.4286C20.231 16.1808 20.1312 14.6865 21.6733 12.9091C22.1089 12.407 22.1089 11.593 21.6733 11.0909C20.1312 9.31354 20.231 7.81916 20.231 5.57143C20.231 4.15127 19.2322 3 18 3'
                                            stroke='currentColor'
                                            strokeWidth='1.5'
                                            strokeLinecap='round'
                                            strokeLinejoin='round'
                                        />
                                        <path
                                            d='M6 21C4.76784 21 3.76897 19.8487 3.76897 18.4286C3.76897 16.1808 3.86877 14.6865 2.32673 12.9091C1.89109 12.407 1.89109 11.593 2.32673 11.0909C3.83496 9.35251 3.76897 7.83992 3.76897 5.57143C3.76897 4.15127 4.76784 3 6 3'
                                            stroke='currentColor'
                                            strokeWidth='1.5'
                                            strokeLinecap='round'
                                            strokeLinejoin='round'
                                        />
                                    </svg>
                                    <span className='sm:inline hidden'>
                                        {(language ?? detectedLanguage)?.name ?? 'Language'}
                                    </span>
                                </ActionButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                className='max-h-60 overflow-y-auto z-99999 flex flex-col gap-1 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] ring-1 ring-inset ring-[#ffffff06] rounded-xl p-2 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)]'
                                sideOffset={8}
                            >
                                {editorLanguages.map((language) => (
                                    <DropdownMenuItem
                                        key={language.name}
                                        className='cursor-pointer text-foreground focus:bg-[#ffffff10]'
                                        onSelect={() => {
                                            setLanguage(language);
                                        }}
                                    >
                                        {language.name}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>

                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    className='gap-2'
                                    aria-label='Editor settings'
                                >
                                    <Gear width={16} height={16} fill='currentColor' />
                                </ActionButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                className='z-99999 flex flex-col gap-1 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] ring-1 ring-inset ring-[#ffffff06] rounded-xl p-2 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] min-w-[14rem]'
                                sideOffset={6}
                                align='end'
                            >
                                <DropdownMenuItem
                                    className='flex items-center justify-between gap-3 cursor-pointer text-foreground focus:bg-[#ffffff10]'
                                    onSelect={(e) => {
                                        e.preventDefault();
                                        setWordWrap((v) => !v);
                                    }}
                                >
                                    Word wrap
                                    <span
                                        className={`text-xs font-mono ${wordWrap ? 'text-emerald-300' : 'text-zinc-500'}`}
                                    >
                                        {wordWrap ? 'on' : 'off'}
                                    </span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className='flex items-center justify-between gap-3 cursor-pointer text-foreground focus:bg-[#ffffff10]'
                                    onSelect={(e) => {
                                        e.preventDefault();
                                        setFormatOnSave((v) => !v);
                                    }}
                                >
                                    Format on save
                                    <span
                                        className={`text-xs font-mono ${formatOnSave ? 'text-emerald-300' : 'text-zinc-500'}`}
                                    >
                                        {formatOnSave ? 'on' : 'off'}
                                    </span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>

                        {action === 'edit' ? (
                            <Can action={'file.update'}>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    disabled={saving || loading}
                                    onClick={() => void save().catch(() => {})}
                                    aria-label={saving ? 'Saving' : hasUnsavedChanges ? 'Save unsaved changes' : 'Save'}
                                    title={recoveredDraft && hasUnsavedChanges ? 'Save recovered draft' : 'Save'}
                                    className={`gap-2 duration-300 motion-reduce:transition-none ${
                                        hasUnsavedChanges
                                            ? 'bg-[#fbbf24]! text-[#261b05]! border-[#fbbf24]! hover:brightness-105'
                                            : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700 hover:text-white'
                                    }`}
                                >
                                    <SaveLabel dirty={hasUnsavedChanges} saving={saving} />
                                    <kbd className='inline-flex items-center leading-none font-mono text-[10px] font-semibold uppercase tracking-wide bg-black/5 border border-black/15 rounded px-1.5 h-[18px]'>
                                        {isMac ? '⌘ S' : 'Ctrl + S'}
                                    </kbd>
                                </ActionButton>
                            </Can>
                        ) : (
                            <Can action={'file.create'}>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    disabled={saving || loading}
                                    onClick={() => setModalVisible(true)}
                                    className='bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700 hover:text-white'
                                >
                                    Create File
                                </ActionButton>
                            </Can>
                        )}
                    </div>
                </div>

                {filename === '/.crabignore' || filename === '/.pteroignore' ? (
                    <div className='px-4 py-3 bg-cyan-500/10 border-b border-cyan-500/20'>
                        <p className='text-cyan-100 text-sm leading-relaxed'>
                            Editing{' '}
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>
                                {filename.slice(1)}
                            </code>{' '}
                            for backups without custom exclusions.{' '}
                            {filename === '/.pteroignore' && 'These rules only apply if .crabignore is missing. '}
                            Wildcards are supported by using an asterisk (
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>*</code>).
                            You can negate a prior rule by prepending an exclamation point (
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>!</code>
                            ).
                        </p>
                    </div>
                ) : null}

                <div className='h-[calc(100vh-14rem)] sm:h-[calc(100vh-18rem)] min-h-[24rem] [&>div>div]:h-full [&>div>div]:outline-hidden!'>
                    {loading ? (
                        <Spinner centered />
                    ) : (
                        <Editor
                            filename={filename}
                            initialContent={content}
                            language={language}
                            wordWrap={wordWrap}
                            onLanguageChanged={(l) => {
                                setDetectedLanguage(l);
                            }}
                            fetchContent={(value) => {
                                fetchFileContentRef.current = value;
                            }}
                            onContentChanged={handleContentChanged}
                            bindSetContent={(setter) => {
                                setEditorContentRef.current = setter;
                            }}
                            onContentSaved={() => {
                                if (action !== 'edit') {
                                    setModalVisible(true);
                                } else {
                                    void save().catch(() => {});
                                }
                            }}
                            className='w-full h-full'
                        />
                    )}
                </div>
            </div>
        </ServerContentBlock>
    );
};

const FileEditContainer = () => {
    const { action } = useParams<{ action: 'edit' | 'new' }>();
    const location = useLocation();
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const mode = action === 'edit' ? 'edit' : 'new';
    const filename = mode === 'edit' ? joinServerPath('/', getEditorFilename(location.pathname)) : '';
    const inherited = location.state?.fileEditor;
    const inheritedContent =
        inherited?.uuid === uuid && inherited.filename === filename && typeof inherited.content === 'string'
            ? inherited.content
            : undefined;
    return (
        <FileEditorSession
            key={`${uuid}:${mode}:${filename}:${mode === 'new' ? location.hash : ''}`}
            action={mode}
            filename={filename}
            inheritedContent={inheritedContent}
            inheritedSavedContent={
                inheritedContent !== undefined && typeof inherited?.savedContent === 'string'
                    ? inherited.savedContent
                    : undefined
            }
        />
    );
};

export default FileEditContainer;
