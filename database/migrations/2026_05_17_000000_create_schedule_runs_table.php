<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('schedule_runs', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->unsignedInteger('schedule_id');
            $table->string('status', 16);
            $table->string('trigger', 16);
            $table->text('error_message')->nullable();
            $table->dateTime('started_at');
            $table->dateTime('finished_at')->nullable();

            $table->foreign('schedule_id')
                ->references('id')->on('schedules')
                ->onDelete('cascade');

            $table->index(['schedule_id', 'started_at'], 'idx_schedule_runs_schedule_started');
            $table->index('started_at', 'idx_schedule_runs_started');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('schedule_runs');
    }
};
