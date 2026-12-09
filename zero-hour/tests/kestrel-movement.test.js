import test from 'node:test';
import assert from 'node:assert/strict';
import { buildKestrelSurfaceIndex, buildKestrelBlockerIndex } from '../public/shared/kestrel-collision.js';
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
  assert.ok(result.x < -0.3, 'wall should block X movement');
  assert.ok(result.z < 0.5, 'unblocked Z movement should slide');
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


test('Kestrel movement continuously stops before a thin blocker under a long fixed-step displacement', () => {
  const surface = flatSurface(-10, 10);
  const block = blockers([{
    name: 'thin sweep wall', center: [0, 0.9, 0], halfExtents: [0.05, 0.9, 1], yaw: 0
  }]);
  const result = stepKestrelMovement(
    { x: -2, y: 0, z: 0 },
    { forward: 1, strafe: 0 }, Math.PI / 2, 0.05, surface, block,
    { speed: 100 }
  );
  assert.ok(result);
  assert.ok(result.x < -0.35 && result.x > -0.351,
    'player centre should stop just outside the wall plus capsule radius');
});
