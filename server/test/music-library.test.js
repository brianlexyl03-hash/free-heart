import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMusicBackup,
  emptyMusicLibrary,
  emptyRadioPreferences,
  mergeMusicBackup,
  normalizeMusicLibrary,
  normalizeRadioPreferences,
  parseMusicBackup,
  rankMusicTracks,
  chooseRadioStation,
  shuffleRadioTracks,
} from '../../web/music-library.mjs';

const track = (id, extra = {}) => ({
  id,
  title: `Track ${id}`,
  artist: 'Free Heart Test Artist',
  artwork: 'https://cdn.example/cover.jpg',
  duration: 180,
  genre: 'Indie pop',
  permalink: 'https://audius.co/artist/track',
  ...extra,
});

test('normalizes untrusted stored library data and rejects unsafe identifiers and URLs', () => {
  const normalized = normalizeMusicLibrary({
    liked: [track('one', { artwork: 'javascript:alert(1)' }), track('one'), track('../bad'), null],
    playlists: [
      { id: 'mix_1', name: ' Road trip ', tracks: [track('two'), track('two'), track('../bad')] },
      { id: 'bad id', name: 'Nope', tracks: [] },
      { id: 'mix_2', name: '   ', tracks: [] },
    ],
  });

  assert.equal(normalized.liked.length, 1);
  assert.equal(normalized.liked[0].artwork, null);
  assert.equal(normalized.liked[0].source, 'Audius');
  assert.deepEqual(normalized.playlists.map(({ id, name }) => ({ id, name })), [{ id: 'mix_1', name: 'Road trip' }]);
  assert.deepEqual(normalized.playlists[0].tracks.map(({ id }) => id), ['two']);
  assert.deepEqual(normalizeMusicLibrary(null), emptyMusicLibrary());
});

test('creates and parses a versioned backup with bounded, normalized music preferences', () => {
  const backup = createMusicBackup(
    { liked: [track('love')], playlists: [{ id: 'mix', name: 'Favorites', tracks: [track('mix-track')] }] },
    { disliked: ['nope'], skipped: ['skip-me'], thumbs: { love: 'up', nope: 'down', other: 'meh' } },
    '2026-11-29T00:00:00.000Z',
  );
  const parsed = parseMusicBackup(JSON.stringify(backup));

  assert.equal(parsed.app, 'free-heart-music-backup');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.exportedAt, '2026-11-29T00:00:00.000Z');
  assert.deepEqual(parsed.library.liked.map(({ id }) => id), ['love']);
  assert.deepEqual(parsed.preferences.disliked, ['nope']);
  assert.deepEqual(parsed.preferences.skipped, ['skip-me']);
  assert.deepEqual(parsed.preferences.thumbs, { love: 'up', nope: 'down' });
});

test('merges a backup without discarding local liked tracks, playlists, or station feedback', () => {
  const localLibrary = {
    liked: [track('local-like')],
    playlists: [{ id: 'road', name: 'Road trip', tracks: [track('local-song')] }],
  };
  const localPrefs = { disliked: ['local-no'], skipped: ['local-skip'], thumbs: { 'local-like': 'up' } };
  const backup = createMusicBackup({
    liked: [track('import-like')],
    playlists: [
      { id: 'road', name: 'Road trip backup name', tracks: [track('import-song')] },
      { id: 'focus', name: 'Focus', tracks: [] },
    ],
  }, { disliked: ['import-no'], skipped: ['import-skip'], thumbs: { 'import-no': 'down' } });

  const merged = mergeMusicBackup(localLibrary, localPrefs, backup);
  assert.deepEqual(merged.library.liked.map(({ id }) => id).sort(), ['import-like', 'local-like']);
  assert.equal(merged.library.playlists.length, 2);
  const road = merged.library.playlists.find(({ id }) => id === 'road');
  assert.equal(road.name, 'Road trip');
  assert.deepEqual(road.tracks.map(({ id }) => id).sort(), ['import-song', 'local-song']);
  assert.deepEqual(merged.preferences.disliked.sort(), ['import-no', 'local-no']);
  assert.deepEqual(merged.preferences.skipped.sort(), ['import-skip', 'local-skip']);
  assert.equal(merged.preferences.thumbs['import-no'], 'down');
  assert.equal(merged.preferences.thumbs['local-like'], 'up');
});

test('rejects malformed, unsupported, and overlarge backup files', () => {
  assert.throws(() => parseMusicBackup('{broken'), /valid JSON/);
  assert.throws(() => parseMusicBackup(JSON.stringify({ app: 'other', version: 1 })), /supported Free Heart/);
  assert.throws(() => parseMusicBackup(' '.repeat(2 * 1024 * 1024 + 1)), /under 2 MB/);
  const longUrl = `https://cdn.example/${'x'.repeat(2028)}`;
  const oversizedLibrary = {
    liked: Array.from({ length: 500 }, (_, index) => track(`large-${index}`, { artwork: longUrl, permalink: longUrl })),
  };
  assert.throws(() => createMusicBackup(oversizedLibrary, emptyRadioPreferences()), /too large for one backup/);
});

test('normalizes missing or malformed station feedback safely', () => {
  assert.deepEqual(normalizeRadioPreferences({ disliked: [1, 'ok', 'bad id'], skipped: 'nope', thumbs: [] }), {
    disliked: ['ok'], skipped: [], thumbs: {},
  });
  assert.deepEqual(normalizeRadioPreferences(undefined), emptyRadioPreferences());
});

test('ranks liked artists first, then liked genres, while preserving original order for ties', () => {
  const liked = [track('liked', { artist: 'The Example', genre: 'Indie pop' })];
  const candidates = [
    track('same-genre', { artist: 'Another Artist', genre: 'indie POP' }),
    track('no-match', { artist: 'Someone Else', genre: 'Jazz' }),
    track('same-artist', { artist: 'the example', genre: 'Jazz' }),
    track('second-no-match', { artist: 'Different Artist', genre: 'Folk' }),
  ];

  assert.deepEqual(rankMusicTracks(candidates, liked).map(({ id }) => id), [
    'same-artist', 'same-genre', 'no-match', 'second-no-match',
  ]);
  assert.deepEqual(normalizeRadioPreferences({
    thumbs: JSON.parse('{"__proto__":"down","constructor":"up","prototype":"down","safe":"up"}'),
  }).thumbs, { safe: 'up' });
});

test('mood radio shuffles without losing tracks and the world dial prefers stations not heard recently', () => {
  const tracks = [track('one'), track('two'), track('three')];
  const shuffled = shuffleRadioTracks(tracks, () => 0);
  assert.notDeepEqual(shuffled.map(({ id }) => id), tracks.map(({ id }) => id));
  assert.deepEqual(shuffled.map(({ id }) => id).sort(), ['one', 'three', 'two']);
  assert.deepEqual(shuffleRadioTracks([], () => 0), []);

  const stations = [{ stationuuid: 'heard' }, { stationuuid: 'new-a' }, { stationuuid: 'new-b' }];
  assert.equal(chooseRadioStation(stations, ['heard'], () => 0).stationuuid, 'new-a');
  assert.equal(chooseRadioStation(stations, ['new-a', 'new-b', 'heard'], () => 0).stationuuid, 'new-a');
  assert.equal(chooseRadioStation([], []), null);
  assert.equal(chooseRadioStation(stations, [], () => 1).stationuuid, 'new-b');
});
