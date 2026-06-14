<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            $table->unsignedInteger('sort_order')->default(0)->after('name');
            $table->index(['server_id', 'sort_order'], 'schedules_server_sort_index');
        });

        // Seed the sort order using the existing primary key so the current display
        // order (which was implicitly by id) is preserved for existing schedules.
        DB::table('schedules')->update(['sort_order' => DB::raw('id')]);
    }

    public function down(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            $table->dropIndex('schedules_server_sort_index');
            $table->dropColumn('sort_order');
        });
    }
};
