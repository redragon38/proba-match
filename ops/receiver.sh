#!/bin/sh
set -eu
umask 077
cd /opt/proba-match/app
test "$(id -u)" = 0
state=/opt/proba-match/web-20261228
install -d -m 700 "$state"
test ! -L "$state"
test "$(stat -c %u "$state")" = 0
docker inspect -f '{{.Name}} {{.State.Health.Status}} {{.Image}}' app-app-1 app-worker-1
df -h /opt/proba-match /var/lib/docker
free -h
docker compose -p app -f compose.production.yml config -q
docker exec app-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
cmp -s Caddyfile /dev/null && exit 1
test "$(docker exec app-caddy-1 cat /etc/caddy/Caddyfile | sha256sum)" = "$(sha256sum < Caddyfile)"
test "$(grep -Fc 'redir https://proba-match.com{uri} permanent' Caddyfile)" = 1
if command -v gh >/dev/null && gh auth status -h github.com >/dev/null 2>&1; then
  echo GH_AUTH_PRESENT
else
  echo GH_AUTH_UNCONFIRMED
fi
cd "$state"
if command -v age-keygen >/dev/null && command -v age >/dev/null; then
  keygen=$(command -v age-keygen)
else
  keygen="$state/tools/usr/bin/age-keygen"
  if ! test -x "$keygen"; then
    tmp=$(mktemp -d)
    (cd "$tmp" && apt-get download age && dpkg-deb -x ./age_*.deb "$state/tools")
  fi
fi
if ! test -e recipient.key; then
  "$keygen" -o recipient.key 2>/dev/null
fi
echo 'VPS public recipient'
"$keygen" -y recipient.key
