  <div class="row">
    <div class="col-md-5">
      <div class="box">
        <div class="box-header with-border">
          <h3 class="box-title">Panel
            <span class="label label-{{ $healthy ? 'success' : ($starting ? 'info' : 'danger') }}">{{ $healthy ? 'Healthy' : ($starting ? 'Starting' : 'Degraded') }}</span>
          </h3>
          <a class="btn btn-default btn-xs pull-right" href="{{ request()->fullUrl() }}"><i class="bi bi-arrow-clockwise"></i> Refresh</a>
        </div>
        <div class="box-body no-padding">
          <table class="table">
            @foreach ($checks as $name => $check)
              <tr>
                <th>{{ $name }}</th>
                <td>{{ isset($check['age']) ? $check['age'] . 's ago' : '' }}</td>
                <td class="text-right"><span class="label label-{{ match ($check['status']) { 'Healthy', 'Synchronous' => 'success', 'Waiting for first check' => 'info', default => 'danger' } }}">{{ $check['status'] }}</span></td>
              </tr>
            @endforeach
          </table>
        </div>
        <div class="box-footer">
          Heartbeats older than {{ \Pterodactyl\Services\PanelHealthService::MAX_AGE }} seconds are stale.
        </div>
      </div>
    </div>
    <div class="col-md-7">
      <div class="box">
        <div class="box-header with-border"><h3 class="box-title">Elytra nodes</h3></div>
        <div class="box-body table-responsive no-padding">
          <table class="table">
            <thead><tr><th>Node</th><th>System API</th><th>Version</th></tr></thead>
            @forelse ($nodes ?? [] as $node)
              <tr>
                <td>
                  <a href="{{ route('admin.nodes.view', $node['id']) }}">{{ $node['name'] }}</a>
                  @if ($node['maintenance']) <span class="label label-warning">Maintenance</span> @endif
                </td>
                <td><span class="label label-{{ $node['reachable'] ? 'success' : 'danger' }}">{{ $node['reachable'] ? 'Reachable' : 'Unavailable' }}</span></td>
                <td>{{ $node['version'] }}</td>
              </tr>
            @empty
              <tr><td colspan="3">{{ $nodes === null ? 'Node checks unavailable.' : 'No nodes on this page.' }}</td></tr>
            @endforelse
          </table>
        </div>
        @if ($nodes?->hasPages()) <div class="box-footer">{{ $nodes->links() }}</div> @endif
      </div>
    </div>
  </div>

  <div class="row">
    <div class="col-md-5">
      <div class="box">
        <div class="box-header with-border"><h3 class="box-title">Queue failures · last 24 hours</h3></div>
        <div class="box-body table-responsive no-padding">
          <table class="table">
            <thead><tr><th>Queue</th><th>Failed at</th></tr></thead>
            @forelse ($failures ?? [] as $failure)
              <tr><td>{{ $failure->queue }}</td><td>{{ $failure->failed_at }}</td></tr>
            @empty
              <tr><td colspan="2">{{ $failures === null ? 'Failure history unavailable.' : 'No recorded failures on this page.' }}</td></tr>
            @endforelse
          </table>
        </div>
        @if ($failures?->hasPages()) <div class="box-footer">{{ $failures->links() }}</div> @endif
      </div>
    </div>
    <div class="col-md-7">
      <div class="box">
        <div class="box-header with-border"><h3 class="box-title">Elytra jobs needing attention</h3></div>
        <div class="box-body table-responsive no-padding">
          <table class="table">
            <thead><tr><th>Server</th><th>Job</th><th>Status</th><th>Updated</th></tr></thead>
            @forelse ($jobs ?? [] as $job)
              <tr>
                <td><a href="{{ route('admin.servers.view', $job->server_id) }}">#{{ $job->server_id }}</a></td>
                <td>{{ $job->job_type }} #{{ $job->id }}</td>
                <td><span class="label label-{{ $job->status === 'failed' ? 'danger' : 'warning' }}">{{ ucfirst($job->status) }}</span></td>
                <td>{{ $job->updated_at->diffForHumans() }}</td>
              </tr>
            @empty
              <tr><td colspan="4">{{ $jobs === null ? 'Job history unavailable.' : 'No matching jobs on this page.' }}</td></tr>
            @endforelse
          </table>
        </div>
        <div class="box-footer">
          Failures in the last 24 hours and possible stalls with no update for 30 minutes. Long operations may still be running.
          {{ $jobs?->links() }}
        </div>
      </div>
    </div>
  </div>

  <div class="box">
    <div class="box-header with-border"><h3 class="box-title">Rustic backup integrity</h3></div>
    <div class="box-body table-responsive no-padding">
      <table class="table">
        <thead><tr><th>Server</th><th>Result</th><th>Mode</th><th>Checked</th></tr></thead>
        @forelse ($backups ?? [] as $server)
          @php
            $checked = $server->backup_integrity_checked_at;
            [$result, $colour] = match (true) {
              $server->backup_integrity_status === 'error' => ['Failed', 'danger'],
              $server->backup_integrity_status !== 'ok' || !$checked || $checked->isFuture() => ['Unknown', 'default'],
              $checked->lt(now()->subDays(8)) => ['Stale', 'warning'],
              default => ['Passed', 'success'],
            };
          @endphp
          <tr>
            <td><a href="{{ route('admin.servers.view', $server->id) }}">{{ $server->name }}</a></td>
            <td><span class="label label-{{ $colour }}">{{ $result }}</span></td>
            <td>{{ $server->backup_integrity_mode ?? '—' }}</td>
            <td>{{ $checked?->format('d M Y, H:i T') ?? '—' }}</td>
          </tr>
        @empty
          <tr><td colspan="4">{{ $backups === null ? 'Integrity records unavailable.' : 'No Rustic repositories or results on this page.' }}</td></tr>
        @endforelse
      </table>
    </div>
    <div class="box-footer">
      Recorded results per server. Successful checks older than eight days are stale. An index check covers metadata only.
      {{ $backups?->links() }}
    </div>
  </div>
