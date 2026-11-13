// Modified by Crabodactyl.
import ModalContext from '@/context/ModalContext';
import { Copy, CopyCheck, TriangleExclamation } from '@gravity-ui/icons';
import copy from 'copy-to-clipboard';
import { useContext, useState } from 'react';
import { toast } from 'sonner';

import ActionButton from '@/components/elements/ActionButton';

import asModal from '@/hoc/asModal';

interface Props {
    apiKey: string;
}

const ApiKeyModal = ({ apiKey }: Props) => {
    const { dismiss } = useContext(ModalContext);
    const [copied, setCopied] = useState(false);

    const showCopied = () => {
        setCopied(true);
        toast.success('API key copied to clipboard.');
        setTimeout(() => setCopied(false), 1500);
    };

    const handleCopy = () => {
        // Keep the primary copy operation synchronous so browsers still regard
        // it as part of the user's click gesture. Awaiting a rejected Clipboard
        // API request before falling back can cause the fallback to be denied.
        if (copy(apiKey, { format: 'text/plain' })) {
            showCopied();
            return;
        }

        if (window.isSecureContext && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(apiKey).then(showCopied).catch(showCopyError);
            return;
        }

        showCopyError();
    };

    const showCopyError = () => {
        toast.error('Failed to copy API key. Select the key and copy it manually.');
    };

    return (
        <div className='w-full space-y-5 pb-3'>
            <div className='flex items-start gap-3 px-3 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10'>
                <TriangleExclamation
                    width={16}
                    height={16}
                    fill='currentColor'
                    className='shrink-0 text-amber-300 mt-0.5'
                />
                <p className='text-xs text-amber-100 leading-relaxed'>
                    This is the <strong className='font-semibold'>only</strong> time the full key will be shown. Copy it
                    now and store it somewhere safe — anyone with this key can act as your account.
                </p>
            </div>

            <div className='flex flex-col gap-2'>
                <label className='text-[11px] font-semibold uppercase tracking-wider text-zinc-500'>API Key</label>
                <div className='relative'>
                    <pre className='font-mono text-xs text-zinc-100 break-all whitespace-pre-wrap bg-[#181818] border border-[#ffffff14] rounded-lg px-4 py-3 pr-12 overflow-x-auto'>
                        {apiKey}
                    </pre>
                    <button
                        type='button'
                        onClick={handleCopy}
                        title={copied ? 'Copied' : 'Copy to clipboard'}
                        aria-label={copied ? 'Copied API key' : 'Copy API key to clipboard'}
                        className='absolute top-1/2 right-2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 rounded-md border border-[#ffffff18] bg-[#0a0a0a]/80 text-zinc-300 hover:text-zinc-100 hover:bg-[#ffffff14] hover:border-[#ffffff28] transition-colors cursor-pointer'
                    >
                        {copied ? (
                            <CopyCheck width={14} height={14} fill='currentColor' className='text-green-400' />
                        ) : (
                            <Copy width={14} height={14} fill='currentColor' />
                        )}
                    </button>
                </div>
            </div>

            <div className='flex justify-end'>
                <ActionButton type='button' onClick={() => dismiss()} variant='secondary'>
                    I&apos;ve saved it
                </ActionButton>
            </div>
        </div>
    );
};

ApiKeyModal.displayName = 'ApiKeyModal';

export default asModal<Props>({
    title: 'New API Key',
    closeOnEscape: true,
    closeOnBackground: false,
})(ApiKeyModal);
