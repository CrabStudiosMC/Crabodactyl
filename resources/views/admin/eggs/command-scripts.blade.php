<script>
    $('#pTags').select2({ tags: true, tokenSeparators: [','] });
    $('#pAddCommand').on('click', function () {
        const row = $('#pCommands > div:first').clone();
        row.find('input').removeAttr('id').val('');
        row.find('textarea').attr('name', 'extra_commands[]').val('');
        row.find('.input-group-addon').replaceWith('<span class="input-group-btn"><button type="button" class="btn btn-default" data-remove-command aria-label="Remove command"><i class="fa fa-trash-o"></i></button></span>');
        row.appendTo('#pCommands').find('input').focus();
    });
    $('#pCommands').on('click', '[data-remove-command]', function () {
        $(this).closest('.form-group').remove();
    });
</script>
