import { z } from 'zod';

export class CoreUnavailable extends Error {
  constructor(msg = 'Media core is not connected') { super(msg); this.name = 'CoreUnavailable'; }
}
export class CoreClientError extends Error {
  constructor(status, kind, msg) { super(msg); this.name = 'CoreClientError'; this.status = status; this.kind = kind; }
}
export class CoreBadResponse extends Error {
  constructor(msg = 'Media core returned an unexpected response') { super(msg); this.name = 'CoreBadResponse'; }
}

const Item = z.object({
  id: z.string(), title: z.string(),
  year: z.union([z.string(), z.number()]).nullish(),
  poster: z.string().nullish(), type: z.string().nullish(),
  source: z.string().nullish(), isShort: z.boolean().optional(),
  imdbId: z.string().nullish(), imdb_id: z.string().nullish(),
  tmdbId: z.union([z.string(), z.number()]).nullish(), tmdb_id: z.union([z.string(), z.number()]).nullish(),
  ids: z.record(z.unknown()).optional(), externalIds: z.record(z.unknown()).optional(),
});
const Search = z.object({ results: z.array(Item), page: z.number().optional(), hasMore: z.boolean().optional() });
const Title = Item.extend({
  overview: z.string().nullish(),
  episodes: z.array(z.object({ key: z.string(), label: z.string() })).optional(),
});
const Sub = z.object({ lang: z.string().default(''), label: z.string().default(''), url: z.string().min(1) });
const Resolved = z.object({
  url: z.string().min(1),
  kind: z.enum(['file', 'hls']),
  headers: z.record(z.string()).nullish(),
  candidates: z.array(z.object({ url: z.string().min(1), kind: z.enum(['file', 'hls']), headers: z.record(z.string()).nullish() })).nullish(),
  subtitles: z.array(z.unknown()).nullish(),
  resolutions: z.array(z.number()).nullish(),
  selectedResolution: z.number().nullish(),
}).transform((r) => ({
  url: r.url,
  kind: r.kind,
    headers: r.headers || {},
    candidates: (r.candidates || [{ url: r.url, kind: r.kind, headers: r.headers || {} }]).map((candidate) => ({ ...candidate, headers: candidate.headers || {} })),
  subtitles: (r.subtitles || []).map((x) => Sub.safeParse(x)).filter((x) => x.success).map((x) => x.data),
  resolutions: (r.resolutions || []).filter((n) => Number.isInteger(n) && n > 0),
  selectedResolution: Number.isInteger(r.selectedResolution) && r.selectedResolution > 0 ? r.selectedResolution : undefined,
}));
const Health = z.object({ ok: z.boolean(), core: z.string() });

function friendlyCore(status, detail) {
  const d = String(detail || '');
  if (/network connection failed/i.test(d)) return `The server could not reach the media source (${d.replace(/^network connection failed:?\s*/i, '') || 'network error'}).`;
  if (/temporarily unavailable/i.test(d)) return `The media source is temporarily unavailable${d.includes(':') ? ` (${d.split(':').slice(1).join(':').trim()})` : ''}.`;
  if (/failed to parse/i.test(d)) return 'The media source answered in a format the app could not read. It may have changed.';
  return `Media core error ${status}${d ? `: ${d}` : ''}`;
}

// Short-lived cache: fewer hits on the source, one shared request for identical calls,
// and (for search/title only) the last good answer is served if the source is failing.
const cache = new Map();
const inflight = new Map();
async function cached(key, freshMs, staleMs, fn) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.t < freshMs) return structuredClone(hit.v);
  if (inflight.has(key)) return structuredClone(await inflight.get(key));
  const p = (async () => {
    try {
      const v = await fn();
      cache.set(key, { v, t: Date.now() });
      if (cache.size > 400) cache.delete(cache.keys().next().value);
      return v;
    } catch (e) {
      if (hit && staleMs && now - hit.t < staleMs) { console.error('[core] source failing, serving last good answer for', key.split('|')[0]); return hit.v; }
      throw e;
    } finally { inflight.delete(key); }
  })();
  inflight.set(key, p);
  return structuredClone(await p);
}

const BASE = process.env.CORE_URL || 'http://127.0.0.1:7070';
async function call(path, opts = {}) {
  const { timeoutMs = 25000, retries = 3, ...requestOptions } = opts;
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    let r;
    try {
      r = await fetch(BASE + path, { ...requestOptions, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      lastError = new CoreUnavailable('Media core is unreachable');
    }
    if (r?.ok) return r.json().catch(() => { throw new CoreBadResponse(); });
    if (r) {
      if (r.status >= 400 && r.status < 500 && r.status !== 429) {
        const b = await r.json().catch(() => ({}));
        throw new CoreClientError(r.status, b.error || 'core_rejected', b.message || 'Request rejected');
      }
      const b = await r.json().catch(() => ({}));
      const detail = String(b.message || '').replace(/\(?https?:\/\/[^\s)]+\)?:?/g, '<source>').slice(0, 180);
      console.error('[core]', path.split('?')[0], r.status, b.error || '', detail);
      lastError = new CoreBadResponse(friendlyCore(r.status, detail));
    }
    if (attempt < retries - 1) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }
  throw lastError || new CoreBadResponse();
}
const parse = (schema, v, rawOnFailure = false) => {
  const p = schema.safeParse(v);
  if (!p.success) {
    const paths = p.error.issues.map((x) => x.path.join('.') || '(root)');
    console.error('core schema mismatch at', paths.join(', '), p.error.issues.map((x) => `${x.path.join('.') || '(root)'}: ${x.message}`).join(' | '));
    if (rawOnFailure) return v;
    throw new CoreBadResponse(`Core response schema mismatch: ${p.error.issues.map((x) => `${x.path.join('.') || '(root)'}: ${x.message}`).join(' | ')}`);
  }
  return p.data;
};

export const core = {
  enabled: () => Boolean(BASE),
  async health() { return parse(Health, await call('/health')); },
  async search(q, page) { return cached(`search|${String(q).toLowerCase()}|${page}`, 180000, 1800000, async () => parse(Search, await call(`/search?q=${encodeURIComponent(q)}&page=${page}`, { timeoutMs: 10000, retries: 1 }), true)); },
  async shorts(q, page) { return cached(`shorts|${String(q).toLowerCase()}|${page}`, 60000, 0, async () => parse(Search, await call(`/shorts?q=${encodeURIComponent(q)}&page=${page}`, { timeoutMs: 16000, retries: 2 }))); },
  async title(id) { return cached(`title|${id}`, 600000, 43200000, async () => parse(Title, await call(`/title/${encodeURIComponent(id)}`), true)); },
  async resolve(id, episode, resolution) {
    const key = `resolve|${id}|${episode ?? ''}|${resolution ?? ''}`;
    try {
      return await cached(key, 90000, 0, async () => parse(Resolved, await call('/resolve', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, episode: episode ?? null, resolution: resolution ?? null }),
      })));
    } catch (error) {
      cache.delete(key);
      throw error;
    }
  },
};
