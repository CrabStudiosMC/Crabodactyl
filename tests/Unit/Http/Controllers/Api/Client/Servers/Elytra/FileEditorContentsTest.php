<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Api\Client\Servers\Elytra;

use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use Illuminate\Config\Repository;
use Pterodactyl\Facades\Activity;
use Illuminate\Container\Container;
use Pterodactyl\Models\ActivityLog;
use Illuminate\Support\Facades\Facade;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Services\Activity\ActivityLogService;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Pterodactyl\Exceptions\Http\Server\FileTypeNotEditableException;
use Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra\FileController;
use Pterodactyl\Http\Requests\Api\Client\Servers\Files\GetFileContentsRequest;

class FileEditorContentsTest extends TestCase
{
    private Container $originalContainer;

    private mixed $originalFacadeApplication;

    protected function setUp(): void
    {
        parent::setUp();

        $this->originalContainer = Container::getInstance();
        $this->originalFacadeApplication = Facade::getFacadeApplication();
        $container = new Container();
        $container->instance('config', new Repository(['pterodactyl' => ['files' => ['max_edit_size' => 1024]]]));
        Container::setInstance($container);
        Facade::setFacadeApplication($container);
    }

    protected function tearDown(): void
    {
        Activity::clearResolvedInstance(ActivityLogService::class);
        Facade::setFacadeApplication($this->originalFacadeApplication);
        Container::setInstance($this->originalContainer);

        parent::tearDown();
    }

    #[DataProvider('supportedText')]
    public function testSupportedUtf8IsReturnedVerbatim(string $contents): void
    {
        $activity = $this->createMock(ActivityLogService::class);
        $activity->expects($this->once())->method('event')->with('server:file.read')->willReturnSelf();
        $activity->expects($this->once())->method('property')->with('file', '/sample.txt')->willReturnSelf();
        $activity->expects($this->once())->method('log')->willReturn(
            (new \ReflectionClass(ActivityLog::class))->newInstanceWithoutConstructor()
        );
        Activity::swap($activity);

        [$controller, $request, $server] = $this->makeContentsRequest($contents);
        $response = $controller->contents($request, $server);

        $this->assertSame(200, $response->getStatusCode());
        $this->assertSame($contents, $response->getContent());
    }

    public static function supportedText(): array
    {
        return [
            'empty file' => [''],
            'Unicode comments and values' => ["# café 😀\nname: 日本語\n"],
            'UTF-8 BOM' => ["\xEF\xBB\xBF# comment\r\nvalue=1\r\n"],
            'text whitespace and terminal escapes' => ["\tvalue=1\r\n\x1b[0m\f\v"],
        ];
    }

    #[DataProvider('unsupportedText')]
    public function testUnsupportedEncodingIsRejectedBeforeReturningText(string $contents): void
    {
        $activity = $this->createMock(ActivityLogService::class);
        $activity->expects($this->never())->method('event');
        Activity::swap($activity);
        [$controller, $request, $server] = $this->makeContentsRequest($contents);

        try {
            $controller->contents($request, $server);
            $this->fail('Unsupported bytes were returned as editable text.');
        } catch (FileTypeNotEditableException $exception) {
            $this->assertSame(400, $exception->getStatusCode());
            $this->assertStringContainsString('UTF-8', $exception->getMessage());
            $this->assertStringContainsString('Download', $exception->getMessage());
        }
    }

    public static function unsupportedText(): array
    {
        return [
            'Latin-1' => ["caf\xE9\n"],
            'UTF-16 little endian' => ["\xFF\xFEv\0a\0l\0u\0e\0"],
            'UTF-16 without BOM' => ["v\0a\0l\0u\0e\0"],
            'truncated UTF-8' => ["name=\xE2\x82"],
            'overlong UTF-8' => ["name=\xC0\xAF"],
            'binary NUL' => ["value=1\0binary"],
        ];
    }

    private function makeContentsRequest(string $contents): array
    {
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $repository = $this->createMock(DaemonFileRepository::class);
        $repository->expects($this->once())->method('setServer')->with($server)->willReturnSelf();
        $repository->expects($this->once())->method('getContent')->with('/sample.txt', 1024)->willReturn($contents);

        $class = new \ReflectionClass(FileController::class);
        $controller = $class->newInstanceWithoutConstructor();
        $class->getProperty('fileRepository')->setValue($controller, $repository);
        $request = GetFileContentsRequest::create('/files/contents', 'GET', ['file' => '/sample.txt']);

        return [$controller, $request, $server];
    }
}
