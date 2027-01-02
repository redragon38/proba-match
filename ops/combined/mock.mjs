import { fixture } from './source.mjs';
if (process.env.FOOTBALL_API_KEY !== 'fixture-only') throw Error('LAB_ONLY');
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  if (url.origin !== 'https://v3.football.api-sports.io') throw Error('UNEXPECTED_PROVIDER');
  return Response.json({ errors: [], response: url.pathname === '/fixtures' ? [fixture] : [] });
};
