<?php

namespace Pterodactyl\Tests\Unit\Providers;

use Illuminate\Http\Request;
use PHPUnit\Framework\TestCase;
use Pterodactyl\Http\Middleware\TrimStrings;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Providers\RouteServiceProvider;

class FileRouteTrimmingTest extends TestCase
{
    private array $originalSkipCallbacks;

    protected function setUp(): void
    {
        parent::setUp();

        $callbacks = new \ReflectionProperty(TrimStrings::class, 'skipCallbacks');
        $this->originalSkipCallbacks = $callbacks->getValue();
        $callbacks->setValue(null, []);
        $regex = (new \ReflectionClass(RouteServiceProvider::class))->getConstant('FILE_PATH_REGEX');
        TrimStrings::skipWhen(fn (Request $request) => preg_match($regex, $request->getPathInfo()) === 1);
    }

    protected function tearDown(): void
    {
        (new \ReflectionProperty(TrimStrings::class, 'skipCallbacks'))->setValue(null, $this->originalSkipCallbacks);

        parent::tearDown();
    }

    #[DataProvider('fileRoutes')]
    public function testFilePathsKeepTheirWhitespace(string $path, string $method): void
    {
        $request = Request::create($path . '?file=' . rawurlencode('/sample.txt '), $method);
        (new TrimStrings())->handle($request, fn ($request) => $request);

        $this->assertSame('/sample.txt ', $request->query('file'));
    }

    public static function fileRoutes(): array
    {
        $server = '00000000-0000-0000-0000-000000000000';

        return [
            'Elytra contents' => ['/api/client/servers/elytra/' . $server . '/files/contents', 'GET'],
            'Elytra write' => ['/api/client/servers/elytra/' . $server . '/files/write', 'POST'],
            'Elytra directory' => ['/api/client/servers/elytra/' . $server . '/files', 'GET'],
            'Elytra search' => ['/api/client/servers/elytra/' . $server . '/files/search', 'GET'],
            'legacy contents' => ['/api/client/servers/' . $server . '/files/contents', 'GET'],
        ];
    }

    public function testUnrelatedRoutesStillTrimStrings(): void
    {
        $request = Request::create('/api/client/account/email', 'POST', ['email' => ' user@example.test ']);
        (new TrimStrings())->handle($request, fn ($request) => $request);

        $this->assertSame('user@example.test', $request->request->get('email'));
    }
}
