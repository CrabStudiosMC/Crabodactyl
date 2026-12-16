function setupPaperSelectors(egg, image) {
    const field = key => $('#appendVariablesTo [name="environment[' + key + ']"]');
    if (!egg?.features?.includes('plugin/paper') || !field('PAPER_CHANNEL').length) return;

    let version = field('MINECRAFT_VERSION');
    let build = field('BUILD_NUMBER');
    const override = field('DL_PATH');
    const message = $('<p class="small text-warning" role="status">').insertAfter(build);
    const endpoint = '/admin/servers/paper/versions';
    let request;

    // Preserve configured pins, even when Fill no longer lists them.
    function replace(input, options) {
        const value = input.val();
        const control = $(options ? '<select>' : '<input type="text">')
            .addClass('form-control').attr({ id: input.attr('id'), name: input.attr('name') });
        if (options) {
            control.append(options);
            if (value && !options.some(option => option.value === value)) {
                control.append(new Option(value + ' (configured)', value));
            }
        }
        input.replaceWith(control);
        return control.val(value || options?.[0].value || '');
    }

    const channel = replace(field('PAPER_CHANNEL'), [
        new Option('Stable', 'stable'),
        new Option('Experimental (alpha and beta)', 'experimental'),
    ]);

    function loadBuilds(reset, fromOverride = false) {
        request.abort();
        message.empty();
        if (reset) build.val('latest');
        const latest = new Option('Latest in selected channel', 'latest');
        build = replace(build, [latest]);
        if (version.val() === 'latest') return;

        message.text('Loading Paper builds…');
        request = $.getJSON(endpoint + '/' + encodeURIComponent(version.val()) + '/builds').done(function (data) {
            const allowed = channel.val() === 'stable' ? ['STABLE'] : ['ALPHA', 'BETA'];
            const matches = data.filter(item => allowed.includes(item.channel));
            message.empty();
            if (!matches.length) {
                message.text('No builds in this channel. Choose another version or channel.');
                if (reset || fromOverride) build[0].setCustomValidity(message.text());
                return;
            }
            if (fromOverride && !matches.some(item => String(item.id) === build.val())) build.val('latest');
            build = replace(build, [latest, ...matches.map(item => new Option(item.id + ' · ' + item.channel, item.id))]);
        }).fail(function (_, status) {
            if (status === 'abort') return;
            message.text('Could not load Paper builds. Enter a build number or latest.');
            build = replace(build);
        });
    }

    function loadVersions(fromOverride = false) {
        if (override.val()) {
            message.text('Custom download URL in use. Clear Download Path to choose Paper versions and builds.');
            return;
        }
        request = $.getJSON(endpoint).done(function (versions) {
            if (!version[0].isConnected) return;
            // Manual values may only exist at the custom URL. Keep saved catalogue pins on initial load.
            if (fromOverride && !versions.some(item => item.id === version.val())) {
                version.val('latest');
                build.val('latest');
            }
            version = replace(version, [
                new Option('Latest in selected channel', 'latest'),
                ...versions.map(v => new Option(v.id + ' · Java ' + v.java, v.id)),
            ]);
            function recommendImage() {
                const selected = version.val() === 'latest' ? versions[0] : versions.find(v => v.id === version.val());
                const recommended = egg.docker_images['Java ' + selected?.java];
                if (!recommended) return;
                image.val(recommended).trigger('change');
                // Only Startup clears its custom image on change. New Server also prefers the override.
                $('#pDefaultContainerCustom').val('');
            }
            version.on('change', function () {
                recommendImage();
                loadBuilds(true);
            });
            channel.on('change.paper', () => loadBuilds(true));
            if (fromOverride) recommendImage();
            loadBuilds(false, fromOverride);
        }).fail(function (_, status) {
            if (status !== 'abort') message.text('Could not load Paper versions. Enter the version and build manually.');
        });
    }

    // A custom URL can use version and build values outside the Paper catalogue.
    override.on('change', function () {
        request?.abort();
        channel.off('change.paper');
        message.empty();
        version = replace(version);
        build = replace(build);
        loadVersions(true);
    });
    loadVersions();
}
