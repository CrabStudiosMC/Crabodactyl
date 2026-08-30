<?php

namespace Pterodactyl\Exceptions\Service\Backup;

use Illuminate\Http\Response;
use Pterodactyl\Exceptions\DisplayException;

class BackupOperationConflictException extends DisplayException
{
    public function __construct(string $message)
    {
        parent::__construct($message);
    }

    public function getStatusCode(): int
    {
        return Response::HTTP_CONFLICT;
    }
}
