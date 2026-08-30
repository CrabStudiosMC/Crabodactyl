<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('elytra_jobs', function (Blueprint $table) {
            // Terminal daemon results are operational state, not immutable
            // request data. Keeping them separate lets long-running read-only
            // jobs survive refreshes/restarts without weakening request-ID
            // payload matching.
            $table->json('result_data')->nullable()->after('job_data');
        });
    }

    public function down(): void
    {
        Schema::table('elytra_jobs', function (Blueprint $table) {
            $table->dropColumn('result_data');
        });
    }
};
