// Run: npx tsx lib/snapTarget.test.ts
import assert from 'node:assert';
import { snapTarget } from './snapTarget';

const cards = [0, 100, 200, 300, 340];
assert.equal(snapTarget(cards, 0, 30, 0), 0, 'a small slow drag goes back');
assert.equal(snapTarget(cards, 0, 70, 0), 100, 'past the middle goes on');
assert.equal(snapTarget(cards, 0, 90, 1), 300, 'a throw carries further');
assert.equal(snapTarget(cards, 340, 330, 0), 340, 'the end is a step too');
assert.equal(snapTarget([0, 1200, 2400], 0, 90, 0.5), 1200, 'a flick moves one photo on');
assert.equal(snapTarget([0, 1200, 2400], 1200, 1110, -0.5), 0, 'and one back');
assert.equal(snapTarget([0, 1200], 1200, 1200, 2), 1200, 'nothing after the last');
console.log('snapTarget ok');
