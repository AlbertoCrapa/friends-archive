// Run: npx tsx hooks/useItemVerdicts.test.ts
import assert from 'node:assert';
import { firstLook, knownOf } from './useItemVerdicts';
import type { MediaItemWithDetails } from '@/types';

const item = {
  rating: 4,
  consumption_records: [{ user_id: 'ann', consumed_at: '2026-12-01', note: 'Loved it', profile: { nickname: 'Ann' } }],
} as unknown as MediaItemWithDetails;

// Opened for the first time: the row says who finished it, and your stars.
const fresh = firstLook(undefined, knownOf(item, 'me'));
assert.deepEqual(fresh.verdicts, [{ userId: 'ann', nickname: 'Ann', consumedAt: '2026-12-01', note: 'Loved it' }]);
assert.deepEqual(fresh.ratings, { me: 4 });

// Opened again: as it was, but your own stars are always the row's, changed or taken back.
const before = { verdicts: [], statuses: { ann: 'consuming' as const }, ratings: { me: 2, ann: 5 } };
assert.deepEqual(firstLook(before, knownOf(item, 'me')), { ...before, ratings: { me: 4, ann: 5 } });
assert.deepEqual(firstLook(before, knownOf({ ...item, rating: null }, 'me')).ratings, { ann: 5 });
assert.deepEqual(before.ratings, { me: 2, ann: 5 }, 'what is remembered is not touched');
assert.deepEqual(firstLook(undefined, undefined), { verdicts: [], statuses: {}, ratings: {} });
console.log('useItemVerdicts ok');
