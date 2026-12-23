{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
    List Nodes
@endsection

@section('scripts')
    @parent
    {!! Theme::css('vendor/fontawesome/animation.min.css') !!}
@endsection

@section('content-header')
    <h1>Nodes<small>All nodes available on the system.</small></h1>
    <ol class="breadcrumb">
        <li><a href="{{ route('admin.index') }}">Admin</a></li>
        <li class="active">Nodes</li>
    </ol>
@endsection

@section('content')

<div class="row">
    <div class="col-xs-12">
        <div class="box box-primary">
            <div class="box-header with-border">
                <h3 class="box-title">Node List</h3>
                <div class="box-tools search01">
                    <form action="{{ route('admin.nodes') }}" method="GET">
                        <div class="input-group input-group-sm">
                            <input type="text" name="filter[name]" class="form-control pull-right" value="{{ request()->input('filter.name') }}" placeholder="Search Nodes">
                            <div class="input-group-btn">
                                <button type="submit" class="btn btn-default"><i class="fa fa-search"></i></button>
                                <a href="{{ route('admin.nodes.new') }}"><button type="button" class="btn btn-sm btn-primary" style="border-radius: 0 3px 3px 0;margin-left:-1px;">Create New</button></a>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
            <div class="box-body table-responsive no-padding">
                <table class="table table-hover">
                    <tbody>
                        <tr>
                            <th></th>
                            <th>Name</th>
                            <th>Elytra</th>
                            <th>Location</th>
                            <th>Memory%</th>
                            <th>Allocated Memory</th>
                            <th>Total Memory</th>
                            <th>Disk%</th>
                            <th>Allocated Disk</th>
                            <th>Total Disk</th>
                            <th class="text-center">Servers</th>
                            <th class="text-center">Public</th>
                        </tr>
                        @foreach ($nodes as $node)
                            <tr data-node="{{ $node->id }}">
                                <td class="text-center text-muted left-icon">
                                    <i class="fa fa-fw fa-refresh fa-spin" data-heartbeat aria-label="Checking connection"></i>
                                </td>
                                <td class="text-nowrap">{!! $node->maintenance_mode ? '<span class="label label-warning"><i class="fa fa-wrench"></i></span> ' : '' !!}<a href="{{ route('admin.nodes.view', $node->id) }}">{{ $node->name }}</a></td>
                                <td class="text-nowrap">
                                    <a data-elytra href="https://github.com/CrabStudiosMC/Elytra/releases" target="_blank" rel="noopener noreferrer">
                                        <i class="fa fa-fw fa-refresh fa-spin text-muted" aria-hidden="true"></i>
                                        <span class="sr-only">Checking Elytra version</span>
                                    </a>
                                    <span data-version></span>
                                </td>
                                <td>{{ $node->location->short }}</td>
                                <td style="color: {{ $node->memory_color }}">{{ $node->memory_percent }}%</td>
                                <td>{{ $node->allocated_memory }}</td>
                                <td>{{ $node->total_memory }}</td>
                                <td style="color: {{ $node->disk_color }}">{{ $node->disk_percent }}%</td>
                                <td>{{ $node->allocated_disk }}</td>
                                <td>{{ $node->total_disk }}</td>
                                <td class="text-center">{{ $node->servers_count }}</td>
                                <td class="text-center"><i class="fa fa-{{ ($node->public) ? 'eye' : 'eye-slash' }}"></i></td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </div>
            @if($nodes->hasPages())
                <div class="box-footer with-border">
                    <div class="col-md-12 text-center">{!! $nodes->appends(['query' => Request::input('query')])->render() !!}</div>
                </div>
            @endif
        </div>
    </div>
</div>
@endsection

@section('footer-scripts')
    @parent
    <script>
    $(function () {
        const rows = $('tr[data-node]');
        const nodes = rows.map(function () { return this.dataset.node; }).get();
        if (!nodes.length) return;

        const releases = rows.first().find('[data-elytra]').attr('href');
        const icons = {
            available: ['arrow-circle-up text-yellow', 'Update available'],
            current: ['check-circle text-green', 'Up to date'],
            development: ['code text-muted', 'Development build'],
            unpublished: ['minus-circle text-muted', 'No releases on this channel yet'],
            unavailable: ['question-circle text-muted', 'Update check unavailable'],
        };

        function displayVersion(version) {
            return /^\d+\.\d+\.\d+/.test(version) ? 'v' + version : version;
        }

        function render(systems) {
            rows.each(function () {
                const row = $(this);
                const system = systems[this.dataset.node];
                const { reachable, version, status, latest } = system || {};
                const connection = !system ? 'Connection check unavailable' : reachable ? 'Reachable' : 'Unreachable';
                const heartbeat = !system ? 'question-circle text-muted' : reachable ? 'heartbeat faa-pulse animated text-green' : 'heart-o text-red';
                row.find('[data-heartbeat]').attr({
                    class: 'fa fa-fw fa-' + heartbeat,
                    'aria-label': connection,
                    'data-original-title': connection,
                });

                const [icon, label] = icons[status] || icons.unavailable;
                let title = version ? label : 'Elytra version unavailable';
                if (latest) title += ' · Latest ' + displayVersion(latest);
                const link = row.find('[data-elytra]').attr({
                    href: latest ? releases + '/tag/' + encodeURIComponent(latest) : releases,
                    'data-original-title': title,
                });
                link.find('i').attr('class', 'fa fa-fw fa-' + icon);
                link.find('.sr-only').text(title);
                row.find('[data-version]').text(displayVersion(version) || '—');
            });
        }

        rows.find('[data-heartbeat], [data-elytra]').tooltip({ container: 'body' });

        // Background requests refresh the administrator's Laravel session.
        const idleAfter = 60000;
        let lastActivity = Date.now();
        let timer;
        let pending = false;

        function pingNodes() {
            timer = undefined;
            if (document.hidden || pending || Date.now() - lastActivity >= idleAfter) return;

            pending = true;
            $.ajax({
                url: @json(route('admin.nodes.status', [], false)),
                data: { nodes },
                dataType: 'json',
                timeout: 12000,
            }).done(render).fail(() => render({})).always(() => {
                pending = false;
                if (!document.hidden) timer = setTimeout(pingNodes, 10000);
            });
        }

        function resume() {
            if (document.hidden) return;
            lastActivity = Date.now();
            if (!timer && !pending) pingNodes();
        }

        document.addEventListener('visibilitychange', () => {
            clearTimeout(timer);
            timer = undefined;
            resume();
        });
        for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel']) {
            document.addEventListener(event, resume, { passive: true });
        }
        pingNodes();
    });
    </script>
@endsection
