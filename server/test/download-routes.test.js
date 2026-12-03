import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadRouteFor } from '../src/download-routes.js';

test('file downloads bypass the playback remux endpoint and use the same token on the raw stream route', () => {
  assert.equal(downloadRouteFor('file', '/api/remux/opaque-token'), '/api/stream/opaque-token');
  assert.equal(downloadRouteFor('file', '/api/stream/opaque-token'), '/api/stream/opaque-token');
});

test('HLS downloads use the bounded HLS export preflight route', () => {
  assert.equal(downloadRouteFor('hls', '/api/stream/opaque-token'), '/api/hls-download/opaque-token');
  assert.equal(downloadRouteFor('hls', '/api/hls-download/opaque-token'), '/api/hls-download/opaque-token');
});
