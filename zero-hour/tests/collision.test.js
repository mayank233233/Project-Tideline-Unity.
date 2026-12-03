import test from 'node:test';
import assert from 'node:assert/strict';
import { canOccupyXZ, collectWorldXZBounds, INDUSTRIAL_HALL_BOUNDS } from '../public/js/collision.js';

test('collects padded X/Z bounds after updating each mesh world matrix', () => {
  let updated = false;
  const mesh = {
    getTotalVertices: () => 8,
    computeWorldMatrix: force => { updated = force === true; },
    getBoundingInfo: () => ({
      boundingBox: {
        minimumWorld: { x: -2, z: 3 },
        maximumWorld: { x: 2, z: 5 }
      }
    })
  };
  assert.deepEqual(collectWorldXZBounds([mesh]), {
    minX: -2.38, maxX: 2.38, minZ: 2.62, maxZ: 5.38
  });
  assert.equal(updated, true);
});

test('ignores non-renderable meshes and returns null for an empty asset', () => {
  assert.equal(collectWorldXZBounds([null, { getTotalVertices: () => 0 }]), null);
});

test('blocks movement through an imported obstacle while allowing adjacent movement', () => {
  const obstacles = [{ minX: -1, maxX: 1, minZ: -1, maxZ: 1 }];
  assert.equal(canOccupyXZ(0, 0, obstacles), false);
  assert.equal(canOccupyXZ(1.2, 0, obstacles), true);
  assert.equal(canOccupyXZ(0, 1.2, obstacles), true);
});

test('keeps the player inside the industrial hall perimeter', () => {
  assert.equal(canOccupyXZ(0, 0), true);
  assert.equal(canOccupyXZ(12.34, 0), true);
  assert.equal(canOccupyXZ(12.35, 0), false);
  assert.equal(canOccupyXZ(0, -12.36), false);
  assert.equal(canOccupyXZ(Number.NaN, 0), false);
  assert.deepEqual(INDUSTRIAL_HALL_BOUNDS, { minX: -12.35, maxX: 12.35, minZ: -12.35, maxZ: 12.35 });
});

test('rejects invalid collision padding', () => {
  assert.throws(() => collectWorldXZBounds([], -0.1), RangeError);
  assert.throws(() => collectWorldXZBounds([], Number.NaN), RangeError);
});
