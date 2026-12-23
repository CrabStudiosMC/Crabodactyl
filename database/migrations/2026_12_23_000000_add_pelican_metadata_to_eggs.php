<?php

use Illuminate\Support\Facades\Schema;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('eggs', function (Blueprint $table) {
            $table->uuid('source_uuid')->nullable()->index();
            $table->mediumText('icon')->nullable();
            $table->json('tags')->nullable();
            // The first command is the default. MySQL's JSON type can reorder object keys.
            $table->mediumText('startup_commands')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('eggs', function (Blueprint $table) {
            $table->dropIndex(['source_uuid']);
            $table->dropColumn(['source_uuid', 'icon', 'tags', 'startup_commands']);
        });
    }
};
