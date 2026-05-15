<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('servers', function (Blueprint $table) {
            $table->string('backup_integrity_status', 16)->nullable()->after('repository_backup_bytes');
            $table->timestamp('backup_integrity_checked_at')->nullable()->after('backup_integrity_status');
            $table->string('backup_integrity_mode', 32)->nullable()->after('backup_integrity_checked_at');
            $table->text('backup_integrity_error')->nullable()->after('backup_integrity_mode');
        });
    }

    public function down(): void
    {
        Schema::table('servers', function (Blueprint $table) {
            $table->dropColumn([
                'backup_integrity_status',
                'backup_integrity_checked_at',
                'backup_integrity_mode',
                'backup_integrity_error',
            ]);
        });
    }
};
