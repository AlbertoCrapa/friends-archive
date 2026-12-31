// Run: npx tsx lib/usageStats.test.ts
import assert from 'node:assert';
import { bucketCalls, callsQuery, change, filterSearch, groupings, NO_FILTERS, parseFilters, projectMonth, waits, windowOf, type Call } from './usage/stats';

const day = (d: number, calls: number) => ({ day: `2026-06-${String(d).padStart(2, '0')}`, calls });
assert.equal(projectMonth([day(10, 5)]), null, 'no full day yet, no guess');
assert.equal(projectMonth([day(1, 100), day(2, 100), day(3, 20)]), 3000, '200 so far, 28 days at 100');
assert.equal(projectMonth([day(29, 100), day(30, 400)]), 500, 'on the last day it is what was used');
assert.equal(projectMonth([{ day: '2026-05-31', calls: 70 }, day(1, 0)]), 2100, 'last month sets the pace but is not counted');

assert.equal(change(150, 100), 50);
assert.equal(change(5, 0), null, 'nothing before is not infinity');

const now = Date.parse('2026-06-10T15:30:00Z');
const w = windowOf('7d', now);
assert.equal(new Date(w.from).toISOString(), '2026-06-04T00:00:00.000Z');
assert.equal(new Date(w.previousTo).toISOString(), '2026-06-03T15:30:00.000Z', 'the same time of day');
assert.equal(w.to - w.from, w.previousTo - w.previousFrom, 'equal stretches');

assert.deepEqual(parseFilters({ period: 'x', provider: 'toString', outcome: 'failed', q: 'a&b=*%' }), { ...NO_FILTERS, outcome: 'failed', q: 'ab' });
assert.equal(filterSearch(NO_FILTERS), '');
assert.equal(filterSearch({ ...NO_FILTERS, provider: 'rawg' }), '?provider=rawg');
assert.match(callsQuery({ ...NO_FILTERS, endpoint: '/3/x&ok=is.true' }, 0, 1), /&endpoint=eq\.%2F3%2Fx%26ok%3Dis\.true$/, 'a value cannot add a filter');
assert.match(callsQuery({ ...NO_FILTERS, q: '429' }, 0, 1), /&status=eq\.429$/);

const call = (ms: number, more: Partial<Call> = {}): Call => ({ provider: 'tmdb', endpoint: '/3/a', ok: true, status: 200, cached: false, duration_ms: ms, created_at: '2026-06-10T14:05:00Z', ...more });
const calls = [...Array.from({ length: 19 }, () => call(100)), call(2000, { ok: false, status: null }), call(2, { cached: true })];
assert.deepEqual(waits(calls), { avgMs: 195, p95Ms: 100 }, 'the cache does not count as fast');
assert.deepEqual(waits([]), { avgMs: 0, p95Ms: 0 });
const [group] = groupings(calls).endpoint;
assert.deepEqual([group.upstream, group.cached, group.failed], [20, 1, 1]);
assert.deepEqual(groupings(calls).status.map((g) => g.name), ['200', 'No answer']);
const buckets = bucketCalls(calls, '7d', w.from, now);
assert.deepEqual([buckets.length, buckets[6].tmdb, buckets[5].tmdb], [7, 21, 0]);
console.log('usageStats ok');
