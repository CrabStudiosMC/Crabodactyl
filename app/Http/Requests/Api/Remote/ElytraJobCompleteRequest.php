<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Requests\Api\Remote;

use Illuminate\Foundation\Http\FormRequest;

class ElytraJobCompleteRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'successful' => 'required|boolean',
            // New daemons include the stable Panel request ID and a monotonic callback sequence.
            // Both remain optional while older daemon versions are rolling through the fleet.
            'request_id' => 'nullable|string|uuid',
            'sequence' => 'nullable|integer|min:0',
            'job_type' => 'required|string',
            'status' => 'nullable|string|in:pending,running,completed,failed,cancelled',
            'message' => 'nullable|string',
            'error_message' => 'nullable|string',
            'progress' => 'nullable|integer|min:0|max:100',
            'updated_at' => 'nullable|integer',

            // Generic result data (job-type specific fields can be included here)
            'checksum' => 'nullable|string',
            'checksum_type' => 'nullable|string',
            'size' => 'nullable|integer|min:0',
            'snapshot_id' => 'nullable|string',
            'adapter' => 'nullable|string',
            'repository_size' => 'nullable|integer|min:0',
            'repository_sizes' => 'nullable|array',
            'repository_sizes.rustic_local' => 'nullable|integer|min:0',
            'repository_sizes.rustic_s3' => 'nullable|integer|min:0',
            'result_data' => 'nullable|array',

            // Durable backup-integrity result. `status` above is the job lifecycle
            // state, while integrity_status is the repository health outcome.
            'integrity_status' => 'nullable|string|in:ok,error',
            'mode' => 'nullable|string|in:index,subset-5,full',
            'checked_at' => 'nullable|date',
            'error' => 'nullable|string|max:4000',
            'repositories_checked' => 'nullable|integer|min:0|max:2',

            // Per-backup results for bulk delete. Without these rules, validated()
            // strips the array and handleBulkDeleteCompletion deletes nothing.
            'backups' => 'nullable|array',
            'backups.*.backup_uuid' => 'required|string',
            'backups.*.successful' => 'required|boolean',
            'backups.*.error' => 'nullable|string',
        ];
    }
}
