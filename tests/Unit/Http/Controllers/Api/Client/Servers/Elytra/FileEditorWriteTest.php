<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Api\Client\Servers\Elytra;

use GuzzleHttp\Psr7\Response;
use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\ActivityLog;
use Illuminate\Support\Facades\Facade;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Services\Activity\ActivityLogService;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra\FileController;
use Pterodactyl\Http\Requests\Api\Client\Servers\Files\WriteFileContentRequest;

class FileEditorWriteTest extends TestCase
{
    #[DataProvider('modes')]
    public function testControllerForwardsCanonicalQueryModeAndRawContent(string $mode): void
    {
        $originalFacadeApplication = Facade::getFacadeApplication();
        Facade::setFacadeApplication(new \Illuminate\Container\Container());
        try {
            $filename = '/ space %2F\\file.txt ';
            $content = "\xEF\xBB\xBF# original comment\r\nvalue=1\r\n";
            $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
            $repository = $this->createMock(DaemonFileRepository::class);
            $repository->expects($this->once())->method('setServer')->with($server)->willReturnSelf();
            $repository->expects($this->once())->method('putContent')->with($filename, $content, $mode)->willReturn(new Response(204));
            $class = new \ReflectionClass(FileController::class);
            $controller = $class->newInstanceWithoutConstructor();
            $class->getProperty('fileRepository')->setValue($controller, $repository);
            $activity = $this->createMock(ActivityLogService::class);
            $activity->expects($this->once())->method('event')->with('server:file.write')->willReturnSelf();
            $activity->expects($this->once())->method('property')->with('file', $filename)->willReturnSelf();
            $activity->expects($this->once())->method('log')->willReturn((new \ReflectionClass(ActivityLog::class))->newInstanceWithoutConstructor());
            Activity::swap($activity);
            $request = WriteFileContentRequest::create('/files/write?' . http_build_query(['file' => $filename, 'mode' => $mode]), 'POST', [], [], [], [], $content);
            $response = $controller->write($request, $server);
            $this->assertSame(204, $response->getStatusCode());
        } finally {
            Activity::clearResolvedInstance(ActivityLogService::class);
            Facade::setFacadeApplication($originalFacadeApplication);
        }
    }

    public static function modes(): array
    {
        return [['create'], ['update'], ['upsert']];
    }
}
