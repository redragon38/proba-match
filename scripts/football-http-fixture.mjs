// Only preloaded by the disposable PostgreSQL integration server.
const original = globalThis.fetch;
let firstListing = true;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return original(input, options);
  if (url.origin === 'https://www.fotmob.com' && url.pathname === '/api/data/matches' &&
      /^\d{8}$/.test(url.searchParams.get('date') ?? '')) {
    if (firstListing) {
      firstListing = false;
      return new Response(null, { status: 502 });
    }
    return Response.json({ leagues: [] });
  }
  if (url.href === 'https://raw.githubusercontent.com/statsbomb/open-data/master/data/competitions.json')
    return Response.json([]);
  throw new Error('UNEXPECTED_TEST_PROVIDER');
};
