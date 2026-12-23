<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mcp_oauth_clients', function (Blueprint $table) {
            $table->string('id', 48)->primary();
            $table->text('redirect_uris');
            $table->string('auth_method', 32);
            $table->char('secret_hash', 64)->nullable();
            $table->timestamp('created_at');
        });

        Schema::create('mcp_oauth_grants', function (Blueprint $table) {
            $table->id();
            $table->string('client_id', 48);
            $table->foreign('client_id')->references('id')->on('mcp_oauth_clients');
            $table->unsignedInteger('user_id');
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
            $table->unsignedInteger('api_key_id')->nullable()->unique();
            $table->foreign('api_key_id')->references('id')->on('api_keys')->cascadeOnDelete();
            $table->text('redirect_uri');
            $table->text('resource');
            $table->char('challenge', 43);
            $table->char('code_hash', 64)->unique();
            $table->char('refresh_hash', 64)->nullable();
            $table->timestamp('expires_at')->index();
        });
    }

    public function down(): void
    {
        DB::table('api_keys')->whereIn('id', DB::table('mcp_oauth_grants')->select('api_key_id'))->delete();
        Schema::dropIfExists('mcp_oauth_grants');
        Schema::dropIfExists('mcp_oauth_clients');
    }
};
