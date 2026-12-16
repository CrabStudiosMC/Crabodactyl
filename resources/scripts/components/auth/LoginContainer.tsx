// Modified by Crabodactyl.
import { useStoreState } from 'easy-peasy';
import type { FormikHelpers } from 'formik';
import { Formik } from 'formik';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { object, string } from 'yup';

import LoginFormContainer from '@/components/auth/LoginFormContainer';
import Button from '@/components/elements/Button';
import Captcha, { getCaptchaResponse } from '@/components/elements/Captcha';
import Field from '@/components/elements/Field';
import Logo from '@/components/elements/PyroLogo';

import CaptchaManager from '@/lib/captcha';

import login, { type LoginResponse } from '@/api/auth/login';
import { loginWithPasskey, passkeyError, passkeyUnavailable } from '@/api/passkeys';

import useFlash from '@/plugins/useFlash';

interface Values {
    user: string;
    password: string;
}

// Reject cross-origin `intended` redirects so a poisoned login flow can't bounce users to attacker.com.
function safeIntendedPath(intended: string | undefined | null): string {
    if (!intended) return '/';
    try {
        const target = new URL(intended, window.location.origin);
        if (target.origin === window.location.origin) {
            return target.pathname + target.search + target.hash;
        }
    } catch {
        /* fall through */
    }
    return '/';
}

function LoginContainer() {
    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const navigate = useNavigate();

    useEffect(() => {
        clearFlashes();
    }, []);

    const [usingPasskey, setUsingPasskey] = useState(false);

    const captchaFields = (): Record<string, string> | null => {
        clearFlashes();
        if (!CaptchaManager.isEnabled()) return {};

        const field = CaptchaManager.getProviderInstance().getResponseFieldName();
        if (!field) return {};

        const response = getCaptchaResponse();
        if (response) return { [field]: response };

        clearAndAddHttpError({ error: new Error('Please complete the captcha verification.') });
        return null;
    };

    const continueLogin = (response: LoginResponse) => {
        if (response.complete) {
            window.location.href = safeIntendedPath(response.intended);
            return;
        }
        navigate('/auth/login/checkpoint', { state: { token: response.confirmationToken } });
    };

    const onPasskey = async () => {
        const captcha = captchaFields();
        if (!captcha) return;

        setUsingPasskey(true);
        try {
            continueLogin(await loginWithPasskey(captcha));
        } catch (error) {
            clearAndAddHttpError({ error: new Error(passkeyError(error)) });
        } finally {
            setUsingPasskey(false);
        }
    };

    const onSubmit = (values: Values, { setSubmitting }: FormikHelpers<Values>) => {
        const captcha = captchaFields();
        if (!captcha) {
            setSubmitting(false);
            return;
        }

        login({ ...values, ...captcha })
            .then(continueLogin)
            .catch((error: any) => {
                setSubmitting(false);

                if (error.code === 'InvalidCredentials') {
                    clearAndAddHttpError({ error: new Error('Invalid username or password. Please try again.') });
                } else if (error.code === 'DisplayException') {
                    clearAndAddHttpError({ error: new Error(error.detail || error.message) });
                } else {
                    clearAndAddHttpError({ error });
                }
            });
    };

    return (
        <Formik
            onSubmit={onSubmit}
            initialValues={{ user: '', password: '' }}
            validationSchema={object().shape({
                user: string().required('A username or email must be provided.'),
                password: string().required('Please enter your account password.'),
            })}
        >
            {({ isSubmitting }) => (
                <LoginFormContainer className={`w-full flex`}>
                    <div className='flex h-16 mb-4 items-center w-full'>
                        <Logo size='lg' />
                    </div>
                    <div aria-hidden className='my-8 bg-[#ffffff33] min-h-[1px]'></div>
                    <h2 className='text-xl font-extrabold mb-2'>Login</h2>

                    <Field
                        id='user'
                        type={'text'}
                        label={'Username or Email'}
                        name={'user'}
                        disabled={isSubmitting || usingPasskey}
                    />

                    <div className={`relative mt-6`}>
                        <Field
                            id='password'
                            type={'password'}
                            label={'Password'}
                            name={'password'}
                            disabled={isSubmitting || usingPasskey}
                        />
                        <Link
                            to={'/auth/password'}
                            className={`text-xs text-zinc-500 tracking-wide no-underline hover:text-zinc-600 absolute top-1 right-0`}
                        >
                            Forgot Password?
                        </Link>
                    </div>

                    <Captcha
                        className='mt-6'
                        onError={() => {
                            clearAndAddHttpError({
                                error: new Error('Captcha verification failed. Please try again.'),
                            });
                        }}
                    />

                    <div className={`mt-6`}>
                        <Button
                            className={`relative mt-4 w-full rounded-full bg-brand border-0 ring-0 outline-hidden capitalize font-bold text-sm py-2 hover:cursor-pointer`}
                            type={'submit'}
                            size={'xlarge'}
                            isLoading={isSubmitting}
                            disabled={isSubmitting || usingPasskey}
                        >
                            Login
                        </Button>
                    </div>
                    {passkeyUnavailable ? (
                        <p className='mt-4 text-sm text-zinc-400'>{passkeyUnavailable}</p>
                    ) : (
                        <button
                            type='button'
                            className='mt-3 w-full rounded-full border border-white/20 py-2.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-50'
                            onClick={onPasskey}
                            disabled={isSubmitting || usingPasskey}
                        >
                            {usingPasskey ? 'Waiting for passkey…' : 'Sign in with a passkey'}
                        </button>
                    )}
                </LoginFormContainer>
            )}
        </Formik>
    );
}

export default LoginContainer;
