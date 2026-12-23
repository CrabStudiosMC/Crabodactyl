<div class="modal fade" id="createAllocationModal" role="dialog" tabindex="-1" aria-labelledby="createAllocationTitle">
    <div class="modal-dialog" role="document">
        <form class="modal-content" id="createAllocationForm">
            <div class="modal-header">
                <button type="button" class="close" data-dismiss="modal" aria-label="Close">&times;</button>
                <h4 class="modal-title" id="createAllocationTitle">Create allocation <small id="allocationNode"></small></h4>
            </div>
            <div class="modal-body">
                <div class="alert alert-danger" role="alert" id="allocationError" hidden></div>
                <div class="form-group">
                    <label for="allocationAddress">IP address</label>
                    <input type="text" class="form-control" id="allocationAddress" list="allocationAddresses" autocomplete="off" required>
                    <datalist id="allocationAddresses"></datalist>
                </div>
                <div class="form-group">
                    <label for="allocationPorts">Ports</label>
                    <input type="text" class="form-control" id="allocationPorts" placeholder="25565, 25570-25575" aria-describedby="allocationPortsHelp" required>
                    <p class="small text-muted" id="allocationPortsHelp">Separate ports or ranges with commas or spaces. The first port becomes the default for this server. You can select the rest under Additional Allocations.</p>
                </div>
                <div class="form-group">
                    <label for="allocationAlias">IP alias <small class="text-muted">(optional)</small></label>
                    <input type="text" class="form-control" id="allocationAlias" maxlength="191">
                </div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-default btn-sm" data-dismiss="modal">Cancel</button>
                <button type="submit" class="btn btn-success btn-sm">Create allocation</button>
            </div>
        </form>
    </div>
</div>
