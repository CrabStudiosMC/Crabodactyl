<?php

// Modified by Crabodactyl.
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

class CreateBackupsTable extends Migration
{
  /**
   * Run the migrations.
   */
  public function up(): void
  {
    // There exists a backups plugin for the 0.7 version of the Panel. However, it didn't properly
    // namespace itself so now we have to deal with these tables being in the way of tables we're trying
    // to use. For now, just rename them to maintain the data.
    foreach (Schema::getTableListing(schemaQualified: false) as $name) {
      if (str_starts_with($name, 'backup') && !str_ends_with($name, '_plugin_bak')) {
        Schema::rename($name, $name . '_plugin_bak');
      }
    }

    Schema::create('backups', function (Blueprint $table) {
      $table->bigIncrements('id');
      $table->unsignedInteger('server_id');
      $table->char('uuid', 36);
      $table->string('name');
      $table->text('ignored_files');
      $table->string('disk');
      $table->string('sha256_hash')->nullable();
      $table->integer('bytes')->default(0);
      $table->timestamp('completed_at')->nullable();
      $table->timestamps();
      $table->softDeletes();

      $table->unique('uuid');
      $table->foreign('server_id')->references('id')->on('servers')->onDelete('cascade');
    });
  }

  /**
   * Reverse the migrations.
   */
  public function down(): void
  {
    Schema::dropIfExists('backups');
  }
}
