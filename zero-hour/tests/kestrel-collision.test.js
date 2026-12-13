import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildKestrelBlockerIndex,
  buildKestrelSurfaceIndex,
  isKestrelPlayerOverlappingBlocker,
  sampleKestrelWalkableHeight,
  sweepKestrelPlayerBlockers,
  validateKestrelBlockerData,
  validateKestrelCollisionData
} from '../public/shared/kestrel-collision.js';

const collisionData = JSON.parse(await readFile(
  new URL('../public/assets/kestrel/kestrel_lock_collision.json', import.meta.url),
  'utf8'
));
const blockerData = JSON.parse(await readFile(
  new URL('../public/assets/kestrel/kestrel_lock_blockers.json', import.meta.url),
  'utf8'
));

test('Kestrel collision export is versioned, finite and matches its triangle count', () => {
  assert.equal(validateKestrelCollisionData(collisionData), collisionData);
  assert.ok(collisionData.triangleCount >= 40);
  assert.equal(collisionData.triangleCount, collisionData.triangles.length);
});

test('spatial index resolves authored walkable triangles at their centroids', () => {
  const index = buildKestrelSurfaceIndex(collisionData);
  assert.equal(index.triangleCount, collisionData.triangles.length);
  for (const triangle of collisionData.triangles) {
    const x = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3;
    const y = (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3;
    const z = (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3;
    const sampled = sampleKestrelWalkableHeight(index, x, z, y, 0.05);
    assert.notEqual(sampled, null, 'triangle centroid must resolve to an authored walkable surface');
    assert.ok(Math.abs(sampled - y) < 0.05);
  }
});

test('surface queries reject voids and excessive elevation changes', () => {
  const index = buildKestrelSurfaceIndex(collisionData);
  assert.equal(sampleKestrelWalkableHeight(index, 500, 500, 0), null);
  const triangle = collisionData.triangles.find(points =>
    Math.max(...points.map(point => point[1])) -
    Math.min(...points.map(point => point[1])) > 0.5
  );
  assert.ok(triangle, 'map must export at least one sloped connector surface');
  const x = triangle.reduce((sum, point) => sum + point[0], 0) / 3;
  const y = triangle.reduce((sum, point) => sum + point[1], 0) / 3;
  const z = triangle.reduce((sum, point) => sum + point[2], 0) / 3;
  assert.equal(sampleKestrelWalkableHeight(index, x, z, y + 20, 0.25), null);
});

test('collision export rejects malformed and degenerate data', () => {
  assert.throws(() => validateKestrelCollisionData({}), TypeError);
  const degenerate = {
    ...collisionData,
    triangleCount: 1,
    triangles: [[[0, 0, 0], [1, 0, 1], [2, 0, 2]]]
  };
  assert.throws(() => buildKestrelSurfaceIndex(degenerate), /degenerate/);
});

test('Kestrel structural and cover blockers are exported as explicit oriented boxes', () => {
  assert.equal(validateKestrelBlockerData(blockerData), blockerData);
  assert.equal(buildKestrelBlockerIndex(blockerData).boxCount, blockerData.boxCount);
  assert.ok(blockerData.boxCount >= 20);
  assert.equal(blockerData.boxCount, blockerData.boxes.length);
  assert.ok(blockerData.boxes.some(box => Math.abs(box.yaw) > 0.01),
    'rotated cover must retain its authored yaw');
});

test('player capsule overlap respects blocker height and horizontal radius', () => {
  const data = {
    schemaVersion: 1,
    mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'test wall', center: [0, 1, 0], halfExtents: [2, 1, 0.2], yaw: 0 }]
  };
  const index = buildKestrelBlockerIndex(data);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 0, 0, 0, 0.3, 1.8), true);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 0, 2.1, 0, 0.3, 1.8), false);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 0, 0, 0.6, 0.3, 1.8), false);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 2.25, 0, 0, 0.3, 1.8), true);
});

test('player-radius query checks neighboring spatial-hash cells', () => {
  const data = {
    schemaVersion: 1,
    mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'cell-edge wall', center: [3.7, 1, 0], halfExtents: [0.2, 1, 0.2], yaw: 0 }]
  };
  const index = buildKestrelBlockerIndex(data, 4);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 4.05, 0, 0, 0.3, 1.8), true);
});

test('rotated blocker boxes transform player positions into authored local space', () => {
  const data = {
    schemaVersion: 1,
    mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'rotated wall', center: [10, 1, 10], halfExtents: [2, 1, 0.2], yaw: Math.PI / 2 }]
  };
  const index = buildKestrelBlockerIndex(data);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 10, 0, 11.9, 0.3, 1.8), true);
  assert.equal(isKestrelPlayerOverlappingBlocker(index, 11.9, 0, 10, 0.3, 1.8), false);
});

test('blocker validation rejects non-finite and non-positive extents', () => {
  assert.throws(() => validateKestrelBlockerData({}), TypeError);
  const invalid = {
    ...blockerData,
    boxes: [{ name: 'bad', center: [0, 0, 0], halfExtents: [1, 0, 1], yaw: 0 }],
    boxCount: 1
  };
  assert.throws(() => validateKestrelBlockerData(invalid), TypeError);
});


test('continuous blocker sweep stops at a thin wall without tunnelling', () => {
  const index = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'thin wall', center: [0, 1, 0], halfExtents: [0.05, 1, 0.2], yaw: 0 }]
  });
  const hit = sweepKestrelPlayerBlockers(index, -2, 0, 0, 4, 0, 0.3, 1.8);
  assert.ok(Math.abs(hit - 0.4125) < 1e-9);
  assert.equal(sweepKestrelPlayerBlockers(index, -2, 3, 0, 4, 0, 0.3, 1.8), null,
    'vertically separated motion must pass');
});

test('continuous blocker sweep handles rotated boxes and rejects a rounded-corner graze', () => {
  const rotated = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'rotated thin wall', center: [0, 1, 0], halfExtents: [2, 1, 0.1], yaw: Math.PI / 2 }]
  });
  const hit = sweepKestrelPlayerBlockers(rotated, -2, 0, 0, 4, 0, 0.3, 1.8);
  assert.ok(Math.abs(hit - 0.4) < 1e-9);

  const corner = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'corner wall', center: [0, 1, 0], halfExtents: [0.05, 1, 0.2], yaw: 0 }]
  });
  assert.equal(sweepKestrelPlayerBlockers(corner, -2, 0, 0.5001, 4, 0, 0.3, 1.8), null,
    'a path outside the rounded corner radius must not produce a false hit');
});

test('continuous blocker sweep validates its input contract', () => {
  const index = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 0, boxes: []
  });
  assert.equal(sweepKestrelPlayerBlockers(index, 0, 0, 0, 1, 0), null);
  assert.throws(() => sweepKestrelPlayerBlockers(index, 0, 0, 0, Infinity, 0), RangeError);
});


test('continuous blocker sweep treats exact side tangency consistently', () => {
  const index = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'tangent test wall', center: [0, 1, 0], halfExtents: [0.05, 1, 0.2], yaw: 0 }]
  });

  // A footprint exactly tangent to the left face may move away or slide
  // parallel to the face without being reported as penetrating it.
  assert.equal(sweepKestrelPlayerBlockers(index, -0.35, 0, 0, -1, 0, 0.3, 1.8), null);
  assert.equal(sweepKestrelPlayerBlockers(index, -0.35, 0, -2, 0, 4, 0.3, 1.8), null);

  // Moving inward from the same tangent position must block immediately.
  assert.equal(sweepKestrelPlayerBlockers(index, -0.35, 0, 0, 1, 0, 0.3, 1.8), 0);
});

test('continuous blocker sweep reports an initially penetrating footprint at time zero', () => {
  const index = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{ name: 'overlap test wall', center: [0, 1, 0], halfExtents: [0.5, 1, 0.5], yaw: 0 }]
  });
  assert.equal(sweepKestrelPlayerBlockers(index, 0, 0, 0, 3, 0, 0.3, 1.8), 0);
});
