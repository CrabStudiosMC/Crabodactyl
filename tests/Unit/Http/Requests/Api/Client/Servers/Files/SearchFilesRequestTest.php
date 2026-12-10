<?php

namespace Pterodactyl\Tests\Unit\Http\Requests\Api\Client\Servers\Files;

use Pterodactyl\Models\User;
use Illuminate\Routing\Route;
use Pterodactyl\Models\Server;
use PHPUnit\Framework\TestCase;
use Illuminate\Validation\Factory;
use Pterodactyl\Models\Permission;
use Illuminate\Translation\Translator;
use Illuminate\Translation\ArrayLoader;
use PHPUnit\Framework\Attributes\DataProvider;
use Pterodactyl\Http\Requests\Api\Client\Servers\Files\SearchFilesRequest;

class SearchFilesRequestTest extends TestCase
{
    #[DataProvider('permissions')]
    public function testSearchPermissions(mixed $mode, bool $read, bool $readContents, bool $allowed): void
    {
        $request = $this->request(['query' => 'needle', 'mode' => $mode]);
        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $user = $this->createStub(User::class);
        $user->method('can')->willReturnCallback(static function ($permission, $resource) use ($server, $read, $readContents) {
            self::assertSame($server, $resource);

            return match ($permission) {
                Permission::ACTION_FILE_READ => $read,
                Permission::ACTION_FILE_READ_CONTENT => $readContents,
                default => false,
            };
        });
        $route = (new Route('GET', '/files/search', []))->bind($request);
        $route->setParameter('server', $server);
        $request->setRouteResolver(static fn () => $route);
        $request->setUserResolver(static fn () => $user);

        $this->assertSame($allowed, $request->authorize());
    }

    public static function permissions(): array
    {
        $cases = [];
        foreach ([null, 'name', 'content'] as $mode) {
            foreach ([false, true] as $read) {
                foreach ([false, true] as $readContents) {
                    $cases[] = [$mode, $read, $readContents, $read && ($mode !== 'content' || $readContents)];
                }
            }
        }
        foreach (['', 'invalid', 'CONTENT', ['content'], false] as $mode) {
            $cases[] = [$mode, true, true, false];
        }

        return $cases;
    }

    public function testMissingServerIsDenied(): void
    {
        $request = $this->request(['query' => 'needle']);
        $route = (new Route('GET', '/files/search', []))->bind($request);
        $request->setRouteResolver(static fn () => $route);
        $this->assertFalse($request->authorize());
    }

    #[DataProvider('invalidSearches')]
    public function testInvalidSearchInputIsRejected(array $parameters): void
    {
        $request = $this->request($parameters);
        $this->assertFalse($this->validator($request)->passes());
    }

    public static function invalidSearches(): array
    {
        return [
            'missing query' => [[]],
            'empty query' => [['query' => '']],
            'null query' => [['query' => null]],
            'array query' => [['query' => ['needle']]],
            'long query' => [['query' => str_repeat('é', 257)]],
            'NUL query' => [['query' => "a\0b"]],
            'multiline query' => [['query' => "a\nb"]],
            'only carriage return' => [['query' => "\r"]],
            'only newline' => [['query' => "\n"]],
            'only NUL' => [['query' => "\0"]],
            'long whitespace query' => [['query' => str_repeat(' ', 257)]],
            'invalid mode' => [['query' => 'needle', 'mode' => 'regex']],
            'array mode' => [['query' => 'needle', 'mode' => ['content']]],
            'invalid case flag' => [['query' => 'needle', 'case_sensitive' => 'false']],
            'empty case flag' => [['query' => 'needle', 'case_sensitive' => '']],
            'empty root' => [['query' => 'needle', 'directory' => '']],
            'blank root' => [['query' => 'needle', 'directory' => ' ']],
            'relative root' => [['query' => 'needle', 'directory' => 'plugins']],
            'parent root' => [['query' => 'needle', 'directory' => '/plugins/../configs']],
            'NUL root' => [['query' => 'needle', 'directory' => "/plugins\0"]],
            'long root' => [['query' => 'needle', 'directory' => '/' . str_repeat('a', 4096)]],
        ];
    }

    #[DataProvider('validSearches')]
    public function testLiteralSearchInputIsPreserved(array $parameters): void
    {
        $request = $this->request($parameters);
        $validator = $this->validator($request);

        $this->assertTrue($validator->passes());
        $this->assertEquals($parameters, $validator->validated());
    }

    public static function validSearches(): array
    {
        return [
            'default options' => [['query' => 'needle']],
            'space literal' => [['query' => ' ']],
            'tab literal' => [['query' => "\t"]],
            'whitespace limit' => [['query' => str_repeat(' ', 256)]],
            'Unicode limit' => [['query' => str_repeat('é', 256)]],
            'literal path characters' => [[
                'query' => ' value=1 ',
                'directory' => '/space %2F\\name /',
                'mode' => 'content',
                'case_sensitive' => '1',
            ]],
            'disabled case flag' => [['query' => 'needle', 'case_sensitive' => '0']],
        ];
    }

    public function testValidationAndAuthorisationIgnoreGetBody(): void
    {
        $request = $this->request(['query' => ' visible ', 'mode' => 'name'], '{"query":"secret","mode":"content"}');
        $request->headers->set('Content-Type', 'application/json');

        $this->assertSame(['query' => ' visible ', 'mode' => 'name'], $request->validationData());

        $server = (new \ReflectionClass(Server::class))->newInstanceWithoutConstructor();
        $user = $this->createMock(User::class);
        $user->expects($this->once())->method('can')->with(Permission::ACTION_FILE_READ, $server)->willReturn(true);
        $route = (new Route('GET', '/files/search', []))->bind($request);
        $route->setParameter('server', $server);
        $request->setRouteResolver(static fn () => $route);
        $request->setUserResolver(static fn () => $user);

        $this->assertTrue($request->authorize());
    }

    private function request(array $parameters, ?string $body = null): SearchFilesRequest
    {
        return SearchFilesRequest::create('/files/search', 'GET', $parameters, [], [], [], $body);
    }

    private function validator(SearchFilesRequest $request): \Illuminate\Validation\Validator
    {
        $validator = (new Factory(new Translator(new ArrayLoader(), 'en')))->make($request->validationData(), $request->rules());
        $request->withValidator($validator);

        return $validator;
    }
}
