// npx tsx lib/smartImport.test.ts
import assert from 'node:assert/strict';
import { chunkLines, prepareLines, reviewRows, sanitizeAiRows, LINES_PER_CHUNK, MAX_CHUNKS } from './smartImport';
import { itemKey } from './groupArchive';

// CSV keeps its header; JSON becomes one object per line.
assert.equal(prepareLines('Title,Year\nDune,2021').header, 'Title,Year');
assert.equal(prepareLines('[{"t":"Dune"},{"t":"Heat"}]').lines.length, 2);

// Chunking caps the file and reports how much was used.
const many = Array.from({ length: LINES_PER_CHUNK * MAX_CHUNKS + 5 }, (_, i) => `line ${i}`);
const { chunks, used } = chunkLines(many);
assert.equal(chunks.length, MAX_CHUNKS);
assert.equal(used, LINES_PER_CHUNK * MAX_CHUNKS);

// The model can't invent links or types.
const rows = sanitizeAiRows(
  [
    { type: 'movie', title: 'Dune', year: 2021, status: 'completed', link: 'tmdb:movie:438631', warnings: [] },
    { type: 'podcast', title: 'Nope' },
  ],
  'Dune 2021 watched'
);
assert.equal(rows.length, 1);
assert.equal(rows[0].link, '', 'link not in the source text is dropped');

// Review: duplicates inside the file and items already in the group.
const draft = { ...rows[0], id: 0, included: true };
const reviewed = reviewRows([draft, { ...draft, id: 1 }], new Set([itemKey('Dune', 'movie')]));
assert.ok(reviewed[0].item && reviewed[0].existing);
assert.match(reviewed[1].error ?? '', /Duplicate/);
console.log('smartImport ok');
