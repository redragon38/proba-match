#!/usr/bin/env bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
old=e6b7cb99be4ad318541daee8211f444a7c028135
candidate=4087bcb0ce50b11f0c821b25fddca17c9947bf78
git fetch --depth=1 https://github.com/redragon38/proba-match.git "$old" "$candidate"
git diff --exit-code "$candidate" HEAD -- prisma package-lock.json
tmp=$(mktemp -d)
docker build -t lab:web .
docker build --target builder -t lab:driver .
export DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix
export FOOTBALL_API_KEY=fixture-only
CRON_SECRET=$(openssl rand -hex 24)
export CRON_SECRET
report(){
 for name in old candidate reader; do
  if docker inspect -f '{{.State.Status}}' "$name" >/dev/null 2>&1;then
   echo "SERVICE $name"
   docker logs "$name" 2>&1 | grep '^METER ' || true
   docker inspect -f 'oom={{.State.OOMKilled}} running={{.State.Running}} restarts={{.RestartCount}}' "$name"
  fi
 done
}
trap report EXIT
allocator=()
roles=(candidate)
case "$LAB_ALLOCATOR" in
 default) ;;
 *) exit 2 ;;
esac
for role in "${roles[@]}"; do
 ref=${!role}
 git worktree add --detach "$tmp/$role" "$ref"
 docker build -t lab:"$role" -f "$tmp/$role/Dockerfile.worker" "$tmp/$role"
 pg=pg-$role
 docker run -d --name "$pg" --network none --memory=1g -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=proba_match_ci_matrix postgres:17
 for i in {1..40};do docker exec "$pg" pg_isready -h 127.0.0.1 && break; sleep 1;done
 LAB_START=$(date +%s000)
 export LAB_START
 common=(--network container:"$pg" -e DATABASE_URL -e LAB_START)
 docker run --rm "${common[@]}" lab:driver npm run db:migrate
 docker run --rm "${common[@]}" --memory=1536m lab:driver node --conditions=react-server --import tsx ops/combined/seed.mjs
 common+=(-v "$PWD/ops/combined:/lab:ro")
 docker run -d --name "$role" "${common[@]}" "${allocator[@]}" --memory=2g --memory-swap=2g --cpus=2 -e PORT=4176 -e CRON_SECRET -e FOOTBALL_API_KEY -e 'NODE_OPTIONS=--import=/lab/mock.mjs --import=/lab/meter.mjs' lab:"$role"
 if [[ $role == candidate ]];then
  docker run -d --name reader "${common[@]}" --memory=1536m --memory-swap=1536m --cpus=2 -e PORT=3000 -e NODE_OPTIONS=--import=/lab/meter.mjs lab:web
 fi
 sleep 3
 timeout 180 docker run --rm "${common[@]}" lab:driver node ops/combined/guides.mjs
 timeout 780 docker run --rm "${common[@]}" --memory=768m -e CRON_SECRET lab:driver node ops/combined/cycle.mjs "$role"
 test "$(docker inspect -f '{{.State.Running}} {{.RestartCount}} {{.State.OOMKilled}}' "$role")" = 'true 0 false'
 if [[ $role == old ]];then
  docker pause old
  docker pause pg-old
 fi
done
test "$(docker inspect -f '{{.State.Running}} {{.RestartCount}} {{.State.OOMKilled}}' reader)" = 'true 0 false'
for mode in prisma sql sql prisma;do
 timeout 160 docker run --rm "${common[@]}" --cpus=2 --memory=2g --memory-swap=2g lab:driver node --conditions=react-server --import tsx ops/combined/upsert.mjs "$mode"
done
