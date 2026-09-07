# Email previews

Generate a gallery from the real notification classes and Blade templates:

```sh
php scripts/preview-emails.php
python3 -m http.server 3088 --bind 127.0.0.1 --directory storage/app/email-previews
```

Open [the local gallery](http://localhost:3088). It includes every notification and both account-creation variants, plus plain-text versions and a narrow-screen preview.

The exporter uses an isolated Laravel view renderer. It does not load `.env`, boot the panel, connect to a database or send email. Each run generates independent fictional account and server details, and action links use reserved `.example` domains. The gallery copies the email logo locally and leaves those action links unchanged.

Pass an output directory as the first argument. If Composer dependencies are held elsewhere, set `EMAIL_PREVIEW_AUTOLOAD` to that checkout's `vendor/autoload.php`; the exporter still uses this checkout's application classes and templates.

With the panel's Docker image already built, a network-isolated render can use its bundled PHP and dependencies:

```sh
mkdir -p storage/app/email-previews
docker run --rm --network none --read-only --tmpfs /tmp \
    --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$PWD,dst=/preview,readonly" \
    --mount "type=bind,src=$PWD/storage/app/email-previews,dst=/output" \
    --env EMAIL_PREVIEW_AUTOLOAD=/app/vendor/autoload.php \
    --entrypoint php pyrodactyl:local /preview/scripts/preview-emails.php /output
```

This creates a temporary container and does not modify or restart the running panel.
