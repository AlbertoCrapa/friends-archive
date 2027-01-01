// Run: npx tsx lib/providers/instagram.test.ts
// Add a post's address to also try the three doors for real:
//   npx tsx lib/providers/instagram.test.ts https://www.instagram.com/p/<code>/
import assert from 'node:assert/strict';
import { codeToId, isInstagram, postCode, readEmbedPage, readInstagram, readPostPage, smallestTracks, type Door } from './instagram';
import { readWorks } from './gemini';
import { sameName, startsSame } from './pickBest';

assert.equal(postCode('https://www.instagram.com/reel/Dhp3Bj1T5O6/?igsh=x'), 'Dhp3Bj1T5O6');
assert.equal(postCode('https://www.instagram.com/some.name/reel/Dhp3Bj1T5O6/'), 'Dhp3Bj1T5O6');
assert.equal(postCode('https://www.instagram.com/share/reel/BAabc123/'), null, 'a share link must be followed, not read');
assert.equal(isInstagram('https://instagram.com.evil.test/p/abcde/'), false);
assert.equal(codeToId('BA'), '64');

const manifest = `<MPD><Representation bandwidth="900" mimeType="video/mp4"><BaseURL>https://a/big?x=1&amp;y=2</BaseURL></Representation>
<Representation bandwidth="200" mimeType="video/mp4"><BaseURL>https://a/small?x=1&amp;y=2</BaseURL></Representation>
<Representation bandwidth="60" mimeType="audio/mp4" codecs="mp4a.40.5"><BaseURL>https://a/sound</BaseURL></Representation></MPD>`;
assert.deepEqual(smallestTracks(manifest), { videoUrl: 'https://a/small?x=1&y=2', audioUrl: 'https://a/sound' });

const image = (url: string) => ({ image_versions2: { candidates: [{ url }, { url: 'tiny' }] } });
const media = {
  user: { username: 'films' },
  caption: { text: 'Three films' },
  carousel_media: [
    { ...image('1.jpg'), caption: { text: 'Three films' } },
    { ...image('2.jpg'), caption: { text: 'Perfect Days' } },
    { ...image('3.jpg'), caption: null, video_dash_manifest: manifest },
  ],
};
const page = (m: unknown) => `<script type="application/json" data-sjs>${JSON.stringify({ require: [[{ data: { xig_polaris_media: { if_not_gated_logged_out: m } } }]] })}</script>`;
const post = readPostPage(page(media));
assert.equal(post?.author, 'films');
assert.deepEqual(post?.slides?.map((s) => s.caption), [undefined, 'Perfect Days', undefined], 'the main caption is not repeated');
assert.equal(post?.slides?.[0].imageUrl, '1.jpg');
assert.equal(post?.slides?.[2].audioUrl, 'https://a/sound');
assert.equal(readPostPage(page(null)), null, 'a post kept from visitors');

const embed = (v: unknown) => `{"contextJSON":${JSON.stringify(JSON.stringify(v))}}`;
assert.deepEqual(
  readEmbedPage(embed({ gql_data: { shortcode_media: { video_url: 'v.mp4', display_url: 'c.jpg', edge_media_to_caption: { edges: [{ node: { text: 'Hi "you"' } }] } } } })),
  { text: 'Hi "you"', author: undefined, imageUrl: 'c.jpg', slides: [{ imageUrl: 'c.jpg', videoUrl: 'v.mp4' }] }
);
assert.equal(readEmbedPage('<html></html>'), null);

// What keeps inventions out.
assert.ok(sameName('DUNE', 'Dune: Part Two'));
assert.ok(sameName('Perfect Days.', 'Perfect Days'));
assert.ok(!sameName('a trick', 'Dune: Part Two'));
assert.ok(!sameName('IF I TOLD YOU', 'If'));
assert.ok(!sameName('', 'Dune'));
assert.ok(startsSame('Birdman or (The Unexpected Virtue of Ignorance)', 'Birdman'));
assert.ok(!startsSame('Jade City', 'Jaded'));
assert.ok(!startsSame('Stop People Pleasing', 'People Pleasing'));
const guess = { type: 'movie', title: 'Rocky', year: 1976, name: '', source: 'picture' };
assert.equal(readWorks([guess], true).length, 0, 'a scene in a video is not a name');
assert.deepEqual(readWorks([guess], false), [{ type: 'movie', title: 'Rocky', year: 1976 }]);

async function live(url: string) {
  for (const door of ['page', 'graphql', 'embed'] as Door[]) {
    const p = await readInstagram(url, [door]);
    console.log(door.padEnd(8), p ? `@${p.author} caption ${p.text.length}, slides ${p.slides?.length}, with caption ${p.slides?.filter((s) => s.caption).length}, video ${p.slides?.filter((s) => s.videoUrl).length}` : 'nothing');
  }
}
console.log('instagram: ok');
if (process.argv[2]) void live(process.argv[2]);
