// npx tsx lib/usage/quota.test.ts
import assert from 'node:assert/strict';
import { fetchJson } from '../providers/http';
import { rateGuard } from '../rateGuard';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://db';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
const out: string[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const at = String(url);
  if (at.startsWith('http://db')) return new Response(null, { headers: { 'content-range': init?.method === 'HEAD' ? '*/948' : '' } });
  out.push(at);
  await new Promise((done) => setTimeout(done, 20));
  return Response.json({});
}) as typeof fetch;

async function main() {
  // 948 of OMDb's 1,000 are gone: two more reach 95%, then nobody calls it.
  for (let i = 0; i < 6; i++) await fetchJson(`https://www.omdbapi.com/?i=${i}`);
  assert.equal(out.length, 2);
  await fetchJson('https://api.themoviedb.org/3/movie/1');
  assert.equal(out.length, 3, 'no quota, no brake');

  const over = rateGuard(2, 60_000, 3);
  assert.deepEqual([over('a'), over('a'), over('a'), over('b')], [false, false, true, false]);
  const day = rateGuard(100, 60_000, 3);
  assert.deepEqual([day('a'), day('a'), day('a'), day('a')], [false, false, false, true]);
  console.log('quota ok');
}
void main();
