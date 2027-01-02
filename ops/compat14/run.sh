#!/usr/bin/env bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
base=736f897961b6f2451932c9e5dd0575e3a7446d67
prior=559ff478b1a9c227a01120800f688f339a3ad36a
old=db7a9aa370ebe450ae8e0395ad15d0635b9aca58
worker=7ff67428e1d17be02cf44af39322b6743cd6ff55
parent=8fbd9d22ae555949895acf2400346b13d275accd
git fetch --depth=1 https://github.com/redragon38/proba-match.git "$base" "$prior" "$old" "$worker" "$parent"
for ref in "$base" "$prior" "$old" "$worker";do
 git diff --exit-code "$ref" HEAD -- prisma package-lock.json >/dev/null
done
git diff --exit-code "$base" HEAD -- public Dockerfile ops/server-supervisor.mjs
tmp=$(mktemp -d)
for ref in "$base" "$prior" "$old" "$worker";do git worktree add --detach "$tmp/$ref" "$ref";done
# Apply only fixture changes to an ephemeral worker tree. Preserve recovery guards.
files=(src/services/football/{openfootball-sync,espn-sync,secondary,fixture-integrity,fotmob-live-sync,providers/apiFootball}.ts src/types/football.ts tests/fixture-integrity.test.ts)
for path in "${files[@]}"; do git show HEAD:"$path" > "$tmp/$worker/$path";done
git diff "$parent" "$worker" -- src/services/football/{espn-sync,openfootball-sync}.ts | sed '/^@@ -1,3 +1,4 @@/,+4d' > "$tmp/recovery.diff"
(
 cd "$tmp/$worker"
 git apply "$tmp/recovery.diff"
 sed -i "1iimport { checkRoom } from './recovery';" src/services/football/{espn-sync,openfootball-sync}.ts
 git add src tests
 test "$(git write-tree)" = deb46cea493b64d2091bdbe9ec4baddef87e6d93
)
docker build --target runner -t lab:base "$tmp/$base"
docker build --target runner -t lab:prior "$tmp/$prior"
docker build --target runner -t lab:new .
docker build --target build -f "$tmp/$worker/Dockerfile.worker" -t lab:tools "$tmp/$worker"
docker build -f "$tmp/$worker/Dockerfile.worker" -t lab:worker "$tmp/$worker"
docker run --network none -d --name pg -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=proba_match_ci_matrix postgres:17
export DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix
for i in {1..40};do docker exec pg pg_isready -h 127.0.0.1 && break; sleep 1;done
common=(--network container:pg -e DATABASE_URL)
docker run --rm "${common[@]}" lab:tools npm run db:migrate
for reader in prior new; do
 id=$(docker create lab:$reader)
 docker cp "$id:/app/.next" "$tmp/$reader-next"
 chmod -R a+rX "$tmp/$reader-next"
done
for producer in old new;do
 ref=$old
 if [[ $producer == new ]];then ref=$worker;fi
 docker run --rm "${common[@]}" -v "$tmp/$ref/src:/app/src:ro" -v "$PWD/ops/compat14/produce.mjs:/app/produce.mjs:ro" lab:tools node --conditions=react-server --import tsx produce.mjs "$producer"
 for reader in prior new prior;do
  id=$(docker run -d "${common[@]}" -v "$tmp/$reader-next:/app/.next:ro" -v "$PWD/ops/compat14/check.mjs:/app/check.mjs:ro" lab:base)
  docker exec "$id" node check.mjs "$producer" "$reader"
  docker stats --no-stream --format '{{.MemUsage}}' "$id"
  docker stop --timeout -1 "$id"
 done
done
