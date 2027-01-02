#!/usr/bin/env bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
docker build -t lab:reader .
docker build --target builder -t lab:tools .
docker run -d --name pg --network none --memory=1g -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=proba_match_ci_matrix postgres:17
export DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix
for i in {1..40};do docker exec pg pg_isready -h 127.0.0.1 && break; sleep 1;done
common=(--network container:pg -e DATABASE_URL)
docker run --rm "${common[@]}" lab:tools npm run db:migrate
docker run --rm "${common[@]}" -v "$PWD/ops/compat14/produce.mjs:/app/produce.mjs:ro" lab:tools node --conditions=react-server --import tsx produce.mjs new
docker run -d --name reader "${common[@]}" --memory=2g --memory-swap=2g --cpus=2 -v "$PWD/ops/pressure/meter.mjs:/meter.mjs:ro" -e NODE_OPTIONS=--import=/meter.mjs lab:reader
report(){
 docker logs reader 2>&1 | grep '^METER ' || true
 docker inspect -f 'oom={{.State.OOMKilled}} running={{.State.Running}} restarts={{.RestartCount}}' reader
}
trap report EXIT
timeout 360 docker run --rm "${common[@]}" --memory=1g lab:tools node ops/pressure/load.mjs
test "$(docker inspect -f '{{.State.Running}} {{.RestartCount}} {{.State.OOMKilled}}' reader)" = 'true 0 false'
