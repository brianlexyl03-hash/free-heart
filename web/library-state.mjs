const CONTINUE_KEY = 'free.continue.v1';
const WATCHLIST_KEY = 'free.watchlist.v1';
const MAX_ITEMS = 100;

function read(storage, key) {
  try {
    const value = JSON.parse(storage?.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string' && item.id).slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

function write(storage, key, items) {
  try {
    storage?.setItem(key, JSON.stringify(items.slice(0, MAX_ITEMS)));
    return true;
  } catch {
    return false;
  }
}

function itemKey(item) {
  return `${item.id}|${item.episode || ''}`;
}

function cleanItem(item = {}) {
  return {
    id: String(item.id || '').slice(0, 300),
    title: String(item.title || 'Untitled').slice(0, 240),
    poster: String(item.poster || '').slice(0, 2048),
    year: item.year == null ? '' : String(item.year).slice(0, 8),
    type: String(item.type || 'movie').slice(0, 40),
    source: String(item.source || '').slice(0, 80),
    episode: String(item.episode || '').slice(0, 64),
    episodeLabel: String(item.episodeLabel || '').slice(0, 160),
  };
}

export function createLibraryState(storage = globalThis.localStorage) {
  return {
    continueWatching(limit = 12) {
      return read(storage, CONTINUE_KEY)
        .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
        .slice(0, Math.max(0, Math.min(MAX_ITEMS, Number(limit) || 0)));
    },
    getProgress(id, episode = '') {
      return read(storage, CONTINUE_KEY).find((item) => item.id === String(id) && (item.episode || '') === String(episode || '')) || null;
    },
    saveProgress(value = {}) {
      const item = cleanItem(value);
      if (!item.id) return false;
      const time = Math.max(0, Number(value.time) || 0);
      const duration = Math.max(0, Number(value.duration) || 0);
      const progress = duration > 0 ? Math.max(0, Math.min(99, Math.round((time / duration) * 100))) : Math.max(1, Math.min(99, Number(value.progress) || 1));
      const next = [{ ...item, time: Math.floor(time), duration: Math.floor(duration), progress, updatedAt: Number(value.updatedAt) || Date.now() }, ...read(storage, CONTINUE_KEY).filter((old) => itemKey(old) !== itemKey(item))];
      return write(storage, CONTINUE_KEY, next);
    },
    removeProgress(id, episode = '') {
      return write(storage, CONTINUE_KEY, read(storage, CONTINUE_KEY).filter((item) => item.id !== String(id) || (item.episode || '') !== String(episode || '')));
    },
    clearProgress() {
      return write(storage, CONTINUE_KEY, []);
    },
    watchlist() {
      return read(storage, WATCHLIST_KEY).sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0));
    },
    hasWatchlist(id) {
      return read(storage, WATCHLIST_KEY).some((item) => item.id === String(id));
    },
    toggleWatchlist(value = {}) {
      const item = cleanItem(value);
      if (!item.id) return { saved: false, ok: false };
      const current = read(storage, WATCHLIST_KEY);
      if (current.some((old) => old.id === item.id)) {
        return { saved: false, ok: write(storage, WATCHLIST_KEY, current.filter((old) => old.id !== item.id)) };
      }
      return { saved: true, ok: write(storage, WATCHLIST_KEY, [{ ...item, savedAt: Date.now() }, ...current.filter((old) => old.id !== item.id)]) };
    },
    removeWatchlist(id) {
      return write(storage, WATCHLIST_KEY, read(storage, WATCHLIST_KEY).filter((item) => item.id !== String(id)));
    },
  };
}
