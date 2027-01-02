from oom import identify

services = {'a'*64:'app', 'b'*64:'worker'}
def event(c):
    return {'_BOOT_ID':'fixture', '__MONOTONIC_TIMESTAMP':'60000000',
            'MESSAGE': 'oom-kill:task_memcg=/system.slice/docker-'+c*64+'.scope,task=next-server,pid=42,uid=1'}
def test(rows):
    return identify(rows, services, 42, 60)

assert test([event('a')]) == 'app'
assert test([event('b')]) == 'worker'
assert test([event('c')]) == 'unknown-container'
assert test([]) == 'unknown-no-event'
assert test([event('a'),event('b')]) == 'unknown-ambiguous'
assert test([{**event('a'), '__MONOTONIC_TIMESTAMP':'55000000'}]) == 'unknown-no-event'
assert test([{**event('a'), 'MESSAGE':event('a')['MESSAGE'].replace('42','420')}]) == 'unknown-no-event'
print('7 attribution fixtures passed')
