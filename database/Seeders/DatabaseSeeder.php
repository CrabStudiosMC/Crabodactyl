<?php

// Modified by Crabodactyl.
namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run()
    {
        // Production and local installs import eggs on demand. Only the integration suite needs fixtures.
        if (!app()->runningUnitTests()) {
            return;
        }

        $this->call(NestSeeder::class);
        $this->call(EggSeeder::class);
    }
}
