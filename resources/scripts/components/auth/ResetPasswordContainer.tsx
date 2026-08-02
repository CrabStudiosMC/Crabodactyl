// Modified by Crabodactyl.
import { Formik, FormikHelpers } from 'formik';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { object, ref, string } from 'yup';

import LoginFormContainer from '@/components/auth/LoginFormContainer';
import Button from '@/components/elements/Button';
import Captcha, { getCaptchaResponse } from '@/components/elements/Captcha';
import Field from '@/components/elements/Field';

import CaptchaManager from '@/lib/captcha';

import performPasswordReset from '@/api/auth/performPasswordReset';

import useFlash from '@/plugins/useFlash';

import Logo from '../elements/PyroLogo';

interface Values {
    password: string;
    password_confirmation: string;
}

function ResetPasswordContainer() {
    const [email, setEmail] = useState('');

    const { clearFlashes, clearAndAddHttpError } = useFlash();

    useEffect(() => {
        clearFlashes();
    }, []);

    const parsed = new URLSearchParams(location.search);
    if (email.length === 0 && parsed.get('email')) {
        setEmail(parsed.get('email') || '');
    }

    const params = useParams<'token'>();

    const submit = ({ password, password_confirmation }: Values, { setSubmitting }: FormikHelpers<Values>) => {
        clearFlashes();

        // Get captcha response if enabled
        const captchaResponse = getCaptchaResponse();

        let resetData: any = { token: params.token ?? '', password, password_confirmation };
        if (CaptchaManager.isEnabled()) {
            const fieldName = CaptchaManager.getProviderInstance().getResponseFieldName();

            if (fieldName) {
                if (captchaResponse) {
                    resetData = {
                        ...resetData,
                        [fieldName]: captchaResponse,
                    };
                } else {
                    clearAndAddHttpError({ error: new Error('Please complete the captcha verification.') });
                    setSubmitting(false);
                    return;
                }
            }
        }

        performPasswordReset(email, resetData)
            .then(() => {
                // @ts-expect-error this is valid
                window.location = '/';
            })
            .catch((error) => {
                setSubmitting(false);
                clearAndAddHttpError({
                    error: new Error(error),
                });
            });
    };

    return (
        <Formik
            onSubmit={submit}
            initialValues={{
                password: '',
                password_confirmation: '',
            }}
            validationSchema={object().shape({
                password: string()
                    .required('A new password is required.')
                    .min(8, 'Your new password should be at least 8 characters in length.'),
                password_confirmation: string()
                    .required('Your new password does not match.')
                    .oneOf([ref('password')], 'Your new password does not match.'),
            })}
        >
            {({ isSubmitting }) => (
                <LoginFormContainer className='w-full flex'>
                    <Link to='/'>
                        <div className='flex h-16 mb-4 items-center w-full'>
                            <Logo size='lg' />
                        </div>
                    </Link>
                    <div aria-hidden className='my-8 bg-[#ffffff33] min-h-[1px]'></div>

                    <h2 className='mb-2 text-xl font-extrabold'>Reset Password</h2>
                    <p className='mb-6 text-sm'>Update your password to your account</p>

                    <Field
                        id='password'
                        label='New Password'
                        name='password'
                        type='password'
                        description='Passwords must be at least 8 characters in length.'
                        disabled={isSubmitting}
                    />
                    <div className='mt-6'>
                        <Field
                            id='password_confirmation'
                            label='Confirm New Password'
                            name='password_confirmation'
                            type='password'
                            disabled={isSubmitting}
                        />
                    </div>
                    <Captcha
                        className='mt-6'
                        onError={() => {
                            clearAndAddHttpError({
                                error: new Error('Captcha verification failed. Please try again.'),
                            });
                        }}
                    />

                    <div className='mt-6'>
                        <Button
                            className='w-full mt-4 rounded-full bg-brand border-0 ring-0 outline-hidden capitalize font-bold text-sm py-2 hover:cursor-pointer'
                            size='xlarge'
                            type='submit'
                            disabled={isSubmitting}
                            isLoading={isSubmitting}
                        >
                            Reset Password
                        </Button>
                    </div>
                    <div aria-hidden className='my-8 bg-[#ffffff33] min-h-[1px]'></div>

                    <div className='w-full py-2 text-center'>
                        <Link
                            to='/auth/login'
                            className='block w-full rounded-full border border-white/20 px-4 py-2.5 text-center text-xs font-medium tracking-wide text-white uppercase no-underline transition-colors duration-200 hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-white/30'
                        >
                            Return to Login
                        </Link>
                    </div>
                </LoginFormContainer>
            )}
        </Formik>
    );
}

export default ResetPasswordContainer;
