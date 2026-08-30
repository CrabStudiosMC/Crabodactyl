<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('backup_repository_states', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('server_id');
            $table->string('adapter', 32);
            $table->unsignedBigInteger('prune_generation')->default(0);
            $table->unsignedBigInteger('pruned_generation')->default(0);
            $table->unsignedBigInteger('repository_bytes')->nullable();
            $table->timestamp('last_pruned_at')->nullable();
            $table->timestamp('follow_up_prune_due_at')->nullable();
            $table->timestamps();

            $table->unique(['server_id', 'adapter'], 'backup_repository_states_server_adapter_unique');
            $table->index('follow_up_prune_due_at', 'backup_repository_states_follow_up_due_index');
            $table->foreign('server_id')->references('id')->on('servers')->cascadeOnDelete();
        });

        $this->backfillRepositoryIdentities();
    }

    /**
     * Backfill repository identity from all historical Rustic rows, including
     * soft-deleted backups. This preserves former-adapter repositories for
     * authoritative cleanup after an adapter switch.
     */
    public function backfillRepositoryIdentities(): void
    {
        $now = now();
        DB::table('backups')
            ->select(['id', 'server_id', 'disk'])
            ->whereIn('disk', ['rustic_local', 'rustic_s3'])
            ->chunkById(1000, function ($backups) use ($now): void {
                $identities = [];
                foreach ($backups as $backup) {
                    $identities[$backup->server_id . ':' . $backup->disk] = [
                        'server_id' => $backup->server_id,
                        'adapter' => $backup->disk,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }

                DB::table('backup_repository_states')->insertOrIgnore(array_values($identities));
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('backup_repository_states');
    }
};
