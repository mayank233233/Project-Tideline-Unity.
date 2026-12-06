import test from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer } from '../public/js/snapshot-buffer.js';

const state = (sequence, serverTime, x, z = 0, yaw = 0) => ({ sequence, serverTime, x, z, yaw });

test('interpolates on server-time intervals rather than packet-arrival intervals', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push(state(1, 1000, 0, 4), 100);
  buffer.push(state(2, 1100, 10, -4, 1), 260);
  const sample = buffer.sample(260);
  assert.equal(sample.x, 5);
  assert.equal(sample.z, 0);
  assert.equal(sample.yaw, 0.5);
  assert.equal(sample.interpolationMode, 'interpolated');
  assert.equal(sample.interpolationAlpha, 0.5);
  assert.equal(sample.serverTime, 1050);
});

test('server-time interpolation remains stable with jittered packet arrival spacing', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push(state(1, 2000, 0), 100);
  buffer.push(state(2, 2050, 5), 240);
  buffer.push(state(3, 2100, 10), 250);
  const sample = buffer.sample(275);
  assert.equal(sample.x, 7.5);
  assert.equal(sample.interpolationAlpha, 0.5);
});

test('interpolates yaw across the -PI/PI boundary using the short arc', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push(state(1, 1000, 0, 0, 3.1), 100);
  buffer.push(state(2, 1100, 0, 0, -3.1), 200);
  const sample = buffer.sample(200);
  assert.ok(Math.abs(Math.abs(sample.yaw) - Math.PI) < 0.002);
});

test('holds oldest/latest state when the render target is outside retained history', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push(state(1, 1000, 2, 3, 0.4), 100);
  assert.equal(buffer.sample(120).x, 2);
  assert.equal(buffer.sample(120).interpolationMode, 'oldest');
  buffer.push(state(2, 1100, 6, 7, 0.8), 200);
  assert.equal(buffer.sample(1000).x, 6);
  assert.equal(buffer.sample(1000).interpolationMode, 'latest');
});

test('rejects invalid, duplicate and regressing snapshots and bounds history', () => {
  const buffer = new SnapshotBuffer({ delayMs: 0, maxSamples: 3 });
  assert.equal(buffer.push(state(1, 1000, 0), 10), true);
  assert.equal(buffer.push(state(1, 1010, 99), 11), false);
  assert.equal(buffer.push(state(2, 1000, 99), 12), false);
  assert.equal(buffer.push({ ...state(2, 1010, 99), serverTime: NaN }, 12), false);
  assert.equal(buffer.push({ ...state(2, 1010, Infinity), x: Infinity }, 12), false);
  for (let sequence = 2; sequence <= 5; sequence++) {
    assert.equal(buffer.push(state(sequence, 1000 + sequence * 10, sequence), sequence * 10), true);
  }
  assert.equal(buffer.samples.length, 3);
  assert.equal(buffer.samples[0].sequence, 3);
  assert.equal(buffer.sample(1000).x, 5);
});

test('reuses an output object and supports clearing', () => {
  const buffer = new SnapshotBuffer({ delayMs: 0 });
  buffer.push(state(1, 1000, 1, 2), 10);
  const output = {};
  assert.equal(buffer.sample(10, output), output);
  buffer.clear();
  assert.equal(buffer.sample(10, output), null);
});


test('interpolates and validates elevation for Kestrel snapshots', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push({ ...state(1, 1000, 2, 3, 0), y: -1 }, 100);
  buffer.push({ ...state(2, 1100, 4, 5, 0.2), y: 3 }, 200);
  const sample = buffer.sample(200);
  assert.equal(sample.x, 3);
  assert.equal(sample.y, 1);
  assert.equal(sample.z, 4);
  assert.equal(buffer.push({ ...state(3, 1200, 5), y: NaN }, 300), false);
});
