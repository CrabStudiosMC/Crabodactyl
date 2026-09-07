{{-- Modified by Crabodactyl. --}}
@php
    $brand = config('app.name');
    $heading = $heading ?? $subject ?? 'An update from ' . $brand;
    $font = "font-family: 'Plus Jakarta Sans', Arial, Helvetica, sans-serif;";
    $paragraph = 'margin: 0 0 16px; color: #d4d4d8; font-size: 14px; line-height: 24px;';
    $small = 'margin: 0; color: #a1a1aa; font-size: 12px; line-height: 20px;';
@endphp
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="supported-color-schemes" content="dark">
    <title>{{ $subject ?? $heading }}</title>
    <!--[if !mso]><!-->
    <link rel="stylesheet" href="https://fonts.bunny.net/css2?family=Plus+Jakarta+Sans:ital,wght@0,200..800;1,200..800&amp;display=swap">
    <!--<![endif]-->
    <style>
        :root { color-scheme: dark; supported-color-schemes: dark; }
        body { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
        table { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
        a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
        @media only screen and (max-width: 600px) {
            .email-shell { padding: 28px 16px !important; }
            .email-header { padding: 18px 20px !important; }
            .email-content { padding: 24px 20px !important; }
            .email-button { display: block !important; text-align: center !important; }
            .detail-label, .detail-value { display: block !important; width: auto !important; }
            .detail-label { padding-bottom: 4px !important; border-bottom: 0 !important; }
            .detail-value { padding-top: 0 !important; text-align: left !important; }
        }
    </style>
</head>
<body bgcolor="#09090b" style="margin: 0; padding: 0; width: 100%; background-color: #09090b; {{ $font }}">
    <div style="display: none; font-size: 1px; line-height: 1px; color: #09090b; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; mso-hide: all;">{{ $preheader ?? $heading }}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#09090b" style="background-color: #09090b;">
        <tr>
            <td class="email-shell" align="center" style="padding: 48px 24px;">
                <!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]-->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 560px; margin: 0 auto; table-layout: fixed;">
                    <tr>
                        <td style="padding: 0 0 28px; {{ $font }}">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                                <tr>
                                    <td width="54" style="width: 54px; vertical-align: middle;">
                                        <img src="{{ asset('crabodactyl-mail-logo.png') }}" width="44" height="22" alt="" style="display: block; width: 44px; height: 22px; border: 0;">
                                    </td>
                                    <td style="vertical-align: middle; {{ $font }}">
                                        <a href="{{ url('/') }}" target="_blank" rel="noopener" style="color: #ffffff; font-size: 18px; line-height: 26px; font-weight: 700; letter-spacing: -0.45px; text-decoration: none;">{{ $brand }}</a>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                    <tr>
                        <td bgcolor="#111113" style="background-color: #111113; border: 1px solid #222224; border-radius: 12px;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout: fixed;">
                                <tr>
                                    <td class="email-header" style="padding: 20px 28px; border-bottom: 1px solid #1c1c1e; {{ $font }}">
                                        <h1 style="margin: 0; color: #f4f4f5; font-size: 20px; line-height: 28px; font-weight: 700; letter-spacing: -0.5px;">{{ $heading }}</h1>
                                    </td>
                                </tr>
                                <tr>
                                    <td class="email-content" style="padding: 28px; overflow-wrap: anywhere; word-wrap: break-word; {{ $font }}">
                                        <p style="{{ $paragraph }}">{{ $greeting ?: 'Hello,' }}</p>

                                        @foreach ($introLines as $line)
                                            <p style="{{ $paragraph }}">{{ $line }}</p>
                                        @endforeach

                                        @if (!empty($details))
                                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 4px 0 24px; table-layout: fixed;">
                                                @foreach ($details as $label => $value)
                                                    <tr>
                                                        <td class="detail-label" width="28%" style="padding: 12px 12px 12px 0; border-bottom: 1px solid #222224; vertical-align: top; color: #a1a1aa; font-size: 13px; line-height: 22px; {{ $font }}">{{ $label }}</td>
                                                        <td class="detail-value" style="padding: 12px 0; border-bottom: 1px solid #222224; vertical-align: top; text-align: right; color: #f4f4f5; font-size: 14px; line-height: 22px; overflow-wrap: anywhere; word-break: break-word; {{ $font }}">{{ $value }}</td>
                                                    </tr>
                                                @endforeach
                                            </table>
                                        @endif

                                        @if (!empty($actionText))
                                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                                <tr>
                                                    <td style="padding: 4px 0 24px; {{ $font }}">
                                                        <a class="email-button" href="{{ $actionUrl }}" target="_blank" rel="noopener" style="display: inline-block; background-color: #ea6227; border: 1px solid #ea6227; border-radius: 8px; padding: 10px 18px; color: #ffffff; font-size: 14px; line-height: 20px; font-weight: 500; text-decoration: none; mso-padding-alt: 0;">
                                                            <!--[if mso]><i style="mso-font-width: 100%; mso-text-raise: 18pt;" hidden>&emsp;</i><span style="mso-text-raise: 8pt;"><![endif]-->{{ $actionText }}<!--[if mso]></span><i style="mso-font-width: 100%;" hidden>&emsp;&#8203;</i><![endif]-->
                                                        </a>
                                                    </td>
                                                </tr>
                                            </table>
                                        @endif

                                        @foreach ($outroLines as $line)
                                            <p style="{{ $paragraph }}">{{ $line }}</p>
                                        @endforeach

                                        <p style="{{ $paragraph }} margin-bottom: 0;">
                                            @if (!empty($salutation))
                                                {{ $salutation }}
                                            @else
                                                {{ $brand }}
                                            @endif
                                        </p>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>
                    @if (!empty($actionText))
                        <tr>
                            <td style="padding: 24px 0 0; {{ $font }}">
                                <p style="{{ $small }} margin-bottom: 6px;">You can also copy this link into your browser:</p>
                                <p style="{{ $small }} overflow-wrap: anywhere; word-break: break-all;">
                                    <a href="{{ $actionUrl }}" target="_blank" rel="noopener" style="color: #a1a1aa; text-decoration: underline;">{{ $actionUrl }}</a>
                                </p>
                            </td>
                        </tr>
                    @endif
                    <tr>
                        <td style="padding: 28px 0 0; {{ $font }}">
                            <p style="{{ $small }}">&copy; {{ date('Y') }} <a href="{{ url('/') }}" target="_blank" rel="noopener" style="color: #a1a1aa; text-decoration: none;">{{ $brand }}</a></p>
                        </td>
                    </tr>
                </table>
                <!--[if mso]></td></tr></table><![endif]-->
            </td>
        </tr>
    </table>
</body>
</html>
