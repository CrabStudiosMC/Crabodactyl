// Modified by Crabodactyl.
import { createRoot } from 'react-dom/client';

import App from '@/components/App';

const container = document.getElementById('app');
if (container) {
    // Text fields and menus can match :focus-visible even after a pointer click.
    document.addEventListener('pointerdown', () => document.documentElement.removeAttribute('data-keyboard-nav'), true);
    document.addEventListener(
        'keydown',
        (event) => {
            if (event.key === 'Tab' || event.key === 'Escape' || event.key.startsWith('Arrow')) {
                document.documentElement.setAttribute('data-keyboard-nav', '');
            }
        },
        true,
    );

    const root = createRoot(container);
    root.render(<App />);
} else {
    console.error('Failed to find the root element');
}
