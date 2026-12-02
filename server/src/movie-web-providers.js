import { makeProviders, makeStandardFetcher, targets } from '@movie-web/providers';

const providers = makeProviders({
  fetcher: makeStandardFetcher(fetch),
  target: targets.NATIVE,
  consistentIpForRequests: true,
});

export function parseMovieWebIdentity(value) {
  const id = String(value || '');
  const imdbId = id.match(/tt\d{6,10}/i)?.[0] || undefined;
  const tmdbMatch = id.match(/tmdb[-_:](?:movie[-_:])?(\d{1,10})/i);
  const tmdbId = tmdbMatch?.[1] || undefined;
  return { imdbId, tmdbId };
}

function streamHeaders(stream) {
  return { ...(stream?.headers || {}), ...(stream?.preferredHeaders || {}) };
}

function qualityHeight(value) {
  const q = String(value || '').toLowerCase();
  if (q === '4k') return 2160;
  const height = Number(q);
  return Number.isInteger(height) && height >= 144 && height <= 4320 ? height : null;
}

export function mapMovieWebStream(stream, sourceId, providerName = sourceId) {
  const headers = streamHeaders(stream);
  let streams = [];
  if (stream?.type === 'hls' && stream.playlist) {
    streams = [{ url: stream.playlist, kind: 'hls', headers, provider: providerName, sourceId, resolution: null }];
  } else if (stream?.type === 'file' && stream.qualities) {
    streams = Object.entries(stream.qualities)
      .filter(([, file]) => file?.url)
      .map(([quality, file]) => ({
        url: file.url,
        kind: 'file',
        headers,
        provider: providerName,
        sourceId,
        resolution: qualityHeight(quality),
      }))
      .sort((a, b) => (b.resolution || 0) - (a.resolution || 0));
  }
  const subtitles = (stream?.captions || [])
    .filter((caption) => caption?.url)
    .map((caption) => ({
      url: caption.url,
      lang: String(caption.language || caption.lang || ''),
      label: String(caption.language || caption.lang || 'Subtitle'),
      headers,
    }));
  return { streams, subtitles };
}

export async function resolveMovieWebSources({ id, title, year, type = 'movie', episode } = {}) {
  const name = String(title || '').trim();
  const mediaType = String(type || '').toLowerCase();
  if (!name || !['movie', 'film', 'feature'].includes(mediaType) || episode) {
    return { streams: [], provider: null, subtitles: [], reason: 'unsupported_media' };
  }
  const { imdbId, tmdbId } = parseMovieWebIdentity(id);
  if (!imdbId && !tmdbId) {
    return { streams: [], provider: null, subtitles: [], reason: 'movie_id_not_supported' };
  }

  const media = {
    type: 'movie',
    title: name.slice(0, 180),
    releaseYear: Number.parseInt(String(year || ''), 10) || 0,
    tmdbId: tmdbId || '0',
    ...(imdbId ? { imdbId } : {}),
  };

  let timer;
  try {
    const output = await Promise.race([
      providers.runAll({ media }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('movie-web provider timeout')), 20000);
        timer.unref?.();
      }),
    ]);
    if (!output?.stream) return { streams: [], provider: null, subtitles: [], reason: 'no_provider_result' };
    const provider = providers.getMetadata(output.sourceId)?.name || output.sourceId || 'movie-web provider';
    const mapped = mapMovieWebStream(output.stream, output.sourceId, provider);
    return { ...mapped, provider, reason: mapped.streams.length ? 'resolved' : 'unsupported_stream' };
  } catch (error) {
    return { streams: [], provider: null, subtitles: [], reason: String(error?.message || error).slice(0, 180) };
  } finally {
    clearTimeout(timer);
  }
}
