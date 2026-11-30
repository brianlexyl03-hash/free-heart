import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerRadioRoutes } from '../src/radio.js';

const uuid = 'd9428888-122b-4a9e-b99d-50b1412a3c01';
const station = (overrides = {}) => ({
  stationuuid: uuid,
  name: 'World FM',
  url: 'http://legacy.example/live',
  url_resolved: 'https://streams.example/live.mp3',
  homepage: 'https://station.example/',
  favicon: 'https://station.example/icon.png',
  country: 'Exampleland',
  countrycode: 'xy',
  language: 'English',
  tags: 'world,jazz',
  codec: 'MP3',
  bitrate: 128,
  ...overrides,
});

test('world-radio discovery requests random healthy HTTPS streams and filters unsafe results', async (t) => {
  const app = Fastify({ logger: false });
  registerRadioRoutes(app);
  let requestedUrl;
  t.mock.method(globalThis, 'fetch', async (input) => {
    requestedUrl = new URL(String(input));
    return new Response(JSON.stringify([
      station(),
      station({ stationuuid: 'not-a-uuid', name: 'Bad identifier' }),
      station({ stationuuid: '49b8b226-4d93-4d55-9434-a19c1fac962e', name: 'Insecure', url_resolved: 'http://not-https.example/stream' }),
    ]), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  try {
    const response = await app.inject('/api/radio/surprise');
    assert.equal(response.statusCode, 200);
    assert.equal(requestedUrl.pathname, '/json/stations/search');
    assert.equal(requestedUrl.searchParams.get('hidebroken'), 'true');
    assert.equal(requestedUrl.searchParams.get('is_https'), 'true');
    assert.equal(requestedUrl.searchParams.get('bitrateMin'), '128');
    assert.equal(requestedUrl.searchParams.get('order'), 'random');
    assert.equal(requestedUrl.searchParams.get('limit'), '60');
    const payload = response.json();
    assert.equal(payload.provider, 'Radio Browser');
    assert.equal(payload.stations.length, 1);
    assert.equal(payload.stations[0].countrycode, 'XY');
    assert.equal(payload.stations[0].homepage, 'https://station.example/');
    assert.equal(payload.stations[0].streamUrl, 'https://streams.example/live.mp3');
  } finally {
    await app.close();
  }
});

test('station play endpoint uses the Radio Browser click-count endpoint', async (t) => {
  const app = Fastify({ logger: false });
  registerRadioRoutes(app);
  let requestedUrl;
  t.mock.method(globalThis, 'fetch', async (input) => {
    requestedUrl = new URL(String(input));
    return new Response(JSON.stringify(station()), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  try {
    const response = await app.inject(`/api/radio/stations/${uuid}/play`);
    assert.equal(response.statusCode, 200);
    assert.equal(requestedUrl.pathname, `/json/url/${uuid}`);
    assert.equal(response.json().station.stationuuid, uuid);
  } finally {
    await app.close();
  }
});
