import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

function functionSource(source, name) {
  const match = source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(match, `expected ${name} to be defined`);
  return match[0];
}

const indexSource = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const helpers = vm.createContext({});
vm.runInContext(
  `${functionSource(indexSource, 'mediaSearchScore')}\n${functionSource(indexSource, 'rankMediaResults')}\nglobalThis.mediaSearchScore = mediaSearchScore;\nglobalThis.rankMediaResults = rankMediaResults;`,
  helpers,
);

const rankMediaResults = helpers.rankMediaResults;
const mediaSearchScore = helpers.mediaSearchScore;

test('media ranking keeps lawful and series results, filters trailers and missing ids', () => {
  const items = [
    { id: 'commons:1', title: 'Dune', type: 'movie', source: 'commons' },
    { id: 'series:1', title: 'Dune: Prophecy', type: 'series', source: 'moviebox' },
    { id: 'trailer:1', title: 'X Trailer', type: 'movie', source: 'moviebox' },
    { title: 'Dune', type: 'movie', source: 'moviebox' },
  ];

  const results = rankMediaResults(items, 'Dune');
  const ids = results.map((item) => item.id);
  assert.ok(ids.includes('commons:1'));
  assert.ok(ids.includes('series:1'));
  assert.ok(!ids.includes('trailer:1'));
  assert.equal(results.some((item) => !item.id), false);
});

test('media score does not penalize movie installment numbering', () => {
  for (const title of ['Dune: Part Two', 'Dune: Part 2', 'Dune Episode 2']) {
    assert.equal(mediaSearchScore({ title, type: 'movie', source: 'moviebox' }, 'Dune'), 96);
  }
});
