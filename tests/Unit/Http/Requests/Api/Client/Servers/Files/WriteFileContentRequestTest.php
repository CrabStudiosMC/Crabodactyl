<?php

namespace Pterodactyl\Tests\Unit\Http\Requests\Api\Client\Servers\Files;

use Pterodactyl\Models\User;
use Illuminate\Routing\Route;
use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use Pterodactyl\Models\Permission;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Http\Requests\Api\Client\Servers\Files\WriteFileContentRequest;

class WriteFileContentRequestTest extends TestCase
{
    #[DataProvider('permissions')]
    public function testWriteModeRequiresTheMatchingPermissions(mixed $mode, bool $create, bool $update, bool $allowed): void
    {
        $request = $this->request($mode);
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $user = $this->createMock(User::class);
        $user->method('can')->willReturnCallback(static function ($permission, $resource) use ($server, $create, $update) {
            self::assertSame($server, $resource);

            return match ($permission) {
                Permission::ACTION_FILE_CREATE => $create,
                Permission::ACTION_FILE_UPDATE => $update,
                default => false,
            };
        });
        $route = (new Route('POST', '/files/write', []))->bind($request);
        $route->setParameter('server', $server);
        $request->setRouteResolver(static fn () => $route);
        $request->setUserResolver(static fn () => $user);

        $this->assertSame($allowed, $request->authorize());
    }

    public static function permissions(): array
    {
        $cases = [];
        foreach (['create', 'update', 'upsert', null] as $mode) {
            foreach ([false, true] as $create) {
                foreach ([false, true] as $update) {
                    $allowed = match ($mode) {
                        'create' => $create,
                        'update' => $update,
                        default => $create && $update,
                    };
                    $cases[] = [$mode, $create, $update, $allowed];
                }
            }
        }
        foreach (['', 'invalid', 'UPDATE', ['update'], false] as $mode) {
            $cases[] = [$mode, true, true, false];
        }

        return $cases;
    }

    public function testModeAndFileComeFromTheSameQueryDataUsedForValidation(): void
    {
        $request = $this->request('update', '{"mode":"create","file":"/other.txt"}');
        $request->headers->set('Content-Type', 'application/json');
        $this->assertSame('update', $request->writeMode());
        $this->assertSame(['file' => '/config.txt', 'mode' => 'update'], $request->validationData());
        $this->assertSame(Permission::ACTION_FILE_UPDATE, $request->permission());
    }

    public function testMissingServerIsDenied(): void
    {
        $request = $this->request('create');
        $route = (new Route('POST', '/files/write', []))->bind($request);
        $request->setRouteResolver(static fn () => $route);
        $this->assertFalse($request->authorize());
    }

    private function request(mixed $mode, string $contents = '# comment'): WriteFileContentRequest
    {
        $query = ['file' => '/config.txt'];
        if ($mode !== null) {
            $query['mode'] = $mode;
        }

        return WriteFileContentRequest::create('/files/write?' . http_build_query($query), 'POST', [], [], [], [], $contents);
    }
}
