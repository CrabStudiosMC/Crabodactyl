<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Services\Eggs\Sharing;

use Ramsey\Uuid\Uuid;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Nest;
use Illuminate\Http\UploadedFile;
use Illuminate\Database\ConnectionInterface;
use Pterodactyl\Services\Eggs\EggParserService;

class EggImporterService
{
    public function __construct(protected ConnectionInterface $connection, protected EggParserService $parser)
    {
    }

    public function handle(UploadedFile $file, int $nest): Egg
    {
        return $this->importParsed($this->parser->handle($file), $nest);
    }

    public function handleFromString(string $json_string, int $nest): Egg
    {
        return $this->importParsed($this->parser->parse($json_string), $nest);
    }

    public function importParsed(array $parsed, int $nest): Egg
    {
        return $this->connection->transaction(function () use ($nest, $parsed) {
            $egg = (new Egg())->forceFill([
                'uuid' => Uuid::uuid4()->toString(),
                'nest_id' => Nest::query()->findOrFail($nest)->id,
                'author' => $parsed['author'],
            ]);

            $this->parser->fillFromParsed($egg, $parsed)->save();
            $egg->variables()->createMany($parsed['variables']);

            return $egg;
        });
    }
}
