// Run: npx tsx lib/freshness.test.ts
import assert from 'node:assert';
import { isWrite, noteWrite, pagesAreStale, refreshAsked, refreshLanded } from './freshness';

assert.equal(isWrite('https://x.supabase.co/rest/v1/items', 'PATCH', true), true);
assert.equal(isWrite('https://x.supabase.co/rest/v1/items', 'GET', true), false);
assert.equal(isWrite('https://x.supabase.co/rest/v1/items', 'POST', false), false);
assert.equal(isWrite('https://x.supabase.co/auth/v1/token', 'POST', true), false);

assert.equal(pagesAreStale(), false);
noteWrite();
refreshAsked();
assert.equal(pagesAreStale(), true); // asked is not landed
noteWrite(); // written while the refresh was on its way
refreshLanded();
assert.equal(pagesAreStale(), true);
refreshAsked();
refreshLanded();
assert.equal(pagesAreStale(), false);
console.log('freshness ok');
