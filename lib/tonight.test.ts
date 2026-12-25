// npx tsx lib/tonight.test.ts
import assert from 'node:assert/strict';
import { fromArchive, pick, pool, rotate, streamsOn, type TonightItem } from './tonight';
import type { ItemStory, MediaItemWithDetails } from '@/types';

const item = (id: string, over: Partial<TonightItem> = {}): TonightItem => ({
  id, title: id, type: 'movie', external_id: `tmdb:movie:${id}`, image_url: null, added_by: 'ann',
  created_at: `2026-01-0${id}T00:00:00Z`, minutes: 100, out: [], ...over,
});
const ids = (list: TonightItem[]) => list.map((i) => i.id).join('');
const story = (names: string[], kind: 'stream' | 'buy' = 'stream') =>
  ({ where: names.map((name) => ({ name, kind, url: 'x' })) }) as unknown as ItemStory;

const items = [item('3'), item('1'), item('2', { out: ['bob'] }), item('4'), item('5', { added_by: 'cleo' })];
assert.equal(ids(pool(items, ['ann', 'bob'])), '1534', 'bob has seen 2; cleo gets a turn; oldest first');
assert.equal(ids(pool(items, ['ann'])), '15234', 'bob is not here, so 2 is back');
assert.deepEqual(rotate([1, 2, 3], 4), [2, 3, 1]);
assert.deepEqual(rotate([], 4), []);

assert.deepEqual(streamsOn(story(['Netflix Standard with Ads', 'Paramount+ Amazon Channel'])), ['Netflix']);
assert.deepEqual(streamsOn(story(['Apple TV'], 'buy')), [], 'a shop is not a subscription');

const long = [item('1', { minutes: 180 }), item('2', { minutes: null }), item('3', { type: 'tv_series', minutes: null }), item('4')];
const short = pick(long, new Map(), { short: true, service: null });
assert.equal(ids(short.picks), '34');
assert.equal(short.unknown, 1);
const net = pick(long, new Map([['tmdb:movie:1', story(['Netflix'])], ['tmdb:movie:4', story(['Disney Plus'])]]), { short: false, service: 'Netflix' });
assert.equal(ids(net.picks), '1');
assert.equal(net.unknown, 2);

const row = (status: string) => ({ ...item('1'), status, metadata: { duration_minutes: 90 }, consumption_records: [{ user_id: 'me' }, { user_id: 'bob' }] }) as unknown as MediaItemWithDetails;
assert.deepEqual(fromArchive([row('plan_to_consume')], { 1: ['cleo'] }, 'me')[0].out, ['bob', 'cleo'], 'my live status wins over my old record');
assert.deepEqual(fromArchive([row('completed')], {}, 'me')[0].out, ['bob', 'me']);
console.log('tonight ok');
