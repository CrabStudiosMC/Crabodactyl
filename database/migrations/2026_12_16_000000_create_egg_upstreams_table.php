<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('egg_upstreams', function (Blueprint $table) {
            $table->unsignedInteger('egg_id')->primary();
            $table->foreign('egg_id')->references('id')->on('eggs')->cascadeOnDelete();
            $table->text('source');
            $table->timestamp('checked_at');
            $table->string('error')->nullable();
            $table->unsignedInteger('differences')->nullable();
            $table->json('candidate')->nullable();
            $table->json('previous')->nullable();
            $table->timestamp('saved_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('egg_upstreams');
    }
};
