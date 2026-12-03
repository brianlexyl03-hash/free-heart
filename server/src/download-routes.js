export function downloadRouteFor(kind, stream) {
  const url = String(stream || '');
  if (kind === 'hls') return url.replace(/^\/api\/(?:stream|remux|play)\//, '/api/hls-download/');
  return url.replace(/^\/api\/(?:remux|play)\//, '/api/stream/');
}
