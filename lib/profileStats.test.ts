// Run: npx tsx lib/profileStats.test.ts
import assert from 'node:assert';
import { profileStats, tasteTwin, type StatTitle, type StatusRow } from './profileStats';

const t = (id: string, extra: Partial<StatTitle> = {}): StatTitle => ({
  id, group_id: 'g', title: id, type: 'movie', genre: null, metadata: {}, image_url: null, external_id: `tmdb:movie:${id}`, ...extra,
});
const s = (user: string, item: StatTitle, rating: number | null, status = 'completed'): StatusRow =>
  ({ user_id: user, nickname: user, item, rating, status });

const dune = t('dune', { genre: 'Sci-Fi, Drama', metadata: { director: 'Denis Villeneuve' } });
const arrival = t('arrival', { genre: 'sci-fi', metadata: { director: 'Denis Villeneuve' } });
const book = t('book', { type: 'book', external_id: null });

const stats = profileStats(
  [
    { consumed_at: '2026-12-20T10:00:00Z', item: dune },
    { consumed_at: '2026-12-01T10:00:00Z', item: { ...dune, id: 'dune-in-another-group', group_id: 'h' } },
    { consumed_at: '2026-01-31T10:00:00Z', item: arrival },
    { consumed_at: '2020-05-01T10:00:00Z', item: book },
  ],
  [s('me', dune, 5), s('me', arrival, 4), s('me', book, null, 'consuming')],
  new Date('2026-12-26T00:00:00Z')
);
assert.equal(stats.total, 3); // the copy in another group is the same film
assert.deepEqual([stats.byType.movie, stats.byType.book], [2, 1]);
assert.equal(stats.months.length, 12);
assert.deepEqual([stats.months[0], stats.months[11]], [{ key: '2026-01', count: 1 }, { key: '2026-12', count: 1 }]);
assert.deepEqual(stats.genres.map((g) => [g.name, g.count]), [['Sci-Fi', 2], ['Drama', 1]]);
assert.deepEqual(stats.people.map((p) => p.name), ['Denis Villeneuve']);
assert.deepEqual([stats.topShelf.length, stats.inProgress.length, stats.average], [1, 1, 4.5]);
assert.equal(profileStats([], []).average, null);

const [a, b, c] = [t('a'), t('b'), t('c')];
const mine = [s('me', a, 5), s('me', b, 1), s('me', c, 3)];
assert.equal(tasteTwin('me', [...mine, s('ann', a, 5), s('ann', b, 1)]), null); // two titles are not a taste
assert.deepEqual(
  tasteTwin('me', [...mine, s('ann', a, 5), s('ann', b, 1), s('ann', c, 3), s('bob', a, 1), s('bob', b, 5), s('bob', c, 3)]),
  { nickname: 'ann', shared: 3, match: 100 }
);
console.log('profileStats ok');
