<script>
$(function () {
    const modal = $('#eggImportModal');
    const form = modal.find('form')[0];
    const action = $('#eggImportAction');
    const back = $('#eggImportBack');
    const results = $('#eggResults');
    const nest = $('#eggNest');
    const newName = $('#eggNestName');
    const error = $('#eggImportError');
    let source, entries, preview, preferredNest, request;

    function showPanel(panel) {
        const reviewing = panel === 'preview';
        modal.find('[data-panel]').each(function () {
            this.hidden = this.disabled = this.dataset.panel !== panel;
        });
        $('#eggImportSources').prop('hidden', reviewing);
        modal.find('[data-source]').each(function () {
            this.setAttribute('aria-pressed', this.dataset.source === panel);
        });
        error.prop('hidden', true);
        $('#eggImportTitle').text(reviewing ? 'Review Egg' : 'Import Egg');
        back.text(reviewing ? 'Back' : 'Cancel');
        action.prop('hidden', panel === 'catalogue').text('Preview');
    }

    function viewEgg({ egg, redirect }) {
        const url = @json(route('admin.nests.egg.view', '__id__', false));
        window.location.assign(redirect || url.replace('__id__', egg.id));
    }

    function renderResults() {
        if (!entries) return;
        const search = $('#eggSearch').val().trim().toLowerCase();
        const category = $('#eggCategory').val();
        const matches = entries.filter(entry => (!category || entry.category === category) && entry.name.toLowerCase().includes(search));
        $('#eggResultCount').text(matches.length ? matches.length + (matches.length === 1 ? ' egg' : ' eggs') : 'No eggs found. Try another name or category.');
        const list = document.createDocumentFragment();
        for (const entry of matches) {
            const row = $('<button type="button">').appendTo(list);
            if (entry.installed) $('<span class="label label-success pull-right">').text('Installed').appendTo(row);
            $('<strong>').text(entry.name).appendTo(row);
            $('<small>').text(' · ' + entry.category).appendTo(row);
            $('<small class="egg-description">').text(entry.description).appendTo(row);
            row.on('click', () => entry.installed ? viewEgg(entry.installed) : getPreview(entry));
        }
        results.empty().append(list).scrollTop(0);
    }

    function loadCatalogue() {
        $('#eggResultCount').text('Loading catalogue…');
        results.empty();
        request = $.getJSON(@json(route('admin.nests.egg.catalogue', [], false)))
            .done(data => {
                entries = data.entries;
                const category = $('#eggCategory');
                category.find('option:not(:first)').remove();
                for (const name of new Set(entries.map(entry => entry.category).sort())) {
                    category.append(new Option(name, name));
                }
                renderResults();
            })
            .fail((xhr, status) => {
                if (status === 'abort') return;
                $('#eggResultCount').text('The catalogue is currently unavailable.');
                $('<button type="button">').text('Try again').on('click', loadCatalogue).appendTo(results);
            });
    }

    function review(data, category) {
        preview = data;
        showPanel('preview');
        const egg = data.preview;
        $('#eggName').text(egg.name).focus();
        const format = egg.version === 'PLCN_v3' ? 'Pelican v3' : 'Pterodactyl v2';
        $('#eggByline').text([format, egg.author, ...(egg.tags || [])].filter(Boolean).join(' · '));
        $('#eggSummary').text(egg.description || '');
        const hasIcon = /^data:image\/(png|jpeg|webp|gif);base64,/i.test(egg.icon);
        $('#eggIcon').prop('hidden', !hasIcon).attr('src', hasIcon ? egg.icon : null);
        const details = $('#eggDetails').empty();
        function section(label, content) {
            const group = $('<details>').appendTo(details);
            $('<summary>').text(label).appendTo(group);
            $('<pre>').text(content).appendTo(group);
        }
        function settings(label, values) {
            section(label, Object.entries(values).map(([name, value]) => name + ' · ' + value).join('\n'));
        }
        settings('Docker images', egg.docker_images);
        settings('Startup commands', egg.startup_commands);
        if (egg.variables.length) {
            section('Variables (' + egg.variables.length + ')', egg.variables.map(item => item.env_variable + '=' + (item.default_value ?? '')).join('\n'));
        }
        if (egg.script_install) section('Installation script · ' + egg.script_container, egg.script_install);

        $('#eggExisting').text(data.installed ? 'Already installed in ' + data.installed.nest.name + '.' : '').prop('hidden', !data.installed);
        $('#eggDestination').prop('hidden', !!data.installed);
        nest.prop('disabled', !!data.installed);
        if (data.installed) {
            newName.prop('disabled', true);
            action.text('View egg');
            return;
        }
        const match = nest.find('option').toArray().find(option => option.text.toLowerCase() === category?.toLowerCase());
        newName.val(category || '');
        nest.val(preferredNest || match?.value || (category ? 'new' : nest[0].options[0].value)).trigger('change');
        action.text('Import egg');
    }

    function submit(url, body, done) {
        const label = action.text();
        error.prop('hidden', true);
        action.prop({ hidden: false, disabled: true }).text(preview ? 'Importing…' : 'Loading…');
        modal.find('[data-source], [data-panel], #eggImportBack').prop('disabled', true);
        request = $.ajax({
            url, method: 'POST', data: body, dataType: 'json', processData: false, contentType: false,
        }).always(() => {
            modal.find('[data-source], [data-panel]:not([hidden]), #eggImportBack').prop('disabled', false);
            action.prop({ hidden: !preview && source === 'catalogue', disabled: false }).text(label);
        }).done(done).fail((xhr, status) => {
            if (status === 'abort') return;
            const response = xhr.responseJSON || {};
            const message = response.errors?.[0]?.detail || response.message;
            error.text(message || 'Could not complete the request. Please try again.').prop('hidden', false);
        });
    }

    function getPreview(entry) {
        const body = new FormData(form);
        body.set('source', source);
        if (entry) body.set('catalogue_id', entry.id);
        submit(@json(route('admin.nests.egg.preview', [], false)), body, data => review(data, entry?.category));
    }

    $(form).on('submit', function (event) {
        event.preventDefault();
        if (action.prop('disabled')) return;
        if (!preview) {
            if (source === 'catalogue') results.find('button:first').trigger('click');
            else getPreview();
        } else if (preview.installed) {
            viewEgg(preview.installed);
        } else {
            const body = new FormData(form);
            body.set('token', preview.token);
            if (nest.val() === 'new') body.delete('nest_id');
            submit(@json(route('admin.nests.egg.install', [], false)), body, viewEgg);
        }
    });

    nest.on('change', function () {
        $('#eggNewNest').prop('hidden', this.value !== 'new');
        newName.prop('disabled', this.value !== 'new');
    });
    $('#eggSearch').on('input', renderResults);
    $('#eggCategory').on('change', renderResults);
    modal.find('[data-source]').on('click', function () {
        request?.abort();
        source = this.dataset.source;
        showPanel(source);
        if (source === 'catalogue' && !entries) loadCatalogue();
    });
    back.on('click', function () {
        if (!preview) return modal.modal('hide');
        preview = null;
        showPanel(source);
        modal.find('[aria-pressed="true"]').focus();
    });
    modal.on('show.bs.modal', event => {
        form.reset();
        entries = preview = null;
        preferredNest = event.relatedTarget?.dataset.nestId;
        const editor = @json(route('admin.nests.egg.new', [], false));
        $('#eggEditor').attr('href', preferredNest ? editor + '?nest_id=' + preferredNest : editor);
        modal.find('[data-source="catalogue"]').trigger('click');
    }).on('shown.bs.modal', () => $('#eggSearch').focus()).on('hide.bs.modal', event => {
        if (preview && action.prop('disabled')) event.preventDefault();
        else request?.abort();
    });
});
</script>
