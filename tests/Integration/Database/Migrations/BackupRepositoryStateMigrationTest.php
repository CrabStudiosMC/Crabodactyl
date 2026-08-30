<?php

namespace Pterodactyl\Tests\Integration\Database\Migrations;

use Pterodactyl\Models\Backup;
use Pterodactyl\Models\BackupRepositoryState;
use Pterodactyl\Tests\Integration\IntegrationTestCase;

class BackupRepositoryStateMigrationTest extends IntegrationTestCase
{
    public function testBackfillDiscoversSoftDeletedFormerAdapterRepositoryAndIsIdempotent(): void
    {
        [, $server] = $this->generateTestAccount();
        $backup = Backup::factory()->create([
            'server_id' => $server->id,
            'disk' => Backup::ADAPTER_RUSTIC_S3,
        ]);
        $backup->delete();
        BackupRepositoryState::query()->where('server_id', $server->id)->delete();

        $migration = require database_path('migrations/2026_08_30_000000_create_backup_repository_states_table.php');
        $migration->backfillRepositoryIdentities();
        $migration->backfillRepositoryIdentities();

        $this->assertSame(1, BackupRepositoryState::query()
            ->where('server_id', $server->id)
            ->where('adapter', Backup::ADAPTER_RUSTIC_S3)
            ->count());
    }
}
