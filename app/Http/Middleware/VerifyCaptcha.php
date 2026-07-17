<?php

// Modified by Crabodactyl.
namespace Pterodactyl\Http\Middleware;

use Illuminate\Http\Request;
use Pterodactyl\Exceptions\DisplayException;
use Pterodactyl\Services\Captcha\CaptchaManager;

class VerifyCaptcha
{
    protected CaptchaManager $captcha;

    public function __construct(CaptchaManager $captcha)
    {
        $this->captcha = $captcha;
    }

    /**
     * Handle an incoming request.
     */
    public function handle(Request $request, \Closure $next)
    {
        $defaultDriver = $this->captcha->getDefaultDriver();

        if ($defaultDriver === 'none') {
            return $next($request);
        }

        $driver = $this->captcha->driver();
        $fieldName = $driver->getResponseFieldName();
        $captchaResponse = $request->input($fieldName);

        if (empty($captchaResponse)) {
            throw new DisplayException('Please complete the captcha verification.');
        }

        if (!$this->captcha->verify($captchaResponse, $request->ip())) {
            throw new DisplayException('Captcha verification failed. Please try again.');
        }

        return $next($request);
    }
}
