// npx tsx lib/nudges.test.ts
import assert from 'node:assert/strict';
import { current, dayName, type Nudge } from './nudges';

const now = new Date('2026-12-31T20:00:00');
const make = (id: string, over: Partial<Nudge> = {}): Nudge => ({ id, kind: 'for', status: 'open', friend: 'Ann', sent: false, work: { title: id, type: 'movie', image: null }, note: null, tone: null, days: [], offers: [], due: null, created_at: '2026-12-30T10:00:00Z', href: null, ...over });

const list = current([
  make('due later', { status: 'accepted', due: '2027-01-09' }),
  make('due today', { status: 'accepted', due: '2026-12-31' }),
  make('late', { status: 'accepted', due: '2026-12-30' }),
  make('old', { created_at: '2026-12-01T10:00:00Z' }),
  make('evening gone', { kind: 'together', days: ['2026-12-30'] }),
  make('someday', { kind: 'together', created_at: '2026-12-29T10:00:00Z' }),
  make('evenings', { kind: 'together', days: ['2026-12-30', '2027-01-01'] }),
], now);
assert.deepEqual(list.map((i) => i.id), ['evenings', 'someday', 'due today', 'due later']);
assert.deepEqual(list[0].days, ['2027-01-01']);
assert.equal(dayName('2026-12-31', now), 'today');
assert.equal(dayName('2027-01-01', now), 'tomorrow');
assert.equal(dayName('2027-01-02', now), 'Saturday');
assert.equal(dayName('2027-01-14', now), '14 Jan');
console.log('nudges ok');
