<?php

namespace Pterodactyl\Tests\Unit\Http\Controllers\Api\Client\Servers\Elytra;

use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use Pterodactyl\Facades\Activity;
use Illuminate\Validation\Factory;
use Pterodactyl\Models\ActivityLog;
use Illuminate\Translation\Translator;
use Illuminate\Translation\ArrayLoader;
use Pterodactyl\Services\Activity\ActivityLogService;
use Pterodactyl\Repositories\Daemon\DaemonFileRepository;
use Pterodactyl\Http\Controllers\Api\Client\Servers\Elytra\FileController;
use Pterodactyl\Http\Requests\Api\Client\Servers\Files\SearchFilesRequest;

class FileSearchTest extends TestCase
{
    protected function tearDown(): void
    {
        Activity::clearResolvedInstance(ActivityLogService::class);

        parent::tearDown();
    }

    public function testSearchPreservesNodeMetadataAndDoesNotLogTheSearchString(): void
    {
        $result = [
            'results' => [['path' => '/configs/app.yml', 'name' => 'app.yml', 'is_file' => true, 'line' => 3, 'preview' => 'secret=value']],
            'truncated' => true,
            'reason' => 'time',
            'scanned_entries' => 500,
            'scanned_files' => 100,
            'skipped_files' => 15,
            'skipped_directories' => 2,
            'bytes_read' => 1024,
        ];
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $repository = $this->createMock(DaemonFileRepository::class);
        $repository->expects($this->once())->method('setServer')->with($server)->willReturnSelf();
        $repository->expects($this->once())->method('search')->with('/configs', 'secret=value', 'content', true)->willReturn($result);
        $activity = $this->createMock(ActivityLogService::class);
        $activity->expects($this->once())->method('event')->with('server:file.search')->willReturnSelf();
        $activity->expects($this->exactly(2))->method('property')->willReturnCallback(function ($key, $value) use ($activity) {
            self::assertContains([$key, $value], [['directory', '/configs'], ['mode', 'content']]);

            return $activity;
        });
        $activity->expects($this->once())->method('log')->willReturn((new \ReflectionClass(ActivityLog::class))->newInstanceWithoutConstructor());
        Activity::swap($activity);

        $class = new \ReflectionClass(FileController::class);
        $controller = $class->newInstanceWithoutConstructor();
        $class->getProperty('fileRepository')->setValue($controller, $repository);
        $request = SearchFilesRequest::create('/files/search?' . http_build_query([
            'query' => 'secret=value', 'directory' => '/configs', 'mode' => 'content', 'case_sensitive' => '1',
        ]), 'GET');
        $validator = (new Factory(new Translator(new ArrayLoader(), 'en')))->make($request->validationData(), $request->rules());
        $request->setValidator($validator);

        $response = $controller->search($request, $server);

        $this->assertSame($result, $response->getData(true));
        $this->assertSame(200, $response->getStatusCode());
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
    }
}
