import { Navigate, useParams } from 'react-router-dom';

/**
 * The Startup and Software pages were merged into Settings; this keeps their
 * old URLs (/server/:id/startup, /server/:id/shell) working.
 */
const RedirectToSettings = () => {
    const params = useParams<'id'>();

    return <Navigate to={`/server/${params.id}/settings`} replace />;
};

export default RedirectToSettings;
