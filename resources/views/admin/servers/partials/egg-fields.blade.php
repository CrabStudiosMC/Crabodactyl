@php
    // Keep large icons and installation scripts out of both server forms.
    $eggsByNest = $nests->mapWithKeys(fn ($nest) => [
        $nest->id => $nest->eggs->keyBy('id')->map(fn ($egg) => $egg->only([
            'id', 'name', 'startup', 'startup_commands', 'docker_images', 'features', 'variables',
        ])),
    ]);
    $initial = [
        'egg' => old('egg_id', $server->egg_id ?? null),
        'startup' => old('startup', $server->startup ?? null),
        'environment' => old('environment', $variables ?? []),
        'image' => old(isset($server) ? 'docker_image' : 'image', $server->image ?? null),
        'customImage' => old(isset($server) ? 'custom_docker_image' : 'custom_image'),
    ];
@endphp

<template id="eggVariable">
    <div class="form-group {{ isset($server) ? 'col-xs-12' : 'col-sm-6' }}">
        <label class="control-label"></label>
        <input type="text" class="form-control" autocomplete="off">
        <p class="text-muted small">
            <span></span><br>
            <strong>Startup variable</strong> <code></code><br>
            <strong>Validation rules</strong> <code></code>
        </p>
    </div>
</template>

{!! Theme::js('js/admin/server/paper.js') !!}
<script>
    $(function () {
        const eggs = @json($eggsByNest);
        const initial = @json($initial);
        const nestSelect = $('#pNestId').select2({ placeholder: 'Select a nest' });
        const eggSelect = $('#pEggId').select2({ placeholder: 'Select an egg' });
        const image = $('#pDefaultContainer, #pDockerImage');
        const customImage = $('#pDefaultContainerCustom, #pDockerImageCustom');
        const startup = $('#pStartup');
        const preset = $('#pStartupPreset');
        const variables = $('#appendVariablesTo');

        function addVariable(variable, value) {
            const field = $(document.getElementById('eggVariable').content.firstElementChild.cloneNode(true));
            const key = variable.env_variable;
            const id = 'egg_variable_' + key;
            const required = variable.rules.split('|').includes('required');
            const label = field.find('label').attr('for', id).text(variable.name);
            if (required) label.prepend('<span class="label label-danger">Required</span> ');
            field.find('input').attr({ id, name: 'environment[' + key + ']', required }).val(value);
            field.find('p span').text(variable.description || '');
            field.find('code').first().text(key);
            field.find('code').last().text(variable.rules);
            variables.append(field);
        }

        function showEgg() {
            const egg = eggs[nestSelect.val()]?.[eggSelect.val()];
            const restore = egg && String(egg.id) === String(initial.egg);
            startup.closest('form').find(':submit').prop('disabled', !egg);
            $('#eggHint').prop('hidden', !!egg);
            image.empty();
            customImage.val('');
            variables.empty();
            preset.empty().parent().prop('hidden', true);
            startup.val('');
            $('#pDefaultStartupCommand').val('');
            if (!egg) return;

            for (const [name, value] of Object.entries(egg.docker_images)) {
                image.append(new Option(name + ' (' + value + ')', value));
            }
            if (restore) {
                if (initial.image && Object.values(egg.docker_images).includes(initial.image)) image.val(initial.image);
                customImage.val(initial.customImage ?? (initial.image !== image.val() ? initial.image : ''));
            }

            $('#pDefaultStartupCommand').val(egg.startup);
            startup.val(restore ? initial.startup ?? egg.startup : egg.startup);
            const commands = Object.entries(egg.startup_commands || {});
            if (commands.length > 1) {
                preset.append($('<option disabled value="">Custom command</option>'));
                for (const [name, command] of commands) preset.append(new Option(name, command));
                preset.parent().prop('hidden', false);
                startup.trigger('input');
            }

            for (const variable of egg.variables) {
                const key = variable.env_variable;
                const saved = restore && Object.hasOwn(initial.environment, key);
                addVariable(variable, saved ? initial.environment[key] : variable.default_value);
            }
            setupPaperSelectors(egg, image);
        }

        function selectEgg() {
            const options = eggs[nestSelect.val()] || {};
            eggSelect.empty();
            for (const egg of Object.values(options)) eggSelect.append(new Option(egg.name, egg.id));
            if (options[initial.egg]) eggSelect.val(initial.egg);
            eggSelect.prop('disabled', !eggSelect.children().length).trigger('change');
        }

        image.on('change', () => customImage.val(''));
        preset.on('change', () => {
            if (preset.val()) startup.val(preset.val());
            startup.trigger('focus');
        });
        startup.on('input', () => {
            preset.val(startup.val());
            if (preset.val() === null) preset.val('');
        });
        eggSelect.on('change', showEgg);
        nestSelect.on('change', selectEgg);
        selectEgg();
    });
</script>
