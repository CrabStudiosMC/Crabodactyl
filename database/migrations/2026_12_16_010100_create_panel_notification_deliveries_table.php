<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('panel_notification_deliveries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('subscription_id')->constrained('panel_notification_subscriptions')->cascadeOnDelete();
            $table->char('event_key', 64)->unique();
            $table->unsignedInteger('server_id')->nullable();
            $table->string('event', 32);
            $table->string('occurred_at', 40);
            $table->unsignedBigInteger('retry_at')->nullable()->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('panel_notification_deliveries');
    }
};
