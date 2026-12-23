<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Connect to Crabodactyl</title>
    <style>
        * { box-sizing: border-box }
        body { margin: 0; background: #0a0a0b; color: #fafafa; font: 15px/1.55 system-ui, sans-serif; min-height: 100dvh; display: grid; place-items: center; padding: 20px }
        main { width: min(100%, 460px); min-width: 0; padding: clamp(20px, 5vw, 32px); border: 1px solid #29292c; border-radius: 18px; background: #121213; overflow-wrap: anywhere }
        header { display: flex; align-items: center; gap: 8px; font-weight: 600 }
        h1 { font-size: 24px; line-height: 1.3; margin: 24px 0 6px; letter-spacing: -.6px }
        p, details { margin: 0; color: #a1a1aa; font-size: 14px }
        ul { list-style: none; padding: 16px 0; margin: 20px 0; border-block: 1px solid #29292c }
        li { padding: 5px 0 5px 22px; position: relative }
        li::before { content: '✓'; position: absolute; left: 0; color: #fb763d }
        summary { cursor: pointer; color: #d4d4d8; margin: 12px 0 4px }
        form { display: flex; gap: 10px; margin-top: 24px }
        button { flex: 1; padding: 12px; border: 1px solid #353538; color: white; border-radius: 9px; font: 600 14px system-ui; background: #202023; cursor: pointer }
        button:last-child { background: #ed6128; border-color: #ed6128 }
        button:hover { filter: brightness(1.12) }
    </style>
</head>
<body>
<main>
    <header><img src="/crabodactyl-logo.svg" width="34" height="34" alt="">Crabodactyl</header>
    <h1>Allow {{ $host }} to connect?</h1>
    <p>Signed in as {{ $email }}</p>
    <ul>
        <li>Read your profile, server details and logs</li>
        <li>Run commands, change settings and manage server access</li>
        <li>Read, edit and delete files, backups and databases</li>
    </ul>
    <p>Only approve a connection you started and trust. The app can act within your client permissions until you revoke access under API Credentials.</p>
    <details><summary>Return address</summary>{{ $uri }}</details>
    <form method="post" action="/oauth/authorize">
        @csrf
        <input type="hidden" name="nonce" value="{{ $nonce }}">
        <button name="decision" value="deny">Cancel</button>
        <button name="decision" value="allow">Allow access</button>
    </form>
</main>
</body>
</html>
