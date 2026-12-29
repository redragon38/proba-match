set -euo pipefail
test "$GITHUB_ACTIONS" = true
cd cache
echo '0a829fcb7d78f9a259aa2c101efca4c3524005bc22902d94f683df966ec12596  ops/cache30.py' | sha256sum -c -
echo 'e9bb5746c43c5cdf6eac8b1e8596aca96905249cbc889df3554af2d0c9b1b15d  ../web/ops/next30.py' | sha256sum -c -
echo '097d9b0dc74f6b4e33bcd516a51c934d99585fad862efa194b0748c53f28a5ae  ../web/ops/build-next30.sh' | sha256sum -c -
bash -n ../web/ops/build-next30.sh
sudo apt-get update -qq
sudo apt-get install -qq -y age
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 1 -subj '/CN=proba-match.com' -addext 'subjectAltName=DNS:proba-match.com,DNS:www.proba-match.com' 2>/dev/null
sed -i '/com {$/a\ tls /cert.pem /key.pem' Caddyfile
echo 'server { listen 3000; location / {return 200 "ok";} location /unknown {return 404;} }' > origin.conf
docker network create app_default
docker volume create app_nginx-cache
docker pull nginx:1.29-alpine
launch(){
  local n=$1;shift
  docker run -d --network app_default --network-alias "$n" --name "app-$n-1" --restart unless-stopped "$@"
}
for s in app worker; do
 launch "$s" --health-interval=2s --health-cmd='wget -qO- http://127.0.0.1:3000/' -v "$PWD/origin.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.29-alpine
done
launch scheduler nginx:1.29-alpine sleep 600
launch cache --log-driver=json-file --health-interval=2s --health-cmd='wget -qO- http://127.0.0.1:8080/healthz.txt' -v "$PWD/ops/nginx.conf:/etc/nginx/nginx.conf:ro" -v app_nginx-cache:/var/cache/nginx nginx:1.29-alpine
launch caddy -p 127.0.0.1:443:443 -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/cert.pem:/cert.pem:ro" -v "$PWD/key.pem:/key.pem:ro" caddy:2.10-alpine
sleep 6
sudo env CURL_CA_BUNDLE="$PWD/cert.pem" python3 - <<'PY'
import os,sys,subprocess,json,stat,tarfile
from pathlib import Path
sys.path[:0]=['ops','../web/ops']
import cache30 as c,next30 as w
os.umask(0o077)
c.root=Path.cwd()
c.path=c.root/'Caddyfile'
for k in c.configs:c.configs[k]=c.sha((c.root/k).read_bytes())
for k in c.pins:c.pins[k]=c.docker('inspect','-f','{{.Image}}','app-'+k+'-1')[7:]
orig=c.path.read_bytes()
c.target=c.sha(orig.replace(b'reverse_proxy cache:8080',b'reverse_proxy pm-cache30:8080'))
def stamp():
 st=c.path.stat()
 return st.st_ino,st.st_mode,st.st_uid,st.st_gid
def reject(fn):
 try:fn()
 except ValueError:return
 raise RuntimeError('missing refusal')
def http():
 for path,code in [('/healthz.txt','200'),('/unknown','404')]:
  v=subprocess.check_output(['curl','-q','--noproxy','*','--resolve','proba-match.com:443:127.0.0.1','-sS','-o','/dev/null','-w','%{http_code}','https://proba-match.com'+path],text=True)
  assert v==code
st=stamp()
info=c.check()
reject(lambda:c.budget(2319,2000))
reject(lambda:c.budget(2505,1407))
reject(lambda:c.stage('invalid'))
http()
c.stage(info[0])
c.ready()
assert st==stamp() and c.path.read_bytes()==orig and (c.state/'before').read_bytes()==orig
assert stat.S_IMODE((c.state/'before').stat().st_mode)==0o600
print('STAGE-ISOLATED')
reload=c.reload_edge
def fail(cid):
 reload(cid)
 if c.sha(c.path.read_bytes())==c.target:raise ValueError('simulated post-switch failure')
c.reload_edge=fail
reject(lambda:c.cutover(False))
assert c.path.read_bytes()==orig and stamp()==st
http()
c.reload_edge=reload
c.cutover(False)
http()
assert stamp()==st and c.sha(c.path.read_bytes())==c.target
c.cutover(True)
http()
assert c.path.read_bytes()==orig and st==stamp()
assert c.check((c.state/'green').read_text())==info
print('ROLLBACK-IDENTITIES-PASS')
p=Path('/opt/proba-match/web-20261228')
(p/'tools/usr/bin').mkdir(parents=True)
subprocess.run(['cp','/usr/bin/age',p/'tools/usr/bin/age'],check=True)
key=p/'recipient.key'
subprocess.run(['age-keygen','-o',key],stderr=subprocess.DEVNULL,check=True)
pub=subprocess.check_output(['age-keygen','-y',key],text=True).strip()
d=Path('/root/delta-test');d.mkdir()
r=d/'.next'
for f in ('static','server','node_modules/@prisma'):(r/f).mkdir(parents=True)
(r/'BUILD_ID').write_text('isolated-next')
(r/'node_modules/@prisma/client-1234567890abcdef').symlink_to('../../../node_modules/@prisma/client')
a=d/'a.tgz'
with tarfile.open(a,'w:gz') as t:t.add(r,arcname='.next')
cipher=d/'delta.age'
subprocess.run(['age','-r',pub,'-o',cipher,a],check=True)
meta=d/'release.json'
rev='1'*40
w.write(meta,w.manifest(a,cipher,rev))
reject(lambda:w.stage(d,rev,'f'*64))
w.stage(d,rev,w.digest(meta))
assert (d/'payload/.next/BUILD_ID').read_text()=='isolated-next'
assert json.loads((d/'web.json').read_text())['services']['app']['volumes'][0]['read_only']
assert (d/'payload/.next').stat().st_mode&0o777==0o755
print('DELTA-AGE-PASS')
PY