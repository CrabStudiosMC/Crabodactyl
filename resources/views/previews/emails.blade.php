<!DOCTYPE html>
<html lang="en-GB">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <title>Crabodactyl · Email previews</title>
    <link href="https://fonts.bunny.net/css2?family=Plus+Jakarta+Sans:ital,wght@0,200..800;1,200..800&amp;display=swap" rel="stylesheet">
    <style>
        :root {
            color-scheme: dark;
            font-family: "Plus Jakarta Sans", Arial, sans-serif;
            background: #09090b;
            color: #fafafa;
            --accent: #ea6227;
            --muted: #a1a1aa;
            --border: #ffffff12;
        }

        * { box-sizing: border-box; }
        html { scroll-behavior: smooth; scroll-padding-top: 104px; }
        body { margin: 0; }
        a { color: inherit; }
        button { font: inherit; }
        a:focus-visible, button:focus-visible { outline: 3px solid #ff9b70; outline-offset: 5px; }
        .skip-link { position: fixed; top: -100px; left: 24px; z-index: 5; padding: 12px 18px; background: var(--accent); color: #09090b; border-radius: 8px; font-weight: 700; }
        .skip-link:focus { top: 16px; }
        .shell { width: min(1680px, 100%); margin: 0 auto; padding: 0 32px; }
        .masthead { border-bottom: 1px solid var(--border); }
        .brand-row { display: flex; align-items: center; min-height: 72px; }
        .brand { display: flex; align-items: center; gap: 12px; text-decoration: none; }
        .brand img { width: 49px; height: 25px; object-fit: contain; }
        .brand-name { font-size: 18px; font-weight: 700; letter-spacing: -.4px; }
        .intro { padding-top: 32px; padding-bottom: 24px; }
        h1 { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.4; letter-spacing: -.4px; }
        .index { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 18px; }
        .index a { padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; background: #ffffff08; color: #d4d4d8; font-size: 12px; line-height: 1.5; text-decoration: none; transition: background 150ms; }
        .index a:hover { background: #ffffff12; }
        .toolbar { position: sticky; top: 0; z-index: 2; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); background: #09090bf5; backdrop-filter: blur(16px); }
        .toolbar-inner { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 64px; }
        .toolbar-copy { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.6; }
        .view-controls { display: inline-flex; gap: 4px; padding: 3px; border: 1px solid var(--border); border-radius: 8px; background: #ffffff08; }
        .view-controls button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 34px; padding: 7px 12px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer; }
        .view-controls button[aria-pressed="true"] { border-color: var(--border); background: #ffffff12; color: #fafafa; }
        .view-controls button:hover { color: #fafafa; }
        .view-controls svg { width: 15px; height: 15px; stroke: currentColor; stroke-width: 1.6; fill: none; }
        .gallery { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 24px; padding-top: 24px; padding-bottom: 40px; }
        .email-card { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 12px; background: #ffffff08; }
        .card-header { padding: 24px; }
        h2 { margin: 0; color: #fafafa; font-size: 20px; line-height: 1.4; font-weight: 600; letter-spacing: -.4px; }
        .description { margin: 5px 0 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
        .envelope { display: flex; align-items: baseline; gap: 8px; margin: 14px 0 0; color: #d4d4d8; font-size: 12px; line-height: 1.65; }
        .envelope-label { flex: 0 0 auto; color: var(--muted); }
        .subject { overflow-wrap: anywhere; }
        .preview-stage { padding: 24px; border-top: 1px solid var(--border); background: #09090b; }
        .preview-frame { display: block; width: min(100%, 720px); height: 740px; margin: 0 auto; border: 0; background: #09090b; }
        body[data-view="mobile"] .preview-frame { width: min(100%, 375px); }
        .card-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 24px; border-top: 1px solid var(--border); }
        .preview-label { color: var(--muted); font-size: 12px; }
        .card-links { display: flex; flex-wrap: wrap; gap: 19px; }
        .card-links a { display: inline-flex; align-items: center; gap: 5px; color: #d4d4d8; font-size: 12px; line-height: 1.6; text-decoration: none; }
        .card-links a:hover { color: #fafafa; text-decoration: underline; text-underline-offset: 3px; }
        .card-links svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.5; }
        .page-footer { display: flex; justify-content: space-between; gap: 20px; padding-top: 24px; padding-bottom: 32px; border-top: 1px solid var(--border); color: #a1a1aa; font-size: 11px; line-height: 1.6; }
        .page-footer a { color: #d4d4d8; text-decoration: none; }
        .page-footer a:hover { text-decoration: underline; text-underline-offset: 3px; }

        @media (min-width: 1450px) { .gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (min-width: 900px) and (max-width: 1449px) { .gallery { max-width: 1080px; } }
        @media (max-width: 800px) {
            .shell { padding-left: 24px; padding-right: 24px; }
            .preview-stage { padding: 18px; }
            .toolbar-copy { max-width: 230px; }
        }
        @media (max-width: 520px) {
            html { scroll-padding-top: 136px; }
            .shell { padding-left: 16px; padding-right: 16px; }
            .brand-row { min-height: 64px; }
            .brand { gap: 10px; }
            .brand img { width: 49px; height: 25px; }
            .brand-name { font-size: 16px; }
            .intro { padding-top: 24px; }
            .index a { padding: 7px 9px; }
            .toolbar-inner { align-items: flex-start; flex-direction: column; gap: 12px; padding-top: 14px; padding-bottom: 14px; }
            .toolbar-copy { max-width: none; font-size: 11px; }
            .view-controls { align-self: stretch; }
            .view-controls button { flex: 1; }
            .email-card { border-radius: 10px; }
            .card-header { padding: 20px 16px; }
            .preview-stage { padding: 0; }
            .card-footer { align-items: flex-start; flex-direction: column; gap: 9px; padding: 14px 16px; }
            .page-footer { flex-direction: column; gap: 9px; }
        }
        @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } * { transition: none !important; } }
    </style>
</head>
<body data-view="desktop" id="top">
    <a class="skip-link" href="#email-gallery">Skip to email previews</a>
    <header class="masthead">
        <div class="shell brand-row">
            <a class="brand" href="#top" aria-label="Crabodactyl email previews, back to top">
                <img src="assets/mail/crabodactyl-logo.png" alt="" width="65" height="32">
                <span class="brand-name">Crabodactyl</span>
            </a>
        </div>
    </header>

    <main>
        <section class="shell intro" aria-labelledby="page-title">
            <h1 id="page-title">Email previews</h1>
            <nav class="index" aria-label="Jump to an email">
                @foreach ($emails as $email)
                    <a href="#{{ $email['id'] }}">{{ $email['name'] }}</a>
                @endforeach
            </nav>
        </section>

        <div class="toolbar">
            <div class="shell toolbar-inner">
                <p class="toolbar-copy">Sample links are inactive.</p>
                <div class="view-controls" role="group" aria-label="Email preview width">
                    <button type="button" data-preview-view="desktop" aria-pressed="true">
                        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="11" rx="1.5"/><path d="M10 14v3m-4 0h8"/></svg>
                        Desktop
                    </button>
                    <button type="button" data-preview-view="mobile" aria-pressed="false" aria-label="Mobile preview, 375 pixels wide">
                        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="2" width="10" height="16" rx="2"/><path d="M8 15.5h4"/></svg>
                        Mobile <span aria-hidden="true">375px</span>
                    </button>
                </div>
            </div>
        </div>

        <div class="shell gallery" id="email-gallery">
            @foreach ($emails as $email)
                <article class="email-card" id="{{ $email['id'] }}" aria-labelledby="{{ $email['id'] }}-title">
                    <header class="card-header">
                        <h2 id="{{ $email['id'] }}-title">{{ $email['name'] }}</h2>
                        <p class="description">{{ $email['description'] }}</p>
                        <p class="envelope"><span class="envelope-label">Subject:</span><span class="subject">{{ $email['subject'] }}</span></p>
                    </header>
                    <div class="preview-stage">
                        <iframe class="preview-frame" src="{{ $email['html'] }}" title="{{ $email['name'] }} email preview" sandbox="allow-same-origin"></iframe>
                    </div>
                    <footer class="card-footer">
                        <span class="preview-label">HTML email</span>
                        <div class="card-links">
                            <a href="{{ $email['html'] }}" target="_blank" rel="noopener">Open full email <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 2h5v5M14 2 7 9M7 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V9"/></svg></a>
                            <a href="{{ $email['text'] }}" target="_blank" rel="noopener">Plain text <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 2h5v5M14 2 7 9M7 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V9"/></svg></a>
                        </div>
                    </footer>
                </article>
            @endforeach
        </div>
    </main>

    <footer class="shell page-footer">
        <span>Fictional preview data</span>
        <a href="#top">Back to top ↑</a>
    </footer>

    <script>
        const frames = Array.from(document.querySelectorAll('.preview-frame'));
        const viewButtons = document.querySelectorAll('[data-preview-view]');
        let resizeRequest;

        function fitPreview(frame) {
            const document = frame.contentDocument;
            if (!document || !document.body) return;

            frame.style.height = Math.ceil(document.body.getBoundingClientRect().height) + 'px';
        }

        function fitAllPreviews() {
            cancelAnimationFrame(resizeRequest);
            resizeRequest = requestAnimationFrame(() => frames.forEach(fitPreview));
        }

        function preparePreview(frame) {
            const document = frame.contentDocument;
            if (!document || !document.body) return;

            document.querySelectorAll('a').forEach(link => {
                link.removeAttribute('href');
                link.setAttribute('aria-disabled', 'true');
                link.style.cursor = 'default';
            });
            document.querySelectorAll('img').forEach(image => image.addEventListener('load', () => fitPreview(frame), { once: true }));
            document.fonts.ready.then(() => fitPreview(frame));
            fitPreview(frame);
        }

        frames.forEach(frame => {
            frame.addEventListener('load', () => preparePreview(frame));
            if (frame.contentDocument?.readyState === 'complete') preparePreview(frame);
        });

        viewButtons.forEach(button => {
            button.addEventListener('click', () => {
                document.body.dataset.view = button.dataset.previewView;
                viewButtons.forEach(control => control.setAttribute('aria-pressed', String(control === button)));
                fitAllPreviews();
            });
        });

        window.addEventListener('resize', fitAllPreviews);
        window.addEventListener('load', fitAllPreviews);
    </script>
</body>
</html>
