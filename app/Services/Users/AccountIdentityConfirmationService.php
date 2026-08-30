<?php

namespace Pterodactyl\Services\Users;

use Pterodactyl\Models\User;
use PragmaRX\Google2FA\Google2FA;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Config\Repository as ConfigRepository;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

class AccountIdentityConfirmationService
{
    public function __construct(
        private ConfigRepository $config,
        private Encrypter $encrypter,
        private Google2FA $google2FA,
    ) {
    }

    public function handle(User $user, mixed $password, mixed $totpCode = null): void
    {
        if (!is_string($password) || $password === '' || !password_verify($password, $user->password)) {
            throw new BadRequestHttpException('The password provided was not valid.');
        }

        if (!$user->use_totp) {
            return;
        }

        if ($totpCode === null || $totpCode === '') {
            throw new BadRequestHttpException('Two-factor authentication code is required.');
        }
        if (!is_string($totpCode) || preg_match('/^\d{6}$/D', $totpCode) !== 1) {
            throw new BadRequestHttpException('The two-factor authentication code provided was not valid.');
        }

        $secret = $this->encrypter->decrypt($user->totp_secret);
        $window = (int) $this->config->get('pterodactyl.auth.2fa.window', 1);
        if (!$this->google2FA->verifyKey($secret, $totpCode, $window)) {
            throw new BadRequestHttpException('The two-factor authentication code provided was not valid.');
        }
    }
}
