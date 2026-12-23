<?php

namespace Pterodactyl\Http\Controllers\Admin\Settings;

use Illuminate\View\View;
use Illuminate\Support\Arr;
use Illuminate\Http\Request;
use Illuminate\Http\RedirectResponse;
use Prologue\Alerts\AlertsMessageBag;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Services\Backups\S3BackupSettings;

class BackupController extends Controller
{
    public function __construct(private S3BackupSettings $storage, private AlertsMessageBag $alert) {}

    public function index(): View
    {
        $config = $this->storage->configuration();
        $ready = S3BackupSettings::configured($config);

        return view('admin.settings.backups', [
            's3' => Arr::only($config, ['bucket', 'region', 'endpoint', 'prefix', 'force_path_style']),
            'managed' => $this->storage->managed(),
            'ready' => $ready,
            'locked' => $ready && $this->storage->inUse(),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        abort_if($this->storage->managed(), 403);
        $data = $request->validate([
            'bucket' => ['required', 'string', 'max:63', 'regex:/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/D', 'not_regex:/\.\./'],
            'region' => ['required', 'string', 'max:100', 'regex:/^[a-zA-Z0-9-]+$/D'],
            'prefix' => ['nullable', 'string', 'max:512', 'regex:~^[a-zA-Z0-9._/-]+$~D', 'not_regex:~(^|/)\.{1,2}(/|$)~'],
            'endpoint' => ['nullable', 'string', 'url:https', 'max:1024', 'regex:~^https://[a-zA-Z0-9.-]+(:[0-9]+)?/?$~D'],
            'force_path_style' => 'sometimes|boolean',
            'access_key_id' => 'nullable|string|max:256',
            'secret' => 'nullable|string|max:1024',
        ]);
        $this->storage->save($data);
        $this->alert->success('Shared S3 backup settings saved.')->flash();

        return redirect()->route('admin.settings.backups');
    }
}
