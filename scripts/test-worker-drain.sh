#!/bin/bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
# All application and PostgreSQL processes share a loopback-only network.
docker build -f Dockerfile.worker --target build -t local:fixture .
docker build -f Dockerfile.worker -t local:worker .
docker run -d --network none --name pg -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=proba_match_ci_drain postgres:17
export DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_drain
export CRON_SECRET
CRON_SECRET=$(openssl rand -hex 25)
sql(){ docker exec pg psql -U postgres -d proba_match_ci_drain -Atqc "$1"; }
for _ in {1..30}; do docker exec pg pg_isready -h 127.0.0.1 && break; sleep 1; done
fixture(){ docker run --rm --network container:pg -e DATABASE_URL local:fixture "$@"; }
fixture npm run db:migrate
fixture npm run test:seed
docker run -d --network container:pg --name worker -e DATABASE_URL -e CRON_SECRET -e FOOTBALL_SCHEDULER=cron local:worker
waitlog(){
  for _ in {1..30}; do
    if docker logs worker 2>&1 | grep -F "$1" >/dev/null; then return; fi
    sleep 1
  done
  docker logs worker
  return 1
}
waitlog '"mode":"open"'
call(){
  docker exec worker node -e '
    const [url,code,auth]=process.argv.slice(1)
    fetch("http://localhost:3000"+url,{headers:auth==="yes"?{authorization:"Bearer "+process.env.CRON_SECRET}:{}}).then(async r=>{
      if(r.status!==Number(code))throw Error("unexpected "+r.status)
      if(code==="200"&&(await r.json()).predictions!=="published")throw Error("not published")
    })' "$@"
}
call /api/cron/predictions 401 no
call /api/admin/sync 404 no
call /api/cron/unknown 405 yes
docker kill -s USR2 worker
waitlog '"mode":"held"'
call /api/cron/predictions 503 yes
docker kill -s HUP worker
call /api/cron/predictions 401 no
# Block inside the prediction transaction. Hold the lock until the test releases it.
coproc HOLDER { docker exec -i pg psql -U postgres -d proba_match_ci_drain -Atq -v ON_ERROR_STOP=1; }
printf '%s\n' 'BEGIN; LOCK TABLE "Prediction" IN ACCESS EXCLUSIVE MODE; SELECT 12345;' >&"${HOLDER[1]}"
read -r -t 15 locked <&"${HOLDER[0]}"
test "$locked" = 12345
docker run --rm --network container:pg -e CRON_SECRET --entrypoint node local:worker -e '
fetch("http://127.0.0.1:3000/api/cron/predictions",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}}).then(async r=>{
  if(!r.ok || (await r.json()).predictions!=="published")throw Error("prediction response")
  console.log("ADMITTED_RESPONSE_OK")
})' &
pending=$!
for _ in {1..30}; do
  blocked=$(sql "select count(*) from pg_stat_activity where wait_event_type='Lock' and xact_start is not null")
  if test "$blocked" -gt 0; then break; fi
  sleep 1
done
test "$blocked" -gt 0
docker kill -s TERM worker
waitlog '"mode":"closing","active":1'
docker kill -s TERM worker
docker kill -s HUP worker
call /api/cron/predictions 503 yes
sleep 11
test "$(docker inspect -f '{{.State.Running}}' worker)" = true
printf 'COMMIT;\n' >&"${HOLDER[1]}"
wait "$pending"
test "$(timeout 60 docker wait worker)" = 0
test "$(docker logs worker 2>&1 | grep -c '^WORKER_DRAIN_COMPLETE$')" = 1
test "$(docker inspect -f '{{.State.OOMKilled}}' worker)" = false
echo 'DRAIN_DB_DOCKER_PASS'
