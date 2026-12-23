<?php

// Modified by Crabodactyl.
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Migrations\Migration;

class AddNullableFieldLastrun extends Migration
{
  /**
   * Run the migrations.
   */
  public function up()
  {
    Schema::table('tasks', function (Blueprint $table) {
      $table->timestamp('last_run')->nullable(true)->change();
    });
  }

  /**
   * Reverse the migrations.
   */
  public function down()
  {
    Schema::table('tasks', function (Blueprint $table) {
      $table->timestamp('last_run')->nullable(false)->change();
    });
  }
}
