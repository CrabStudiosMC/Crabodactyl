<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Admin;

use PDO;
use PDOException;
use Illuminate\View\View;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Prologue\Alerts\AlertsMessageBag;
use Illuminate\View\Factory as ViewFactory;
use Pterodactyl\Models\DatabaseHost;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Databases\Hosts\HostUpdateService;
use Pterodactyl\Http\Requests\Admin\DatabaseHostFormRequest;
use Pterodactyl\Services\Databases\Hosts\HostCreationService;
use Pterodactyl\Services\Databases\Hosts\HostDeletionService;
use Pterodactyl\Contracts\Repository\DatabaseRepositoryInterface;
use Pterodactyl\Contracts\Repository\LocationRepositoryInterface;
use Pterodactyl\Contracts\Repository\DatabaseHostRepositoryInterface;

class DatabaseController extends Controller
{
    public function __construct(
        private AlertsMessageBag $alert,
        private DatabaseHostRepositoryInterface $repository,
        private DatabaseRepositoryInterface $databaseRepository,
        private HostCreationService $creationService,
        private HostDeletionService $deletionService,
        private HostUpdateService $updateService,
        private LocationRepositoryInterface $locationRepository,
        private ViewFactory $view,
    ) {}

    /**
     * Display database host index.
     */
    public function index(): View
    {
        return $this->view->make('admin.databases.index', [
            'locations' => $this->locationRepository->getAllWithNodes(),
            'hosts' => $this->repository->getWithViewDetails(),
        ]);
    }

    /**
     * Display database host to user.
     *
     * @throws \Pterodactyl\Exceptions\Repository\RecordNotFoundException
     */
    public function view(int $host): View
    {
        return $this->view->make('admin.databases.view', [
            'locations' => $this->locationRepository->getAllWithNodes(),
            'host' => $this->repository->find($host),
            'databases' => $this->databaseRepository->getDatabasesForHost($host),
        ]);
    }

    /**
     * Handle request to create a new database host.
     *
     * @throws \Throwable
     */
    public function create(DatabaseHostFormRequest $request): RedirectResponse
    {
        try {
            $host = $this->creationService->handle($request->normalize());
        } catch (\Exception $exception) {
            if ($exception instanceof \PDOException || $exception->getPrevious() instanceof \PDOException) {
                $this->alert->danger(
                    sprintf('There was an error while trying to connect to the host or while executing a query: "%s"', $exception->getMessage())
                )->flash();

                return redirect()->route('admin.databases')->withInput($request->validated());
            } else {
                throw $exception;
            }
        }

        $this->alert->success('Successfully created a new database host on the system.')->flash();

        return redirect()->route('admin.databases.view', $host->id);
    }

    /**
     * Handle updating database host.
     *
     * @throws \Throwable
     */
    public function update(DatabaseHostFormRequest $request, DatabaseHost $host): RedirectResponse
    {
        $redirect = redirect()->route('admin.databases.view', $host->id);

        try {
            $this->updateService->handle($host->id, $request->normalize());
            $this->alert->success('Database host was updated successfully.')->flash();
        } catch (\Exception $exception) {
            // Catch any SQL related exceptions and display them back to the user, otherwise just
            // throw the exception like normal and move on with it.
            if ($exception instanceof \PDOException || $exception->getPrevious() instanceof \PDOException) {
                $this->alert->danger(
                    sprintf('There was an error while trying to connect to the host or while executing a query: "%s"', $exception->getMessage())
                )->flash();

                return $redirect->withInput($request->normalize());
            } else {
                throw $exception;
            }
        }

        return $redirect;
    }

    /**
     * Handle request to delete a database host.
     *
     * @throws \Pterodactyl\Exceptions\Service\HasActiveServersException
     */
    public function delete(int $host): RedirectResponse
    {
        $this->deletionService->handle($host);
        $this->alert->success('The requested database host has been deleted from the system.')->flash();

        return redirect()->route('admin.databases');
    }

    /**
     * Test database connection credentials.
     *
     * @throws \Illuminate\Validation\ValidationException
     */
    public function testConnection(Request $request): JsonResponse
    {
        $this->validate($request, [
            'driver' => 'sometimes|string|in:mysql,pgsql',
            'host' => 'required|string',
            'port' => 'required|integer|min:1|max:65535',
            'username' => 'required|string',
            'password' => 'required|string',
        ]);

        $driver = $request->input('driver', DatabaseHost::DRIVER_MYSQL);

        try {
            $pdo = $driver === DatabaseHost::DRIVER_PGSQL
                ? $this->connectPostgres($request)
                : $this->connectMysql($request);

            return response()->json($driver === DatabaseHost::DRIVER_PGSQL
                ? $this->verifyPostgres($pdo)
                : $this->verifyMysql($pdo));
        } catch (PDOException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Connection failed: ' . $e->getMessage(),
            ], 422);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Error: ' . $e->getMessage(),
            ], 422);
        }
    }

    private function connectMysql(Request $request): PDO
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;charset=utf8',
            $request->input('host'),
            (int) $request->input('port'),
        );

        return new PDO($dsn, $request->input('username'), $request->input('password'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_TIMEOUT => 5,
        ]);
    }

    private function connectPostgres(Request $request): PDO
    {
        $dsn = sprintf(
            'pgsql:host=%s;port=%d;dbname=postgres',
            $request->input('host'),
            (int) $request->input('port'),
        );

        return new PDO($dsn, $request->input('username'), $request->input('password'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_TIMEOUT => 5,
        ]);
    }

    private function verifyMysql(PDO $pdo): array
    {
        $version = $pdo->query('SELECT VERSION() as version')->fetchColumn();
        $grants = $pdo->query('SHOW GRANTS FOR CURRENT_USER()')->fetchAll(PDO::FETCH_COLUMN);

        $hasGrantOption = false;
        foreach ($grants as $grant) {
            if (stripos($grant, 'GRANT OPTION') !== false) {
                $hasGrantOption = true;
                break;
            }
        }

        $message = "Successfully connected to MySQL server (Version: {$version}).";
        if (!$hasGrantOption) {
            $message .= ' Warning: The user appears to lack GRANT OPTION permission which is required for creating databases and users.';
        }

        return [
            'success' => true,
            'message' => $message,
            'version' => $version,
            'has_grant_option' => $hasGrantOption,
        ];
    }

    private function verifyPostgres(PDO $pdo): array
    {
        $version = $pdo->query('SHOW server_version')->fetchColumn();
        $row = $pdo->query('SELECT rolcreaterole, rolcreatedb, rolsuper FROM pg_roles WHERE rolname = CURRENT_USER')->fetch(PDO::FETCH_ASSOC) ?: [];

        $canCreateRole = filter_var($row['rolcreaterole'] ?? false, FILTER_VALIDATE_BOOL);
        $canCreateDb = filter_var($row['rolcreatedb'] ?? false, FILTER_VALIDATE_BOOL);
        $superuser = filter_var($row['rolsuper'] ?? false, FILTER_VALIDATE_BOOL);

        $message = "Successfully connected to PostgreSQL server (Version: {$version}).";
        if (!$superuser && !($canCreateRole && $canCreateDb)) {
            $message .= ' Warning: The user appears to lack CREATEROLE and/or CREATEDB, which are required to provision databases.';
        }

        return [
            'success' => true,
            'message' => $message,
            'version' => $version,
            'can_create_role' => $canCreateRole,
            'can_create_db' => $canCreateDb,
        ];
    }
}
