import crypto from 'node:crypto';

const SENSITIVE_KEY = /(token|auth|signature|(^|[_-])sig($|[_-])|policy|key|credential|cookie|session|secret|jwt)/i;

export function redactDiagnosticUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.username || url.password) {
      url.username = '[REDACTED]';
      url.password = '[REDACTED]';
    }
    for (const key of [...url.searchParams.keys()]) {
      if (SENSITIVE_KEY.test(key)) url.searchParams.set(key, '[REDACTED]');
    }
    return url.href.replace(/(\/api\/(?:stream|remux|play|hls-download)\/)[\w-]{20,40}/ig, '$1[REDACTED]')
      .replace(/(\/token\/)[^/?#]+/ig, '$1[REDACTED]');
  } catch {
    return String(value || '')
      .replace(/([?&](?:access[_-]?token|refresh[_-]?token|token|authorization|auth|signature|sig|policy|api[_-]?key|secret|credential|cookie|session|jwt)=)[^&#\s]*/ig, '$1[REDACTED]')
      .replace(/Bearer\s+\S+/ig, 'Bearer [REDACTED]');
  }
}

export function redactDiagnosticText(value) {
  return String(value || '')
    .replace(/https?:\/\/[^\s"'<>]+/ig, (url) => redactDiagnosticUrl(url))
    .replace(/Bearer\s+\S+/ig, 'Bearer [REDACTED]')
    .replace(/(["']?(?:access[_-]?token|refresh[_-]?token|token|authorization|auth|signature|sig|policy|api[_-]?key|secret|credential|cookie|session|jwt)[\w.-]*["']?\s*[:=]\s*["']?)([^"'&,}\s]+)/ig, '$1[REDACTED]')
    .slice(0, 1000);
}

export function redactDiagnosticValue(value) {
  if (Array.isArray(value)) return value.map(redactDiagnosticValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactDiagnosticValue(item),
    ]));
  }
  return typeof value === 'string' ? redactDiagnosticText(value) : value;
}

export function redactMintPath(value) {
  return String(value || '').replace(/(\/api\/(?:stream|remux|play|hls-download)\/)[\w-]{20,40}/ig, '$1[REDACTED]');
}

export function isAdminAuthorized(req, password) {
  if (!password) return false;
  const supplied = String(req.headers['x-admin-password'] || '');
  const expectedDigest = crypto.createHash('sha256').update(password).digest();
  const suppliedDigest = crypto.createHash('sha256').update(supplied).digest();
  return crypto.timingSafeEqual(expectedDigest, suppliedDigest);
}
