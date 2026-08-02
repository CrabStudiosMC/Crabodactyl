// Modified by Crabodactyl.
import { Suspense } from 'react';
import styled, { css, keyframes } from 'styled-components';

import ErrorBoundary from '@/components/elements/ErrorBoundary';

export type SpinnerSize = 'small' | 'base' | 'large';

interface Props {
    size?: SpinnerSize;
    visible?: boolean;
    centered?: boolean;
    isWhite?: boolean;
    children?: React.ReactNode;
}

interface Spinner extends React.FC<Props> {
    Size: Record<'SMALL' | 'BASE' | 'LARGE', SpinnerSize>;
    Suspense: React.FC<{ children: React.ReactNode }>; // ✅ Correct
}

const spin = keyframes`
    to { transform: rotate(360deg); }
`;

const SpinnerComponent = styled.div<Props>`
    width: 32px;
    height: 32px;
    border-bottom: 3px solid ${(props) => (props.isWhite ? '#ffffff' : 'var(--color-brand)')};
    border-radius: 50%;
    animation: ${spin} 1s linear infinite;
    aspect-ratio: 1 / 1;

    ${(props) =>
        props.size === 'small'
            ? `width: 16px; height: 16px; border-bottom-width: 2px;`
            : props.size === 'large'
              ? css`
                    width: 48px;
                    height: 48px;
                    border-bottom-width: 3px;
                `
              : null};
`;

const Spinner: Spinner = ({ centered, visible = true, ...props }) =>
    visible &&
    (centered ? (
        <div
            className={`
              flex justify-center items-center w-full
              sm:absolute sm:inset-0 sm:z-50
          `}
        >
            <SpinnerComponent {...props} />
        </div>
    ) : (
        <SpinnerComponent {...props} />
    ));

Spinner.displayName = 'Spinner';

Spinner.Size = {
    SMALL: 'small',
    BASE: 'base',
    LARGE: 'large',
};

Spinner.Suspense = ({ children }) => (
    <Suspense fallback={<Spinner centered size={Spinner.Size.LARGE} />}>
        <ErrorBoundary>{children}</ErrorBoundary>
    </Suspense>
);
Spinner.Suspense.displayName = 'Spinner.Suspense';

export default Spinner;
