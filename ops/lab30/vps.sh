set -euo pipefail
cd ops/lab30
cat > compose.yaml <<'EOF'
services:
  app:
    image: nginx:1.29-alpine
    volumes: ["./origin.conf:/etc/nginx/conf.d/default.conf:ro"]
  cache:
    image: nginx:1.29-alpine
    logging:
      driver: json-file
    volumes: ["./compact.conf:/etc/nginx/nginx.conf:ro"]
  green:
    mem_limit: 256m
    memswap_limit: 256m
    tmpfs: ["/var/cache/nginx:size=128m,mode=0755"]
    networks:
      default:
        aliases: [pm-cache30]
    image: nginx:1.29-alpine
    volumes: ["./compact.conf:/etc/nginx/nginx.conf:ro"]
  edge:
    image: caddy:2.10-alpine
    ports: ["127.0.0.1:18888:80"]
    volumes: ["./edge/Caddyfile:/etc/caddy/Caddyfile:ro"]
EOF
echo 'server {listen 3000; location / {return 200 "ready";} location /missing {return 404;} }' > origin.conf
sed -i 's/max_size=512m/max_size=56m min_free=24m/;s/max_size=256m/max_size=24m min_free=24m/' compact.conf
mkdir edge
printf ':80 {\n reverse_proxy cache:8080\n}\n' > edge/Caddyfile
sed 's/^  cache:/  green:/' rotation.yaml > green.yaml
dc(){ docker compose -f compose.yaml -f green.yaml "$@"; }
dc config -q
dc up -d
dc exec -T green nginx -t
url=http://127.0.0.1:18888
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 "$url/healthz.txt" | grep -q ready
old=$(dc ps -q cache)
sudo mkdir -m 700 /root/proba-private-logs
if sudo python3 archive.py "$old"; then exit 1; fi
switch(){
 printf ':80 {\n reverse_proxy %s:8080\n}\n' "$1" > edge/Caddyfile
 dc exec -T edge caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
 curl -fsS "$url/match/fixture?q=ignoreMe" | grep -q ready
}
(for i in {1..150}; do curl -fsS --max-time 3 "$url/healthz.txt" | grep -q ready; sleep .03; done) &
probe=$!
switch pm-cache30
test "$(curl -s -o /dev/null -w '%{http_code}' "$url/missing")" = 404
switch cache
switch pm-cache30
wait "$probe"
dc exec -T green df -k /var/cache/nginx | grep 131072
dc restart edge
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 "$url/match/restarted" | grep -q ready
echo PERSISTENCE-PASS
dc logs --no-log-prefix green > check.log
grep ' match 200 ' check.log
grep ' other 404 ' check.log
! grep -E 'ignoreMe| health 200 ' check.log || exit 1
docker inspect -f '{{json .HostConfig.LogConfig}}' "$(dc ps -q green)" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["Type"]=="json-file" and d["Config"]["max-size"]=="10m" and d["Config"]["max-file"]=="5" and d["Config"]["compress"]=="true"'
dc stop -t 60 cache
sudo python3 archive.py "$old"
sudo gzip -t "/root/proba-private-logs/$old.json.gz"
dc start cache
sleep 2
switch cache
echo PASS
# Isolated synthetic logger. Force a real rollover without touching the cache.
logger=$(docker run -d --log-driver json-file --log-opt max-size=10m --log-opt max-file=5 --log-opt compress=true nginx:1.29-alpine sh -c 'yes "synthetic test line 0123456789" | head -n 140000; echo END-OF-TEST')
test "$(docker wait "$logger")" = 0
file=$(docker inspect -f '{{.LogPath}}' "$logger")
sudo gzip -t "$file.1.gz"
docker logs --tail 1 "$logger" | grep -q END-OF-TEST
echo ROTATION-PASS
