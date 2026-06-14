{{-- Modified by Crabodactyl. --}}
@extends('layouts.admin')

@section('title')
    Database Hosts
@endsection

@section('content-header')
    <h1>Database Hosts<small>Database hosts that servers can have databases created on.</small></h1>
    <ol class="breadcrumb">
        <li><a href="{{ route('admin.index') }}">Admin</a></li>
        <li class="active">Database Hosts</li>
    </ol>
@endsection

@section('content')
<div class="row">
    <div class="col-xs-12">
        <div class="box box-primary">
            <div class="box-header with-border">
                <h3 class="box-title">Host List</h3>
                <div class="box-tools">
                    <button class="btn btn-sm btn-primary" data-toggle="modal" data-target="#newHostModal">Create New</button>
                </div>
            </div>
            <div class="box-body table-responsive no-padding">
                <table class="table table-hover">
                    <tbody>
                        <tr>
                            <th>ID</th>
                            <th>Name</th>
                            <th>Engine</th>
                            <th>Host</th>
                            <th>Port</th>
                            <th>Username</th>
                            <th class="text-center">Databases</th>
                            <th class="text-center">Node</th>
                        </tr>
                        @foreach ($hosts as $host)
                            <tr>
                                <td><code>{{ $host->id }}</code></td>
                                <td><a href="{{ route('admin.databases.view', $host->id) }}">{{ $host->name }}</a></td>
                                <td>
                                    @if($host->driver === 'pgsql')
                                        <span class="label label-info">PostgreSQL</span>
                                    @else
                                        <span class="label label-default">MySQL / MariaDB</span>
                                    @endif
                                </td>
                                <td><code>{{ $host->host }}</code></td>
                                <td><code>{{ $host->port }}</code></td>
                                <td>{{ $host->username }}</td>
                                <td class="text-center">{{ $host->databases_count }}</td>
                                <td class="text-center">
                                    @if(! is_null($host->node))
                                        <a href="{{ route('admin.nodes.view', $host->node->id) }}">{{ $host->node->name }}</a>
                                    @else
                                        <span class="label label-default">None</span>
                                    @endif
                                </td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </div>
        </div>
    </div>
</div>

<div class="modal fade" id="newHostModal" tabindex="-1" role="dialog">
    <div class="modal-dialog" role="document">
        <div class="modal-content">
            <form action="{{ route('admin.databases') }}" method="POST" id="databaseHostForm">
                <div class="modal-header">
                    <button type="button" class="close" data-dismiss="modal" aria-label="Close"><span aria-hidden="true">&times;</span></button>
                    <h4 class="modal-title">Create New Database Host</h4>
                </div>
                <div class="modal-body">
                    <div id="testResult" style="display: none;"></div>

                    <div class="form-group">
                        <label for="pName" class="form-label">Name</label>
                        <input type="text" name="name" id="pName" class="form-control" value="{{ old('name') }}" />
                        <p class="text-muted small">A short identifier used to distinguish this location from others. Must be between 1 and 60 characters, for example, <code>us.nyc.lvl3</code>.</p>
                    </div>
                    <div class="form-group">
                        <label for="pDriver" class="form-label">Engine</label>
                        <select name="driver" id="pDriver" class="form-control">
                            <option value="mysql" {{ old('driver', 'mysql') === 'mysql' ? 'selected' : '' }}>MySQL / MariaDB</option>
                            <option value="pgsql" {{ old('driver') === 'pgsql' ? 'selected' : '' }}>PostgreSQL</option>
                        </select>
                        <p class="text-muted small">The database engine running on this host. This cannot be changed after the host is created.</p>
                    </div>
                    <div class="row">
                        <div class="col-md-6">
                            <label for="pHost" class="form-label">Host</label>
                            <input type="text" name="host" id="pHost" class="form-control" value="{{ old('host') }}" />
                            <p class="text-muted small">The IP address or FQDN the panel should use to connect to this database host to provision new databases.</p>
                        </div>
                        <div class="col-md-6">
                            <label for="pPort" class="form-label">Port</label>
                            <input type="text" name="port" id="pPort" class="form-control" value="{{ old('port', '3306') }}"/>
                            <p class="text-muted small">The port the database engine is listening on.</p>
                        </div>
                    </div>
                    <div class="row">
                        <div class="col-md-6">
                            <label for="pUsername" class="form-label">Username</label>
                            <input type="text" name="username" id="pUsername" class="form-control" value="{{ old('username') }}" />
                            <p class="text-muted small">An account with permission to create databases and users / roles on this host.</p>
                        </div>
                        <div class="col-md-6">
                            <label for="pPassword" class="form-label">Password</label>
                            <input type="password" name="password" id="pPassword" class="form-control" />
                            <p class="text-muted small">The password to the account defined.</p>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="pNodeId" class="form-label">Linked Node</label>
                        <select name="node_id" id="pNodeId" class="form-control">
                            <option value="">None</option>
                            @foreach($locations as $location)
                                <optgroup label="{{ $location->short }}">
                                    @foreach($location->nodes as $node)
                                        <option value="{{ $node->id }}" {{ old('node_id') == $node->id ? 'selected' : '' }}>{{ $node->name }}</option>
                                    @endforeach
                                </optgroup>
                            @endforeach
                        </select>
                        <p class="text-muted small">This setting does nothing other than default to this database host when adding a database to a server on the selected node.</p>
                    </div>
                </div>
                <div class="modal-footer">
                    <p class="text-danger small text-left" id="pPermissionsHintMysql">The account defined here <strong>must</strong> have the <code>WITH GRANT OPTION</code> permission. Without it, database creation will fail. <strong>Do not reuse the panel's own database credentials.</strong></p>
                    <p class="text-danger small text-left" id="pPermissionsHintPgsql" style="display: none;">The account defined here <strong>must</strong> have <code>CREATEROLE</code> and <code>CREATEDB</code> attributes (or be a superuser). Postgres host-based access restrictions live in <code>pg_hba.conf</code> and are not managed by the panel. <strong>Do not reuse the panel's own database credentials.</strong></p>
                    {!! csrf_field() !!}
                    <button type="button" class="btn btn-default btn-sm pull-left" data-dismiss="modal">Cancel</button>
                    <button type="button" id="testDatabaseBtn" class="btn btn-primary btn-sm">Test Database</button>
                    <button type="submit" class="btn btn-success btn-sm">Create</button>
                </div>
            </form>
        </div>
    </div>
</div>
@endsection

@section('footer-scripts')
    @parent
    <script>
        $('#pNodeId').select2();

        // Swap the port placeholder and permissions hint when engine changes.
        $('#pDriver').on('change', function() {
            const driver = $(this).val();
            const port = $('#pPort');
            if (port.val() === '3306' || port.val() === '5432' || port.val() === '') {
                port.val(driver === 'pgsql' ? '5432' : '3306');
            }
            $('#pPermissionsHintMysql').toggle(driver !== 'pgsql');
            $('#pPermissionsHintPgsql').toggle(driver === 'pgsql');
        });

        // Test database connection
        $('#testDatabaseBtn').on('click', function() {
            const button = $(this);
            const originalText = button.text();
            const resultDiv = $('#testResult');

            button.prop('disabled', true).text('Testing...');
            resultDiv.hide().removeClass('alert alert-danger alert-success').html('');

            const formData = {
                driver: $('#pDriver').val(),
                host: $('#pHost').val(),
                port: $('#pPort').val(),
                username: $('#pUsername').val(),
                password: $('#pPassword').val(),
                _token: '{{ csrf_token() }}'
            };

            if (!formData.host || !formData.port || !formData.username || !formData.password) {
                resultDiv.html('<strong>Error:</strong> Please fill in all required database connection fields.').addClass('alert alert-danger').show();
                button.prop('disabled', false).text(originalText);
                return;
            }

            $.ajax({
                url: '{{ route('admin.databases.test') }}',
                method: 'POST',
                data: formData,
                success: function(response) {
                    if (response.success) {
                        // Append the server-provided message as a text node rather than HTML so a
                        // hostile connection-error string can't inject markup/script. (GHSA-mgr9-6c2j-jxrq)
                        resultDiv.html('<strong>Success:</strong> ').append(document.createTextNode(response.message)).addClass('alert alert-success').show();
                    } else {
                        resultDiv.html('<strong>Error:</strong> ').append(document.createTextNode(response.message)).addClass('alert alert-danger').show();
                    }
                },
                error: function(xhr) {
                    let message = 'An unexpected error occurred.';
                    if (xhr.responseJSON && xhr.responseJSON.message) {
                        message = xhr.responseJSON.message;
                    } else if (xhr.statusText) {
                        message = xhr.statusText;
                    }
                    resultDiv.html('<strong>Error:</strong> ').append(document.createTextNode(message)).addClass('alert alert-danger').show();
                },
                complete: function() {
                    button.prop('disabled', false).text(originalText);
                }
            });
        });

        $('#newHostModal').on('show.bs.modal', function() {
            $('#testResult').hide().empty();
        });

        @if($errors->any())
            $(document).ready(function() {
                $('#newHostModal').modal('show');
            });
        @endif
    </script>
@endsection
