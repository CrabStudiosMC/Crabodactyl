// Modified by Crabodactyl.
import Spinner, { SpinnerSize } from '@/components/elements/Spinner';

interface Props {
    visible: boolean;
    fixed?: boolean;
    size?: SpinnerSize;
    backgroundOpacity?: number;
    children?: React.ReactNode;
}

const SpinnerOverlay: React.FC<Props> = ({
    visible,
    fixed = false,
    size = 'base',
    backgroundOpacity = 0.65,
    children,
}) => {
    if (!visible) return null;

    return (
        <div
            className={`${fixed ? 'fixed' : 'absolute'} inset-0 z-50 flex items-center justify-center rounded-[inherit]`}
            style={{ backgroundColor: `rgba(0, 0, 0, ${backgroundOpacity})` }}
        >
            <div className='flex flex-col items-center gap-3'>
                <Spinner size={size} />
                {children}
            </div>
        </div>
    );
};

export default SpinnerOverlay;
