<?php

namespace Pterodactyl\Http\Controllers\Admin\Nests;

use Illuminate\View\View;
use Pterodactyl\Models\Egg;
use Illuminate\Http\Request;
use Illuminate\Http\RedirectResponse;
use Prologue\Alerts\AlertsMessageBag;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Eggs\EggUpstreamSource;
use Pterodactyl\Services\Eggs\EggUpstreamService;

class EggUpstreamController extends Controller
{
    public function __construct(private EggUpstreamService $service, private AlertsMessageBag $alert)
    {
    }

    public function index(Request $request, Egg $egg): View
    {
        $previous = $request->boolean('previous');
        $egg->load(['variables' => fn ($query) => $query->withExists('serverVariable')]);

        return view('admin.eggs.updates', [
            'egg' => $egg,
            'previous' => $previous,
            'state' => $egg->upstream?->source === $egg->update_url ? $egg->upstream : null,
            'inUse' => $egg->variables->where('server_variable_exists', true)->pluck('env_variable')->all(),
        ] + $this->service->review($egg, $previous));
    }

    public function source(Request $request, Egg $egg, EggUpstreamSource $source): RedirectResponse
    {
        $input = $request->validate(['update_url' => 'present|nullable|string|max:2048']);
        if ($input['update_url'] !== null) {
            $source->validateUrl($input['update_url']);
        }

        $egg->update_url = $input['update_url'];
        $egg->save();
        $this->alert->success('Update source saved.')->flash();

        return redirect()->route('admin.nests.egg.updates', $egg->id);
    }

    public function check(Egg $egg): RedirectResponse
    {
        if ($egg->update_url) {
            $this->service->check($egg);
        }

        return redirect()->route('admin.nests.egg.updates', $egg->id);
    }

    public function apply(Request $request, Egg $egg): RedirectResponse
    {
        $input = $request->validate([
            'previous' => 'required|boolean',
            'revision' => 'required|string|size:64',
            'changes' => 'required|array|min:1',
            'changes.*' => 'string|distinct',
        ]);
        $this->service->apply($egg, (bool) $input['previous'], $input['revision'], $input['changes']);
        $this->alert->success('Selected changes applied. The previous definition is available for recovery.')->flash();

        return redirect()->route('admin.nests.egg.updates', $egg->id);
    }
}
