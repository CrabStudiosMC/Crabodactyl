<div class="modal fade" id="eggImportModal" tabindex="-1" role="dialog" aria-labelledby="eggImportTitle" aria-modal="true">
    <div class="modal-dialog" role="document">
        <form class="modal-content" method="post" enctype="multipart/form-data">
            @csrf
            <div class="modal-header">
                <button type="button" class="close" data-dismiss="modal" aria-label="Close">&times;</button>
                <h4 class="modal-title" id="eggImportTitle">Import Egg</h4>
            </div>
            <div class="modal-body">
                <div id="eggImportSources" role="group" aria-label="Egg source">
                    @foreach (['catalogue' => 'Browse', 'file' => 'Upload', 'url' => 'URL', 'custom' => 'Custom'] as $source => $label)
                        <button type="button" class="btn btn-sm" data-source="{{ $source }}">{{ $label }}</button>
                    @endforeach
                </div>

                <fieldset data-panel="catalogue">
                    <div class="egg-filters">
                        <div>
                            <label for="eggCategory">Category</label>
                            <select class="form-control" id="eggCategory">
                                <option value="">All categories</option>
                            </select>
                        </div>
                        <div>
                            <label for="eggSearch">Search eggs</label>
                            <input class="form-control" id="eggSearch" type="search" placeholder="Search by name…" autocomplete="off">
                        </div>
                    </div>
                    <p id="eggResultCount" class="small" role="status"></p>
                    <div id="eggResults"></div>
                </fieldset>

                <fieldset data-panel="file" hidden disabled>
                    <label for="eggUpload">Egg file</label>
                    <input type="file" id="eggUpload" class="form-control" name="import_file" accept=".json,.yaml,.yml" required>
                    <p class="help-block small">Choose a JSON or YAML file up to 1 MiB.</p>
                </fieldset>

                <fieldset data-panel="url" hidden disabled>
                    <label for="eggUrl">Egg URL</label>
                    <input type="url" id="eggUrl" class="form-control" name="import_file_url" maxlength="2048" placeholder="https://…" required>
                    <p class="help-block small">Use a direct link to a JSON or YAML file on a trusted host.</p>
                </fieldset>

                <fieldset data-panel="custom" hidden disabled>
                    <div class="form-group">
                        <label for="eggCustomName">Egg name</label>
                        <input class="form-control" id="eggCustomName" name="name" maxlength="191" required>
                    </div>
                    <div class="form-group">
                        <label for="eggDescription">Description <small>(optional)</small></label>
                        <input class="form-control" id="eggDescription" name="description" maxlength="10000">
                    </div>
                    <div class="form-group">
                        <label for="eggDockerImage">Docker image</label>
                        <input class="form-control" id="eggDockerImage" name="docker_image" maxlength="191" placeholder="registry/owner/image:tag" required>
                    </div>
                    <div class="form-group">
                        <label for="eggStartup">Startup command</label>
                        <input class="form-control" id="eggStartup" name="startup" maxlength="8192" required>
                    </div>
                    <div class="form-group">
                        <label for="eggInstallScript">Installation script <small>(optional)</small></label>
                        <textarea class="form-control" id="eggInstallScript" name="script_install" rows="3" maxlength="65535" spellcheck="false"></textarea>
                    </div>
                    <a id="eggEditor" href="{{ route('admin.nests.egg.new') }}" target="_blank" rel="noopener">Open full egg editor <i class="bi bi-arrow-up-right" aria-hidden="true"></i></a>
                </fieldset>

                <fieldset data-panel="preview" hidden disabled>
                    <div class="egg-overview">
                        <img id="eggIcon" width="40" height="40" alt="" hidden>
                        <div>
                            <h4 id="eggName" tabindex="-1"></h4>
                            <div id="eggByline" class="small"></div>
                        </div>
                    </div>
                    <p id="eggSummary"></p>
                    <div id="eggDetails"></div>
                    <p id="eggExisting"></p>
                    <div id="eggDestination">
                        <label for="eggNest">Destination nest</label>
                        <select id="eggNest" class="form-control" name="nest_id" required>
                            @foreach ($nests as $nest)
                                <option value="{{ $nest->id }}">{{ $nest->name }}</option>
                            @endforeach
                            <option value="new">Create a new nest…</option>
                        </select>
                        <div id="eggNewNest" hidden>
                            <label for="eggNestName">New nest name</label>
                            <input class="form-control" id="eggNestName" name="nest_name" maxlength="191" required disabled>
                        </div>
                    </div>
                </fieldset>

                <div class="alert alert-danger" id="eggImportError" role="alert" hidden></div>
            </div>
            <div class="modal-footer">
                <span class="pull-left small" id="eggImportHint">Pterodactyl v2 · Pelican v3</span>
                <button type="button" class="btn btn-default btn-sm" id="eggImportBack">Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm" id="eggImportAction" hidden></button>
            </div>
        </form>
    </div>
</div>

<style>
    #eggImportModal [hidden] { display: none !important; }
    #eggImportModal .modal-content { color: #cad1d8; background: #0f0f0f; border: 1px solid #2b2b2b; border-radius: 5px; overflow: hidden; }
    #eggImportModal .close { color: inherit; opacity: .8; text-shadow: none; }
    #eggImportModal .modal-body { overflow-wrap: anywhere; }
    #eggImportModal .modal-footer { border-top: 1px solid #242424; }
    #eggImportModal :focus-visible { outline: 1px solid #aaa; outline-offset: -1px; }
    #eggImportSources, #eggImportModal .egg-filters { display: grid; gap: 8px; }
    #eggImportSources { grid-template-columns: repeat(4, 1fr); margin-bottom: 16px; }
    #eggImportSources button { background: #1d1d1d; color: inherit; }
    #eggImportSources [aria-pressed="true"] { background: var(--color-brand); color: #17110e; }
    #eggImportModal .egg-filters { grid-template-columns: 2fr 3fr; }
    #eggImportModal .egg-filters > div { min-width: 0; }
    #eggResultCount, #eggImportModal .help-block, #eggImportHint, #eggByline { color: #a6afb9; }
    #eggResultCount, #eggNewNest, #eggImportError { margin: 12px 0 0; }
    #eggResults { max-height: min(42vh, 360px); overflow: auto; overscroll-behavior: contain; margin-top: 6px; }
    #eggResults button { display: block; width: 100%; background: none; border: 0; border-top: 1px solid #252525; text-align: left; padding: 10px 8px; }
    #eggResults button:hover, #eggResults button:focus-visible, #eggImportSources button[aria-pressed="false"]:hover { background: #242424; }
    #eggResults small { color: #a6afb9; }
    #eggResults .egg-description { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    #eggImportModal .egg-overview { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
    #eggName { margin: 0 0 4px; }
    #eggDetails { margin-bottom: 14px; }
    #eggDetails details { border-top: 1px solid #292929; padding: 8px 0; }
    #eggDetails summary { display: list-item; cursor: pointer; }
    #eggDetails pre { margin: 8px 0 0; max-height: 180px; overflow: auto; white-space: pre-wrap; }
    #eggImportHint { line-height: 30px; }
    @media (max-width: 480px) {
        #eggImportModal .egg-filters { grid-template-columns: 1fr; }
        #eggImportSources { gap: 4px; }
        #eggImportSources button { padding-inline: 4px; }
        #eggImportHint { display: none; }
    }
</style>
