#!/usr/bin/env bash
# Deploy the public app from a reviewed commit while keeping the VPS Compose configuration.
set -Eeuo pipefail

cd /opt/proba-match/app
exec 9>/run/lock/proba-match-guides-deploy.lock
flock -n 9
revision=$(git rev-parse --verify "${1:?commit Git requis}^{commit}")
current=$(git rev-parse HEAD)
compose=(docker compose -f compose.production.yml)
"${compose[@]}" config --quiet
if ! git diff --quiet "$current" "$revision" -- prisma/schema.prisma prisma/migrations; then
  printf 'Le candidat change le schéma ou les migrations. Déploiement interrompu.\n' >&2
  exit 1
fi

container=$("${compose[@]}" ps -q app)
previous=$(docker inspect --format '{{.Image}}' "$container")
image=$(docker inspect --format '{{.Config.Image}}' "$container")
worker_container=$("${compose[@]}" ps -q worker)
previous_worker=$(docker inspect --format '{{.Image}}' "$worker_container")
worker_image=$(docker inspect --format '{{.Config.Image}}' "$worker_container")
candidate="proba-match-guides:${revision:0:12}"
build_dir=$(mktemp -d)
trap 'rm -rf -- "$build_dir"' EXIT
git archive "$revision" | tar -xf - -C "$build_dir"
guide_slugs=$(sed -n 's/^    "slug": "\([a-z0-9-]*\)",$/\1/p' "$build_dir/content/guides-football.json")
[[ -n "$guide_slugs" ]]
docker build --target runner --tag "$candidate" "$build_dir"

replace_app() {
  "${compose[@]}" up -d --no-deps --no-build --force-recreate app worker
}

invalidate_page_cache() {
  # HTML responses can outlive an app replacement. Purge only the page cache;
  # immutable static assets remain warm and are safe to keep.
  "${compose[@]}" exec -T cache sh -c 'find /var/cache/nginx/pages -type f -delete'
}

check_origin() {
  "${compose[@]}" exec -T app node - "$guide_slugs" <<'NODE'
const assert = require('node:assert/strict');
(async () => {
  const origin = 'http://127.0.0.1:3000';
  const check = async (path) => {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(12000) });
    assert.equal(response.status, 200, path);
    return response.text();
  };
  await check('/healthz.txt');
  const home = await check('/');
  assert.ok(home.includes('Installer Proba Match'), 'installation entry');
  const manifest = JSON.parse(await check('/manifest.webmanifest'));
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find((entry) => entry.sizes === size);
    assert.ok(icon, size);
    const response = await fetch(new URL(icon.src, origin), { signal: AbortSignal.timeout(12000) });
    assert.equal(response.status, 200, icon.src);
    assert.match(response.headers.get('content-type') ?? '', /^image\/png/);
    await response.body?.cancel();
  }
  const index = await check('/guides-football');
  const sitemap = await check('/sitemap.xml');
  for (const path of [
    '/resultats-football',
    '/calendrier-football',
    '/ligue-1',
    '/ligue-des-champions',
    '/statistiques-football',
    '/compositions-probables',
    '/mercato-football',
  ]) await check(path);
  const rss = await fetch(origin + '/rss.xml', { signal: AbortSignal.timeout(12000) });
  assert.equal(rss.status, 200, '/rss.xml');
  assert.match(rss.headers.get('content-type') ?? '', /application\/rss\+xml/i);
  assert.match(await rss.text(), /<item>/i);
  const slugs = process.argv[2].split('\n');
  for (const slug of slugs) {
    assert.ok(index.includes('href="/guides-football/' + slug + '"'), 'catalogue : ' + slug);
    assert.ok(sitemap.includes('<loc>https://proba-match.com/guides-football/' + slug + '</loc>'), slug);
  }
  await check('/guides-football/' + slugs.at(-1));
  const matchEntry = sitemap.match(/<loc>https:\/\/proba-match\.com(\/match\/[a-z0-9-]+)<\/loc>/);
  if (matchEntry) {
    const path = matchEntry[1];
    const match = await check(path);
    assert.ok(match.includes('rel="canonical" href="https://proba-match.com' + path + '"'), 'match canonical');
    assert.ok(match.includes('aria-label="Rubriques du match"'), 'match navigation');
    const statsPath = path + '?onglet=statistiques';
    assert.ok(match.includes('href="' + statsPath + '"'), 'server-rendered statistics link');
    const statistics = await check(statsPath);
    assert.ok(statistics.includes('Le match en chiffres'), 'server-rendered statistics view');
    const overview = await fetch(origin + path + '?onglet=apercu', {
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    assert.equal(overview.status, 308, 'overview redirect');
    assert.equal(new URL(overview.headers.get('location'), origin).pathname, path);
    await overview.body?.cancel();
    const image = await fetch(origin + path + '/opengraph-image', { signal: AbortSignal.timeout(12000) });
    assert.equal(image.status, 200, 'match sharing image');
    assert.match(image.headers.get('content-type') ?? '', /^image\/png/);
    const png = Buffer.from(await image.arrayBuffer());
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  } else {
    console.warn('Contrôle de fiche ignoré : aucun match indexable dans le sitemap.');
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
NODE
}

docker tag "$candidate" "$image"
docker tag "$candidate" "$worker_image"
if replace_app; then
  invalidate_page_cache
  for attempt in {1..15}; do
    if check_origin; then
      printf 'Version %s déployée, accueil, installation mobile, guides et sitemap vérifiés sur le conteneur.\n' "$revision"
      exit 0
    fi
    sleep 4
  done
fi
printf 'Contrôle de la nouvelle version en échec. Rétablissement de l’image précédente.\n' >&2
docker tag "$previous" "$image"
docker tag "$previous_worker" "$worker_image"
replace_app
exit 1
