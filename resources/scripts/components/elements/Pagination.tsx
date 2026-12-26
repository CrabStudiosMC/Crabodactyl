// Modified by Crabodactyl.
import { ArrowLeft, ArrowRight } from '@gravity-ui/icons';

import { PaginatedResult } from '@/api/http';

interface RenderFuncProps<T> {
    items: T[];
    isLastPage: boolean;
    isFirstPage: boolean;
}

interface Props<T> {
    data: PaginatedResult<T>;
    footerClassName?: string;
    showGoToLast?: boolean;
    showGoToFirst?: boolean;
    onPageSelect: (page: number) => void;
    children: (props: RenderFuncProps<T>) => React.ReactNode;
}

// Always shows first + last; expands a 3-wide window around the current
// page; bridges gaps with an ellipsis. Result fits in ≤ 7 chips, so the
// row stays a fixed width as pages change.
const buildPageList = (current: number, total: number): (number | 'ellipsis')[] => {
    if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
    }

    const pages: (number | 'ellipsis')[] = [1];
    const left = Math.max(2, current - 1);
    const right = Math.min(total - 1, current + 1);

    if (left > 2) pages.push('ellipsis');
    for (let i = left; i <= right; i++) pages.push(i);
    if (right < total - 1) pages.push('ellipsis');
    pages.push(total);

    return pages;
};

function Pagination<T>({
    data: { items, pagination },
    footerClassName = 'mt-4 px-1',
    onPageSelect,
    children,
}: Props<T>) {
    const isFirstPage = pagination.currentPage === 1;
    const isLastPage = pagination.currentPage >= pagination.totalPages;

    if (pagination.totalPages <= 1) {
        return <>{children({ items, isFirstPage, isLastPage })}</>;
    }

    const pageList = buildPageList(pagination.currentPage, pagination.totalPages);

    const navClass =
        'h-8 w-8 flex items-center justify-center rounded-md border border-[#ffffff12] bg-[#ffffff05] text-zinc-300 hover:bg-[#ffffff0d] hover:text-zinc-100 hover:border-[#ffffff20] transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#ffffff05] disabled:hover:text-zinc-300 disabled:hover:border-[#ffffff12] cursor-pointer';

    return (
        <>
            {children({ items, isFirstPage, isLastPage })}
            <div className={`flex items-center justify-between gap-3 text-xs text-zinc-400 ${footerClassName}`}>
                <span>
                    Page <span className='text-zinc-100 font-medium'>{pagination.currentPage}</span> of{' '}
                    <span className='text-zinc-100 font-medium'>{pagination.totalPages}</span>
                </span>
                <div className='flex items-center gap-1'>
                    <button
                        type='button'
                        onClick={() => !isFirstPage && onPageSelect(pagination.currentPage - 1)}
                        disabled={isFirstPage}
                        className={navClass}
                        aria-label='Previous page'
                    >
                        <ArrowLeft width={14} height={14} fill='currentColor' />
                    </button>
                    {pageList.map((entry, idx) =>
                        entry === 'ellipsis' ? (
                            <span
                                key={`ellipsis-${idx}`}
                                className='h-8 w-8 flex items-center justify-center text-zinc-500 select-none'
                                aria-hidden
                            >
                                …
                            </span>
                        ) : (
                            <button
                                key={entry}
                                type='button'
                                onClick={() => entry !== pagination.currentPage && onPageSelect(entry)}
                                aria-current={entry === pagination.currentPage ? 'page' : undefined}
                                className={
                                    entry === pagination.currentPage
                                        ? 'h-8 min-w-8 px-2.5 flex items-center justify-center rounded-md text-sm font-semibold bg-brand text-white border border-brand cursor-default'
                                        : 'h-8 min-w-8 px-2.5 flex items-center justify-center rounded-md text-sm font-medium border border-[#ffffff12] bg-[#ffffff05] text-zinc-300 hover:bg-[#ffffff0d] hover:text-zinc-100 hover:border-[#ffffff20] transition-colors cursor-pointer'
                                }
                            >
                                {entry}
                            </button>
                        ),
                    )}
                    <button
                        type='button'
                        onClick={() => !isLastPage && onPageSelect(pagination.currentPage + 1)}
                        disabled={isLastPage}
                        className={navClass}
                        aria-label='Next page'
                    >
                        <ArrowRight width={14} height={14} fill='currentColor' />
                    </button>
                </div>
            </div>
        </>
    );
}

export default Pagination;
