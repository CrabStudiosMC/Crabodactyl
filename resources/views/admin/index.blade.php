{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
  Administration
@endsection

@section('content-header')
  <h1>Administrative Overview<small>Checked {{ now()->format('d M Y, H:i:s T') }}</small></h1>
  <ol class="breadcrumb">
    <li><a href="{{ route('admin.index') }}">Admin</a></li>
    <li class="active">Index</li>
  </ol>
@endsection

@section('content')
  <div class="box panel-release">
    <div class="box-header with-border">
      <h3 class="box-title">Crabodactyl
        <span id="release-status" class="label label-info" role="status">Checking…</span>
      </h3>
      <button type="button" id="check-release" class="btn btn-default btn-xs pull-right" disabled>
        <i class="bi bi-arrow-clockwise" aria-hidden="true"></i> Check now
      </button>
    </div>
    <div class="box-body no-padding">
      <table class="table">
        <thead>
          <tr><th>Installed</th><th>Latest</th><th>Last checked</th><th class="text-right">GitHub</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>{{ config('app.version') }}</td>
            <td id="release-latest">—</td>
            <td id="release-checked">—</td>
            <td class="text-right">
              <a id="release-link" href="https://github.com/CrabStudiosMC/Crabodactyl/releases" target="_blank" rel="noopener noreferrer">Releases</a>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  @if ($needsEggs ?? false)
    <div class="box">
      <div class="box-header with-border"><h3 class="box-title">Set up your first egg</h3></div>
      <div class="box-body">
        <a href="{{ route('admin.nests') }}#import" class="btn btn-primary btn-sm pull-right">Import Egg</a>
        Choose a server template from the catalogue, upload one or create your own.
      </div>
    </div>
  @endif
  @include('admin.health')

  <div class="row">
    <div class="col-xs-6 col-sm-3 text-center">
      <a href="https://github.com/CrabStudiosMC/Crabodactyl/issues" class="btn btn-warning btn-block"><i class="fa fa-fw fa-support"></i> Report an issue</a>
    </div>
    <div class="col-xs-6 col-sm-3 text-center">
      <a href="https://crabodactyl.app" class="btn btn-primary btn-block"><i class="fa fa-fw fa-link"></i> Website</a>
    </div>
    <div class="clearfix visible-xs-block">&nbsp;</div>
    <div class="col-xs-6 col-sm-3 text-center">
      <a href="https://github.com/CrabStudiosMC/Crabodactyl" class="btn btn-primary btn-block"><i class="fa fa-fw fa-github"></i> Crabodactyl</a>
    </div>
    <div class="col-xs-6 col-sm-3 text-center">
      <a href="https://github.com/CrabStudiosMC/Elytra" class="btn btn-primary btn-block"><i class="fa fa-fw fa-github"></i> Elytra</a>
    </div>
  </div>
@endsection

@section('footer-scripts')
  @parent
  <script>
    $(function () {
      const check = $('#check-release');
      const status = $('#release-status');
      const link = $('#release-link');
      const releases = link.attr('href');
      const labels = {
        available: 'Update available',
        current: 'Up to date',
        development: 'Development build',
        unpublished: 'No stable releases yet',
        unavailable: 'Update check unavailable',
      };

      function showRelease({ status: state, latest, checked }) {
        const colour = { available: 'warning', current: 'success', unavailable: 'danger' }[state] || 'info';
        status.attr('class', 'label label-' + colour).text(labels[state]);
        $('#release-latest').text(latest || '—');
        $('#release-checked').text(checked || '—');
        link.attr('href', latest ? releases + '/tag/' + encodeURIComponent(latest) : releases);
        link.text(latest ? 'Release notes' : 'Releases');
      }

      function checkRelease(refresh) {
        check.prop('disabled', true);
        status.attr('class', 'label label-info').text('Checking…');
        $.getJSON(@json(route('admin.updates', [], false)), { refresh: refresh ? 1 : 0 })
          .done(showRelease)
          .fail(() => showRelease({ status: 'unavailable' }))
          .always(() => check.prop('disabled', false));
      }

      check.on('click', () => checkRelease(true));
      checkRelease(false);
    });
  </script>
@endsection
