#!/bin/sh
set -eu
umask 077
test "$(id -u)" = 0
d=/opt/proba-match/worker-4d48637
test -d /opt/proba-match
test ! -L /opt/proba-match
install -d -m 700 "$d"
test ! -L "$d"
test "$(stat -c %u "$d")" = 0
test "$(stat -c %a "$d")" = 700
cd "$d"
test ! -L worker.zip
if test -f worker.zip && echo 'e1f8dc7e2ea17cd68a2f00f56d28dd4958ed8aff31972515fad46ee15c0b9f23  worker.zip' | sha256sum -c; then
  chmod 600 worker.zip
  echo 'Verified encrypted archive already present'
  exit 0
fi
test "$(df -Pk . | awk 'END {print $4}')" -gt 2097152
tmp=$(mktemp ./encrypted-transfer.XXXXXX)
trap 'rm -f "$tmp"' EXIT HUP INT TERM
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 180 --max-filesize 150000000 -o "$tmp" 'https://github.com/redragon38/proba-match/releases/download/temporary-encrypted-worker-4d48637/worker.zip'
printf '%s  %s\n' e1f8dc7e2ea17cd68a2f00f56d28dd4958ed8aff31972515fad46ee15c0b9f23 "$tmp" | sha256sum -c
mv "$tmp" worker.zip
echo 'Verified encrypted ZIP received; no app changes performed'
