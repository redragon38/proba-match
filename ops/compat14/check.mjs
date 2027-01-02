import assert from 'node:assert/strict';
const [producer, reader] = process.argv.slice(2);
const base = 'http://127.0.0.1:3000';
for (let i = 0; i < 60; i++) {
  if (
    await fetch(base + '/healthz.txt')
      .then((r) => r.ok)
      .catch(() => false)
  )
    break;
  await new Promise((r) => setTimeout(r, 500));
}
const res = await fetch(base + '/api/live?ids=123');
assert.equal(res.status, 200);
const { matches } = await res.json();
assert.equal(matches.length, 1);
const expected = producer === 'old' ? null : 1;
assert.equal(matches[0].homeScore, expected);
if (expected === null) assert.equal(matches[0].liveUnconfirmed, true);
for (const path of [
  '/', '/matchs',
  '/match/123',
  '/competition/test-league-61',
  '/bilan-predictions',
  '/sitemap.xml',
]) {
  const r = await fetch(base + path);
  assert.equal(r.status, 200, path);
  const text = await r.text();
  console.log('BYTES', producer, reader, path, Buffer.byteLength(text));
  if (path === '/sitemap.xml') {
    const n = (text.match(/<loc>[^<]*\/guides-football\//g) || []).length;
    assert.equal(n, 181);
  } else {
    assert.match(text, /<h1[ >]/);
    if (reader === 'new' && path.startsWith('/competition/'))
      assert.match(text, /Couverture des données de la saison/);
    if (reader === 'new' && path === '/bilan-predictions')
      assert.match(text, /Aucune prédiction initiale enregistrée/);
  }
}
assert.equal((await fetch(base + '/match/missing-fixture-xyz')).status, 404);
console.log('READER_PASS', producer, reader, expected);
