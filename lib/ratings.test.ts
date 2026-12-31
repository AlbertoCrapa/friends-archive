// Run: npx tsx lib/ratings.test.ts
import assert from 'node:assert';
import { pickReviews } from './ratings';

const url = 'https://www.themoviedb.org/review/1';
const long = 'A long and careful look at what this film does well. '.repeat(3);
const one = (over: object) => ({ author: 'a', content: long, url, author_details: { rating: 8 }, ...over });

assert.equal(pickReviews(undefined).length, 0);
assert.equal(pickReviews([one({ author_details: { rating: null } }), one({ content: 'ok' }), one({ url: 'https://evil.example/' })]).length, 0);
assert.equal(pickReviews([one({}), one({}), one({}), one({})]).length, 3);
const [r] = pickReviews([one({ content: `FULL REVIEW @ https://my.site/x\r\n\r\n<em>Loved</em> **it**. ${long}` })]);
assert.ok(r.text.startsWith('Loved it. A long'), r.text);
console.log('ratings ok');
