import test from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer } from '../public/js/snapshot-buffer.js';

test('interpolates remote position between timestamped snapshots', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push({ sequence: 1, x: 0, z: 4, yaw: 0 }, 100);
  buffer.push({ sequence: 2, x: 10, z: -4, yaw: 1 }, 200);
  const sample = buffer.sample(200);
  assert.equal(sample.x, 5);
  assert.equal(sample.z, 0);
  assert.equal(sample.yaw, 0.5);
});

test('interpolates yaw across the -PI/PI boundary using the short arc', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push({ sequence: 1, x: 0, z: 0, yaw: 3.1 }, 100);
  buffer.push({ sequence: 2, x: 0, z: 0, yaw: -3.1 }, 200);
  const sample = buffer.sample(200);
  assert.ok(Math.abs(Math.abs(sample.yaw) - Math.PI) < 0.002);
});

test('holds the first or latest sample when no interpolation pair is available', () => {
  const buffer = new SnapshotBuffer({ delayMs: 50 });
  buffer.push({ sequence: 1, x: 2, z: 3, yaw: 0.4 }, 100);
  assert.equal(buffer.sample(120).x, 2);
  buffer.push({ sequence: 2, x: 6, z: 7, yaw: 0.8 }, 200);
  assert.equal(buffer.sample(1000).x, 6);
});

test('rejects invalid and out-of-order snapshots and bounds retained history', () => {
  const buffer = new SnapshotBuffer({ delayMs: 0, maxSamples: 3 });
  assert.equal(buffer.push({ sequence: 1, x: 0, z: 0, yaw: 0 }, 10), true);
  assert.equal(buffer.push({ sequence: 1, x: 99, z: 99, yaw: 0 }, 11), false);
  assert.equal(buffer.push({ sequence: 2, x: Infinity, z: 0, yaw: 0 }, 12), false);
  for (let sequence = 2; sequence <= 5; sequence++) {
    buffer.push({ sequence, x: sequence, z: sequence, yaw: 0 }, sequence * 10);
  }
  assert.equal(buffer.samples.length, 3);
  assert.equal(buffer.samples[0].sequence, 3);
  assert.equal(buffer.sample(1000).x, 5);
});

test('reuses a caller-provided output object and supports clearing', () => {
  const buffer = new SnapshotBuffer({ delayMs: 0 });
  buffer.push({ sequence: 1, x: 1, z: 2, yaw: 0 }, 10);
  const output = {};
  assert.equal(buffer.sample(10, output), output);
  buffer.clear();
  assert.equal(buffer.sample(10, output), null);
});
