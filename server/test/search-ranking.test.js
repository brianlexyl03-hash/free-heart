import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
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

test('media ranking keeps broad catalogue results but filters clips and generic short uploads', () => {
  const items = [
    { id: 'commons:1', title: 'Dune', type: 'movie', source: 'commons', quality: { durationSeconds: 900 } },
    { id: 'commons:2', title: 'Dune trailer clip', type: 'movie', source: 'commons', quality: { durationSeconds: 900 } },
    { id: 'commons:3', title: 'Dune', type: 'movie', source: 'commons' },
    { id: 'archive:feature', title: 'Dune', type: 'movie', collections: ['feature_films'], runtimeSeconds: 7200 },
    { id: 'archive:upload', title: 'Dune', type: 'movie', collections: ['opensource_movies'], runtimeSeconds: 7200 },
    { id: 'openmovie:1', title: 'Dune Open Movie', type: 'movie', source: 'openmovie' },
    { id: 'moviebox:core', title: 'Dune', source: 'moviebox' },
    { id: 'series:1', title: 'Dune: Prophecy', type: 'series', source: 'moviebox' },
    { id: 'trailer:1', title: 'X Trailer', type: 'movie', source: 'moviebox' },
    { title: 'Dune', type: 'movie', source: 'moviebox' },
  ];

  const results = rankMediaResults(items, 'Dune');
  const ids = results.map((item) => item.id);
  assert.ok(ids.includes('commons:1'));
  assert.ok(ids.includes('archive:feature'));
  assert.ok(ids.includes('openmovie:1'));
  assert.ok(ids.includes('moviebox:core'));
  assert.ok(ids.includes('series:1'));
  assert.ok(!ids.includes('commons:2'));
  assert.ok(!ids.includes('commons:3'));
  assert.ok(!ids.includes('archive:upload'));
  assert.ok(!ids.includes('trailer:1'));
  assert.equal(results.some((item) => !item.id), false);
});

test('media score does not penalize movie installment numbering', () => {
  for (const title of ['Dune: Part Two', 'Dune: Part 2', 'Dune Episode 2']) {
    assert.equal(mediaSearchScore({ title, type: 'movie', source: 'moviebox' }, 'Dune'), 96);
  }
});

test('core search and title return raw payloads on schema mismatch', async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url.startsWith('/search')) {
      res.end(JSON.stringify({ results: [{ id: 'movie-without-title' }], page: 1 }));
    } else {
      res.end(JSON.stringify({ id: 'title-without-title' }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  process.env.CORE_URL = `http://127.0.0.1:${server.address().port}`;
  const { core } = await import('../src/core.js?raw-fallback-test');
  assert.deepEqual(await core.search('raw fallback', 1), {
    results: [{ id: 'movie-without-title' }],
    page: 1,
  });
  assert.deepEqual(await core.title('raw-title'), { id: 'title-without-title' });
});

test('core search uses a three-minute fresh and thirty-minute stale window', async (t) => {
  let searchCount = 0;
  let searchFails = false;
  const server = createServer((req, res) => {
    if (req.url.startsWith('/search')) {
      searchCount += 1;
      if (searchFails) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'temporarily unavailable' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ results: [{ id: 'one', title: 'One' }], page: 1 }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const originalCoreUrl = process.env.CORE_URL;
  const originalNow = Date.now;
  let now = originalNow();
  process.env.CORE_URL = `http://127.0.0.1:${server.address().port}`;
  Date.now = () => now;
  t.after(async () => {
    Date.now = originalNow;
    if (originalCoreUrl === undefined) delete process.env.CORE_URL;
    else process.env.CORE_URL = originalCoreUrl;
    await new Promise((resolve) => server.close(resolve));
  });

  const { core } = await import('../src/core.js?cache-window-test');
  await core.search('cache windows', 1);
  now += 179_999;
  await core.search('cache windows', 1);
  assert.equal(searchCount, 1);

  now += 2;
  await core.search('cache windows', 1);
  assert.equal(searchCount, 2);
  searchFails = true;
  now += 180_001;
  assert.deepEqual(await core.search('cache windows', 1), {
    results: [{ id: 'one', title: 'One' }],
    page: 1,
  });
  assert.equal(searchCount, 3);

  now += 1_800_001;
  await assert.rejects(core.search('cache windows', 1));
  assert.equal(searchCount, 4);
});

test('core resolve evicts its cache key after a failed refresh', async (t) => {
  let resolveCount = 0;
  let resolveFails = false;
  const server = createServer((req, res) => {
    if (req.url === '/resolve') {
      resolveCount += 1;
      if (resolveFails) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'temporarily unavailable' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ url: `https://cdn.example.com/${resolveCount}.mp4`, kind: 'file' }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const originalCoreUrl = process.env.CORE_URL;
  const originalNow = Date.now;
  let now = originalNow();
  process.env.CORE_URL = `http://127.0.0.1:${server.address().port}`;
  Date.now = () => now;
  t.after(async () => {
    Date.now = originalNow;
    if (originalCoreUrl === undefined) delete process.env.CORE_URL;
    else process.env.CORE_URL = originalCoreUrl;
    await new Promise((resolve) => server.close(resolve));
  });

  const { core } = await import('../src/core.js?resolve-eviction-test');
  assert.equal((await core.resolve('resolve-cache', null, null)).url, 'https://cdn.example.com/1.mp4');
  now += 90_001;
  resolveFails = true;
  await assert.rejects(core.resolve('resolve-cache', null, null));
  resolveFails = false;
  now -= 90_000;
  assert.equal((await core.resolve('resolve-cache', null, null)).url, 'https://cdn.example.com/5.mp4');
  assert.equal(resolveCount, 5);
});
