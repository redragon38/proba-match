# Only synthetic data in disposable Actions runner. Never run on the VPS.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
work=$(mktemp -d)
cp ops/server-supervisor.mjs "$work"
cd "$work"
mkdir pages
echo '{"private":true}' > package.json
echo "module.exports={output:'standalone',experimental:{cpus:1}}" > next.config.js
cat > Dockerfile <<'EOF'
FROM node:24-bookworm-slim
WORKDIR /app
RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs nextjs
COPY --chown=1001:1001 .next/standalone/ ./
COPY --chown=1001:1001 .next/static/ .next/static/
COPY --chown=1001:1001 server-supervisor.mjs ./
USER nextjs
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
CMD ["node","server-supervisor.mjs"]
EOF
docker pull node:24-bookworm-slim
nodebox(){ docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -e NEXT_TELEMETRY_DISABLED=1 -v "$PWD:/app" -w /app node:24-bookworm-slim "$@"; }
nodebox npm i --no-fund --no-audit next@16.3.8 react@19 react-dom@19
build(){
 echo "export default function Page(){return <main>$1</main>} export async function getServerSideProps(){return {props:{}}}" > pages/index.js
 nodebox node_modules/.bin/next build --webpack
 cp -a .next/static .next/standalone/.next/static
}
build BEFORE
docker build -t lab-web:old .
base=$(docker image inspect -f '{{.Id}}' lab-web:old)
fingerprint(){ (cd .next/standalone; find . -path './.next' -prune -o -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum); }
old=$(fingerprint)
probe(){
 local id=$1 expected=$2
 test "$(docker inspect -f '{{.Image}}' "$id")" = "$base"
 test "$(docker exec "$id" id -u)" = 1001
 curl -fsS --retry 10 --retry-delay 1 --retry-all-errors http://127.0.0.1:18791/ | grep -q "<main>$expected</main>"
 test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18791/unknown)" = 404
}
before=$(docker run -d -p 127.0.0.1:18791:3000 "$base")
probe "$before" BEFORE
docker stop "$before"
build AFTER
test "$old" = "$(fingerprint)"
test -z "$(find .next/standalone/.next ! -type f ! -type d -print -quit)"
tar -C .next/standalone -czf delta.tgz .next
sha256sum delta.tgz > expected
sha256sum -c expected
mkdir staged
tar -C staged -xzf delta.tgz
diff -qr staged/.next .next/standalone/.next
du -sk staged delta.tgz
after=$(docker run -d -p 127.0.0.1:18791:3000 --mount "type=bind,source=$PWD/staged/.next,target=/app/.next,readonly" "$base")
probe "$after" AFTER
test "$(docker inspect -f '{{(index .Mounts 0).RW}}' "$after")" = false
if docker exec "$after" touch /app/.next/write-test; then exit 1; fi
docker stop "$after"
docker start "$before"
probe "$before" BEFORE
echo WEB-ROLLBACK-PASS
