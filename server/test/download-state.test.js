import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateDownloadProgress, downloadPercent, downloadPercentLabel, groupDownloadPercent, knownDownloadTotal } from '../../web/download-state.mjs';

test('unknown content length never displays a fabricated zero-percent download', () => {
  const task = { status: 'downloading', received: 3_000_000, total: 0 };
  assert.equal(downloadPercent(task), null);
  assert.equal(downloadPercentLabel(task), '—');
  assert.deepEqual(aggregateDownloadProgress([task]), { percent: null, received: 3_000_000, total: null, unknownCount: 1 });
  assert.equal(groupDownloadPercent([task]), null);
});

test('known download lengths report bounded percentages', () => {
  assert.equal(downloadPercent({ status: 'downloading', received: 25, total: 100 }), 25);
  assert.equal(downloadPercentLabel({ status: 'downloading', received: 101, total: 100 }), '99%');
  assert.equal(downloadPercent({ status: 'done', received: 100, total: 100 }), 100);
  assert.equal(groupDownloadPercent([
    { status: 'done', received: 100, total: 100 },
    { status: 'downloading', received: 25, total: 100 },
  ]), 63);
});

test('aggregate progress with mixed known and unknown totals stays indeterminate', () => {
  const result = aggregateDownloadProgress([
    { status: 'downloading', received: 100, total: 200 },
    { status: 'downloading', received: 500, total: 0 },
  ]);
  assert.equal(result.percent, null);
  assert.equal(result.received, 600);
  assert.equal(result.total, null);
  assert.equal(result.unknownCount, 1);
});

test('range response length is not mistaken for the whole movie size', () => {
  assert.equal(knownDownloadTotal({ status: 206, contentRange: 'bytes 0-65535/*', contentLength: '65536' }), 0);
  assert.equal(knownDownloadTotal({ status: 206, contentRange: 'bytes 65536-131071/900000000', contentLength: '65536' }), 900000000);
  assert.equal(knownDownloadTotal({ status: 200, contentLength: '123456789' }), 123456789);
  assert.equal(knownDownloadTotal({ status: 200 }), 0);
});
