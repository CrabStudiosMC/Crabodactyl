#!/usr/bin/env bash
set -euo pipefail

# Stamp the checkout before Vite and PHP read the version. Never commit it to main.
tag=$1
number='(0|[1-9][0-9]*)'
if [[ ! $tag =~ ^v$number\.$number\.$number(-beta\.[1-9][0-9]*)?$ ]]; then
  echo 'Expected vX.Y.Z or vX.Y.Z-beta.N' >&2
  exit 1
fi

channel=latest
prerelease=false
if [[ $tag == *-beta.* ]]; then
  channel=beta
  prerelease=true
fi

if [[ ${PRERELEASE:-$prerelease} != "$prerelease" ]]; then
  echo 'The tag and GitHub pre-release flag disagree.' >&2
  exit 1
fi

sed -i "s/'version' => 'canary'/'version' => '$tag'/" config/app.php
grep -Fq "'version' => '$tag'" config/app.php
echo "channel=$channel" >> "$GITHUB_OUTPUT"
