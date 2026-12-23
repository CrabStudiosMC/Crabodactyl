{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
    Nests &rarr; {{ $nest->name }}
@endsection

@section('content-header')
    <h1>{{ $nest->name }}<small>{{ str_limit($nest->description, 50) }}</small></h1>
    <ol class="breadcrumb">
        <li><a href="{{ route('admin.index') }}">Admin</a></li>
        <li><a href="{{ route('admin.nests') }}">Nests</a></li>
        <li class="active">{{ $nest->name }}</li>
    </ol>
@endsection

@section('content')
<div class="row">
    <form action="{{ route('admin.nests.view', $nest->id) }}" method="POST">
        <div class="col-md-6">
            <div class="box">
                <div class="box-body">
                    <div class="form-group">
                        <label class="control-label">Name <span class="field-required"></span></label>
                        <div>
                            <input type="text" name="name" class="form-control" value="{{ $nest->name }}" />
                            <p class="text-muted"><small>This should be a descriptive category name that encompasses all of the options within the service.</small></p>
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="control-label">Description</label>
                        <div>
                            <textarea name="description" class="form-control" rows="7">{{ $nest->description }}</textarea>
                        </div>
                    </div>
                </div>
                <div class="box-footer">
                    {!! csrf_field() !!}
                    <button type="submit" name="_method" value="PATCH" class="btn btn-primary btn-sm pull-right">Save</button>
                    <button id="deleteButton" type="submit" name="_method" value="DELETE" class="btn btn-sm btn-danger muted muted-hover"><i class="fa fa-trash-o"></i></button>
                </div>
            </div>
        </div>
    </form>
    <div class="col-md-6">
        <div class="box">
            <div class="box-body">
                <div class="form-group">
                    <label class="control-label">Nest ID</label>
                    <div>
                        <input type="text" readonly class="form-control" value="{{ $nest->id }}" />
                        <p class="text-muted small">A unique ID used for identification of this nest internally and through the API.</p>
                    </div>
                </div>
                <div class="form-group">
                    <label class="control-label">Author</label>
                    <div>
                        <input type="text" readonly class="form-control" value="{{ $nest->author }}" />
                        <p class="text-muted small">Contact the nest author with questions about this configuration.</p>
                    </div>
                </div>
                <div class="form-group">
                    <label class="control-label">UUID</label>
                    <div>
                        <input type="text" readonly class="form-control" value="{{ $nest->uuid }}" />
                        <p class="text-muted small">A UUID that all servers using this option are assigned for identification purposes.</p>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>
<div class="row">
    <div class="col-xs-12">
        <div class="box box-primary">
            <div class="box-header with-border">
                <h3 class="box-title">Nest Eggs</h3>
                <div class="box-tools">
                    <button type="button" class="btn btn-sm btn-success" data-toggle="modal" data-target="#eggImportModal" data-nest-id="{{ $nest->id }}"><i class="fa fa-upload" aria-hidden="true"></i> Import Egg</button>
                    <a href="{{ route('admin.nests.egg.new', ['nest_id' => $nest->id]) }}" class="btn btn-primary btn-sm">New Egg</a>
                </div>
            </div>
            <div class="box-body table-responsive no-padding">
                <table class="table table-hover">
                    <tr>
                        <th>ID</th>
                        <th>Name</th>
                        <th>Description</th>
                        <th>Upstream</th>
                        <th class="text-center">Servers</th>
                        <th class="text-center"></th>
                    </tr>
                    @forelse ($nest->eggs as $egg)
                        <tr>
                            <td class="align-middle"><code>{{ $egg->id }}</code></td>
                            <td class="align-middle">
                                @if ($egg->icon && preg_match('~^data:image/(png|jpeg|webp|gif);base64,~', $egg->icon))
                                    <img src="{{ $egg->icon }}" width="24" height="24" alt="" loading="lazy">
                                @endif
                                <a href="{{ route('admin.nests.egg.view', $egg->id) }}" data-toggle="tooltip" data-placement="right" title="{{ $egg->author }}">{{ $egg->name }}</a>
                                @if ($egg->tags)
                                    <div>
                                        @foreach ($egg->tags as $tag)
                                            <span class="label label-info">{{ $tag }}</span>
                                        @endforeach
                                    </div>
                                @endif
                            </td>
                            <td class="col-xs-6 align-middle">{{ $egg->description }}</td>
                            <td class="align-middle">
                                <a href="{{ route('admin.nests.egg.updates', $egg->id) }}">
                                    @if(!$egg->update_url)
                                        Set source
                                    @elseif($egg->upstream?->source !== $egg->update_url)
                                        Never checked
                                    @elseif($egg->upstream->error)
                                        <span class="text-danger">Check failed</span>
                                    @else
                                        {{ $egg->upstream->differences ? $egg->upstream->differences . ' to review' : 'Up to date' }}
                                    @endif
                                </a>
                                @if($egg->update_url && $egg->upstream?->source === $egg->update_url)
                                    <small class="text-muted text-nowrap">Checked {{ $egg->upstream->checked_at->diffForHumans() }}</small>
                                @endif
                            </td>
                            <td class="text-center align-middle"><code>{{ $egg->servers->count() }}</code></td>
                            <td class="align-middle">
                                <a href="{{ route('admin.nests.egg.export', ['egg' => $egg->id]) }}"><i class="fa fa-download"></i></a>
                            </td>
                        </tr>
                    @empty
                        <tr><td colspan="6" class="text-center">Import an egg or create one to get started.</td></tr>
                    @endforelse
                </table>
            </div>
        </div>
    </div>
</div>
@include('admin.eggs.import-modal')
@endsection

@section('footer-scripts')
    @parent
    @include('admin.eggs.import-scripts')
    <script>
        $('#deleteButton').on('mouseenter', function (event) {
            $(this).find('i').html(' Delete Nest');
        }).on('mouseleave', function (event) {
            $(this).find('i').html('');
        });
    </script>
@endsection
