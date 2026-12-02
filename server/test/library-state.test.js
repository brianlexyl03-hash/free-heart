import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibraryState } from '../../web/library-state.mjs';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    values,
  };
}

test('saves unique progress and resumes the latest episode first', () => {
  const storage = memoryStorage();
  const state = createLibraryState(storage);
  assert.equal(state.saveProgress({ id: 'movie:a', title: 'A', time: 125, duration: 1000, poster: '/a.jpg' }), true);
  assert.equal(state.saveProgress({ id: 'series:b', title: 'B', episode: 's1e2', time: 480, duration: 2400 }), true);
  assert.equal(state.saveProgress({ id: 'movie:a', title: 'A', time: 250, duration: 1000 }), true);
  assert.equal(state.continueWatching().length, 2);
  assert.equal(state.getProgress('movie:a').progress, 25);
  assert.equal(state.continueWatching()[0].id, 'movie:a');
});

test('keeps near-finished progress resumable until explicitly removed without touching the watchlist', () => {
  const state = createLibraryState(memoryStorage());
  state.saveProgress({ id: 'movie:a', title: 'A', time: 20, duration: 1000 });
  state.toggleWatchlist({ id: 'movie:a', title: 'A' });
  state.saveProgress({ id: 'movie:a', title: 'A', time: 950, duration: 1000 });
  assert.equal(state.getProgress('movie:a').time, 950);
  assert.equal(state.hasWatchlist('movie:a'), true);
  state.removeProgress('movie:a');
  assert.equal(state.getProgress('movie:a'), null);
  state.saveProgress({ id: 'movie:b', title: 'B', time: 10, duration: 100 });
  state.removeProgress('movie:b');
  assert.equal(state.continueWatching().length, 0);
  assert.equal(state.clearProgress(), true);
});

test('toggles a de-duplicated device-local watchlist', () => {
  const state = createLibraryState(memoryStorage());
  assert.deepEqual(state.toggleWatchlist({ id: 'movie:a', title: 'A' }), { saved: true, ok: true });
  assert.equal(state.toggleWatchlist({ id: 'movie:a', title: 'A' }).saved, false);
  assert.equal(state.hasWatchlist('movie:a'), false);
  assert.deepEqual(state.watchlist(), []);
});

test('handles corrupt or unavailable storage without throwing', () => {
  const corrupt = memoryStorage({ 'free.continue.v1': '{bad json', 'free.watchlist.v1': 'null' });
  const state = createLibraryState(corrupt);
  assert.deepEqual(state.continueWatching(), []);
  assert.deepEqual(state.watchlist(), []);
  const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  const unavailable = createLibraryState(denied);
  assert.equal(unavailable.saveProgress({ id: 'movie:a', title: 'A', time: 2 }), false);
  assert.deepEqual(unavailable.continueWatching(), []);
});
