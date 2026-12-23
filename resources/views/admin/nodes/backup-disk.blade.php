<label for="pBackupDisk" class="form-label">Backup storage</label>
<select name="backupDisk" id="pBackupDisk" class="form-control">
    <option value="rustic_local">Local · Elytra volume</option>
    <option value="rustic_s3" @selected(old('backupDisk', $node->backupDisk ?? '') === 'rustic_s3')
        @disabled(!$s3Ready && ($node->backupDisk ?? '') !== 'rustic_s3')>S3 · Shared bucket</option>
</select>
@if (!$s3Ready)
    <p class="text-muted small">
        @if (($node->backupDisk ?? '') === 'rustic_s3') S3 backups cannot run yet. @endif
        <a href="{{ route('admin.settings.backups') }}" target="_blank" rel="noopener">Configure shared S3 storage</a> in Settings.
    </p>
@endif
