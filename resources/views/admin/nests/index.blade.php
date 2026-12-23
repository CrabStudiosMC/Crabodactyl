{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
    Nests
@endsection

@section('content-header')
    <h1>Nests<small>All nests currently available on this system.</small></h1>
    <ol class="breadcrumb">
        <li><a href="{{ route('admin.index') }}">Admin</a></li>
        <li class="active">Nests</li>
    </ol>
@endsection

@section('content')
<div class="row">
    <div class="col-xs-12">
        <div class="box">
            <div class="box-header with-border">
                <h3 class="box-title">Configured Nests</h3>
                <div class="box-tools">
                    <button type="button" class="btn btn-sm btn-success" data-toggle="modal" data-target="#eggImportModal"><i class="fa fa-upload" aria-hidden="true"></i> Import Egg</button>
                    <a href="{{ route('admin.nests.new') }}" class="btn btn-primary btn-sm">Create Nest</a>
                </div>
            </div>
            <div class="box-body table-responsive no-padding">
                @if ($nests->isEmpty())
                    <div class="text-center pad">
                        <h4>Import your first egg</h4>
                        <p>Eggs tell the panel how to install and start a server. Choose <strong>Import Egg</strong> to browse the catalogue, upload a file or use a URL.</p>
                        <p>You can create a nest to group your eggs during import.</p>
                    </div>
                @else
                    <table class="table table-hover">
                        <tr>
                            <th>ID</th>
                            <th>Name</th>
                            <th>Description</th>
                            <th class="text-center">Eggs</th>
                            <th class="text-center">Servers</th>
                        </tr>
                        @foreach($nests as $nest)
                            <tr>
                                <td class="middle"><code>{{ $nest->id }}</code></td>
                                <td class="middle"><a href="{{ route('admin.nests.view', $nest->id) }}" data-toggle="tooltip" data-placement="right" title="{{ $nest->author }}">{{ $nest->name }}</a></td>
                                <td class="col-xs-6 middle">{{ $nest->description }}</td>
                                <td class="text-center middle">{{ $nest->eggs_count }}</td>
                                <td class="text-center middle">{{ $nest->servers_count }}</td>
                            </tr>
                        @endforeach
                    </table>
                @endif
            </div>
            @if ($nests->sum('eggs_count'))
                <div class="box-footer">Changing an egg can affect existing servers. Export a copy before editing.</div>
            @endif
        </div>
    </div>
</div>
@include('admin.eggs.import-modal')
@endsection

@section('footer-scripts')
    @parent
    @include('admin.eggs.import-scripts')
    <script>
        $(function () {
            if (window.location.hash === '#import') {
                $('#eggImportModal').modal('show');
            }
        });
    </script>
@endsection
