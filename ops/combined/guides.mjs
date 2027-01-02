import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const guides = JSON.parse(readFileSync('content/guides-football.json', 'utf8'));
const base = 'http://127.0.0.1:3000';
const sitemap = await (await fetch(base + '/sitemap.xml')).text();
assert.equal(guides.length, 181);
assert.equal(new Set(guides.map((g) => g.slug)).size, 181);
for (const { slug } of guides) {
  assert.match(slug, /^[a-z0-9-]+$/);
  const path = '/guides-football/' + slug;
  assert.ok(sitemap.includes(path + '</loc>'));
  const res = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(res.status, 200, slug);
  const html = await res.text();
  assert.match(html, /<h1[ >]/);
  assert.match(html, /<article[ >]/);
  assert.ok(html.includes('rel="canonical" href="https://proba-match.com' + path + '"'), slug);
  assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/);
}
console.log('GUIDES_PASS', guides.length);
