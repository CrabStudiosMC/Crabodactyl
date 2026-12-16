<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        // Never promote a server owner's private destination to a panel-wide recipient.
        Schema::create('panel_notification_subscriptions', function (Blueprint $table) {
            $table->id();
            $table->string('channel', 16)->unique();
            $table->text('endpoint');
            $table->json('events');
            $table->uuid('last_delivery')->nullable();
            $table->string('last_event', 32)->nullable();
            $table->string('last_status')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('panel_notification_subscriptions');
    }
};
