// Modified by Crabodactyl.
import { encodePathSegments } from '@/helpers';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useParams } from 'react-router-dom';

import { ServerContext } from '@/state/server';

interface Props {
    renderLeft?: JSX.Element;
    withinFileEditor?: boolean;
    isNewFile?: boolean;
}

const FileManagerBreadcrumbs = ({ renderLeft, withinFileEditor, isNewFile }: Props) => {
    const id = ServerContext.useStoreState((state) => state.server.data!.id);
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    const params = useParams<'*'>();

    const [file, setFile] = useState<string>();

    useEffect(() => {
        if (!withinFileEditor || isNewFile) {
            return;
        }

        if (withinFileEditor && params['*'] !== undefined && !isNewFile) {
            setFile(decodeURIComponent(params['*']).split('/').pop());
        }
    }, [withinFileEditor, isNewFile]);

    const breadcrumbs = (): { name: string; path?: string }[] => {
        if (directory === '.') {
            return [];
        }

        return directory
            .split('/')
            .filter((directory) => !!directory)
            .map((directory, index, dirs) => {
                if (!withinFileEditor && index === dirs.length - 1) {
                    return { name: directory };
                }

                return { name: directory, path: `/${dirs.slice(0, index + 1).join('/')}` };
            });
    };

    // Adaptive MAX_VISIBLE. Watch the container width via ResizeObserver and
    // estimate how many crumbs fit, so deep paths show as many segments as
    // possible on wide screens before collapsing the middle to "…".
    // ~80px per crumb (14ch text-xs averages ~70px + 10px chevron + padding).
    const containerRef = useRef<HTMLDivElement>(null);
    const [maxVisible, setMaxVisible] = useState(4);
    useLayoutEffect(() => {
        const el = containerRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;

        const recompute = () => {
            // Subtract space for the leading folder icon + "root >" + final
            // crumb so we only allocate the leftover to middle segments.
            const usable = Math.max(0, el.clientWidth - 140);
            const estimated = Math.max(3, Math.min(12, Math.floor(usable / 80)));
            setMaxVisible(estimated);
        };

        const observer = new ResizeObserver(recompute);
        observer.observe(el);
        recompute();
        return () => observer.disconnect();
    }, []);

    // Collapse the middle of deep paths only once we exceed what fits in the
    // current container width. Always keep the first crumb and the last two.
    const allCrumbs = breadcrumbs();
    const displayCrumbs =
        allCrumbs.length > maxVisible
            ? [allCrumbs[0], { name: '…' } as { name: string; path?: string }, ...allCrumbs.slice(-(maxVisible - 2))]
            : allCrumbs;

    const Chevron = () => (
        <svg
            xmlns='http://www.w3.org/2000/svg'
            fill='none'
            viewBox='0 0 24 24'
            strokeWidth={1.5}
            stroke='currentColor'
            className='w-3 h-3 flex-none'
        >
            <path strokeLinecap='round' strokeLinejoin='round' d='m8.25 4.5 7.5 7.5-7.5 7.5' />
        </svg>
    );

    return (
        <div
            ref={containerRef}
            className={`group select-none flex grow-0 items-center text-xs uppercase tracking-wide overflow-hidden min-w-0`}
        >
            <NavLink
                to={`/server/${id}/files`}
                className={`flex items-center px-1 py-2 -my-2 text-zinc-200 no-underline hover:text-zinc-100 flex-none cursor-pointer`}
            >
                {renderLeft || <div className={`w-12`} />}
                root
            </NavLink>
            <Chevron />
            {displayCrumbs.map((crumb, index) =>
                crumb.path ? (
                    <Fragment key={index}>
                        <NavLink
                            to={`/server/${id}/files#${encodePathSegments(crumb.path)}`}
                            className={`px-1 py-2 -my-2 text-zinc-200 no-underline hover:text-zinc-100 truncate max-w-[24ch] inline-block`}
                            title={crumb.name}
                        >
                            {crumb.name}
                        </NavLink>
                        <Chevron />
                    </Fragment>
                ) : (
                    <span
                        key={index}
                        className={`px-1 py-2 -my-2 text-zinc-300 truncate max-w-[28ch] inline-block`}
                        title={crumb.name}
                    >
                        {crumb.name}
                    </span>
                ),
            )}
            {file && (
                <Fragment>
                    <span className={`px-1 text-zinc-300 truncate max-w-[40ch] inline-block`} title={file}>
                        {file}
                    </span>
                </Fragment>
            )}
        </div>
    );
};

export default FileManagerBreadcrumbs;
