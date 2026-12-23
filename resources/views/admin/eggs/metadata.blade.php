<div class="form-group">
    <label for="pTags" class="control-label">Tags</label>
    <select class="form-control" name="tags[]" id="pTags" multiple>
        @foreach(old('tags', $egg->tags ?? []) as $tag)
            <option value="{{ $tag }}" selected>{{ $tag }}</option>
        @endforeach
    </select>
    <p class="text-muted small">Press Enter after each tag.</p>
</div>
<div class="form-group">
    <label for="pIcon" class="control-label">Egg icon</label>
    @if(!empty($egg->icon))
        <div class="form-group">
            <img src="{{ $egg->icon }}" width="32" height="32" alt="" />
            <label class="checkbox-inline"><input type="checkbox" name="remove_icon" value="1" /> Remove icon</label>
        </div>
    @endif
    <input type="file" id="pIcon" name="icon_file" accept="image/png,image/jpeg,image/gif,image/webp" />
    <p class="text-muted small">PNG, JPEG, GIF or WebP, up to 750 KB.</p>
</div>
