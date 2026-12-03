import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { haveFfmpeg, registerRemux } from '../src/remux.js';
import { guardStreamStartup } from '../src/streaming.js';

const canUseFfmpeg = haveFfmpeg();

test('stream startup guard rejects a zero-byte body', async () => {
  const result = await guardStreamStartup(Readable.from([]));
  assert.deepEqual(result, { ok: false, reason: 'empty' });
});

test('remux returns probeable MP4 bytes for a valid local media source', { skip: !canUseFfmpeg }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'free-heart-remux-'));
  const inputPath = path.join(dir, 'fixture.mkv');
  const outputPath = path.join(dir, 'remuxed.mp4');
  let sourceServer;
  const app = Fastify({ logger: false });
  const token = 'remux-test-token-0123456789';

  try {
    try {
      execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc=size=128x72:rate=24',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
        '-t', '1.5', '-shortest', '-threads', '1',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-f', 'matroska', '-y', inputPath,
      ], { stdio: 'ignore' });
    } catch (error) {
      t.skip(`The local FFmpeg build cannot create the regression fixture: ${error.message}`);
      return;
    }

    const input = await readFile(inputPath);
    sourceServer = createServer((req, res) => {
      res.writeHead(200, {
        'content-type': 'video/x-matroska',
        'content-length': input.length,
        'accept-ranges': 'none',
      });
      if (req.method === 'HEAD') return res.end();
      return res.end(input);
    });
    await new Promise((resolve, reject) => {
      sourceServer.once('error', reject);
      sourceServer.listen(0, '127.0.0.1', resolve);
    });
    const { port } = sourceServer.address();

    const tokens = new Map([[token, {
      url: `http://127.0.0.1:${port}/fixture.mkv`,
      headers: {},
      exp: Date.now() + 60_000,
    }]]);
    registerRemux(app, { tokens, TTL: 60_000 });

    const response = await app.inject({ method: 'GET', url: `/api/remux/${token}` });
    const media = response.rawPayload;
    assert.equal(response.statusCode, 200, response.payload);
    assert.match(response.headers['content-type'], /^video\/mp4/);
    assert.ok(media.length > 1000, `expected non-empty MP4, got ${media.length} bytes`);
    assert.notEqual(media.indexOf(Buffer.from('moof')), -1, 'expected a fragmented MP4 movie fragment');
    assert.notEqual(media.indexOf(Buffer.from('mdat')), -1, 'expected an MP4 media-data box');

    await writeFile(outputPath, media);
    const probe = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', outputPath,
    ], { encoding: 'utf8' }));
    assert.ok(probe.streams.some((stream) => stream.codec_type === 'video' && stream.codec_name === 'h264'));
  } finally {
    await app.close();
    if (sourceServer) await new Promise((resolve) => sourceServer.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('remux returns a gateway error when FFmpeg exits without producing bytes', { skip: !canUseFfmpeg }, async () => {
  const app = Fastify({ logger: false });
  const token = 'empty-remux-test-token-012345';
  const tokens = new Map([[token, {
    url: 'http://127.0.0.1:9/not-a-media-file.mp4',
    headers: {},
    exp: Date.now() + 60_000,
  }]]);
  registerRemux(app, { tokens, TTL: 60_000 });

  try {
    const response = await app.inject({ method: 'GET', url: `/api/remux/${token}` });
    assert.equal(response.statusCode, 502);
    assert.equal(response.json().error, 'remux_start_failed');
    assert.ok(response.rawPayload.length > 0);
  } finally {
    await app.close();
  }
});
