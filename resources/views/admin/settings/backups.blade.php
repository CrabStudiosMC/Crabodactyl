@extends('layouts.admin')
@include('partials/admin.settings.nav', ['activeTab' => 'backups'])

@section('title', 'Backup Settings')

@section('content-header')
  <h1>Backup Settings<small>Choose where each node stores new backups in its node settings.</small></h1>
  <ol class="breadcrumb">
    <li><a href="{{ route('admin.index') }}">Admin</a></li>
    <li class="active">Settings</li>
  </ol>
@endsection

@section('content')
  @yield('settings::nav')
  <div class="box">
    <div class="box-header with-border">
      <h3 class="box-title">Local storage</h3>
      <span class="label label-default pull-right">Default</span>
    </div>
    <div class="box-body">
      Elytra stores backups on the node’s mounted volume. No additional settings are needed.
    </div>
  </div>
  <div class="box">
    <div class="box-header with-border">
      <h3 class="box-title">Shared S3 storage</h3>
      <span class="label label-{{ $ready ? 'success' : 'default' }} pull-right">{{ $ready ? 'Configured' : 'Not configured' }}</span>
    </div>
    <div class="box-body">
      All nodes using S3 share this bucket and credentials. Switching a node’s storage leaves existing backups in place.
    </div>
    @if ($managed)
      <div class="box-body">
        <div class="alert alert-info no-margin-bottom">
          The panel environment controls S3 settings.
          @if ($ready)
            Backups use bucket <code>{{ $s3['bucket'] }}</code> in <code>{{ $s3['region'] ?? 'us-east-1' }}</code>.
          @else
            Set <code>RUSTIC_S3_BUCKET</code>, <code>RUSTIC_S3_ACCESS_KEY_ID</code> and <code>RUSTIC_S3_SECRET_ACCESS_KEY</code> to enable S3.
          @endif
        </div>
      </div>
    @else
      <form method="POST" action="{{ route('admin.settings.backups') }}" autocomplete="off">
        @csrf
        @method('PATCH')
        <div class="box-body">
          @if ($locked)
            <p class="text-muted">The bucket, prefix and endpoint are locked while nodes or backups use this destination.</p>
          @endif
          <div class="row">
            <div class="form-group col-md-6">
              <label for="bucket">Bucket</label>
              <input id="bucket" name="bucket" class="form-control" required @readonly($locked) value="{{ $locked ? $s3['bucket'] : old('bucket', $s3['bucket'] ?? '') }}">
            </div>
            <div class="form-group col-md-6">
              <label for="region">Region</label>
              <input id="region" name="region" class="form-control" required value="{{ old('region', $s3['region'] ?? 'us-east-1') }}">
            </div>
          </div>
          <div class="row">
            <div class="form-group col-md-6">
              <label for="prefix">Prefix</label>
              <input id="prefix" name="prefix" class="form-control" @readonly($locked) value="{{ $locked ? $s3['prefix'] : old('prefix', $s3['prefix'] ?? 'rustic-repos') }}">
              <p class="text-muted small">Each server has its own directory under this prefix.</p>
            </div>
            <div class="form-group col-md-6">
              <label for="endpoint">Endpoint</label>
              <input id="endpoint" type="url" name="endpoint" class="form-control" @readonly($locked) value="{{ $s3['endpoint'] ?? '' }}">
              <p class="text-muted small">Leave blank for AWS or enter your provider’s HTTPS endpoint.</p>
              <input type="hidden" name="force_path_style" value="0">
              <label><input type="checkbox" name="force_path_style" value="1" @checked(old('force_path_style', $s3['force_path_style'] ?? false))> Use path-style addressing</label>
            </div>
          </div>
          <div class="row">
            <div class="form-group col-md-6">
              <label for="access_key_id">Access key ID</label>
              <input id="access_key_id" name="access_key_id" type="password" class="form-control" autocomplete="new-password" @required(!$ready)>
            </div>
            <div class="form-group col-md-6">
              <label for="secret">Secret access key</label>
              <input id="secret" name="secret" type="password" class="form-control" autocomplete="new-password" @required(!$ready)>
            </div>
          </div>
          <p class="text-muted small">Credentials are encrypted with the panel’s application key.
            @if ($ready) Leave both fields blank to keep the existing credentials for this destination. @endif
          </p>
        </div>
        <div class="box-footer">
          <button type="submit" class="btn btn-primary pull-right">Save Changes</button>
        </div>
      </form>
    @endif
  </div>
@endsection
