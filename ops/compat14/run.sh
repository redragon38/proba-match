#!/usr/bin/env bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
base=736f897961b6f2451932c9e5dd0575e3a7446d67
prior=de6238209628a9a93d293483fdbe6069dcfed3ce
old=db7a9aa370ebe450ae8e0395ad15d0635b9aca58
worker=4087bcb0ce50b11f0c821b25fddca17c9947bf78
git fetch --depth=1 https://github.com/redragon38/proba-match.git "$base" "$prior" "$old" "$worker"
for ref in "$base" "$prior" "$old" "$worker";do
 git diff --exit-code "$ref" HEAD -- prisma package-lock.json >/dev/null
done
git diff --exit-code "$base" HEAD -- public Dockerfile ops/server-supervisor.mjs
tmp=$(mktemp -d)
for ref in "$base" "$prior" "$old" "$worker";do git worktree add --detach "$tmp/$ref" "$ref";done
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
  if [[ $producer == new && $reader == new ]];then
   docker cp content/guides-football.json "$id:/tmp/catalogue.json"
   docker cp ops/compat14/guides.mjs "$id:/tmp/guides.mjs"
   timeout 240 docker exec "$id" node /tmp/guides.mjs
  fi
  docker stats --no-stream --format '{{.MemUsage}}' "$id"
  docker stop --timeout -1 "$id"
 done
done
