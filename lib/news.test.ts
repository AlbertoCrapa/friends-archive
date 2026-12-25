// npx tsx lib/news.test.ts
import assert from 'node:assert/strict';
import { kindOf, merge, parseRss, pickLead, relate, topics, type NewsItem } from './news';

const xml = `<rss><channel><item><title>Dune &amp; co&#39;s &quot;big&quot; year</title><link>https://www.theguardian.com/film/x</link>
<description>&lt;p&gt;A short standfirst about the film.&lt;/p&gt;&lt;p&gt;Body text.&lt;/p&gt;</description><category domain="x">Dune: Part Three</category>
<pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><media:content width="140" url="https://i.guim.co.uk/s.jpg"/><media:content width="460" url="https://i.guim.co.uk/b.jpg?a=1&amp;b=2"/></item>
<item><title><![CDATA[Bad link]]></title><link>javascript:x</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>How to get the cursed knife</title><link>https://a.b/c</link><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
const items = parseRss(xml, 'The Guardian', 'Film');
assert.equal(items.length, 1);
assert.equal(items[0].title, 'Dune & co\'s "big" year');
assert.equal(items[0].image, 'https://i.guim.co.uk/b.jpg?a=1&b=2');
assert.equal(items[0].date, '2026-12-09T10:00:00.000Z');
assert.equal(items[0].summary, 'A short standfirst about the film.');

assert.equal(kindOf('King review – as charming as ever', []), 'review');
assert.equal(kindOf('First trailer for Zelda released', []), 'trailer');
assert.equal(kindOf('10 Movies That Flew Under The Radar', []), 'feature');
assert.equal(kindOf('‘Emily in Paris’ Boss Leaves', ['News']), 'news');
assert.equal(kindOf('‘I was thirsty’: a star on her year', []), 'feature');
assert.equal(kindOf('Studio announces sequel', ['News']), 'news');

const now = Date.parse('2026-12-10T00:00:00Z');
const story = (title: string, source: string, over: Partial<NewsItem> = {}): NewsItem => ({
  title, source, url: `https://x.y/${source}/${title}`, image: 'https://x.y/i.jpg', date: '2026-12-09T10:00:00.000Z',
  summary: null, section: 'Film', kind: 'news', tags: [], also: [], ...over,
});
const merged = merge([
  story('Robert Eggers explains Werwulf transformation scene', 'Variety'),
  story('Werwulf: Eggers on that transformation scene', 'Deadline'),
  story('Emily in Paris ends', 'Variety'),
  story('Emily in Paris stars on cameos', 'Deadline'),
  story('The 100 best novels', 'The Guardian', { date: '2026-05-16T00:00:00.000Z' }),
], now);
assert.equal(merged.length, 3, 'one story merged, two kept apart, one too old');
assert.equal(merged.find((m) => m.title.includes('Werwulf'))!.also.length, 1);

const kept = [
  { id: '1', title: 'Her', type: 'movie', group_id: 'g', group: 'Us' },
  { id: '2', title: 'Dune: Part Two', type: 'movie', group_id: 'g', group: 'Us' },
  { id: '3', title: 'Josephine', type: 'movie', group_id: 'g', group: 'Us' },
];
const rel = relate(
  [
    story('Actor tells her story', 'A'),
    story('Sequel dated', 'A', { tags: ['Dune: Part Three'] }),
    story('Gemma Chan on ‘Josephine’ and more', 'A'),
    story('Gemma Chan signs on', 'A'),
  ],
  kept,
  [{ id: 7, name: 'Gemma Chan' }]
);
assert.deepEqual(rel.map((r) => r.related?.href ?? null), [null, '/groups/g?item=2', '/people/7', '/people/7']);
assert.equal(relate([story('On ‘Josephine’', 'A')], kept, [])[0].related?.label, 'Josephine');
assert.equal(pickLead(rel, [], now)?.related !== null, true);

const T = { tags: ['Clint Eastwood', 'Film'] };
const hot = topics([story('Clint Eastwood dies', 'A', T), story('Clint Eastwood: a life', 'B', T), story('What Clint Eastwood left', 'A', T), story('Film news', 'B', T)]);
assert.deepEqual(hot.map((t) => [t.label, t.urls.length]), [['Clint Eastwood', 3]]);
console.log('news ok');
