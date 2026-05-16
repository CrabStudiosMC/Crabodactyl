<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('server_subdomains');
        Schema::dropIfExists('domains');
    }

    public function down(): void
    {
        // Subdomain feature removed; recreate the original migration manually if you need to roll back.
    }
};
