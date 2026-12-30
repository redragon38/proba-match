"""In-process aggregate. Input only status and path without query from trusted adapter."""
from collections import Counter

class Monitor:
    def __init__(self,pages,current,previous):
        self.known={}
        self.counts=Counter()
        for family,paths in [('previous',previous),('current',current),('page',pages)]:
            for p in paths:
                if not p.startswith('/') or '?' in p or '#' in p or p.startswith('/api/'):
                    raise ValueError('inventory')
                if family=='page' and p.startswith('/_next/'):
                    raise ValueError('inventory')
                if family!='page' and not p.startswith('/_next/static/'):
                    raise ValueError('inventory')
                self.known[p]=family

    def record(self,status,path):
        if status!=404:return
        family='other'
        if isinstance(path,str) and len(path)<=2048 and '?' not in path and '#' not in path:
            family=self.known.get(path,'other')
        self.counts[family]+=1

    def report(self):
        return dict(self.counts)
