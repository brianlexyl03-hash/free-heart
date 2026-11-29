import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactDiagnosticText, redactDiagnosticUrl, redactDiagnosticValue, redactMintPath } from '../src/diagnostics.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('diagnostic sanitizers redact credential values and generated mint tokens', () => {
  const sourceUrl = 'https://user:password@cdn.example/video.m3u8?token=stream-secret&signature=sig-secret&quality=1080p';
  const cleanUrl = redactDiagnosticUrl(sourceUrl);
  assert.ok(!cleanUrl.includes('password'));
  assert.ok(!cleanUrl.includes('stream-secret'));
  assert.ok(!cleanUrl.includes('sig-secret'));
  assert.ok(cleanUrl.includes('quality=1080p'));
  assert.equal(redactMintPath('/api/stream/abcdefghijklmnopqrstuvwx'), '/api/stream/[REDACTED]');
  assert.equal(redactDiagnosticUrl('/malformed?token=malformed-secret'), '/malformed?token=[REDACTED]');

  const cleanText = redactDiagnosticText('payload token=bare-secret and https://cdn.example/v.mp4?access_token=url-secret');
  assert.ok(!cleanText.includes('bare-secret'));
  assert.ok(!cleanText.includes('url-secret'));

  const cleanProbe = redactDiagnosticValue({
    format: { filename: sourceUrl },
    streams: [{ codec_type: 'video', codec_name: 'h264' }],
    access_token: 'probe-secret',
  });
  const serialized = JSON.stringify(cleanProbe);
  assert.ok(!serialized.includes('password'));
  assert.ok(!serialized.includes('stream-secret'));
  assert.ok(!serialized.includes('probe-secret'));
  assert.ok(serialized.includes('h264'));
});

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve()));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('resolve diagnostic is admin-only and returns a token-free provider failure trace', async (t) => {
  const coreServer = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/health') {
      res.end(JSON.stringify({ ok: true, core: 'fixture' }));
      return;
    }
    if (req.url === '/resolve') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'title_not_found', message: 'fixture title not found' }));
      return;
    }
    res.writeHead(404).end('{}');
  });
  await new Promise((resolve, reject) => coreServer.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve()));

  const port = await reservePort();
  const adminPassword = 'phase0-test-admin-password';
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: serverDir,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      CORE_URL: `http://127.0.0.1:${coreServer.address().port}`,
      ADMIN_PASSWORD: adminPassword,
      LOG_LEVEL: 'silent',
      STREAM_ADDON_MANIFESTS: '',
      NEWS_DB_FILE: '/tmp/free-heart-phase0-diagnostic-test.sqlite',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  t.after(async () => {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), delay(3000)]).catch(() => {});
    await new Promise((resolve) => coreServer.close(resolve));
  });

  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) { ready = true; break; }
    } catch { /* wait for startup */ }
    await delay(100);
  }
  assert.ok(ready, `gateway did not start; stderr: ${stderr}`);

  const endpoint = `${base}/api/debug/resolve/wefeedshort%3Aphase0-missing-title`;
  const denied = await fetch(endpoint);
  assert.equal(denied.status, 401);
  const wrongPassword = await fetch(endpoint, { headers: { 'x-admin-password': 'wrong-password' } });
  assert.equal(wrongPassword.status, 401);

  const response = await fetch(endpoint, { headers: { 'x-admin-password': adminPassword } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.trace.id, 'wefeedshort:phase0-missing-title');
  assert.deepEqual(body.trace.providerCandidates, []);
  assert.equal(body.trace.core.status, 'error');
  assert.equal(body.trace.outcome.ok, false);
  assert.equal(body.trace.outcome.status, 404);
  assert.equal(body.trace.winnerMintResult, null);
  assert.equal(/(?:stream|remux|hls-download)\/[A-Za-z0-9_-]{20,40}/.test(JSON.stringify(body)), false);

  const normalResolve = await fetch(`${base}/api/resolve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'wefeedshort:phase0-missing-title' }),
  });
  assert.equal(normalResolve.status, 404);
  assert.deepEqual(await normalResolve.json(), { error: 'title_not_found', message: 'fixture title not found' });
});
