// Modified by Crabodactyl.
import { ChevronRight, Display } from '@gravity-ui/icons';
import { Link, useLocation } from 'react-router-dom';

import MessageBox from '@/components/MessageBox';
import ConfigureTwoFactorForm from '@/components/dashboard/forms/ConfigureTwoFactorForm';
import PasskeysForm from '@/components/dashboard/forms/PasskeysForm';
import UpdateEmailAddressForm from '@/components/dashboard/forms/UpdateEmailAddressForm';
import UpdatePasswordForm from '@/components/dashboard/forms/UpdatePasswordForm';
import Code from '@/components/elements/Code';
import { MainPageHeader } from '@/components/elements/MainPageHeader';
import PageContentBlock from '@/components/elements/PageContentBlock';

const SettingsCard = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div className='bg-gradient-to-b from-[#ffffff08] to-[#ffffff05] border border-[#ffffff12] rounded-xl shadow-sm'>
        <div className='flex items-center justify-between gap-3 px-5 py-2.5 min-h-[52px] border-b border-[#ffffff08]'>
            <h3 className='text-base font-semibold tracking-tight text-zinc-100'>{title}</h3>
        </div>
        <div className='px-5 py-5'>{children}</div>
    </div>
);

const AccountOverviewContainer = () => {
    const { state } = useLocation();

    return (
        <PageContentBlock title={'Your Settings'}>
            <MainPageHeader direction='column' title={'Your Settings'}>
                <p className='text-sm text-neutral-400 leading-relaxed'>
                    Update your email, change your password, and manage multi-factor authentication.
                </p>
            </MainPageHeader>

            {state?.twoFactorRedirect && (
                <div className='mb-4'>
                    <MessageBox title={'2-Factor Required'} type={'error'}>
                        Your account must have two-factor authentication enabled in order to continue.
                    </MessageBox>
                </div>
            )}

            <div className='flex flex-col gap-6'>
                <SettingsCard title='Account email'>
                    <UpdateEmailAddressForm />
                </SettingsCard>

                <SettingsCard title='Password'>
                    <UpdatePasswordForm />
                </SettingsCard>

                <SettingsCard title='Multi-factor authentication'>
                    <ConfigureTwoFactorForm />
                </SettingsCard>

                <SettingsCard title='Passkeys'>
                    <PasskeysForm />
                </SettingsCard>

                <Link
                    to='/account/devices'
                    className='flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.025] px-5 py-4 hover:bg-white/5'
                >
                    <Display className='shrink-0 text-zinc-400' width={22} height={22} />
                    <div className='flex-1'>
                        <h3 className='font-semibold text-zinc-100'>Signed-in devices</h3>
                        <p className='text-sm text-zinc-400'>Review recent activity and sign out other devices.</p>
                    </div>
                    <ChevronRight className='shrink-0 text-zinc-400' />
                </Link>

                <SettingsCard title='Panel version'>
                    <p className='text-sm text-zinc-400 mb-4 leading-relaxed'>
                        Useful to provide if you run into an unexpected issue.
                    </p>
                    <div className='flex flex-col gap-2'>
                        <Code>
                            Version: {import.meta.env.VITE_PYRODACTYL_VERSION} - {import.meta.env.VITE_BRANCH_NAME}
                        </Code>
                        <Code>Commit&nbsp;: {import.meta.env.VITE_COMMIT_HASH.slice(0, 7)}</Code>
                    </div>
                </SettingsCard>
            </div>
        </PageContentBlock>
    );
};

export default AccountOverviewContainer;
