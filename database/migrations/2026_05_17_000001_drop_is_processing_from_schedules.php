<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        $now = now();

        $orphans = DB::table('schedules')
            ->where('is_processing', true)
            ->pluck('id');

        foreach ($orphans as $scheduleId) {
            DB::table('schedule_runs')->insert([
                'schedule_id' => $scheduleId,
                'status' => 'failed',
                'trigger' => 'cron',
                'error_message' => 'Run state lost during upgrade',
                'started_at' => $now,
                'finished_at' => $now,
            ]);
        }

        Schema::table('schedules', function (Blueprint $table) {
            $table->dropIndex('schedules_process_index');
            $table->dropColumn('is_processing');
        });
    }

    public function down(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            $table->boolean('is_processing')->default(false)->after('is_active');
            $table->index(['is_active', 'is_processing', 'next_run_at'], 'schedules_process_index');
        });
    }
};
