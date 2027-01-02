import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const articles = JSON.parse(readFileSync('/tmp/catalogue.json', 'utf8'));
const base = 'http://127.0.0.1:3000';
const sitemap = await (await fetch(base + '/sitemap.xml')).text();
assert.equal(articles.length, 181);
assert.equal(new Set(articles.map(g => g.slug)).size, 181);
for (const {slug, source} of articles) {
  assert.match(slug, /^[a-z0-9-]+$/);
  const path = '/guides-football/' + slug;
  assert.ok(sitemap.includes(path + '</loc>'));
  const response = await fetch(base + path, {redirect: 'manual', signal: AbortSignal.timeout(15000)});
  assert.equal(response.status, 200, slug);
  assert.doesNotMatch(response.headers.get('x-robots-tag') ?? '', /noindex|none/i);
  const html = await response.text();
  assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1, slug);
  assert.ok(/<h1[^>]*>[^<]+<\/h1>/.test(html), slug);
  assert.ok(html.includes('rel="canonical" href="https://proba-match.com'+path+'"'), slug);
  assert.ok(!/<meta name="robots" content="[^"]*(noindex|none)/i.test(html), slug);
  assert.ok(source.url.startsWith('https://'));
  const box = html.split('class="article-source"')[1]?.split('</div>')[0];
  assert.ok(box?.replaceAll('&amp;', '&').includes('href="'+source.url+'"'), slug);
}
console.log('GUIDES_PASS', articles.length);
