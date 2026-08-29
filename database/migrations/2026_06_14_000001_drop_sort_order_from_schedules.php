<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    /**
     * The `schedules.sort_order` column (and its index) was introduced by a change that has
     * since been reverted. It only exists on environments that already deployed that change,
     * so the operations here are guarded to stay safe on databases that never received it.
     */
    public function up(): void
    {
        if (!Schema::hasColumn('schedules', 'sort_order')) {
            return;
        }

        $hasIndex = Schema::hasIndex('schedules', 'schedules_server_sort_index');

        // MariaDB may discard the original single-column server_id index when the
        // composite index is added, then use the composite index to enforce the
        // foreign key. Create a replacement before dropping the composite index.
        if ($hasIndex && !Schema::hasIndex('schedules', 'schedules_server_fk_index')) {
            Schema::table('schedules', function (Blueprint $table) {
                $table->index('server_id', 'schedules_server_fk_index');
            });
        }

        Schema::table('schedules', function (Blueprint $table) use ($hasIndex) {
            // The index must be dropped before the column, otherwise MySQL would simply
            // rewrite the composite index without the column instead of removing it.
            if ($hasIndex) {
                $table->dropIndex('schedules_server_sort_index');
            }

            $table->dropColumn('sort_order');
        });
    }

    public function down(): void
    {
        if (Schema::hasColumn('schedules', 'sort_order')) {
            return;
        }

        Schema::table('schedules', function (Blueprint $table) {
            $table->unsignedInteger('sort_order')->default(0)->after('name');
            $table->index(['server_id', 'sort_order'], 'schedules_server_sort_index');
        });

        if (Schema::hasIndex('schedules', 'schedules_server_fk_index')) {
            Schema::table('schedules', function (Blueprint $table) {
                $table->dropIndex('schedules_server_fk_index');
            });
        }
    }
};
