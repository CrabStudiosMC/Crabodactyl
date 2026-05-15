<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Databases;

use Pterodactyl\Models\Database;
use Pterodactyl\Helpers\Utilities;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Contracts\Encryption\Encrypter;
use Pterodactyl\Extensions\Databases\DatabaseDriverFactory;

class DatabasePasswordService
{
    public function __construct(
        private ConnectionInterface $connection,
        private DatabaseDriverFactory $drivers,
        private Encrypter $encrypter,
    ) {
    }

    /**
     * Atomically rotates the password on the remote database host and the
     * encrypted copy stored alongside the Database model.
     *
     * @throws \Throwable
     */
    public function handle(Database $database): string
    {
        $password = Utilities::randomStringWithSpecialCharacters(24);

        $this->connection->transaction(function () use ($database, $password) {
            $database->forceFill([
                'password' => $this->encrypter->encrypt($password),
            ])->saveOrFail();

            $this->drivers->forHost($database->host)->rotatePassword(
                $database->username,
                $database->remote,
                $password,
            );
        });

        return $password;
    }
}
