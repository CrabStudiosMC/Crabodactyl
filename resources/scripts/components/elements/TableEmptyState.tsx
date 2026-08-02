interface Props {
    icon: React.ReactNode;
    title: React.ReactNode;
    description: React.ReactNode;
}

export const TableEmptyStateContent = ({ icon, title, description }: Props) => (
    <div className='flex flex-col items-center justify-center px-4 py-16'>
        <div className='mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#ffffff08]'>{icon}</div>
        <h3 className='text-base font-medium text-zinc-200'>{title}</h3>
        <p className='mt-1 max-w-sm text-center text-sm text-zinc-400'>{description}</p>
    </div>
);

const TableEmptyState = (props: Props) => (
    <div className='overflow-hidden rounded-xl border border-[#ffffff12] bg-[radial-gradient(124.75%_124.75%_at_50.01%_-10.55%,_rgb(16,16,16)_0%,rgb(4,4,4)_100%)]'>
        <TableEmptyStateContent {...props} />
    </div>
);

export default TableEmptyState;
