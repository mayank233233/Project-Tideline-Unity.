import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  KESTREL_MAP_DEPTH_METRES,
  KESTREL_MAP_WIDTH_METRES,
  kestrelMapHeadingDegrees,
  projectKestrelMapPosition
} from '../public/js/tactical-map.js';

test('Kestrel tactical map uses the authored dimensions and north-up projection', () => {
  assert.equal(KESTREL_MAP_WIDTH_METRES, 160);
  assert.equal(KESTREL_MAP_DEPTH_METRES, 120);
  assert.deepEqual(projectKestrelMapPosition(0, 0), { leftPercent: 0, topPercent: 0 });
  assert.deepEqual(projectKestrelMapPosition(80, 60), { leftPercent: 50, topPercent: 50 });
  assert.deepEqual(projectKestrelMapPosition(160, 120), { leftPercent: 100, topPercent: 100 });
});

test('Kestrel tactical map clamps predicted positions to the boundary', () => {
  assert.deepEqual(projectKestrelMapPosition(-0.5, 130), { leftPercent: 0, topPercent: 100 });
  assert.deepEqual(projectKestrelMapPosition(170, -3), { leftPercent: 100, topPercent: 0 });
  assert.throws(() => projectKestrelMapPosition(NaN, 0), TypeError);
  assert.throws(() => projectKestrelMapPosition(0, Infinity), TypeError);
});

test('Kestrel tactical map heading preserves north-up yaw', () => {
  assert.equal(kestrelMapHeadingDegrees(0), 0);
  assert.equal(kestrelMapHeadingDegrees(Math.PI / 2), 90);
  assert.equal(kestrelMapHeadingDegrees(Math.PI), 180);
  assert.equal(kestrelMapHeadingDegrees(-Math.PI / 2), -90);
  assert.throws(() => kestrelMapHeadingDegrees(Number.NaN), TypeError);
});

test('runtime minimap is the exact authored route layout with both relay sites', async () => {
  const [source, runtime] = await Promise.all([
    readFile(new URL('../maps/kestrel-lock/layout.svg', import.meta.url), 'utf8'),
    readFile(new URL('../public/assets/kestrel/kestrel_lock_minimap.svg', import.meta.url), 'utf8')
  ]);
  assert.equal(runtime, source);
  assert.match(runtime, /cx="126" cy="23"/);
  assert.match(runtime, /cx="123" cy="98"/);
});
