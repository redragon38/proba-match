"""Read-only collector. Inputs are decimal PID:monotonic_seconds from the console."""
import json
import re
import subprocess
import sys
from pathlib import Path


def read(*args):
    return subprocess.run(args, timeout=12, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, env={
                              'PATH': '/usr/bin:/bin', 'LC_ALL': 'C',
                              'DOCKER_HOST': 'unix:///var/run/docker.sock'}).stdout


def identify(rows, containers, pid, uptime):
    # Same kernel event, not the cgroup of a later process reusing that PID.
    hits = []
    for r in rows:
        msg = r.get('MESSAGE', '')
        if not isinstance(msg, str) or not re.search(
                rf'oom-kill:.*\btask=next-server[^,]*,pid={pid}(?:,|$)', msg):
            continue
        if abs(int(r['__MONOTONIC_TIMESTAMP']) / 1e6 - uptime) > 2:
            continue
        cg = re.search(r'\btask_memcg=[^,]*/(?:docker-|docker/)([a-f0-9]{64})(?:\.scope)?(?:,|$)', msg)
        hits.append((r['_BOOT_ID'], containers.get(cg[1]) if cg else None))
    if not hits:
        return 'unknown-no-event'
    if len(hits) != 1:
        return 'unknown-ambiguous'
    return hits[0][1] or 'unknown-container'


def collect(args):
    if len(args) != 3 or not all(re.fullmatch(r'[1-9]\d{0,7}:\d{1,10}\.\d{1,6}', a) for a in args):
        raise ValueError()
    services = {}
    stats = {}
    for role in ('app', 'worker'):
        name = 'app-' + role + '-1'
        def inspect():
            return read('docker', 'inspect', '--type=container', '-f',
                        '{{.Id}} {{.State.Pid}} {{.RestartCount}} {{.State.OOMKilled}} {{index .Config.Labels "com.docker.compose.service"}}',
                        name).split()
        before = inspect()
        cid, pid, count, killed, service = before
        if service != role or not re.fullmatch('[a-f0-9]{64}', cid):
            raise ValueError()
        services[cid] = role
        stats[role] = dict(restarts=int(count), lastOOM=killed == 'true')
        for sub in ('system.slice/docker-' + cid + '.scope', 'docker/' + cid):
            p = Path('/sys/fs/cgroup') / sub
            if (p / 'memory.events').is_file() and pid in (p / 'cgroup.procs').read_text().split():
                stats[role]['currentMiB'] = int((p / 'memory.current').read_text()) // 1048576
                for line in (p / 'memory.events').read_text().splitlines():
                    key, val = line.split()
                    if key in ('oom', 'oom_kill', 'max'):
                        stats[role][key] = int(val)
        if before != inspect():
            raise ValueError()
    raw = read('journalctl', '--no-pager', '--quiet', '_TRANSPORT=kernel',
               '--grep=oom-kill:', '--output=json', '--output-fields=MESSAGE',
               '--lines=256')
    rows = [json.loads(line) for line in raw.splitlines()]
    return dict(events=[identify(rows, services, int(a), float(b))
                        for a, b in (item.split(':') for item in args)],
                window=len(rows), current=stats)


if __name__ == '__main__':
    try:
        print(json.dumps(collect(sys.argv[1:])))
    except Exception:
        print('{"status":"unknown-unavailable"}')
        sys.exit(1)
