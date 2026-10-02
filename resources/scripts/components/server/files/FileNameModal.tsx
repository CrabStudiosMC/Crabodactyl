// Modified by Crabodactyl.
import { joinServerPath } from '@/helpers';
import { Form, Formik, FormikHelpers } from 'formik';
import { useEffect } from 'react';
import { object, string } from 'yup';

import FlashMessageRender from '@/components/FlashMessageRender';
import ActionButton from '@/components/elements/ActionButton';
import Field from '@/components/elements/Field';
import Modal, { RequiredModalProps } from '@/components/elements/Modal';

import { ServerContext } from '@/state/server';

type Props = RequiredModalProps & {
    onFileNamed: (name: string) => Promise<void>;
};

interface Values {
    fileName: string;
}

const FileNameModal = ({ onFileNamed, onDismissed, ...props }: Props) => {
    const directory = ServerContext.useStoreState((state) => state.files.directory);

    // Headless UI's Dialog steals initial focus, so the input's autoFocus
    // never lands. Force focus once the modal has actually mounted.
    useEffect(() => {
        if (!props.visible) return;
        const timer = setTimeout(() => {
            (document.getElementById('fileName') as HTMLInputElement | null)?.focus();
        }, 180);
        return () => clearTimeout(timer);
    }, [props.visible]);

    const submit = async (values: Values, { setSubmitting }: FormikHelpers<Values>) => {
        try {
            await onFileNamed(joinServerPath(directory, values.fileName));
        } catch {
            // The save handler displays the error; retain the name so it can be retried.
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Formik
            onSubmit={submit}
            initialValues={{ fileName: '' }}
            validationSchema={object().shape({
                fileName: string().required().min(1),
            })}
        >
            {({ resetForm, isSubmitting }) => (
                <Modal
                    dismissable={!isSubmitting}
                    onDismissed={() => {
                        resetForm();
                        onDismissed();
                    }}
                    title='New file'
                    {...props}
                >
                    <FlashMessageRender byKey={'files:view'} />
                    <Form className='m-0 w-full flex flex-col gap-4'>
                        <Field
                            id={'fileName'}
                            name={'fileName'}
                            label={'File Name'}
                            description={'Enter the name that this file should be saved as.'}
                            autoFocus
                        />
                        <div className={`flex justify-end w-full my-4`}>
                            <ActionButton variant='primary' disabled={isSubmitting}>
                                {isSubmitting ? 'Creating' : 'Create File'}
                            </ActionButton>
                        </div>
                    </Form>
                </Modal>
            )}
        </Formik>
    );
};

export default FileNameModal;
