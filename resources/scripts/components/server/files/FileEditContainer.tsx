// Modified by Crabodactyl.
import { encodePathSegments } from '@/helpers';
import type { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { FolderOpenFill, Gear } from '@gravity-ui/icons';
import { For } from 'million/react';
import { dirname } from 'pathe';
import { lazy } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { toast } from 'sonner';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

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
import FileManagerBreadcrumbs from '@/components/server/files/FileManagerBreadcrumbs';
import FileNameModal from '@/components/server/files/FileNameModal';

import { httpErrorToHuman } from '@/api/http';
import getFileContents from '@/api/server/files/getFileContents';
import saveFileContents from '@/api/server/files/saveFileContents';

import { ServerContext } from '@/state/server';

import useFlash from '@/plugins/useFlash';

const Editor = lazy(() => import('@/components/elements/editor/Editor'));

const isMac =
    typeof navigator !== 'undefined' && (/Mac|iPhone|iPad/.test(navigator.platform) || /Mac/.test(navigator.userAgent));

const FileEditContainer = () => {
    const [error, setError] = useState('');
    const { action, '*': rawFilename } = useParams<{ action: 'edit' | 'new'; '*': string }>();
    const [_, setLoading] = useState(action === 'edit');
    const [content, setContent] = useState('');
    const [modalVisible, setModalVisible] = useState(false);
    const [saving, setSaving] = useState(false);
    // Synchronous guard against repeat save invocations — Ctrl+S held down
    // fires the keymap repeatedly via browser key repeat, and `saving` state
    // updates async, so we'd otherwise queue many concurrent saves.
    const savingRef = useRef(false);

    // Editor view options. Persisted per-browser so the user's preference
    // sticks across sessions.
    const [wordWrap, setWordWrap] = useState(() => localStorage.getItem('pyro:editor:word-wrap') === '1');
    const [formatOnSave, setFormatOnSave] = useState(() => localStorage.getItem('pyro:editor:format-on-save') === '1');
    useEffect(() => {
        localStorage.setItem('pyro:editor:word-wrap', wordWrap ? '1' : '0');
    }, [wordWrap]);
    useEffect(() => {
        localStorage.setItem('pyro:editor:format-on-save', formatOnSave ? '1' : '0');
    }, [formatOnSave]);

    // Best-effort pretty-print for known structured formats. Falls through
    // unchanged if parsing fails so we never silently corrupt a malformed file.
    const tryFormat = (text: string, fname: string): string => {
        const lower = fname.toLowerCase();
        const trailingNewline = text.endsWith('\n') ? '\n' : '';
        try {
            if (lower.endsWith('.json') || lower.endsWith('.json5')) {
                return JSON.stringify(JSON.parse(text), null, 4) + trailingNewline;
            }
            if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
                const formatted = stringifyYaml(parseYaml(text), { indent: 2, lineWidth: 0 });
                return formatted + (formatted.endsWith('\n') ? '' : trailingNewline);
            }
            if (lower.endsWith('.toml')) {
                return stringifyToml(parseToml(text)) + trailingNewline;
            }
        } catch {
            // Leave malformed input alone; the linter (or daemon) will surface
            // the error rather than us silently writing garbage.
        }
        return text;
    };
    // Short cooldown after a save finishes so holding Ctrl+S doesn't
    // immediately re-trigger another save the moment savingRef clears.
    const cooldownUntilRef = useRef(0);
    const [language, setLanguage] = useState<LanguageDescription>();

    const [filename, setFilename] = useState<string>('');

    useEffect(() => {
        setFilename(decodeURIComponent(rawFilename ?? ''));
    }, [rawFilename]);

    const navigate = useNavigate();

    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const uuid = ServerContext.useStoreState((state) => state.server.data!.uuid);
    const setDirectory = ServerContext.useStoreActions((actions) => actions.files.setDirectory);
    const { addError, clearFlashes } = useFlash();

    // Persist unsaved content for new (unnamed) files so it survives a page
    // refresh before the user has had a chance to save. Keyed per-server only,
    // since a new file has no path yet and the directory state resets on reload.
    const draftKey = action === 'new' ? `pyro:editor:draft:${uuid}` : null;

    const handleContentChanged = useCallback(
        (value: string) => {
            if (draftKey) {
                sessionStorage.setItem(draftKey, value);
            }
        },
        [draftKey],
    );

    let fetchFileContent: null | (() => Promise<string>) = null;
    const setEditorContentRef = useRef<((content: string) => void) | null>(null);

    useEffect(() => {
        if (action === 'new') {
            return;
        }

        if (filename === '') {
            return;
        }

        setError('');
        setLoading(true);
        setDirectory(dirname(filename));
        getFileContents(uuid, filename)
            .then(setContent)
            .catch((error) => {
                console.error(error);
                setError(httpErrorToHuman(error));
            })
            .then(() => setLoading(false));
    }, [action, uuid, filename]);

    // Restore a previously-typed draft for a brand new file (e.g. after an
    // accidental refresh). Runs once the server uuid is known.
    useEffect(() => {
        if (!draftKey) return;
        const saved = sessionStorage.getItem(draftKey);
        if (saved) {
            setContent(saved);
        }
    }, [draftKey]);

    const save = (name?: string) => {
        if (savingRef.current) return Promise.resolve();
        if (Date.now() < cooldownUntilRef.current) return Promise.resolve();
        savingRef.current = true;
        // Delay-show the spinner so fast saves don't briefly flash one. If the
        // save resolves before the timer fires, the spinner never renders.
        const spinnerTimer = setTimeout(() => setSaving(true), 120);
        return new Promise<void>((resolve, reject) => {
            setLoading(true);
            clearFlashes('files:view');
            if (fetchFileContent) {
                let formattedPayload: string | null = null;
                fetchFileContent()
                    .then((content) => {
                        const finalName = name ?? filename;
                        const payload = formatOnSave ? tryFormat(content, finalName) : content;
                        // Track whether formatting actually changed the buffer
                        // so we only write back to the editor when it differs.
                        if (formatOnSave && payload !== content) {
                            formattedPayload = payload;
                        }
                        return saveFileContents(uuid, finalName, payload);
                    })
                    .then(() => {
                        if (formattedPayload !== null) {
                            setEditorContentRef.current?.(formattedPayload);
                        }

                        toast.success(`Saved ${name ?? filename}`);
                        if (name) {
                            // The new file now lives on disk; drop its draft so a
                            // later new-file session starts clean.
                            if (draftKey) {
                                sessionStorage.removeItem(draftKey);
                            }
                            navigate(`/server/${id}/files/edit/${encodePathSegments(name)}`);
                        }
                        resolve();
                    })
                    .catch((error) => {
                        console.error(error);
                        addError({ message: httpErrorToHuman(error), key: 'files:view' });
                        reject(error);
                    })
                    .finally(() => {
                        clearTimeout(spinnerTimer);
                        setLoading(false);
                        setSaving(false);
                        savingRef.current = false;
                        cooldownUntilRef.current = Date.now() + 800;
                    });
            } else {
                clearTimeout(spinnerTimer);
                setSaving(false);
                savingRef.current = false;
                cooldownUntilRef.current = Date.now() + 800;
            }
        });
    };

    if (error) {
        return <div>An error occurred.</div>;
    }

    return (
        <ServerContentBlock className='p-0!' title={action === 'edit' ? `Editing ${filename}` : `New File`}>
            <FlashMessageRender byKey={'files:view'} />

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
                onFileNamed={(name) => {
                    setModalVisible(false);
                    save(name);
                }}
            />

            <div className='sm:ml-14 sm:mr-14 mx-2 border-[1px] border-[#ffffff12] rounded-xl overflow-hidden bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
                {/* Breadcrumb + Save header — mirrors the file list's breadcrumb + search row */}
                <div className='flex items-center gap-3 px-3 py-2 border-b border-[#ffffff08]'>
                    <ErrorBoundary>
                        <div className='flex-1 min-w-0'>
                            <FileManagerBreadcrumbs
                                withinFileEditor
                                isNewFile={action !== 'edit'}
                                renderLeft={
                                    <FolderOpenFill
                                        width={18}
                                        height={18}
                                        fill='currentColor'
                                        className='ml-[19px] mr-4 text-zinc-400 flex-none'
                                    />
                                }
                            />
                        </div>
                    </ErrorBoundary>

                    <div className='flex flex-row gap-1 items-center flex-shrink-0'>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <ActionButton variant='secondary' size='sm' className='gap-2'>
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
                                    <span className='sm:inline hidden'>{language?.name ?? 'Language'}</span>
                                </ActionButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                className='max-h-60 overflow-auto z-99999 bg-[#0f0f0f] border border-[#ffffff12] rounded-lg shadow-lg p-1'
                                sideOffset={8}
                            >
                                <For each={languages.sort((a, b) => a.name.localeCompare(b.name))} memo>
                                    {(language) => (
                                        <DropdownMenuItem
                                            key={language.name}
                                            className='text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden'
                                            onSelect={() => {
                                                setLanguage(languages.find((l) => l.name === language.name));
                                            }}
                                        >
                                            {language.name}
                                        </DropdownMenuItem>
                                    )}
                                </For>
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
                                className='z-99999 bg-none! bg-[#181818]! backdrop-blur-none! border border-[#ffffff14] rounded-lg shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-[#ffffff06] p-1.5 min-w-[14rem]'
                                sideOffset={6}
                                align='end'
                            >
                                <DropdownMenuItem
                                    className='flex items-center justify-between gap-3 text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden'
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
                                    className='flex items-center justify-between gap-3 text-sm text-[#ffffff88] hover:text-[#ffffff] hover:bg-[#ffffff11] focus:bg-[#ffffff11] focus:text-[#ffffff] rounded-md px-3 py-1.5 cursor-pointer outline-hidden'
                                    onSelect={(e) => {
                                        e.preventDefault();
                                        setFormatOnSave((v) => !v);
                                    }}
                                >
                                    Format on save (JSON)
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
                                    disabled={saving}
                                    onClick={() => save()}
                                    className='bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700 hover:text-white gap-2'
                                >
                                    {saving ? <Spinner size='small' /> : null}
                                    {saving ? 'Saving' : 'Save'}
                                    {!saving && (
                                        <kbd className='hidden lg:inline-flex items-center leading-none font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-100/80 bg-emerald-700/60 border border-emerald-800/60 rounded px-1.5 h-[18px]'>
                                            {isMac ? '⌘ S' : 'Ctrl + S'}
                                        </kbd>
                                    )}
                                </ActionButton>
                            </Can>
                        ) : (
                            <Can action={'file.create'}>
                                <ActionButton
                                    variant='secondary'
                                    size='sm'
                                    onClick={() => setModalVisible(true)}
                                    className='bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700 hover:text-white'
                                >
                                    Create File
                                </ActionButton>
                            </Can>
                        )}
                    </div>
                </div>

                {filename === '.pyroignore' ? (
                    <div className='px-4 py-3 bg-cyan-500/10 border-b border-cyan-500/20'>
                        <p className='text-cyan-100 text-sm leading-relaxed'>
                            You&apos;re editing a{' '}
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>
                                .pyroignore
                            </code>{' '}
                            file. Any files or directories listed here will be excluded from backups. Wildcards are
                            supported by using an asterisk (
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>*</code>).
                            You can negate a prior rule by prepending an exclamation point (
                            <code className='font-mono bg-[#ffffff15] text-cyan-200 rounded-md py-px px-1.5'>!</code>
                            ).
                        </p>
                    </div>
                ) : null}

                <div className='h-[calc(100vh-14rem)] sm:h-[calc(100vh-18rem)] min-h-[24rem] [&>div>div]:h-full [&>div>div]:outline-hidden!'>
                    <Editor
                        filename={filename}
                        initialContent={content}
                        language={language}
                        wordWrap={wordWrap}
                        onLanguageChanged={(l) => {
                            setLanguage(l);
                        }}
                        fetchContent={(value) => {
                            fetchFileContent = value;
                        }}
                        onContentChanged={action === 'new' ? handleContentChanged : undefined}
                        bindSetContent={(setter) => {
                            setEditorContentRef.current = setter;
                        }}
                        onContentSaved={() => {
                            if (action !== 'edit') {
                                setModalVisible(true);
                            } else {
                                save();
                            }
                        }}
                        className='w-full h-full'
                    />
                </div>
            </div>
        </ServerContentBlock>
    );
};

export default FileEditContainer;
