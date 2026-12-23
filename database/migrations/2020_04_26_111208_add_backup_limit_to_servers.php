<?php

// Modified by Crabodactyl.
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

class AddBackupLimitToServers extends Migration
{
  /**
   * Run the migrations.
   */
  public function up(): void
  {
    // Same as in the backups migration, we need to handle that plugin messing with the data structure
    // here. If we find a result we'll actually keep the column around since we can maintain that backup
    // limit, but we need to correct the column definition a bit.
    if (Schema::hasColumn('servers', 'backup_limit')) {
      Schema::table('servers', function (Blueprint $table) {
        $table->unsignedInteger('backup_limit')->default(0)->change();
      });
    } else {
      Schema::table('servers', function (Blueprint $table) {
        $table->unsignedInteger('backup_limit')->default(0)->after('database_limit');
      });
    }
  }

  /**
   * Reverse the migrations.
   */
  public function down(): void
  {
    Schema::table('servers', function (Blueprint $table) {
      $table->dropColumn('backup_limit');
    });
  }
}
