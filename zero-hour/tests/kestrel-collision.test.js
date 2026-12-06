import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildKestrelSurfaceIndex,
  sampleKestrelWalkableHeight,
  validateKestrelCollisionData
} from '../public/shared/kestrel-collision.js';

const collisionData = JSON.parse(await readFile(
  new URL('../public/assets/kestrel/kestrel_lock_collision.json', import.meta.url),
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
