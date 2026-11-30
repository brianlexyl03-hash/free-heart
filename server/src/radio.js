import { z } from 'zod';

const SERVERS = [
  'https://de1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];
const Query = z.string().trim().min(1).max(100);
const Uuid = z.string().uuid();
const headers = { accept: 'application/json', 'user-agent': 'FreeHeart/1.0 (https://github.com/brianlexyl03-hash/free-heart)' };

async function radioRequest(path) {
  let lastError;
  for (const base of SERVERS) {
    try {
      const response = await fetch(base + path, { headers, signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error('Radio directory returned HTTP ' + response.status);
      return await response.json();
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('Radio directory unavailable');
}
function safeStation(item) {
  if (!item?.stationuuid || !item?.name || !Uuid.safeParse(item.stationuuid).success) return null;
  let streamUrl;
  try {
    const url = new URL(item.url_resolved || item.url);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    streamUrl = url.href;
  } catch { return null; }
  let homepage = null;
  try {
    const url = new URL(item.homepage || '');
    if (url.protocol === 'https:' && !url.username && !url.password) homepage = url.href;
  } catch {}
  return {
    stationuuid: String(item.stationuuid),
    name: String(item.name).slice(0, 180),
    streamUrl,
    favicon: /^https:\/\//i.test(item.favicon || '') ? item.favicon : null,
    country: String(item.country || ''),
    countrycode: /^[A-Z]{2}$/.test(String(item.countrycode || '').toUpperCase()) ? String(item.countrycode).toUpperCase() : '',
    language: String(item.language || ''),
    tags: String(item.tags || '').slice(0, 200),
    codec: String(item.codec || ''),
    bitrate: Number(item.bitrate || 0),
    homepage,
  };
}
export function registerRadioRoutes(app) {
  app.get('/api/radio/surprise', async (req, reply) => {
    try {
      const results = await radioRequest('/json/stations/search?' + new URLSearchParams({
        hidebroken: 'true',
        is_https: 'true',
        bitrateMin: '128',
        order: 'random',
        limit: '60',
      }).toString());
      return { provider: 'Radio Browser', stations: (Array.isArray(results) ? results : []).map(safeStation).filter(Boolean) };
    } catch (error) {
      req.log.warn({ message: error.message }, 'Random Radio Browser lookup unavailable');
      return reply.code(503).send({ error: 'radio_unavailable', message: 'The world radio dial is temporarily unavailable.' });
    }
  });

  app.get('/api/radio/stations', async (req, reply) => {
    const q = Query.safeParse(req.query?.q);
    if (!q.success) return reply.code(400).send({ error: 'bad_request', message: 'Enter a station name or genre.' });
    const limit = Math.min(40, Math.max(1, Number(req.query?.limit) || 24));
    const common = { hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: String(limit) };
    try {
      const [byName, byTag] = await Promise.all([
        radioRequest('/json/stations/search?' + new URLSearchParams({ ...common, name: q.data }).toString()),
        radioRequest('/json/stations/search?' + new URLSearchParams({ ...common, tag: q.data }).toString()),
      ]);
      const unique = new Map([...(Array.isArray(byName) ? byName : []), ...(Array.isArray(byTag) ? byTag : [])].map((item) => [item.stationuuid, item]));
      return { provider: 'Radio Browser', stations: [...unique.values()].map(safeStation).filter(Boolean).slice(0, limit) };
    } catch (error) {
      req.log.warn({ message: error.message }, 'Radio Browser lookup unavailable');
      return reply.code(503).send({ error: 'radio_unavailable', message: 'The live radio directory is temporarily unavailable.' });
    }
  });
  app.get('/api/radio/stations/:uuid/play', async (req, reply) => {
    const uuid = Uuid.safeParse(req.params.uuid);
    if (!uuid.success) return reply.code(400).send({ error: 'bad_request', message: 'Invalid radio station identifier.' });
    try {
      const result = await radioRequest('/json/url/' + encodeURIComponent(uuid.data));
      const station = safeStation(result);
      if (!station) return reply.code(502).send({ error: 'radio_unplayable', message: 'This station has no usable stream URL.' });
      return { station };
    } catch (error) {
      req.log.warn({ message: error.message }, 'Radio station could not be opened');
      return reply.code(503).send({ error: 'radio_unavailable', message: 'This station could not be opened right now.' });
    }
  });
}
