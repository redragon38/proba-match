#!/bin/sh
set -eu
umask 077
test "$(id -u)" = 0
d=/opt/proba-match/web-20261228/release-18f45cc81aa0
test -d /opt/proba-match/web-20261228
test ! -L /opt/proba-match/web-20261228
test "$(stat -c %u /opt/proba-match/web-20261228)" = 0
install -d -m 700 "$d"
test ! -L "$d"
test "$(stat -c %u "$d")" = 0
cd "$d"
if test -f web.zip && echo '0aad336e6d248dbf356ab28db5762195c3a699475f18d63bfde39a12357696e1  web.zip' | sha256sum -c; then
  echo 'Verified encrypted archive already present'
  exit 0
fi
test "$(df -Pk . | awk 'END {print $4}')" -gt 2097152
tmp=$(mktemp ./encrypted-transfer.XXXXXX)
trap 'rm -f "$tmp"' EXIT HUP INT TERM
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 180 --max-filesize 150000000 -o "$tmp" 'https://github.com/redragon38/proba-match/releases/download/temporary-encrypted-web-18f45cc/web.zip'
printf '%s  %s\n' 0aad336e6d248dbf356ab28db5762195c3a699475f18d63bfde39a12357696e1 "$tmp" | sha256sum -c
mv "$tmp" web.zip
echo 'Verified encrypted ZIP received; no app changes performed'
