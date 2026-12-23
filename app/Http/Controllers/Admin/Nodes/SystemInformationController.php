<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Controllers\Admin\Nodes;

use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Pterodactyl\Models\Node;
use Illuminate\Http\JsonResponse;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Helpers\SoftwareVersionService;
use Pterodactyl\Repositories\Daemon\DaemonConfigurationRepository;

class SystemInformationController extends Controller
{
  /**
   * SystemInformationController constructor.
   */
  public function __construct(private DaemonConfigurationRepository $repository)
  {
  }

  /**
   * Returns system information from the Daemon.
   *
   * @throws \Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException
   */
  public function __invoke(Request $request, Node $node): JsonResponse
  {
    $data = $this->repository->setNode($node)->getSystemInformation();

    return new JsonResponse([
      'version' => $data['version'] ?? '',
      'update' => !empty($data['version']) ? rescue(fn () => app(SoftwareVersionService::class)->elytraUpdate($data['version'])) : null,
      'system' => [
        'type' => Str::title($data['os'] ?? 'Unknown'),
        'arch' => $data['architecture'] ?? '--',
        'release' => $data['kernel_version'] ?? '--',
        'cpus' => filter_var($data['cpu_count'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]) ?: 0,
      ],
    ]);
  }
}
