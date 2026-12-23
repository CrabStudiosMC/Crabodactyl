// Modified by Crabodactyl.
import { NavLink, useLocation } from 'react-router-dom';

import ActionButton from '@/components/elements/ActionButton';

const NewFileButton = ({ id }: { id: string }) => {
    const { hash } = useLocation();

    return (
        <NavLink to={`/server/${id}/files/new${hash}`}>
            <ActionButton variant='secondary' size='md'>
                New File
            </ActionButton>
        </NavLink>
    );
};

export default NewFileButton;
