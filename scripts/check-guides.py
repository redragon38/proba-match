import json,sys,re,html,urllib.request,urllib.error,xml.etree.ElementTree as ET
base=sys.argv[1].rstrip('/')
origin='https://proba-match.com'
def get(path):
 with urllib.request.urlopen(base+path,timeout=25) as r:
  assert r.status==200 and r.url==base+path,path
  assert 'noindex' not in r.headers.get('X-Robots-Tag','').lower()
  return r.read().decode()
def visible(s):
 return ' '.join(html.unescape(re.sub('<[^>]*>',' ',re.sub('<script.*?</script>','',s,flags=re.S))).split())
hub='/guides-football'
assert 'href="'+hub+'"' in get('/')
catalog=get(hub)
urls=[e.text for e in ET.fromstring(get('/sitemap.xml')).findall('.//{*}loc')]
assert urls.count(origin+hub)==1
guides=json.load(open('content/guides-football.json'))
for g in guides:
 path=hub+'/'+g['slug']
 assert 'href="'+path+'"' in catalog and urls.count(origin+path)==1,path
 if '--all' not in sys.argv and not any(k in path for k in ['bondues','ligue-champions-j6-decembre-2026','treve-hivernale-ligue-1-decembre-2026','france-maroc-feminines-sochaux']): continue
 page=get(path)
 assert page.count('<h1')==1 and 'rel="canonical" href="'+origin+path+'"' in page,path
 assert 'noindex' not in page.lower(),path
 assert ' '.join(g['intro'].split()) in visible(page),path
 assert g['source']['url'] in html.unescape(page),path
 print('OK',path,flush=True)
try: get(hub+'/inexistant-test-404')
except urllib.error.HTTPError as e: assert e.code==404
else: raise AssertionError('soft 404')
print('OK catalogue, sitemap, 404')
