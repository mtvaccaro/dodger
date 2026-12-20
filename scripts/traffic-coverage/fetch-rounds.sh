#!/usr/bin/env bash
# Downloads the encrypted rounds saved by .github/workflows/traffic-coverage.yml and decrypts them into
# data/raw/traffic-coverage/rounds/mapbox/, where report.ts reads them. Safe to rerun: rounds already
# decrypted are skipped. Needs gh signed in, and ROUNDS_KEY in the environment or in
# data/raw/traffic-coverage/.env.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
dir=data/raw/traffic-coverage
[ -z "${ROUNDS_KEY:-}" ] && [ -f "$dir/.env" ] && set -a && . "$dir/.env" && set +a
: "${ROUNDS_KEY:?set ROUNDS_KEY}"
export ROUNDS_KEY
dl=$(mktemp -d)
trap 'rm -rf "$dl"' EXIT
mkdir -p "$dir/rounds/mapbox"

gh run list --workflow traffic-coverage.yml --status success --limit 1000 --json databaseId --jq '.[].databaseId' |
  while read -r id; do gh run download "$id" --dir "$dl/$id" 2>/dev/null || true; done

n=0
for f in "$dl"/*/*/*.enc; do
  [ -e "$f" ] || continue
  out="$dir/rounds/mapbox/$(basename "$f" .enc)"
  [ -e "$out" ] && continue
  openssl enc -d -aes-256-cbc -pbkdf2 -pass env:ROUNDS_KEY -in "$f" -out "$out"
  n=$((n + 1))
done
echo "decrypted $n new rounds; $(ls "$dir/rounds/mapbox" | wc -l | tr -d ' ') in all"
