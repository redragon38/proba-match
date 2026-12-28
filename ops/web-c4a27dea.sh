#!/bin/sh
set -eu
umask 077
cd /opt/proba-match/app
case "${1:-}" in fetch|deploy) ;; *) echo "Use fetch or deploy" >&2; exit 1 ;; esac
tmp=$(mktemp /run/proba-age-rollout.XXXXXX)
trap 'rm -f "$tmp"' EXIT HUP INT TERM
git -c safe.directory=/opt/proba-match/app show a72171dc7b04def26aed8f8a40fecdaf37902b6f:ops/age-rollout.py > "$tmp"
printf '%s  %s\n' 3259e2a50056a8d568dbc17cf81b0e007ef836986d18aba91f5ac3e10fd3b820 "$tmp" | sha256sum -c
python3 "$tmp" "$1" c4a27dea4b6b026de5593c1e9e030064425b8811 99a81c9f9f64e932d8fc6b460b4d3bbdf9c87dfd908ee38099b1e5a68bbe32da ec067f6df5ac21ee2357e3a9a13e22830e34eca02622b8204fc2f60d4e28e757 fcaf3947b2d5b1fbf08ccd82e15ef8f85cd673bed47bd0caaaf5c7b36f065ccc
