<script>
    $(function () {
        const modal = $('#createAllocationModal');
        const form = $('#createAllocationForm');
        const error = $('#allocationError');
        const address = $('#allocationAddress');
        const ports = $('#allocationPorts');
        const url = @json(route('admin.nodes.view.allocation', '__NODE__', false));
        let node;

        modal.on('show.bs.modal', function (event) {
            node = Pyrodactyl.nodeData.find(item => item.id == $('#pNodeId').val());
            if (!node) {
                event.preventDefault();
                $('#pNodeId').select2('open');
                return;
            }

            form[0].reset();
            error.prop('hidden', true);
            $('#allocationNode').text(node.text);
            $('#allocationAddresses').empty().append(node.allocation_ips.map(ip => new Option(ip)));
            const current = node.allocations.find(item => item.id == $('#pAllocation').val());
            if (current) {
                address.val(current.text.slice(0, current.text.lastIndexOf(':')));
            } else if (node.allocation_ips.length === 1) {
                address.val(node.allocation_ips[0]);
            }
        }).on('shown.bs.modal', function () {
            (address.val() ? ports : address).trigger('focus');
        }).on('hide.bs.modal', function (event) {
            if (form.attr('aria-busy')) event.preventDefault();
        });

        form.on('submit', function (event) {
            event.preventDefault();
            if (form.attr('aria-busy')) return;

            error.prop('hidden', true);
            form.attr('aria-busy', 'true').find('button, input').prop('disabled', true);
            $.ajax({
                type: 'POST',
                url: url.replace('__NODE__', node.id),
                dataType: 'json',
                contentType: 'application/json',
                data: JSON.stringify({
                    _token: $('meta[name="_token"]').attr('content'),
                    allocation_ip: address.val().trim(),
                    allocation_alias: $('#allocationAlias').val().trim(),
                    allocation_ports: ports.val().trim().split(/[,\s]+/).filter(Boolean),
                }),
            }).always(function () {
                form.removeAttr('aria-busy').find('button, input').prop('disabled', false);
            }).done(function ({ allocations }) {
                node.allocations.push(...allocations);
                const ip = address.val().trim();
                if (!node.allocation_ips.includes(ip)) node.allocation_ips.push(ip);
                $('#pAllocation').append(allocations.map(item => new Option(item.text, item.id)))
                    .val(allocations[0].id).trigger('change');
                modal.modal('hide');
            }).fail(function (xhr) {
                const response = xhr.responseJSON;
                error.text(response?.errors?.[0]?.detail || response?.message || 'Could not create the allocation. Please try again.').prop('hidden', false);
            });
        });
    });
</script>
