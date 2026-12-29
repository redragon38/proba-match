set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
base=736f897961b6f2451932c9e5dd0575e3a7446d67
target=${1:?exact reviewed SHA required}
[[ "$target" =~ ^[a-f0-9]{40}$ ]]
umask 077
tool="$PWD/ops/next30.py"
result="$PWD/release-private"
test ! -e "$result"
command -v age
dir=$(mktemp -d)
approved=85b2bf1beb68e6636e5cdf399a08ce07dd541822
git fetch --depth=1 origin "$base" "$target" "$approved"
test "$(git diff --name-only "$approved" "$target")" = content/guides-football.json
git diff --exit-code "$base" "$target" -- package.json package-lock.json Dockerfile public ops/server-supervisor.mjs
python3 - "$base" "$target" <<'PY'
import json,subprocess,sys
def guides(ref):
 return json.loads(subprocess.check_output(['git','show',ref+':content/guides-football.json']))
old,new=map(guides,sys.argv[1:])
assert len(old)==156 and len(new)==161 and len({g['slug'] for g in new})==161
assert all(g in new for g in old)
assert all(g.get('publishedAt','').startswith('2026-12-30') for g in new if g not in old)
PY
for ref in "$base" "$target"; do
 mkdir "$dir/$ref"
 git archive "$ref" | (umask 022; tar -x -C "$dir/$ref")
 docker build --target runner -t "local:$ref" "$dir/$ref"
 docker run --rm --entrypoint sh "local:$ref" -ec '
 cd /app
 find . -path ./.next -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum
 find . -path ./.next -prune -o -type l -printf "%p %l\n" | LC_ALL=C sort
 ' > "$dir/$ref.files"
 echo "$ref"; wc -l "$dir/$ref.files"; sha256sum "$dir/$ref.files"
done
cid=$(docker create "local:$target")
umask 022
mkdir "$dir/stage"
docker cp "$cid:/app/.next" "$dir/stage/"
python3 - "$dir/stage/.next" <<'PY'
from pathlib import Path
import sys,os,json
root=Path(sys.argv[1])
links={}
for p in root.rglob('*'):
 if p.is_symlink():
  v=os.readlink(p)
  rel=str(p.relative_to(root))
  assert rel.startswith("node_modules/@prisma/client-") and v=="../../../node_modules/@prisma/client"
  links[rel]=v
 elif not (p.is_dir() or p.is_file()):raise ValueError('unexpected special file')
print('link count',len(links))
(root.parent.parent/'links.json').write_text(json.dumps(links))
PY
tar -C "$dir/stage" -czf "$dir/delta.tgz" .next
du -sB1 "$dir/stage" "$dir/delta.tgz"
stat -c %s "$dir/delta.tgz"
echo "outside differences $(comm -3 <(sort "$dir/$base.files") <(sort "$dir/$target.files") | wc -l)"
cmp "$dir/$base.files" "$dir/$target.files"
docker run --rm -i --network none --mount "type=bind,source=$dir/stage/.next,target=/app/.next,readonly" --mount "type=bind,source=$dir/links.json,target=/links.json,readonly" --entrypoint node "local:$base" - <<'JS'
const fs=require('fs')
for(const [k,v] of Object.entries(require('/links.json'))){
 const p='/app/.next/'+k
 if(fs.readlinkSync(p)!==v||!/^\/app\/(\.next|node_modules)\//.test(fs.realpathSync(p)))throw Error('unsafe link')
}
JS
test "$(sha256sum "$dir/$target.files" | cut -c1-64)" = 64c3f43f399e2ee4c8efec1c515db363f77f461d8e1ffda05091a0890613983f
check(){
 cd "$dir/$1"
 curl -fsS --retry 12 --retry-all-errors --retry-delay 1 http://localhost:18791/healthz.txt
 python3 scripts/check-guides.py http://localhost:18791 --all > "$dir/report"
 wc -l "$dir/report"
}
old=$(docker run -d -p 127.0.0.1:18791:3000 "local:$base")
check "$base"
docker stop "$old"
new=$(docker run -d --label "com.proba.web.revision=$target" -p 127.0.0.1:18791:3000 --mount "type=bind,source=$dir/stage/.next,target=/app/.next,readonly" "local:$base")
test "$(docker inspect -f '{{index .Config.Labels "com.proba.web.revision"}}' "$new")" = "$target"
check "$target"
test "$(docker exec "$new" id -u)" = 1001
test "$(docker inspect -f '{{(index .Mounts 0).RW}}' "$new")" = false
docker stop "$new"
docker start "$old"
check "$base"
echo REAL-MOUNT-PASS
umask 077
mkdir "$result"
cd "$result"
python3 "$tool" pack-ci "$dir/delta.tgz" "$target"

