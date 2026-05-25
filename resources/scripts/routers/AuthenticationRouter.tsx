// Modified by Crabodactyl.
import { Route, Routes } from 'react-router-dom';

import ForgotPasswordContainer from '@/components/auth/ForgotPasswordContainer';
import LoginCheckpointContainer from '@/components/auth/LoginCheckpointContainer';
import LoginContainer from '@/components/auth/LoginContainer';
import ResetPasswordContainer from '@/components/auth/ResetPasswordContainer';
import { NotFound } from '@/components/elements/ScreenBlock';

import loginBackground from '@/assets/images/login-bg.webp';

const AuthenticationRouter = () => {
    return (
        <div className={'flex w-full h-full gap-2'}>
            {/* Form panel — detached rounded card, a third on desktop, full width on mobile. */}
            <div
                style={{
                    background: 'radial-gradient(124.75% 124.75% at 50.01% -10.55%, #121212 0%, #000000 100%)',
                }}
                className={
                    'relative flex w-full lg:w-1/3 shrink-0 items-center justify-center rounded-xl px-6 py-12'
                }
            >
                <Routes>
                    <Route path='login' element={<LoginContainer />} />
                    <Route path='login/checkpoint/*' element={<LoginCheckpointContainer />} />
                    <Route path='password' element={<ForgotPasswordContainer />} />
                    <Route path='password/reset/:token' element={<ResetPasswordContainer />} />
                    <Route path='*' element={<NotFound />} />
                </Routes>
            </div>

            {/* Image panel — detached rounded card, hidden on mobile, fills the remaining two thirds. */}
            <div className={'relative hidden lg:block lg:w-2/3 overflow-hidden rounded-xl'}>
                <img
                    src={loginBackground}
                    alt=''
                    aria-hidden
                    draggable={false}
                    className={'absolute inset-0 h-full w-full object-cover'}
                />
            </div>
        </div>
    );
};

export default AuthenticationRouter;
