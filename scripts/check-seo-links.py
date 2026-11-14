"""Check additional HTML destinations discovered in the sitemap crawl."""
import concurrent.futures
import json
from pathlib import Path
import runpy

OUT = Path('artifacts/seo-2026-11-13')
crawl = runpy.run_path('scripts/crawl-seo.py', run_name='seo_crawler')['crawl']
summary = json.loads((OUT/'summary.json').read_text())
urls = [u for u in summary['additionalInternalPaths'] if not u.endswith('/calendrier')]
target = OUT/'links-extra.jsonl'
done = {json.loads(line)['url'] for line in target.read_text().splitlines()} if target.exists() else set()
print(f'{len(urls)} additional HTML destinations; {len(done)} checked', flush=True)
with target.open('a') as output, concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for i, row in enumerate(pool.map(crawl, [u for u in urls if u not in done]),1):
        output.write(json.dumps(row,ensure_ascii=False)+'\n'); output.flush()
        if i % 100 == 0: print(f'{i+len(done)}/{len(urls)}',flush=True)
