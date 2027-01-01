"""Offline fixtures only. No connections, provisioning or service actions."""
from pathlib import Path
from unittest.mock import patch
import copy, tempfile, time, statistics, os, subprocess
import adapter as a
import receiver as r

def reject(fn):
    try:fn()
    except ValueError:return
    raise AssertionError('unexpected approval')

url='https://release-assets.githubusercontent.com/github-production-release-asset/123/abc-123?sig=abc%20'
assert a.distribution(url)==url
for bad in [url.replace('https','http'),url.replace('.com','.com.evil'),url.replace('.com','.com:443'),
            url.replace('.com','.com@evil'),url+'#fragment',url+'\n',url+'"',url.replace('/123/','/../')]:
    reject(lambda:a.distribution(bad))

with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp)
    a.ROOT=d
    calls=[]
    def curl(cmd,**kw):
        calls.append(kw['input'])
        assert '--location' not in cmd
        kw['stdout'].write(b'abc')
        return subprocess.CompletedProcess(cmd,0,stderr=(b'302 '+url.encode() if len(calls)==1 else b'200 '))
    with patch.object(subprocess,'run',curl):
        assert a.fetch('ticket',4)==b'abc' and len(calls)==2
        calls.clear()
        url='https://evil.invalid/'
        reject(lambda:a.fetch('ticket',4))
        assert len(calls)==1
    cfg={'services':{'app':{'labels':{'key':'value'},'volumes':[dict(type='bind',target='/app/.next',source='/old',read_only=True)]},'worker':{'env':'same'}}}
    def norm(c):return a.normalized(copy.deepcopy(c),{'key':'value'},'/old')
    before=norm(cfg)
    cfg['services']['worker']['env']='changed'
    assert norm(cfg)!=before
    cfg['services']['app']['volumes'][0]['read_only']=False
    reject(lambda:norm(cfg))
    with patch.object(time,'time',return_value=145):
        t=dict(ovh='clear',observed=100,issued=101,expires=200)
        r.fresh(t)
    with patch.object(time,'time',return_value=145.01):
        reject(lambda:r.fresh(t))
    print('PASS redirects, Compose normalization, clock boundary')
    for i in range(1024):(d/str(i)).write_bytes(bytes(12288))
    # Benchmark with synthetic root ownership and private ancestor modes.
    real=Path.lstat
    def fixture_stat(p):
        fields=list(real(p))
        fields[4]=0
        fields[0]&=~0o022
        return os.stat_result(fields)
    with patch.object(Path,'lstat',fixture_stat):
        samples=[]
        for i in range(11):
            start=time.perf_counter()
            cpu=time.process_time()
            h=a.fingerprint(d)
            samples.append((time.perf_counter()-start,time.process_time()-cpu))
        print('12 MiB 1024 files median wall/cpu ms',*[round(statistics.median(x)*1000,2) for x in zip(*samples)])

from contextlib import ExitStack
with ExitStack() as st:
    def mock(k,**kw):return st.enter_context(patch.object(a,k,**kw))
    mock('obj',return_value=dict(current='a'*40,pending='b'*40,seq=7))
    mock('plan',return_value=(['docker','compose'],'identical'))
    mock('probe',return_value={})
    mock('clear')
    mock('sha',return_value='hash')
    st.enter_context(patch.object(r,'authorize',return_value=dict(t,target='b'*40,manifest='hash')))
    st.enter_context(patch.object(r,'gate'))
    up=st.enter_context(patch.object(subprocess,'run'))
    with patch.object(time,'time',return_value=146):
        reject(lambda:a.compose('b'*40))
        up.assert_not_called()
    with patch.object(time,'time',return_value=144):
        a.compose('b'*40)
        up.assert_called_once()
        assert up.call_args.args[0][-1]=='app'
        for k,v in a.context().items():assert up.call_args.kwargs[k]==v
    print('PASS last-moment expiration, app-only invocation context (mock)')
