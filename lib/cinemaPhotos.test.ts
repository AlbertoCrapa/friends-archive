// Run: npx tsx lib/cinemaPhotos.test.ts
import assert from 'node:assert';
import { firstGoodLook, fullSize, ownSite, photosIn, type Look } from './cinemaPhotos';
import { endpointLabel } from './usage/providers';

const html = `<img src="/img/logo.jpg"><img data-src="/foto/sala-1-300x200.jpg" src="data:image/gif;base64,AA">
<img src="/foto/sala-1.jpg"><img src="/x.png"><div style="background-image: url('http://cdn.x.it/atrio.webp')"></div>`;
// Lazy pictures count, a thumbnail and its original are one, graphics and http are out.
assert.deepEqual(photosIn(html, 'https://x.it/sale/').map(fullSize), ['https://x.it/foto/sala-1.jpg', 'https://cdn.x.it/atrio.webp']);
assert.match(fullSize('https://static.wixstatic.com/media/a~mv2.jpg/v1/fill/w_147,h_98,blur_2/a~mv2.jpg'), /a~mv2\.jpg\/v1\/fill\/w_1280/);

const c = (id: string, name: string, website: string | null) => ({ id, name, website });
// A chain's front page, or a page two cinemas share, is not about this cinema.
assert.equal(ownSite(c('1', 'UCI Cinemas Bicocca', 'https://www.ucicinemas.it/'), []), null);
assert.equal(ownSite(c('1', 'Cinema Ariston', 'www.x.it'), [c('2', 'Cine Arlecchino', 'https://x.it/')]), null);
assert.equal(ownSite(c('1', 'Cinema Gaudium', 'https://facebook.com/gaudium'), []), null);
assert.equal(ownSite(c('1', 'Campanella', 'www.campanella.it'), [c('1', 'Campanella', 'www.campanella.it')]), 'https://www.campanella.it/');

// A failed look is not repeated the same day; the next day it is, and the good answer stays.
async function tries() {
  const memory: Look[] = [];
  let calls = 0;
  let day = 'mon';
  let works = false;
  const look = async (n: number) => (memory[n] ??= (calls++, { day, photos: works ? ['a.jpg'] : null }));
  assert.deepEqual(await firstGoodLook(look, day), []);
  assert.deepEqual(await firstGoodLook(look, day), []);
  assert.equal(calls, 1);
  day = 'tue';
  works = true;
  assert.deepEqual(await firstGoodLook(look, day), ['a.jpg']);
  day = 'wed';
  assert.deepEqual(await firstGoodLook(look, day), ['a.jpg']);
  assert.equal(calls, 2);
  // Never works: five tries, then quiet until the month is over.
  memory.length = calls = 0;
  works = false;
  for (let d = 0; d < 9; d++) await firstGoodLook(look, (day = `d${d}`));
  assert.equal(calls, 5);
}

// The budget counts this label: it must survive, and the key must not.
assert.equal(endpointLabel('https://generativelanguage.googleapis.com/v1beta/models/x:generateContent?key=s#cinema-photos'), '/v1beta/models/x:generateContent#cinema-photos');
tries().then(() => console.log('cinemaPhotos ok'));
