<?php

namespace Pterodactyl\Tests\Integration\Api\Client;

use Pterodactyl\Models\User;
use Pterodactyl\Models\Permission;
use Pterodactyl\Models\ActivityLog;
use Illuminate\Database\Eloquent\Model;

class ActivityPrivacyTest extends ClientApiIntegrationTestCase
{
    public function testServerFeedRestrictsActorAndSubuserMetadata(): void
    {
        [$viewer, $server] = $this->generateTestAccount([Permission::ACTION_ACTIVITY_READ]);
        $admin = User::factory()->admin()->create(['use_totp' => true]);
        $member = User::factory()->create();
        $server->subusers()->create(['user_id' => $member->id, 'permissions' => []]);
        $this->record('server:subuser.update', $admin, [$server, $member], [
            'email' => $member->email,
            'old' => [],
            'new' => [Permission::ACTION_FILE_READ],
        ]);
        $this->record('server:subuser.create', $member, [$server, $viewer], ['email' => $viewer->email]);

        $activityUrl = $this->link($server, '/activity');
        $response = $this->actingAs($viewer)->getJson($activityUrl . '?include=actor&filter[event]=subuser.update');
        $response->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.attributes.relationships.actor.attributes', ['username' => $admin->username])
            ->assertJsonMissingPath('data.0.attributes.properties.email')
            ->assertJsonMissingPath('data.0.attributes.properties.new')
            ->assertJsonPath('data.0.attributes.has_additional_metadata', false);

        $this->actingAs($viewer)->getJson($activityUrl . '?include=actor&filter[event]=subuser.create')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.attributes.relationships.actor.attributes.email', $member->email)
            ->assertJsonMissingPath('data.0.attributes.relationships.actor.attributes.2fa_enabled')
            ->assertJsonPath('data.0.attributes.properties.email', $viewer->email);

        $this->actingAs($server->user)->getJson($activityUrl . '?filter[event]=subuser.update')
            ->assertOk()->assertJsonPath('data.0.attributes.properties.email', $member->email);
    }

    public function testAccountFeedHonoursHideAdminActivityAndLimitsActorDetails(): void
    {
        [$viewer, $server] = $this->generateTestAccount();
        $admin = User::factory()->admin()->create();
        $adminMember = User::factory()->admin()->create();
        $server->subusers()->create(['user_id' => $adminMember->id, 'permissions' => []]);
        $this->record('server:subuser.update', $admin, [$server, $viewer]);
        $this->record('server:subuser.create', $adminMember, [$server, $viewer]);
        $this->record('user:account.email-changed', $viewer, [$viewer]);

        $url = '/api/client/account/activity?include=actor';
        config()->set('activity.hide_admin_activity', false);
        $this->actingAs($viewer)->getJson($url . '&filter[event]=subuser.update')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.attributes.relationships.actor.attributes', ['username' => $admin->username]);

        config()->set('activity.hide_admin_activity', true);
        $this->actingAs($viewer)->getJson($url)->assertOk()->assertJsonCount(2, 'data');
        $this->actingAs($viewer)->getJson($url . '&filter[event]=subuser.update')->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($viewer)->getJson($url . '&filter[event]=email-changed')->assertOk()
            ->assertJsonPath('data.0.attributes.relationships.actor.attributes.email', $viewer->email);
    }

    public function testActivityEventFiltersHaveABoundedTermCount(): void
    {
        [$viewer, $server] = $this->generateTestAccount();
        $search = '?' . http_build_query(['filter' => ['event' => implode(',', range(1, 11))]]);

        $this->actingAs($viewer)->getJson('/api/client/account/activity' . $search)->assertBadRequest();
        $this->actingAs($viewer)->getJson($this->link($server, '/activity') . $search)->assertBadRequest();
    }

    /** @param Model[] $subjects */
    private function record(string $event, User $actor, array $subjects, array $properties = []): void
    {
        $activity = new ActivityLog(['event' => $event, 'ip' => '127.0.0.1', 'properties' => $properties]);
        $activity->actor()->associate($actor);
        $activity->save();
        $activity->subjects()->createMany(array_map(fn (Model $subject) => [
            'subject_type' => $subject->getMorphClass(),
            'subject_id' => $subject->getKey(),
        ], $subjects));
    }
}
