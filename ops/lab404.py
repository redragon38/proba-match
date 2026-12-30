"""Offline only. Never reads traffic or writes production config."""
import http.client, http.server, threading, subprocess, time, json, re, os
from pathlib import Path
from collections import Counter
from unittest.mock import patch
import pilot559 as guard, pilot, test_pilot_guard

def adapter(pages,current,previous):
    groups={'page':set(pages),'current':set(current),'previous':set(previous)-set(current)}
    rows=['map "$request_method:$request_uri" $bucket {','default other;']
    for label,keys in groups.items():
        for k in keys:
            if not re.fullmatch(r'/[a-zA-Z0-9._/-]*(?:\?page=[1-9][0-9]*)?',k) or '//' in k or '/.' in k:
                raise ValueError('inventory')
            if label=='page':
                if k.startswith(('/api/','/_next/')):raise ValueError('reserved')
            elif not k.startswith('/_next/static/') or '?' in k:raise ValueError('asset')
        # Case-sensitive and anchored. Do not normalize escapes, slash or query.
        keys=sorted(keys)
        for i in range(0,len(keys),32):
            alternatives='|'.join(k.replace('.','[.]').replace('?','[?]') for k in keys[i:i+32])
            rule='~^GET:(?:'+alternatives+')$ '+label+';'
            if len(rule)>3900:raise ValueError('split batch')
            rows.append(rule)
    rows.extend(['}','map $status $miss { default 0; 404 1; }',"log_format safe '$bucket';"])
    return '\n'.join(rows)

class Origin(http.server.BaseHTTPRequestHandler):
    calls=0
    def log_message(self,*args):pass
    def do_GET(self):
        Origin.calls+=1
        ok=self.path=='/ok'
        self.send_response(200 if ok else 404)
        self.send_header('Content-Length','2')
        self.end_headers()
        self.wfile.write(b'ok' if ok else b'no')

def run(conf,paths):
    log=Path('/tmp/classes')
    if log.exists():log.unlink()
    cfg=Path('/tmp/nginx.conf')
    cfg.write_text("""daemon off;
master_process off;
error_log /dev/null emerg;
pid /tmp/lab.pid;
events {}
http {
access_log off;
client_body_temp_path /tmp/body;
proxy_temp_path /tmp/proxy;
fastcgi_temp_path /tmp/f;
uwsgi_temp_path /tmp/u;
scgi_temp_path /tmp/s;
proxy_cache_path /tmp/cache%d keys_zone=lab:1m;
%s
server {
listen 127.0.0.1:18081;
%s
location / {
proxy_pass http://127.0.0.1:18082;
proxy_cache lab;
proxy_cache_valid 200 60s;
add_header X-Test $upstream_cache_status always;
}
}
}"""%(time.monotonic_ns(),conf,'access_log /tmp/classes safe if=$miss;' if conf else ''))
    p=subprocess.Popen(['nginx','-c',str(cfg)])
    try:
        time.sleep(.25)
        assert p.poll() is None
        n=Origin.calls
        start=time.monotonic()
        out=[]
        for path in paths:
            c=http.client.HTTPConnection('127.0.0.1',18081,timeout=2)
            c.request('GET',path,headers={'Referer':'https://example.invalid/private','Authorization':'test'})
            r=c.getresponse()
            out.append((r.status,r.getheader('X-Test'),r.read()))
            c.close()
        print('adapter',bool(conf),'requests',len(paths),'ms',round(1000*(time.monotonic()-start)),'origin',Origin.calls-n)
        return out,Origin.calls-n
    finally:
        p.terminate()
        p.wait(timeout=5)

if __name__=='__main__':
    assert Path('/.dockerenv').exists() and os.environ.get('FIXTURE')=='yes'
    test_pilot_guard.m=guard
    case=test_pilot_guard.Permit()
    case.test_window()
    data=case.measure()
    with patch.object(Path,'read_text',return_value=json.dumps(guard.attest(data,'OVH-CLEAR'))):
        for age,ok in [(-1,False),(0,True),(300,True),(301,False)]:
            with patch('time.time',return_value=data['utc']+age):
                assert pilot.permitted(Path('unused'))==ok
    print('PASS window and expiry')
    origin=http.server.HTTPServer(('127.0.0.1',18082),Origin)
    threading.Thread(target=origin.serve_forever,daemon=True).start()
    page='/guides-football?page=2'
    asset='/_next/static/A.js'
    old='/_next/static/old.css'
    conf=adapter([page]+['/match/test-'+str(i) for i in range(7595)],[asset],[asset,old])
    paths=['/ok','/ok',page,asset,old,'/match/test-7594','/match/test-7594/','/MATCH/test-7594','/match/%74est-7594',page+'&extra=1',asset.lower(),'/api/private','/unknown?private=1']*40
    before=run('',paths)
    after=run(conf,paths)
    assert before==after and before[0][1][1]=='HIT'
    log=Path('/tmp/classes')
    assert Counter(log.read_text().splitlines())==dict(page=80,current=40,previous=40,other=280)
    print('PASS cache parity, 440 classes, config bytes',len(conf),'output bytes',log.stat().st_size)
    assert run('',paths)==before and not log.exists()
    print('PASS rollback')
