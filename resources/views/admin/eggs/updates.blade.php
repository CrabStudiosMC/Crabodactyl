{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
    Egg &rarr; {{ $egg->name }} &rarr; Updates
@endsection

@section('content-header')
    <h1>{{ $egg->name }}<small>Upstream updates</small></h1>
    <ol class="breadcrumb">
        <li><a href="{{ route('admin.index') }}">Admin</a></li>
        <li><a href="{{ route('admin.nests') }}">Nests</a></li>
        <li><a href="{{ route('admin.nests.view', $egg->nest->id) }}">{{ $egg->nest->name }}</a></li>
        <li><a href="{{ route('admin.nests.egg.view', $egg->id) }}">{{ $egg->name }}</a></li>
        <li class="active">Updates</li>
    </ol>
@endsection

@section('content')
<div class="nav-tabs-custom nav-tabs-floating">
    <ul class="nav nav-tabs">
        <li><a href="{{ route('admin.nests.egg.view', $egg->id) }}">Configuration</a></li>
        <li><a href="{{ route('admin.nests.egg.variables', $egg->id) }}">Variables</a></li>
        <li><a href="{{ route('admin.nests.egg.scripts', $egg->id) }}">Install Script</a></li>
        <li class="active"><a href="{{ route('admin.nests.egg.updates', $egg->id) }}">Updates</a></li>
    </ul>
</div>
<div class="box box-primary">
    <div class="box-body">
        <form action="{{ route('admin.nests.egg.updates', $egg->id) }}" method="POST">
            @csrf
            @method('PATCH')
            <label for="update_url">Upstream egg URL</label>
            <div class="input-group">
                <input type="url" class="form-control" name="update_url" id="update_url" maxlength="2048" value="{{ old('update_url', $egg->update_url) }}">
                <span class="input-group-btn"><button class="btn btn-primary">Save source</button></span>
            </div>
            <p class="help-block">Use a Pelican catalogue link or a direct JSON or YAML link on a host listed in <code>ALLOWED_EGG_HOSTS</code>. Daily checks only report differences. Clear and save to disable checks.</p>
        </form>
        @if($egg->update_url)
            <form action="{{ route('admin.nests.egg.updates.check', $egg->id) }}" method="POST">
                @csrf
                <button class="btn btn-default btn-sm">Check now</button>
                @if($state)
                    Last checked {{ $state->checked_at->format('j M Y, H:i:s T') }}
                    @if($state->error)
                        <span class="text-danger">{{ $state->error }}</span>
                    @elseif(!$previous && !$changes)
                        <span class="text-success">Up to date</span>
                    @endif
                @else
                    Never checked
                @endif
            </form>
        @endif
    </div>
    @if($egg->upstream?->saved_at)
        <div class="box-footer">
            @if($previous)
                <a href="{{ route('admin.nests.egg.updates', $egg->id) }}">Back to upstream comparison</a>
            @else
                <a href="{{ route('admin.nests.egg.updates', ['egg' => $egg->id, 'previous' => 1]) }}">Review and restore previous definition</a>
                <span class="text-muted">Saved {{ $egg->upstream->saved_at->format('j M Y, H:i:s T') }}</span>
            @endif
        </div>
    @endif
</div>
@if($changes)
<form action="{{ route('admin.nests.egg.updates.apply', $egg->id) }}" method="POST">
    @csrf
    <input type="hidden" name="revision" value="{{ $revision }}">
    <input type="hidden" name="previous" value="{{ (int) $previous }}">
    <div class="box">
        <div class="box-header with-border">
            <h3 class="box-title">{{ $previous ? 'Restore previous definition' : 'Review upstream differences' }} ({{ count($changes) }})</h3>
        </div>
        <div class="box-body">
            <p>Select only the values you want to replace. Leave local customisations unticked. Each apply or restore replaces the recovery copy with the current definition.</p>
            <p class="text-muted">Review scripts, images and startup commands carefully. Existing servers keep their saved variable values, startup commands and images.</p>
            @if($egg->config_from || $egg->copy_script_from)
                <p class="text-warning">This egg uses inheritance. The comparison shows stored values. Setting an inherited field can override its parent.</p>
            @endif
            @foreach($changes as $key => $value)
                @php
                    $parts = explode('.', $key);
                    $remove = $parts[0] === 'variables' && $value === null;
                    $blocked = $remove && in_array($parts[1], $inUse, true);
                    $title = ucfirst(str_replace('_', ' ', end($parts)));
                @endphp
                <div class="checkbox">
                    <label>
                        <input type="checkbox" name="changes[]" value="{{ $key }}" @disabled($blocked)>
                        @if(count($parts) === 2)
                            <strong>{{ $remove ? 'Remove' : 'Add' }} variable <code>{{ $parts[1] }}</code></strong>
                        @else
                            @if(isset($parts[1]))<code>{{ $parts[1] }}</code>@endif
                            <strong>{{ $title }}</strong>
                        @endif
                    </label>
                    @if($blocked)
                        <span class="text-muted">Required by saved server values</span>
                    @endif
                </div>
                <div class="row">
                    @foreach(['Current' => data_get($local, $key), ($previous ? 'Previous' : 'Upstream') => $value] as $label => $content)
                        <div class="col-sm-6">
                            <small class="text-muted">{{ $label }}</small>
                            @if($key === 'icon')
                                <div>
                                    @if($content)
                                        <img src="{{ $content }}" alt="{{ $label }} egg icon" width="48" height="48">
                                    @else
                                        No icon
                                    @endif
                                </div>
                            @else
                                <pre class="pre-scrollable">{{ is_string($content) && $content !== '' ? $content : json_encode($content, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) }}</pre>
                            @endif
                        </div>
                    @endforeach
                </div>
            @endforeach
        </div>
        <div class="box-footer">
            <button class="btn btn-primary pull-right">{{ $previous ? 'Restore selected changes' : 'Apply selected changes' }}</button>
        </div>
    </div>
</form>
@elseif($previous)
    <p>The current definition matches the recovery copy.</p>
@endif
@endsection
