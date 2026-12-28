#!/bin/sh
set -eu
umask 077
cd /opt/proba-match/app
case "${1:-}" in fetch|deploy) ;; *) echo "Use fetch or deploy" >&2; exit 1 ;; esac
tmp=$(mktemp /run/proba-age-rollout.XXXXXX)
trap 'rm -f "$tmp"' EXIT HUP INT TERM
git -c safe.directory=/opt/proba-match/app show 545179076133a08223f615953517b091b63a2298:ops/age-rollout.py > "$tmp"
printf '%s  %s\n' 9aab1d683e92d403188fb3601cc2aa46d50390e4f71fe95351e238dae0355b28 "$tmp" | sha256sum -c
python3 -u "$tmp" "$1" 18f45cc81aa0bb0fd0d18819f5ee55aaee86bd8a 0aad336e6d248dbf356ab28db5762195c3a699475f18d63bfde39a12357696e1 133250348820e27ebdf85729600d5ae0e9b0eb85ffab36b2e3e0aed96684ba1e e0d6e7321509a47a4a4b336c5d9e47a05b2571fdcd33bbed5d3c8e2bea903eb3 < /dev/tty
