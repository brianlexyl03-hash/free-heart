import test from 'node:test';
import assert from 'node:assert/strict';
import { mapMovieWebStream, parseMovieWebIdentity, resolveMovieWebSources } from '../src/movie-web-providers.js';

test('parses IMDb identifiers embedded in provider IDs', () => {
  assert.deepEqual(parseMovieWebIdentity('addons:movie:tt1254207'), { imdbId: 'tt1254207', tmdbId: undefined });
});

test('parses TMDB movie IDs from movie-web slugs', () => {
  assert.deepEqual(parseMovieWebIdentity('tmdb-movie-603-the-matrix'), { imdbId: undefined, tmdbId: '603' });
});

test('does not mistake a provider numeric ID for TMDB', () => {
  assert.deepEqual(parseMovieWebIdentity('12345'), { imdbId: undefined, tmdbId: undefined });
});

test('reads explicit external identities from catalogue metadata on opaque IDs', () => {
  assert.deepEqual(parseMovieWebIdentity('catalog:opaque-42', { imdb_id: 'tt0133093', tmdbId: 603 }), { imdbId: 'tt0133093', tmdbId: '603' });
  assert.deepEqual(parseMovieWebIdentity('catalog:opaque-43', { ids: { imdb: 'tt0133093' }, externalIds: { tmdb: '603' } }), { imdbId: 'tt0133093', tmdbId: '603' });
});

test('opaque catalogue ID reaches Movie-Web providers using explicit identity metadata', async () => {
  let receivedMedia;
  const providerApi = {
    async runAll({ media }) {
      receivedMedia = media;
      return { sourceId: 'test-source', stream: { type: 'file', qualities: { '720': { url: 'https://cdn.example/test.mp4' } } } };
    },
    getMetadata() { return { name: 'Test provider' }; },
  };
  const result = await resolveMovieWebSources({
    id: 'catalog:opaque-42', title: 'The Matrix', year: '1999', type: 'movie',
    metadata: { ids: { imdb: 'tt0133093' }, externalIds: { tmdb: 603 } },
  }, providerApi);
  assert.equal(receivedMedia.imdbId, 'tt0133093');
  assert.equal(receivedMedia.tmdbId, '603');
  assert.equal(receivedMedia.title, 'The Matrix');
  assert.equal(result.streams[0].provider, 'Test provider');
  assert.equal(result.reason, 'resolved');
});

test('maps file qualities into source-labelled candidates ordered by actual height', () => {
  const mapped = mapMovieWebStream({
    type: 'file',
    headers: { Referer: 'https://source.example/' },
    qualities: {
      '720': { type: 'mp4', url: 'https://cdn.example/720.mp4' },
      '1080': { type: 'mp4', url: 'https://cdn.example/1080.mp4' },
      unknown: { type: 'mp4', url: 'https://cdn.example/unknown.mp4' },
    },
    captions: [{ language: 'English', url: 'https://cdn.example/en.vtt' }],
  }, 'provider-a', 'Provider A');
  assert.deepEqual(mapped.streams.map((item) => item.resolution), [1080, 720, null]);
  assert.ok(mapped.streams.every((item) => item.provider === 'Provider A'));
  assert.equal(mapped.streams[0].headers.Referer, 'https://source.example/');
  assert.equal(mapped.subtitles[0].lang, 'English');
});

test('maps HLS streams and preserves provider identity', () => {
  const mapped = mapMovieWebStream({ type: 'hls', playlist: 'https://cdn.example/list.m3u8', preferredHeaders: { Origin: 'https://source.example' } }, 'pstream', 'Pstream');
  assert.deepEqual(mapped.streams[0], {
    url: 'https://cdn.example/list.m3u8', kind: 'hls', headers: { Origin: 'https://source.example' }, provider: 'Pstream', sourceId: 'pstream', resolution: null,
  });
});

test('does not call providers for unsupported media or unrecognized IDs', async () => {
  const show = await resolveMovieWebSources({ id: 'tt1254207', title: 'Example', type: 'show' });
  assert.equal(show.reason, 'unsupported_media');
  const unknown = await resolveMovieWebSources({ id: 'moviebox:123', title: 'Example' });
  assert.equal(unknown.reason, 'movie_id_not_supported');
});
