<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Users;

use Pterodactyl\Models\User;
use Pterodactyl\Exceptions\DisplayException;
use Illuminate\Contracts\Translation\Translator;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Contracts\Repository\UserRepositoryInterface;
use Pterodactyl\Contracts\Repository\ServerRepositoryInterface;

class UserDeletionService
{
    /**
     * UserDeletionService constructor.
     */
    public function __construct(
        protected UserRepositoryInterface $repository,
        protected ServerRepositoryInterface $serverRepository,
        protected Translator $translator,
        private ConnectionInterface $connection,
        private DaemonUserRevocationService $revocations,
    ) {
    }

    /**
     * Delete a user from the panel only if they have no servers attached to their account.
     *
     * @throws DisplayException
     */
    public function handle(int|User $user): ?bool
    {
        if ($user instanceof User) {
            $user = $user->id;
        }

        return $this->connection->transaction(function () use ($user) {
            $account = User::query()->lockForUpdate()->find($user);
            if (!$account) {
                return false;
            }

            $servers = $this->serverRepository->setColumns('id')->findCountWhere([['owner_id', '=', $user]]);
            if ($servers > 0) {
                throw new DisplayException($this->translator->get('admin/user.exceptions.user_has_servers'));
            }

            // Capture the nodes before the user's subuser assignments are removed.
            $this->revocations->forAccount($account);

            return $this->repository->delete($user);
        });
    }
}
