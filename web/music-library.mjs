const TRACK_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_BACKUP_CHARS = 2 * 1024 * 1024;

export function emptyMusicLibrary() {
  return { liked: [], playlists: [] };
}

export function emptyRadioPreferences() {
  return { disliked: [], skipped: [], thumbs: {} };
}

function safeText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function normalizeTrack(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.id !== 'string' || !TRACK_ID.test(value.id)) return null;
  const title = safeText(value.title, 180);
  if (!title) return null;
  const duration = Number(value.duration);
  return {
    id: value.id,
    title,
    artist: safeText(value.artist, 120) || 'Unknown artist',
    artwork: safeHttpsUrl(value.artwork),
    duration: Number.isFinite(duration) && duration > 0 ? Math.min(duration, 7 * 24 * 60 * 60) : 0,
    genre: safeText(value.genre, 80),
    permalink: safeHttpsUrl(value.permalink),
    source: 'Audius',
  };
}

function uniqueTracks(values, limit) {
  if (!Array.isArray(values)) return [];
  const byId = new Map();
  for (const value of values) {
    const track = normalizeTrack(value);
    if (track && !byId.has(track.id)) byId.set(track.id, track);
    if (byId.size >= limit) break;
  }
  return [...byId.values()];
}

export function normalizeMusicLibrary(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyMusicLibrary();
  const playlists = [];
  const seen = new Set();
  for (const candidate of Array.isArray(value.playlists) ? value.playlists : []) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    if (typeof candidate.id !== 'string' || !PLAYLIST_ID.test(candidate.id) || seen.has(candidate.id)) continue;
    const name = safeText(candidate.name, 60);
    if (!name) continue;
    seen.add(candidate.id);
    playlists.push({ id: candidate.id, name, tracks: uniqueTracks(candidate.tracks, 1000) });
    if (playlists.length >= 200) break;
  }
  return { liked: uniqueTracks(value.liked, 500), playlists };
}

function uniqueIds(values, limit) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((id) => typeof id === 'string' && TRACK_ID.test(id)))].slice(-limit);
}

export function normalizeRadioPreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyRadioPreferences();
  const thumbs = {};
  if (value.thumbs && typeof value.thumbs === 'object' && !Array.isArray(value.thumbs)) {
    for (const [id, sentiment] of Object.entries(value.thumbs)) {
      if (!['__proto__', 'constructor', 'prototype'].includes(id) && TRACK_ID.test(id) && (sentiment === 'up' || sentiment === 'down')) thumbs[id] = sentiment;
      if (Object.keys(thumbs).length >= 1500) break;
    }
  }
  return {
    disliked: uniqueIds(value.disliked, 500),
    skipped: uniqueIds(value.skipped, 1000),
    thumbs,
  };
}

export function rankMusicTracks(tracks, likedTracks) {
  const artists = new Set((Array.isArray(likedTracks) ? likedTracks : []).map((track) => safeText(track?.artist, 120).toLocaleLowerCase()).filter(Boolean));
  const genres = new Set((Array.isArray(likedTracks) ? likedTracks : []).map((track) => safeText(track?.genre, 80).toLocaleLowerCase()).filter(Boolean));
  return (Array.isArray(tracks) ? tracks : []).map((track, index) => ({
    track,
    index,
    score: (artists.has(safeText(track?.artist, 120).toLocaleLowerCase()) ? 2 : 0)
      + (genres.has(safeText(track?.genre, 80).toLocaleLowerCase()) ? 1 : 0),
  })).sort((a, b) => b.score - a.score || a.index - b.index).map(({ track }) => track);
}

function randomIndex(length, random) {
  const value = Number(random());
  const fraction = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return Math.min(length - 1, Math.floor(fraction * length));
}

export function shuffleRadioTracks(tracks, random = Math.random) {
  const shuffled = Array.isArray(tracks) ? tracks.slice() : [];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = randomIndex(index + 1, random);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function chooseRadioStation(stations, recentIds = [], random = Math.random) {
  const available = Array.isArray(stations)
    ? stations.filter((station) => station && typeof station.stationuuid === 'string' && station.stationuuid)
    : [];
  if (!available.length) return null;
  const recentlyHeard = new Set(Array.isArray(recentIds) ? recentIds : []);
  const unheard = available.filter((station) => !recentlyHeard.has(station.stationuuid));
  let pool = unheard;
  if (!pool.length) {
    const recency = new Map((Array.isArray(recentIds) ? recentIds : []).map((id, index) => [id, index]));
    const oldestSeen = Math.min(...available.map((station) => recency.get(station.stationuuid) ?? Number.MAX_SAFE_INTEGER));
    pool = available.filter((station) => (recency.get(station.stationuuid) ?? Number.MAX_SAFE_INTEGER) === oldestSeen);
  }
  return pool[randomIndex(pool.length, random)] || null;
}

export function createMusicBackup(library, preferences, now = new Date()) {
  const date = new Date(now);
  if (Number.isNaN(date.getTime())) throw new TypeError('Backup date must be valid.');
  const backup = {
    app: 'free-heart-music-backup',
    version: 1,
    exportedAt: date.toISOString(),
    library: normalizeMusicLibrary(library),
    preferences: normalizeRadioPreferences(preferences),
  };
  if (JSON.stringify(backup).length > MAX_BACKUP_CHARS) {
    throw new Error('This library is too large for one backup file. Remove some saved tracks or playlist items, then try again.');
  }
  return backup;
}

export function parseMusicBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_CHARS) {
    throw new Error('That backup is too large. Choose a Free Heart music backup under 2 MB.');
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON. Choose a Free Heart music backup.');
  }
  if (value?.app !== 'free-heart-music-backup' || value?.version !== 1) {
    throw new Error('This backup is not a supported Free Heart music backup.');
  }
  return {
    ...value,
    library: normalizeMusicLibrary(value.library),
    preferences: normalizeRadioPreferences(value.preferences),
  };
}

export function mergeMusicBackup(currentLibrary, currentPreferences, backup) {
  const current = normalizeMusicLibrary(currentLibrary);
  const imported = normalizeMusicLibrary(backup?.library);
  const currentPrefs = normalizeRadioPreferences(currentPreferences);
  const importedPrefs = normalizeRadioPreferences(backup?.preferences);

  const liked = uniqueTracks([...imported.liked, ...current.liked], 500);
  const playlists = new Map(current.playlists.map((playlist) => [playlist.id, playlist]));
  for (const playlist of imported.playlists) {
    const existing = playlists.get(playlist.id);
    playlists.set(playlist.id, existing
      ? { ...existing, tracks: uniqueTracks([...playlist.tracks, ...existing.tracks], 1000) }
      : playlist);
  }

  const thumbs = { ...currentPrefs.thumbs, ...importedPrefs.thumbs };
  return {
    library: { liked, playlists: [...playlists.values()].slice(0, 200) },
    preferences: {
      disliked: uniqueIds([...currentPrefs.disliked, ...importedPrefs.disliked], 500),
      skipped: uniqueIds([...currentPrefs.skipped, ...importedPrefs.skipped], 1000),
      thumbs,
    },
  };
}
