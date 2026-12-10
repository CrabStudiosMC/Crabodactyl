<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Transformers\Api\Client;

use Illuminate\Support\Str;
use Pterodactyl\Models\User;
use Pterodactyl\Models\Server;
use Illuminate\Support\Collection;
use Pterodactyl\Models\Permission;
use Pterodactyl\Models\ActivityLog;
use Pterodactyl\Models\ActivityLogSubject;
use Illuminate\Database\Eloquent\Model;

class ActivityLogTransformer extends BaseClientTransformer
{
    protected array $availableIncludes = ['actor'];

    private ?Server $server = null;

    public function setServer(Server $server): self
    {
        $this->server = $server;

        return $this;
    }

    public function getResourceName(): string
    {
        return ActivityLog::RESOURCE_NAME;
    }

    public function transform(ActivityLog $model): array
    {
        $properties = $this->visibleProperties($model);

        return [
            // This is not for security, it is only to provide a unique identifier to
            // the front-end for each entry to improve rendering performance since there
            // is nothing else sufficiently unique to key off at this point.
            'id' => sha1($model->id),
            'batch' => $model->batch,
            'event' => $model->event,
            'is_api' => !is_null($model->api_key_id),
            'ip' => $this->canViewIP($model->actor) ? $model->ip : null,
            'description' => $model->description,
            'properties' => $this->properties($model, $properties),
            'has_additional_metadata' => $this->hasAdditionalMetadata($model, $properties),
            'timestamp' => $model->timestamp->toAtomString(),
        ];
    }

    public function includeActor(ActivityLog $model)
    {
        $actor = $model->actor;
        if (!$actor instanceof User) {
            return $this->null();
        }

        $viewer = $this->getUser();
        if ($viewer->root_admin || $actor->is($viewer)
            || ($this->server && ($this->server->owner_id === $actor->id || $this->server->subusers->contains('user_id', $actor->id)))) {
            return $this->item($actor, $this->makeTransformer(UserTransformer::class), User::RESOURCE_NAME);
        }

        return $this->item($actor, fn (User $user) => ['username' => $user->username], User::RESOURCE_NAME);
    }

    private function visibleProperties(ActivityLog $model): Collection
    {
        $properties = $model->properties ?? collect();
        if (!Str::startsWith($model->event, 'server:subuser.')) {
            return $properties;
        }

        $viewer = $this->getUser();
        if ($viewer->root_admin || $model->actor?->is($viewer)
            || ($this->server && $viewer->can(Permission::ACTION_USER_READ, $this->server))
            || $model->subjects->contains(fn (ActivityLogSubject $subject) => $subject->subject_type === $viewer->getMorphClass()
                && (int) $subject->subject_id === $viewer->id)) {
            return $properties;
        }

        return $properties->except(['email', 'permissions', 'old', 'new']);
    }

    /**
     * Transforms any array values in the properties into a countable field for easier
     * use within the translation outputs.
     */
    protected function properties(ActivityLog $model, Collection $properties): object
    {
        $properties = $properties
            ->mapWithKeys(function ($value, $key) use ($model) {
                if ($key === 'ip' && !optional($model->actor)->is($this->request->user())) {
                    return [$key => '[hidden]'];
                }

                if (!is_array($value)) {
                    // Perform some directory normalization at this point.
                    if ($key === 'directory') {
                        $value = str_replace('//', '/', '/' . trim($value, '/') . '/');
                    }

                    return [$key => $value];
                }

                return [$key => $value, "{$key}_count" => count($value)];
            });

        $keys = $properties->keys()->filter(fn ($key) => Str::endsWith($key, '_count'))->values();
        if ($keys->containsOneItem()) {
            $properties = $properties->merge(['count' => $properties->get($keys[0])])->except($keys[0]);
        }

        return (object) $properties->toArray();
    }

    /**
     * Determines if there are any log properties that we've not already exposed
     * in the response language string and that are not just the IP address or
     * the browser useragent.
     *
     * This is used by the front-end to selectively display an "additional metadata"
     * button that is pointless if there is nothing the user can't already see from
     * the event description.
     */
    protected function hasAdditionalMetadata(ActivityLog $model, Collection $properties): bool
    {
        if ($properties->isEmpty()) {
            return false;
        }

        $str = trans('activity.' . str_replace(':', '.', $model->event));
        preg_match_all('/:(?<key>[\w.-]+\w)(?:[^\w:]?|$)/', $str, $matches);

        $exclude = array_merge($matches['key'], ['ip', 'useragent', 'using_sftp']);
        foreach ($properties->keys() as $key) {
            if (!in_array($key, $exclude, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Determines if the user can view the IP address in the output either because they are the
     * actor that performed the action, or because they are an administrator on the Panel.
     */
    protected function canViewIP(?Model $actor = null): bool
    {
        return optional($actor)->is($this->request->user()) || $this->request->user()->root_admin;
    }
}
