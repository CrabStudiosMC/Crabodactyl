@php
    $commands = isset($egg) ? $egg->startupCommandOptions() : ['Default' => ''];
    $names = old('command_names', array_keys($commands));
    $extra = old('extra_commands', array_slice(array_values($commands), 1));
@endphp
<div class="form-group">
    <label for="pStartupName" class="control-label">Startup commands <span class="field-required"></span></label>
    <p class="text-muted small">The first command is the default for new servers. Existing servers keep their startup command.</p>
    <div id="pCommands">
        @foreach($names as $index => $name)
            <div class="form-group">
                <div class="input-group">
                    <input type="text" name="command_names[]" class="form-control" aria-label="Command name" placeholder="Command name" value="{{ $name }}" maxlength="191" @if($loop->first) id="pStartupName" @endif required />
                    @if($loop->first)
                        <span class="input-group-addon">Default</span>
                    @else
                        <span class="input-group-btn"><button type="button" class="btn btn-default" data-remove-command aria-label="Remove command"><i class="fa fa-trash-o"></i></button></span>
                    @endif
                </div>
                <textarea class="form-control" rows="3" name="{{ $loop->first ? 'startup' : 'extra_commands[]' }}" aria-label="Startup command" required>{{ $loop->first ? old('startup', $egg->startup ?? '') : ($extra[$index - 1] ?? '') }}</textarea>
            </div>
        @endforeach
    </div>
    <button type="button" id="pAddCommand" class="btn btn-default btn-sm"><i class="fa fa-plus"></i> Add command</button>
</div>
