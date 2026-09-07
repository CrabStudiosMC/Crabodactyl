<?php

/* Modified by Crabodactyl. */
echo $heading ?? $subject ?? 'An update from ' . config('app.name'), "\n\n";
echo $greeting ?: 'Hello,', "\n\n";

if (!empty($introLines)) {
    echo implode("\n\n", $introLines), "\n\n";
}

foreach ($details ?? [] as $label => $value) {
    echo "{$label}: {$value}\n";
}

if (!empty($details)) {
    echo "\n";
}

if (!empty($actionText)) {
    echo "{$actionText}: {$actionUrl}", "\n\n";
}

if (!empty($outroLines)) {
    echo implode("\n\n", $outroLines), "\n\n";
}

if (!empty($salutation)) {
    echo $salutation, "\n";
} else {
    echo config('app.name'), "\n";
}

echo "\n";
echo url('/'), "\n";
