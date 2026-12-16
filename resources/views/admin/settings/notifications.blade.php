@extends('layouts.admin')
@include('partials/admin.settings.nav', ['activeTab' => 'notifications'])

@section('title')
  Event notifications
@endsection

@section('content-header')
  <h1>Event notifications<small>Choose which server events to send to each destination.</small></h1>
  <ol class="breadcrumb">
    <li><a href="{{ route('admin.index') }}">Admin</a></li>
    <li><a href="{{ route('admin.settings') }}">Settings</a></li>
    <li class="active">Notifications</li>
  </ol>
@endsection

@section('content')
  @yield('settings::nav')
  <p>These settings apply to all current and future servers. Test messages use the saved destination.</p>
  <div class="row">
    @foreach ($channels as $channel => $label)
      @php
        $saved = $subscriptions->get($channel);
        $selected = old('channel') === $channel ? (array) old('events', []) : ($saved?->events ?? []);
        $email = $channel === 'email';
      @endphp
      <div class="col-xs-12 col-lg-4">
        <div class="box">
          <div class="box-header with-border">
            <h3 class="box-title">{{ $label }}</h3>
            <span class="label pull-right label-{{ $saved ? 'success' : 'default' }}">{{ $saved ? 'Enabled' : 'Off' }}</span>
          </div>
          <form method="POST" action="{{ route('admin.settings.notifications.update', $channel) }}">
            @csrf
            @method('PUT')
            <input type="hidden" name="channel" value="{{ $channel }}">
            <div class="box-body">
              <div class="form-group">
                <label for="{{ $channel }}-endpoint">{{ $email ? 'Recipient email' : 'Webhook URL' }}</label>
                @if ($email)
                  <input class="form-control" type="email" name="endpoint" id="{{ $channel }}-endpoint"
                    value="{{ $saved?->endpoint }}" maxlength="254" required>
                  <p class="help-block">Uses the panel’s <a href="{{ route('admin.settings.mail') }}">mail settings</a>.</p>
                @else
                  <input class="form-control" type="password" name="endpoint" id="{{ $channel }}-endpoint"
                    autocomplete="new-password" maxlength="2048" placeholder="{{ $saved ? 'Leave blank to keep the saved URL' : 'https://' }}"
                    @required(!$saved)>
                  <p class="help-block">{{ $channel === 'discord' ? 'Use a Discord-compatible HTTPS webhook.' : 'Use a public HTTP or HTTPS endpoint.' }}</p>
                @endif
              </div>
              <label>Events</label>
              @foreach ($events as $event => $name)
                <div class="checkbox checkbox-primary">
                  <input id="{{ $channel }}-event-{{ $loop->index }}" type="checkbox" name="events[]" value="{{ $event }}" @checked(in_array($event, $selected, true))>
                  <label for="{{ $channel }}-event-{{ $loop->index }}">{{ $name }}</label>
                </div>
              @endforeach
              @if ($saved?->last_event)
                <p role="status">
                  <strong>{{ $events[$saved->last_event] ?? 'Test notification' }}</strong> · {{ $saved->last_status }}
                  <br><small>{{ $saved->updated_at->diffForHumans() }} · <a href="{{ route('admin.settings.notifications') }}">Refresh</a></small>
                </p>
              @endif
            </div>
            <div class="box-footer">
              <button type="submit" class="btn btn-primary btn-sm">{{ $saved ? 'Save changes' : 'Enable' }}</button>
              @if ($saved)
                <button type="submit" class="btn btn-default btn-sm" form="test-{{ $channel }}">Send test</button>
                <button type="submit" class="btn btn-danger btn-sm pull-right" form="disable-{{ $channel }}">Disable</button>
              @endif
            </div>
          </form>
          @if ($saved)
            <form id="test-{{ $channel }}" method="POST" action="{{ route('admin.settings.notifications.test', $channel) }}">
              @csrf
            </form>
            <form id="disable-{{ $channel }}" method="POST" action="{{ route('admin.settings.notifications.disable', $channel) }}">
              @csrf
              @method('DELETE')
            </form>
          @endif
        </div>
      </div>
    @endforeach
  </div>
@endsection
