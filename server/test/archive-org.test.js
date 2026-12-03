import test from 'node:test';
import assert from 'node:assert/strict';
import { mapArchiveDoc, selectArchiveVideoFiles, searchArchive, getArchiveTitle, resolveArchive } from '../src/archive-org.js';

test('maps archive movie documents to Free Heart movie cards', () => {
  assert.deepEqual(mapArchiveDoc({ identifier: 'sample_film', title: 'Sample Film', year: 1931 }), {
    id: 'archive:sample_film', title: 'Sample Film', year: '1931',
    poster: 'https://archive.org/services/img/sample_film', type: 'movie',
    collections: [], runtimeSeconds: null,
    rights: 'Internet Archive item-level rights/license review required; verify before redistribution.',
    rightsStatus: 'review-required',
    rightsBasis: 'item-level Internet Archive metadata; uploader rights are not independently verified',
    rightsUrl: 'https://archive.org/details/sample_film',
    canonicalUrl: 'https://archive.org/details/sample_film',
    attribution: null,
    quality: { label: 'unknown' },
    availability: 'source-hosted',
  });
  assert.equal(mapArchiveDoc({ identifier: '../bad', title: 'Bad' }), null);
});

test('selects direct video files and excludes private/derivative/torrent files', () => {
  const files = selectArchiveVideoFiles([
    { name: 'movie_360p.mp4', source: 'original', size: '100' },
    { name: 'movie_1080p.mp4', source: 'original', size: '300' },
    { name: 'movie_1080p.mp4', source: 'derivative', size: '300' },
    { name: 'private.mp4', private: true },
    { name: 'movie.torrent', source: 'original' },
    { name: 'poster.jpg', source: 'original' },
  ]);
  assert.deepEqual(files.map((file) => file.name), ['movie_1080p.mp4', 'movie_360p.mp4']);
});

test('searches only feature-film records and maps runtime metadata', async () => {
  const fetcher = async (url) => {
    assert.match(String(url), /advancedsearch\.php/);
    assert.equal(new URL(url).searchParams.get('q'), 'mediatype:movies AND collection:feature_films AND title:("Big Buck Bunny")');
    return { ok: true, json: async () => ({ response: { docs: [{ identifier: 'bbb', title: 'Big Buck Bunny', year: 2008, collection: ['feature_films'], runtime: '1:20:00' }] } }) };
  };
  const result = await searchArchive('Big Buck Bunny', 1, fetcher);
  assert.equal(result[0].id, 'archive:bbb');
  assert.deepEqual(result[0].collections, ['feature_films']);
  assert.equal(result[0].runtimeSeconds, 4800);
});

test('removes Lucene operators from user search text', async () => {
  const fetcher = async (url) => {
    assert.equal(new URL(url).searchParams.get('q'), 'mediatype:movies AND collection:feature_films AND title:("film OR mediatype audio")');
    return { ok: true, json: async () => ({ response: { docs: [] } }) };
  };
  await searchArchive('film) OR mediatype:audio:*', 1, fetcher);
});

test('loads title metadata and resolves direct downloadable media', async () => {
  const fetcher = async (url) => ({
    ok: true,
    json: async () => url.includes('/metadata/')
      ? { metadata: { title: 'Sample Film', year: '1940', description: 'A classic.' }, files: [{ name: 'sample_720p.mp4', source: 'original', size: '12345' }] }
      : {},
  });
  const title = await getArchiveTitle('sample_film', fetcher);
  assert.equal(title.title, 'Sample Film');
  assert.equal(title.rightsStatus, 'review-required');
  assert.equal(title.canonicalUrl, 'https://archive.org/details/sample_film');
  assert.equal(title.availability, 'source-hosted');
  const resolved = await resolveArchive('sample_film', fetcher);
  assert.equal(resolved.streams.length, 1);
  assert.equal(resolved.streams[0].url, 'https://archive.org/download/sample_film/sample_720p.mp4');
  assert.equal(resolved.streams[0].kind, 'file');
});
