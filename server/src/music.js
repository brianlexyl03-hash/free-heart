import { z } from 'zod';
import { Readable } from 'node:stream';

const API = 'https://api.audius.co/v1';
const APP_NAME = process.env.AUDIUS_APP_NAME || 'freeheart';
const API_KEY = String(process.env.AUDIUS_API_KEY || '').trim();
const Query = z.string().trim().min(1).max(100);
const Mood = z.enum(['Peaceful','Romantic','Sentimental','Tender','Easygoing','Yearning','Sophisticated','Sensual','Cool','Gritty','Melancholy','Serious','Brooding','Fiery','Defiant','Aggressive','Rowdy','Excited','Energizing','Empowering','Stirring','Upbeat','Other']);

async function audius(path, query = {}) {
  const url = new URL(API + path);
  url.searchParams.set('app_name', APP_NAME);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  const headers = { accept: 'application/json' };
  if (API_KEY) headers['x-api-key'] = API_KEY;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Object.assign(new Error('Music provider is temporarily unavailable'), { status: response.status });
  const payload = await response.json();
  if (payload?.error) throw new Error('Music provider rejected the request');
  return payload?.data;
}

function track(item) {
  if (!item || !item.id || !item.title) return null;
  const artwork = item.artwork || {};
  return {
    id: String(item.id),
    title: String(item.title).slice(0, 180),
    artist: String(item.user?.name || item.artist || 'Unknown artist').slice(0, 120),
    artwork: [artwork['480x480'], artwork['150x150'], artwork['1000x1000']].find((x) => typeof x === 'string' && /^https:\/\//i.test(x)) || null,
    duration: Number.isFinite(Number(item.duration)) ? Number(item.duration) : 0,
    genre: String(item.genre || ''),
    permalink: typeof item.permalink === 'string' ? item.permalink : null,
    source: 'Audius',
  };
}

export function registerMusicRoutes(app) {
  app.get('/api/music/search', async (req, reply) => {
    const query = Query.safeParse(req.query?.q);
    if (!query.success) return reply.code(400).send({ error: 'bad_request', message: 'Enter a song, artist, or album name.' });
    try {
      const offset = z.coerce.number().int().min(0).max(10000).catch(0).parse(req.query?.offset);
      const mood = req.query?.mood ? Mood.safeParse(req.query.mood) : null;
      if (mood && !mood.success) return reply.code(400).send({ error: 'bad_request', message: 'Unsupported music mood.' });
      const data = await audius('/tracks/search', { query: query.data, limit: 30, offset, mood: mood?.data });
      return { provider: 'Audius', results: (Array.isArray(data) ? data : []).map(track).filter(Boolean) };
    } catch (error) {
      req.log.warn({ status: error.status || 0 }, 'Music search provider unavailable');
      return reply.code(503).send({ error: 'music_unavailable', message: 'Music search is temporarily unavailable. Please try again.' });
    }
  });

  app.get('/api/music/trending', async (req, reply) => {
    try {
      const data = await audius('/tracks/trending', { limit: 30, time: 'week' });
      return { provider: 'Audius', results: (Array.isArray(data) ? data : []).map(track).filter(Boolean) };
    } catch (error) {
      req.log.warn({ status: error.status || 0 }, 'Music trending provider unavailable');
      return reply.code(503).send({ error: 'music_unavailable', message: 'The music catalogue is temporarily unavailable.' });
    }
  });

  app.get('/api/music/stream/:id', async (req, reply) => {
    const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).safeParse(req.params.id);
    if (!id.success) return reply.code(400).send({ error: 'bad_request', message: 'Invalid track identifier.' });
    const target = new URL(API + '/tracks/' + encodeURIComponent(id.data) + '/stream');
    target.searchParams.set('app_name', APP_NAME);
    const headers = { accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8' };
    if (API_KEY) headers['x-api-key'] = API_KEY;
    if (req.headers.range) headers.range = req.headers.range;
    let upstream;
    try { upstream = await fetch(target, { headers, signal: AbortSignal.timeout(30000) }); }
    catch { return reply.code(502).send({ error: 'music_stream_unavailable', message: 'The music stream could not be reached.' }); }
    if (!upstream.ok || !upstream.body) return reply.code(upstream.status === 404 ? 404 : 502).send({ error: 'music_stream_unavailable', message: 'This track is not currently playable.' });
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) reply.header(name, value);
    }
    reply.header('cache-control', 'private, no-store');
    reply.header('x-content-type-options', 'nosniff');
    return reply.code(upstream.status).send(Readable.fromWeb(upstream.body));
  });
}
