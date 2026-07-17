<?php

namespace Pterodactyl\Tests\Unit\Models;

use Pterodactyl\Models\ApiKey;
use Pterodactyl\Tests\TestCase;

class ApiKeyTest extends TestCase
{
    #[\PHPUnit\Framework\Attributes\DataProvider('keyTypeDataProvider')]
    public function testGeneratedTokenIdentifiersUseLowercaseCrabPrefix(int $type): void
    {
        $identifier = ApiKey::generateTokenIdentifier($type);

        $this->assertSame(ApiKey::IDENTIFIER_LENGTH, strlen($identifier));
        $this->assertStringStartsWith('crab_', $identifier);
    }

    public static function keyTypeDataProvider(): array
    {
        return [
            [ApiKey::TYPE_ACCOUNT],
            [ApiKey::TYPE_APPLICATION],
        ];
    }
}
