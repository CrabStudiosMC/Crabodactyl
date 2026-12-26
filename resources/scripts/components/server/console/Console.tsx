// Modified by Crabodactyl.
import { ChevronDown, ChevronUp, CloudArrowUpIn, Magnifier, Xmark } from '@gravity-ui/icons';
import { FitAddon } from '@xterm/addon-fit';
import { ISearchOptions, SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { ITerminalOptions, Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import axios from 'axios';
import clsx from 'clsx';
import debounce from 'debounce';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import Spinner from '@/components/elements/Spinner';
import SpinnerOverlay from '@/components/elements/SpinnerOverlay';
import styles from '@/components/server/console/console.module.css';
import { SocketEvent, SocketRequest } from '@/components/server/events';

import { ServerContext } from '@/state/server';

import useEventListener from '@/plugins/useEventListener';
import { usePermissions } from '@/plugins/usePermissions';
import { usePersistedState } from '@/plugins/usePersistedState';

// mclo.gs keeps the most recent ~25k lines and accepts up to ~10 MiB.
// Send the tail (most recent output) so we stay within both limits while
// preserving the lines that actually matter for debugging.
const MCLOGS_MAX_LINES = 25000;
const MCLOGS_MAX_BYTES = 10 * 1024 * 1024;

interface MclogsResponse {
    success: boolean;
    id?: string;
    url?: string;
    raw?: string;
    error?: string;
}

const theme = {
    // background: 'rgba(0, 0, 0, 0)',
    background: '#131313',
    cursor: 'transparent',
    black: '#000000',
    red: '#E54B4B',
    green: '#9ECE58',
    yellow: '#FAED70',
    blue: '#396FE2',
    magenta: '#BB80B3',
    cyan: '#2DDAFD',
    white: '#d0d0d0',
    brightBlack: 'rgba(255, 255, 255, 0.2)',
    brightRed: '#FF5370',
    brightGreen: '#C3E88D',
    brightYellow: '#FFCB6B',
    brightBlue: '#82AAFF',
    brightMagenta: '#C792EA',
    brightCyan: '#89DDFF',
    brightWhite: '#ffffff',
    selection: '#FAF089',
    // Match the site's OverlayScrollbars light theme.
    scrollbarSliderBackground: 'rgba(255, 255, 255, 0.44)',
    scrollbarSliderHoverBackground: 'rgba(255, 255, 255, 0.55)',
    scrollbarSliderActiveBackground: 'rgba(255, 255, 255, 0.66)',
};

const terminalProps: ITerminalOptions = {
    disableStdin: true,
    cursorStyle: 'underline',
    cursorInactiveStyle: 'none',
    allowTransparency: true,
    screenReaderMode: true,
    // The search addon highlights matches via terminal.registerDecoration(), which is
    // still a "proposed" API in xterm 5.5. Without this flag, findNext() throws as soon
    // as it tries to decorate a match, the error is swallowed by the debounced handler,
    // and the search bar is left stuck on "0/0" with no highlights.
    allowProposedApi: true,
    fontSize: window.innerWidth < 640 ? 11 : 12,
    fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Consolas, "Liberation Mono", Menlo, monospace',
    theme: theme,
};

// Highlight styling for in-console search matches. Tuned to read clearly against
// the #131313 terminal background without washing out the log text underneath:
// every match gets a soft amber outline, the active one is filled a touch more.
const SEARCH_DECORATIONS: ISearchOptions['decorations'] = {
    matchBackground: '#3a3a1f',
    matchBorder: '#8f7a1a',
    matchOverviewRuler: '#FAED70',
    activeMatchBackground: '#5c531a',
    activeMatchBorder: '#FFCB6B',
    activeMatchColorOverviewRuler: '#FFCB6B',
};

const Console = () => {
    const TERMINAL_PRELUDE = '\u001b[1m\u001b[33mcontainer@crabodactyl~ \u001b[0m';
    const ref = useRef<HTMLDivElement>(null);
    const terminal = useMemo(
        () =>
            new Terminal({
                ...terminalProps,
                rows: window.innerWidth < 640 ? 20 : 25,
                scrollback: 10000,
            }),
        [],
    );
    // Memoize addons so the load-addon effect doesn't re-attach new instances
    // every render, and so the resize handler always references the same
    // FitAddon as the terminal it's calling fit() on.
    const fitAddon = useMemo(() => new FitAddon(), []);
    const searchAddon = useMemo(() => new SearchAddon(), []);
    const webLinksAddon = useMemo(() => new WebLinksAddon(), []);
    const { connected, instance } = ServerContext.useStoreState((state) => state.socket);
    const [canSendCommands] = usePermissions(['control.console']);
    const serverId = ServerContext.useStoreState((state) => state.server.data!.id);
    const isTransferring = ServerContext.useStoreState((state) => state.server.data!.isTransferring);
    const [history, setHistory] = usePersistedState<string[]>(`${serverId}:command_history`, []);
    const [historyIndex, setHistoryIndex] = useState(-1);
    const [command, setCommand] = useState('');
    const [completionDismissed, setCompletionDismissed] = useState(false);
    const [uploadingLogs, setUploadingLogs] = useState(false);
    const [showJumpToBottom, setShowJumpToBottom] = useState(false);
    const commandInputRef = useRef<HTMLInputElement>(null);

    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [searchResults, setSearchResults] = useState({ resultIndex: -1, resultCount: 0 });
    const commandCompletion = useMemo(() => {
        if (!command || completionDismissed || historyIndex !== -1) return null;

        const prefix = command.toLocaleLowerCase();
        return (
            (history ?? []).find(
                (entry) => entry.length > command.length && entry.toLocaleLowerCase().startsWith(prefix),
            ) ?? null
        );
    }, [command, completionDismissed, history, historyIndex]);

    const acceptCommandCompletion = () => {
        if (!commandCompletion) return;

        setCommand(commandCompletion);
        setHistoryIndex(-1);
        setCompletionDismissed(false);

        requestAnimationFrame(() => {
            commandInputRef.current?.focus();
            commandInputRef.current?.setSelectionRange(commandCompletion.length, commandCompletion.length);
        });
    };

    // The newest output is at the bottom of the buffer, so the primary search
    // direction is upward (findPrevious): as-you-type and Enter surface the
    // most recent match first, older matches follow.
    const findOlderMatch = useCallback(
        (term: string, incremental = false) => {
            if (!term) {
                searchAddon.clearDecorations();
                setSearchResults({ resultIndex: -1, resultCount: 0 });
                return;
            }
            searchAddon.findPrevious(term, { incremental, decorations: SEARCH_DECORATIONS });
        },
        [searchAddon],
    );

    const findNewerMatch = useCallback(
        (term: string) => {
            if (term) searchAddon.findNext(term, { decorations: SEARCH_DECORATIONS });
        },
        [searchAddon],
    );

    // Debounce the as-you-type search so huge scrollback buffers stay responsive.
    const debouncedSearch = useMemo(
        () => debounce((term: string) => findOlderMatch(term, true), 120),
        [findOlderMatch],
    );

    const openSearch = useCallback(() => setSearchOpen(true), []);

    const closeSearch = useCallback(() => {
        setSearchOpen(false);
        setSearchTerm('');
        searchAddon.clearDecorations();
        setSearchResults({ resultIndex: -1, resultCount: 0 });
        terminal.focus();
    }, [searchAddon, terminal]);

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.currentTarget.value;
        setSearchTerm(value);
        debouncedSearch(value);
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) findNewerMatch(searchTerm);
            else findOlderMatch(searchTerm);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeSearch();
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
            // Re-trigger of the shortcut while already open: keep our bar, not the browser's.
            e.preventDefault();
            e.currentTarget.select();
        }
    };

    // Open search on Ctrl/Cmd+F from anywhere inside the console card (e.g. the
    // command input). The terminal itself is handled by its custom key handler.
    const handleConsoleKeyDown = (e: React.KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
            e.preventDefault();
            setSearchOpen(true);
        }
    };

    // Keep the "n of m" counter in sync as matches are found/cleared.
    useEffect(() => {
        const disposable = searchAddon.onDidChangeResults((results) => setSearchResults(results));
        return () => disposable.dispose();
    }, [searchAddon]);

    // Focus the field as soon as the bar opens.
    useEffect(() => {
        if (searchOpen) {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        }
    }, [searchOpen]);

    // Reads the full visible scrollback out of the xterm buffer as plain text,
    // capped to the most recent MCLOGS_MAX_LINES rows (and ~10 MiB) so we stay
    // within mclo.gs's limits while keeping the lines that matter for debugging.
    const getConsoleText = (): string => {
        const buffer = terminal.buffer.active;
        const total = buffer.length;
        const start = Math.max(0, total - MCLOGS_MAX_LINES);
        const lines: string[] = [];
        for (let i = start; i < total; i++) {
            const line = buffer.getLine(i);
            if (line === undefined) {
                continue;
            }
            lines.push(line.translateToString(true));
        }
        // Drop trailing blank rows that xterm pads the buffer with.
        while (lines.length > 0 && lines[lines.length - 1] === '') {
            lines.pop();
        }
        let content = lines.join('\n');
        // Byte-cap as a final safeguard; trim from the front to keep the tail.
        if (content.length > MCLOGS_MAX_BYTES) {
            content = content.slice(content.length - MCLOGS_MAX_BYTES);
        }
        return content;
    };

    const handleUploadLogs = async () => {
        if (uploadingLogs) {
            return;
        }

        const content = getConsoleText().trim();
        if (content.length === 0) {
            toast.info('No console output to upload.');
            return;
        }

        setUploadingLogs(true);
        const toastId = toast.loading('Uploading logs to mclo.gs…');
        try {
            const params = new URLSearchParams();
            params.append('content', content);

            const { data } = await axios.post<MclogsResponse>('https://api.mclo.gs/1/log', params, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            });

            if (!data.success || !data.url) {
                throw new Error(data.error || 'mclo.gs returned an unexpected response.');
            }

            const url = data.url;
            toast.success(
                <div className='flex w-full flex-col items-start gap-0.5 text-left'>
                    <span>Logs uploaded</span>
                    <a
                        href={url}
                        target='_blank'
                        rel='noopener noreferrer'
                        className='font-mono text-xs text-zinc-400 break-all underline transition-colors hover:text-zinc-200'
                    >
                        {url}
                    </a>
                </div>,
                { id: toastId, duration: 15000 },
            );
        } catch (error) {
            let message = 'Failed to upload logs.';
            if (axios.isAxiosError<MclogsResponse>(error) && error.response?.data?.error) {
                message = error.response.data.error;
            } else if (error instanceof Error && error.message) {
                message = error.message;
            }
            toast.error(message, { id: toastId });
        } finally {
            setUploadingLogs(false);
        }
    };

    const handleConsoleOutput = (line: string, prelude = false) =>
        terminal.writeln((prelude ? TERMINAL_PRELUDE : '') + line.replace(/(?:\r\n|\r|\n)$/im, '') + '\u001b[0m');

    const handleTransferStatus = (status: string) => {
        switch (status) {
            // Sent by either the source or target node if a failure occurs.
            case 'failure':
                terminal.writeln(TERMINAL_PRELUDE + 'Transfer has failed.\u001b[0m');
                return;
        }
    };

    const handleDaemonErrorOutput = (line: string) =>
        terminal.writeln(
            TERMINAL_PRELUDE + '\u001b[1m\u001b[41m' + line.replace(/(?:\r\n|\r|\n)$/im, '') + '\u001b[0m',
        );

    const handlePowerChangeEvent = (state: string) =>
        terminal.writeln(TERMINAL_PRELUDE + 'Server marked as ' + state + '...\u001b[0m');

    const handleCommandKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape' && commandCompletion) {
            e.preventDefault();
            setCompletionDismissed(true);
            return;
        }

        if (e.key === 'Tab' && commandCompletion) {
            e.preventDefault();
            acceptCommandCompletion();
            return;
        }

        if (e.key === 'ArrowUp') {
            const newIndex = Math.min(historyIndex + 1, (history ?? []).length - 1);

            setHistoryIndex(newIndex);
            setCommand(history?.[newIndex] ?? '');

            // By default up arrow will also bring the cursor to the start of the line,
            // so we'll preventDefault to keep it at the end.
            e.preventDefault();
        }

        if (e.key === 'ArrowDown') {
            const newIndex = Math.max(historyIndex - 1, -1);

            setHistoryIndex(newIndex);
            setCommand(history?.[newIndex] ?? '');
            e.preventDefault();
        }

        if (e.key === 'Enter' && command.length > 0) {
            setHistory((prevHistory) => [command, ...(prevHistory ?? [])].slice(0, 32));
            setHistoryIndex(-1);
            setCompletionDismissed(false);

            if (instance) instance.send('send command', command);
            setCommand('');
        }
    };

    useEffect(() => {
        if (connected && ref.current && !terminal.element) {
            terminal.loadAddon(fitAddon);
            terminal.loadAddon(searchAddon);
            terminal.loadAddon(webLinksAddon);

            terminal.open(ref.current);
            fitAddon.fit();

            // Add support for capturing keys
            terminal.attachCustomKeyEventHandler((e: KeyboardEvent) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
                    document.execCommand('copy');
                    return false;
                }
                if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
                    // Open our in-console search instead of the browser's find bar.
                    e.preventDefault();
                    setSearchOpen(true);
                    return false;
                }
                return true;
            });
        }
    }, [terminal, connected]);

    const handleResize = useMemo(
        () =>
            debounce(() => {
                if (terminal.element) {
                    // Update font size based on window width
                    const newFontSize = window.innerWidth < 640 ? 11 : 12;
                    terminal.options.fontSize = newFontSize;
                    fitAddon.fit();
                }
            }, 100),
        [terminal, fitAddon],
    );

    useEventListener('resize', handleResize);

    useEffect(() => {
        const container = ref.current;
        if (!container) return;

        const observer = new ResizeObserver(() => handleResize());
        observer.observe(container);

        return () => {
            observer.disconnect();
            handleResize.clear();
        };
    }, [handleResize]);

    useEffect(() => {
        const updateScrollPosition = () => {
            const buffer = terminal.buffer.active;
            setShowJumpToBottom(buffer.baseY - buffer.viewportY >= 5);
        };

        const scrollListener = terminal.onScroll(updateScrollPosition);
        const writeListener = terminal.onWriteParsed(updateScrollPosition);
        const resizeListener = terminal.onResize(updateScrollPosition);
        updateScrollPosition();

        return () => {
            scrollListener.dispose();
            writeListener.dispose();
            resizeListener.dispose();
        };
    }, [terminal]);

    useEffect(() => {
        const listeners: Record<string, (s: string) => void> = {
            [SocketEvent.STATUS]: handlePowerChangeEvent,
            [SocketEvent.CONSOLE_OUTPUT]: handleConsoleOutput,
            [SocketEvent.INSTALL_OUTPUT]: handleConsoleOutput,
            [SocketEvent.TRANSFER_LOGS]: handleConsoleOutput,
            [SocketEvent.TRANSFER_STATUS]: handleTransferStatus,
            [SocketEvent.DAEMON_MESSAGE]: (line) => handleConsoleOutput(line, true),
            [SocketEvent.DAEMON_ERROR]: handleDaemonErrorOutput,
        };

        if (connected && instance) {
            // Do not clear the console if the server is being transferred.
            if (!isTransferring) {
                terminal.clear();
            }

            Object.keys(listeners).forEach((key: string) => {
                const listener = listeners[key];
                if (listener === undefined) {
                    return;
                }

                instance.addListener(key, listener);
            });
            instance.send(SocketRequest.SEND_LOGS);
        }

        return () => {
            if (instance) {
                Object.keys(listeners).forEach((key: string) => {
                    const listener = listeners[key];
                    if (listener === undefined) {
                        return;
                    }

                    instance.removeListener(key, listener);
                });
            }
        };
    }, [connected, instance]);

    return (
        <div
            className='group bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border-[1px] border-[#ffffff12] rounded-xl hover:border-[#ffffff20] transition-all duration-150 overflow-hidden shadow-sm'
            onKeyDown={handleConsoleKeyDown}
        >
            <div className='flex flex-wrap items-center justify-between gap-2 border-b-[1px] border-[#ffffff11] bg-[#0f0f0f] px-3 py-2'>
                <h3 className='flex-1 sm:flex-none text-sm font-semibold text-zinc-100 transition-colors duration-150 group-hover:text-white'>
                    Console
                </h3>
                <div className={clsx(searchOpen ? 'contents sm:flex' : 'flex', 'items-center gap-2')}>
                    {/* Expands in place into the search field instead of opening an
                        overlay — the icon button is the left edge of the control. */}
                    <div
                        data-focus-field
                        className={clsx(
                            'inline-flex items-center rounded-lg border transition-colors',
                            searchOpen
                                ? 'order-2 w-full min-w-0 sm:order-none sm:w-auto border-[#ffffff20] bg-[#ffffff14]'
                                : 'border-[#ffffff15] bg-[#ffffff0d] hover:bg-[#ffffff14] hover:border-[#ffffff20]',
                        )}
                    >
                        <button
                            type='button'
                            onClick={() => (searchOpen ? closeSearch() : openSearch())}
                            aria-label='Search console output'
                            title='Search output (Ctrl+F)'
                            className={clsx(
                                'inline-flex items-center justify-center px-2 py-1.5 transition-colors cursor-pointer',
                                searchOpen ? 'text-zinc-100' : 'text-zinc-300 hover:text-zinc-100',
                            )}
                        >
                            <Magnifier className='w-3.5 h-3.5 shrink-0' aria-hidden />
                        </button>
                        <input
                            ref={searchInputRef}
                            type='text'
                            value={searchTerm}
                            onChange={handleSearchChange}
                            onKeyDown={handleSearchKeyDown}
                            placeholder='Search output...'
                            aria-label='Search console output'
                            aria-hidden={!searchOpen}
                            tabIndex={searchOpen ? 0 : -1}
                            autoCorrect='off'
                            autoCapitalize='none'
                            spellCheck={false}
                            className={clsx(
                                'border-0 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:ring-0 transition-all duration-200',
                                searchOpen
                                    ? 'min-w-0 flex-1 sm:flex-none sm:w-44 opacity-100 pr-1'
                                    : 'w-0 p-0 opacity-0 pointer-events-none',
                            )}
                        />
                        {searchOpen && (
                            <>
                                {searchTerm.length > 0 && (
                                    <span
                                        className={clsx(
                                            'min-w-[2.75rem] select-none text-center text-[11px] tabular-nums',
                                            searchResults.resultCount === 0 ? 'text-red-400/80' : 'text-zinc-500',
                                        )}
                                    >
                                        {searchResults.resultCount > 0
                                            ? `${searchResults.resultIndex >= 0 ? searchResults.resultIndex + 1 : '–'}/${searchResults.resultCount}`
                                            : '0/0'}
                                    </span>
                                )}
                                <div className='flex items-center gap-0.5 pr-1'>
                                    <button
                                        type='button'
                                        onClick={() => findOlderMatch(searchTerm)}
                                        disabled={searchResults.resultCount === 0}
                                        aria-label='Older match'
                                        title='Older match (Enter)'
                                        className='flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors duration-150 hover:bg-[#ffffff14] hover:text-zinc-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400'
                                    >
                                        <ChevronUp className='w-3.5 h-3.5' aria-hidden />
                                    </button>
                                    <button
                                        type='button'
                                        onClick={() => findNewerMatch(searchTerm)}
                                        disabled={searchResults.resultCount === 0}
                                        aria-label='Newer match'
                                        title='Newer match (Shift+Enter)'
                                        className='flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors duration-150 hover:bg-[#ffffff14] hover:text-zinc-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400'
                                    >
                                        <ChevronDown className='w-3.5 h-3.5' aria-hidden />
                                    </button>
                                    <button
                                        type='button'
                                        onClick={closeSearch}
                                        aria-label='Close search'
                                        title='Close (Esc)'
                                        className='flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors duration-150 hover:bg-[#ffffff14] hover:text-zinc-100 cursor-pointer'
                                    >
                                        <Xmark className='w-3.5 h-3.5' aria-hidden />
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                    <button
                        type='button'
                        onClick={handleUploadLogs}
                        disabled={uploadingLogs}
                        title='Upload the console output to mclo.gs and get a shareable link'
                        className='order-1 sm:order-none inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#ffffff15] bg-[#ffffff0d] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[#ffffff14] hover:border-[#ffffff20] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'
                    >
                        {uploadingLogs ? (
                            <Spinner size='small' />
                        ) : (
                            <CloudArrowUpIn className='w-3.5 h-3.5 shrink-0' aria-hidden />
                        )}
                        {uploadingLogs ? 'Uploading…' : 'Upload logs'}
                    </button>
                </div>
            </div>
            <div className='relative'>
                <SpinnerOverlay visible={!connected} size={'large'} />
                <div className='relative bg-[#131313] h-[280px] sm:h-[380px] p-3 sm:p-4 font-mono overflow-hidden'>
                    <div className='h-full w-full'>
                        <div ref={ref} className={clsx('h-full w-full', styles.console)} />
                    </div>
                    {connected && showJumpToBottom && (
                        <button
                            type='button'
                            onClick={() => {
                                terminal.scrollToBottom();
                                terminal.focus();
                            }}
                            className='absolute bottom-3 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#ffffff20] bg-[#181818] px-3 py-1.5 font-sans text-xs font-medium text-zinc-200 shadow-lg transition-colors hover:bg-[#242424] hover:text-orange-400 cursor-pointer'
                        >
                            <ChevronDown className='h-3.5 w-3.5' aria-hidden />
                            Jump to bottom
                        </button>
                    )}
                </div>
                {canSendCommands && (
                    <div
                        data-focus-field
                        className='relative rounded-b-xl border-t-[1px] border-[#ffffff11] bg-[#0f0f0f] transition-colors duration-150 focus-within:bg-[#1a1a1a]'
                    >
                        {commandCompletion && (
                            <div className='pointer-events-none absolute inset-0 z-20 flex items-center overflow-hidden whitespace-pre px-3 py-1.5 font-mono text-xs sm:px-4 sm:py-2 sm:text-sm'>
                                <span aria-hidden className='invisible'>
                                    {command}
                                </span>
                                <button
                                    type='button'
                                    tabIndex={-1}
                                    aria-label={`Complete command to ${commandCompletion}`}
                                    onPointerDown={(e) => e.preventDefault()}
                                    onClick={acceptCommandCompletion}
                                    className='pointer-events-auto hidden min-w-0 cursor-pointer items-center [@media(pointer:coarse)]:flex'
                                >
                                    <span aria-hidden className='text-zinc-500/60'>
                                        {commandCompletion.slice(command.length)}
                                    </span>
                                    <span className='ml-2 shrink-0 rounded border border-[#ffffff14] bg-[#181818] px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-400 shadow-sm'>
                                        Tap
                                    </span>
                                </button>
                                <span aria-hidden className='flex min-w-0 items-center [@media(pointer:coarse)]:hidden'>
                                    <span className='text-zinc-500/60'>{commandCompletion.slice(command.length)}</span>
                                    <kbd className='ml-2 flex shrink-0 items-center gap-1 rounded border border-[#ffffff14] bg-[#181818] px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-400 shadow-sm'>
                                        TAB <span className='text-zinc-500'>⇥</span>
                                    </kbd>
                                </span>
                            </div>
                        )}
                        <input
                            ref={commandInputRef}
                            className='relative z-10 w-full bg-transparent px-3 py-1.5 sm:px-4 sm:py-2 font-mono text-xs sm:text-sm text-zinc-100 placeholder-zinc-500 border-0 outline-none focus:ring-0 focus:outline-none'
                            type='text'
                            value={command}
                            onChange={(e) => {
                                setCommand(e.currentTarget.value);
                                setHistoryIndex(-1);
                                setCompletionDismissed(false);
                            }}
                            placeholder='Type a command...'
                            aria-label='Console command input.'
                            aria-autocomplete='inline'
                            disabled={!instance || !connected}
                            onKeyDown={handleCommandKeyDown}
                            autoComplete='off'
                            autoCorrect='off'
                            autoCapitalize='none'
                            spellCheck={false}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};

export default Console;
