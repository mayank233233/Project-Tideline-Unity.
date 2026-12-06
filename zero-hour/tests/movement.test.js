import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOVE_SPEED,
  OBSTACLES,
  PLAYER_RADIUS,
  WORLD_LIMIT,
  isPositionFree,
  normalizeMovementInput,
  stepMovement
} from '../public/shared/movement.js';

const closeTo = (actual, expected, epsilon = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be close to ${expected}`);

test('movement uses one 4-unit/s speed and the documented camera axes', () => {
  // Use the actual clear spawn lane; (0, 0) is inside the central obstacle's collision radius.
  const spawn = { x: 0, z: 8.5 };
  const forward = stepMovement(spawn, { forward: 1, strafe: 0 }, 0, 0.05);
  closeTo(forward.x, 0);
  closeTo(forward.z, spawn.z - MOVE_SPEED * 0.05);

  const right = stepMovement(spawn, { forward: 0, strafe: 1 }, 0, 0.05);
  closeTo(right.x, MOVE_SPEED * 0.05);
  closeTo(right.z, spawn.z);

  const turned = stepMovement(spawn, { forward: 1, strafe: 0 }, Math.PI / 2, 0.05);
  closeTo(turned.x, MOVE_SPEED * 0.05);
  closeTo(turned.z, spawn.z);
});

test('diagonal input is normalized and never exceeds straight-line speed', () => {
  const result = stepMovement({ x: 0, z: 8.5 }, { forward: 1, strafe: 1 }, 0, 0.05);
  const distance = Math.hypot(result.x, result.z - 8.5);
  closeTo(distance, MOVE_SPEED * 0.05);
  const normalized = normalizeMovementInput({ forward: 1, strafe: 1 });
  closeTo(Math.hypot(normalized.forward, normalized.strafe), 1);
});

test('shared obstacle geometry is immutable and collision blocks the same positions', () => {
  assert.equal(Object.isFrozen(OBSTACLES), true);
  assert.equal(Object.isFrozen(OBSTACLES[0]), true);
  assert.equal(OBSTACLES.length, 11);
  assert.equal(isPositionFree(0, -1), false);
  assert.equal(isPositionFree(0, 8.5), true);
  assert.equal(PLAYER_RADIUS, 0.3);
});

test('obstacle and world-bound collisions prevent penetration', () => {
  const obstacleBlocked = stepMovement(
    { x: 0, z: -1.95 },
    { forward: 1, strafe: 0 },
    Math.PI,
    0.05
  );
  closeTo(obstacleBlocked.x, 0);
  closeTo(obstacleBlocked.z, -1.95);

  const boundaryBlocked = stepMovement(
    { x: WORLD_LIMIT - 0.05, z: 8 },
    { forward: 1, strafe: 0 },
    Math.PI / 2,
    0.05
  );
  closeTo(boundaryBlocked.x, WORLD_LIMIT - 0.05);
  closeTo(boundaryBlocked.z, 8);
});

test('invalid movement data and time steps are rejected', () => {
  assert.throws(() => normalizeMovementInput({ forward: 2, strafe: 0 }), RangeError);
  assert.throws(() => normalizeMovementInput({ forward: NaN, strafe: 0 }), RangeError);
  assert.throws(() => stepMovement({ x: 0, z: 0 }, { forward: 0, strafe: 0 }, Infinity, 0.05), RangeError);
  assert.throws(() => stepMovement({ x: 0, z: 0 }, { forward: 0, strafe: 0 }, 0, -0.01), RangeError);
});
