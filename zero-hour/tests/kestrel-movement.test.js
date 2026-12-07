import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKestrelSurfaceIndex,
  buildKestrelBlockerIndex,
  sweepKestrelPlayerCircleAgainstBlockers
} from '../public/shared/kestrel-collision.js';
import { stepKestrelMovement, findKestrelPlayerOverlaps } from '../public/shared/kestrel-movement.js';

function flatSurface(min = -5, max = 5, y = 0) {
  return buildKestrelSurfaceIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    triangleCount: 2,
    triangles: [
      [[min,y,min],[max,y,min],[max,y,max]],
      [[min,y,min],[max,y,max],[min,y,max]]
    ]
  });
}
function blockers(boxes = []) {
  return buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: boxes.length, boxes
  });
}


test('swept player footprint detects thin blockers crossed between endpoints', () => {
  const block = blockers([{
    name: 'thin test wall', center: [0, 1, 0],
    halfExtents: [0.015, 1, 1.5], yaw: 0
  }]);
  const hit = sweepKestrelPlayerCircleAgainstBlockers(
    block, -2, 0, 0, 2, 0, 0, 0.3, 1.8
  );
  assert.notEqual(hit, null, 'a full segment crossing a thin wall must report a hit');
  assert.ok(Math.abs(hit - 0.42125) < 1e-6,
    'first contact must account for the player radius and wall half-thickness');
});

test('swept player footprint handles rotated blockers and rounded corners', () => {
  const rotated = blockers([{
    name: 'rotated test wall', center: [10, 1, 10],
    halfExtents: [1, 1, 0.04], yaw: Math.PI / 4
  }]);
  const cosine = Math.cos(Math.PI / 4);
  const sine = Math.sin(Math.PI / 4);
  const hit = sweepKestrelPlayerCircleAgainstBlockers(
    rotated,
    10 - 2 * cosine, 0, 10 + 2 * sine,
    10 + 2 * cosine, 0, 10 - 2 * sine,
    0.3, 1.8
  );
  assert.notEqual(hit, null, 'the world-space sweep must hit the rotated OBB');
  assert.ok(Math.abs(hit - 0.175) < 1e-6);

  const corner = blockers([{
    name: 'corner test block', center: [0, 1, 0],
    halfExtents: [1, 1, 1], yaw: 0
  }]);
  const miss = sweepKestrelPlayerCircleAgainstBlockers(
    corner, -2, 0, 1.31, 2, 0, 1.31, 0.3, 1.8
  );
  assert.equal(miss, null, 'a path outside the rounded corner radius must remain clear');
});

test('swept blocker contact permits tangent wall sliding and rejects vertical separation', () => {
  const block = blockers([{
    name: 'slide test wall', center: [0, 1, 0],
    halfExtents: [1, 1, 1], yaw: 0
  }]);
  const tangent = sweepKestrelPlayerCircleAgainstBlockers(
    block, -2, 0, 1.3, 2, 0, 1.3, 0.3, 1.8
  );
  assert.equal(tangent, null, 'movement tangent to a wall must remain unblocked');
  const above = sweepKestrelPlayerCircleAgainstBlockers(
    block, -2, 2.1, 0, 2, 2.1, 0, 0.3, 1.8
  );
  assert.equal(above, null, 'a player fully above a blocker must not collide with it');
});


test('Kestrel movement advances on authored ground and normalizes diagonal input', () => {
  const surface = flatSurface();
  const block = blockers();
  const start = { x: 0, y: 0, z: 2 };
  const result = stepKestrelMovement(start, { forward: 1, strafe: 0 }, 0, 0.05, surface, block);
  assert.ok(result);
  assert.equal(result.x, 0);
  assert.equal(result.y, 0);
  assert.ok(Math.abs(result.z - 1.8) < 1e-12, 'forward movement should advance exactly 0.2 m within floating-point tolerance');
  const diagonal = stepKestrelMovement(start, { forward: 1, strafe: 1 }, 0, 0.05, surface, block);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z - 2) - 0.2) < 1e-9);
});

test('Kestrel movement slides along a blocker instead of stopping both axes', () => {
  const surface = flatSurface();
  const block = blockers([{
    name: 'test wall', center: [0, 0.9, 0], halfExtents: [0.2, 0.9, 3], yaw: 0
  }]);
  const result = stepKestrelMovement(
    { x: -0.55, y: 0, z: 0.5 },
    { forward: 1, strafe: 1 }, 0, 0.05, surface, block
  );
  assert.ok(result);
  assert.ok(Math.abs(result.x + 0.5001) < 0.002,
    'swept contact should stop just before the wall instead of dropping a whole substep');
  assert.ok(result.z < 0.5, 'unblocked Z movement should slide along the blocker');
});

test('Kestrel movement rejects voids, excessive floor changes and invalid fixed steps', () => {
  const surface = flatSurface(-1, 1);
  const block = blockers();
  assert.equal(stepKestrelMovement(
    { x: 0.95, y: 0, z: 0 }, { forward: 0, strafe: 1 }, 0, 0.05, surface, block
  ).x, 0.95);
  assert.equal(stepKestrelMovement(
    { x: 3, y: 0, z: 3 }, { forward: 0, strafe: 0 }, 0, 0.05, surface, block
  ), null);
  assert.throws(() => stepKestrelMovement(
    { x: 0, y: 0, z: 0 }, { forward: 0, strafe: 0 }, 0, 0.1, surface, block
  ), RangeError);
});

test('Kestrel player collision detects horizontal body overlap but respects vertical separation', () => {
  const overlapping = [
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'b', x: 0.5, y: 0, z: 0 },
    { id: 'c', x: 0.5, y: 2, z: 0 }
  ];
  assert.deepEqual(findKestrelPlayerOverlaps(overlapping), [['a', 'b']]);
  assert.deepEqual(findKestrelPlayerOverlaps([
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'b', x: 0.6, y: 0, z: 0 }
  ]), [], 'exactly tangent player footprints do not overlap');
});

test('Kestrel player collision rejects malformed and duplicate player states', () => {
  assert.throws(() => findKestrelPlayerOverlaps(null), TypeError);
  assert.throws(() => findKestrelPlayerOverlaps([
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'a', x: 1, y: 0, z: 0 }
  ]), TypeError);
  assert.throws(() => findKestrelPlayerOverlaps([
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'b', x: NaN, y: 0, z: 0 }
  ]), TypeError);
});
