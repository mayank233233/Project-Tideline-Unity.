import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildKestrelSurfaceIndex,
  buildKestrelBlockerIndex,
  sampleKestrelWalkableHeight,
  isKestrelPlayerOverlappingBlocker,
  validateKestrelCollisionData,
  validateKestrelBlockerData
} from '../public/shared/kestrel-collision.js';
import { createKestrelMovementProfile } from '../public/shared/kestrel-movement.js';
import { KESTREL_WEAPON, resolveKestrelShot } from '../public/shared/kestrel-combat.js';
import { MAP_PLAYER_BOUNDS, isMapPlayerPositionValid } from '../public/shared/map-bounds.js';

const readJson = relative => JSON.parse(readFileSync(
  fileURLToPath(new URL(relative, import.meta.url)), 'utf8'
));
const layout = readJson('../maps/duel-yard/layout.json');
const surfaces = readJson('../public/assets/duel-yard/duel_yard_collision.json');
const blockers = readJson('../public/assets/duel-yard/duel_yard_blockers.json');
const profile = createKestrelMovementProfile(surfaces, blockers);
const surfaceIndex = buildKestrelSurfaceIndex(surfaces);
const blockerIndex = buildKestrelBlockerIndex(blockers);

function advanceTo(position, target, label) {
  const dx = target[0] - position.x;
  const dz = target[1] - position.z;
  const distance = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, -dz);
  const maxTicks = Math.ceil(distance / (4 * 0.05)) + 80;
  let stalled = 0;
  for (let tick = 0; tick < maxTicks; tick++) {
    const before = position;
    const next = profile.step(before, { forward: 1, strafe: 0, yaw }, 0.05);
    assert.ok(next, label + ' must retain a grounded, valid movement state');
    const moved = Math.hypot(next.x - before.x, next.z - before.z);
    position.x = next.x;
    position.y = next.y;
    position.z = next.z;
    if (Math.hypot(target[0] - position.x, target[1] - position.z) <= 0.45) return;
    stalled = moved < 1e-8 ? stalled + 1 : 0;
    assert.ok(stalled < 12, label + ' must not stall before ' + JSON.stringify(target));
  }
  assert.fail(label + ' did not reach ' + JSON.stringify(target));
}

test('Duel Yard runtime exports and manifest use a separate map identity', () => {
  assert.equal(layout.id, 'duel-yard');
  assert.deepEqual([surfaces.mapId, blockers.mapId], ['duel-yard', 'duel-yard']);
  assert.equal(validateKestrelCollisionData(surfaces), surfaces);
  assert.equal(validateKestrelBlockerData(blockers), blockers);
  assert.equal(surfaces.triangleCount, surfaces.triangles.length);
  assert.equal(blockers.boxCount, blockers.boxes.length);
  assert.ok(blockers.boxCount >= 20, 'authored structures and cover need explicit OBBs');
  assert.equal(profile.mapId, 'duel-yard');
  assert.equal(layout.lanes.length, 3);
  assert.equal(layout.spawnPoints.length, 2);
});

test('both Duel Yard spawn capsules are grounded, clear and face one another', () => {
  const [alpha, bravo] = layout.spawnPoints;
  assert.deepEqual([alpha.team, bravo.team], ['attackers', 'defenders']);
  for (const spawn of [alpha, bravo]) {
    const floorY = sampleKestrelWalkableHeight(
      surfaceIndex, spawn.x, spawn.z, spawn.y, 0.1
    );
    assert.equal(floorY, 0, spawn.id + ' must use the single arena ground plane');
    assert.equal(isKestrelPlayerOverlappingBlocker(
      blockerIndex, spawn.x, floorY, spawn.z, 0.3, 1.8
    ), false, spawn.id + ' must have clear standing space');
    const forwardX = Math.sin(spawn.yaw);
    const forwardZ = -Math.cos(spawn.yaw);
    const dx = bravo.x - alpha.x;
    const dz = bravo.z - alpha.z;
    const dot = spawn === alpha
      ? forwardX * dx + forwardZ * dz
      : -forwardX * dx - forwardZ * dz;
    assert.ok(dot > 0, spawn.id + ' must face toward the opposing spawn');
    assert.ok(Math.abs(spawn.yaw) <= Math.PI);
  }
  assert.ok(Math.hypot(alpha.x - bravo.x, alpha.z - bravo.z) >= 20);
});

test('west and east flank routes stay connected from both spawn directions', () => {
  const alpha = layout.spawnPoints[0];
  const bravo = layout.spawnPoints[1];
  for (const route of layout.routes) {
    for (const direction of [
      { start: alpha, end: bravo, waypoints: route.waypoints, label: 'alpha-to-bravo' },
      {
        start: bravo,
        end: alpha,
        waypoints: route.waypoints.slice().reverse(),
        label: 'bravo-to-alpha'
      }
    ]) {
      const position = { x: direction.start.x, y: direction.start.y, z: direction.start.z };
      for (const waypoint of direction.waypoints) {
        advanceTo(position, waypoint, route.id + ' ' + direction.label);
      }
      advanceTo(position, [direction.end.x, direction.end.z], route.id + ' exit ' + direction.label);
      assert.ok(Math.abs(position.y) < 1e-9,
        route.id + ' ' + direction.label + ' must remain on the authored ground plane');
    }
  }
});

test('central firing lane is clear while mirrored compressor banks block flank shots', () => {
  const alpha = {
    id: 'alpha-player', team: 'attackers', x: 0, y: 0, z: -12.5,
    yaw: Math.PI, pitch: 0, alive: true
  };
  const bravo = {
    id: 'bravo-player', team: 'defenders', x: 0, y: 0, z: 12.5,
    yaw: 0, pitch: 0, alive: true
  };
  const central = resolveKestrelShot(alpha, [alpha, bravo], blockers);
  assert.equal(central.outcome, 'hit');
  assert.equal(central.targetId, bravo.id);
  assert.ok(central.distance < KESTREL_WEAPON.rangeM);

  const westShooter = { ...alpha, x: -13, z: -12.5, yaw: Math.PI };
  const westTarget = { ...bravo, x: -13, z: 12.5 };
  const west = resolveKestrelShot(westShooter, [westShooter, westTarget], blockers);
  assert.equal(west.outcome, 'blocked', 'west compressor casing must stop a lane shot');

  const eastShooter = { ...alpha, x: 13, z: -12.5, yaw: Math.PI };
  const eastTarget = { ...bravo, x: 13, z: 12.5 };
  const east = resolveKestrelShot(eastShooter, [eastShooter, eastTarget], blockers);
  assert.equal(east.outcome, 'blocked', 'east compressor casing must stop a lane shot');
});


test('snapshot position bounds match the signed Duel Yard and positive Kestrel coordinate spaces', () => {
  assert.deepEqual(MAP_PLAYER_BOUNDS['duel-yard'], layout.dimensions.bounds);
  for (const spawn of layout.spawnPoints) {
    assert.equal(isMapPlayerPositionValid('duel-yard', spawn.x, spawn.z), true,
      spawn.id + ' must be accepted by client snapshot validation');
  }
  assert.equal(isMapPlayerPositionValid('duel-yard', -24, -16), true);
  assert.equal(isMapPlayerPositionValid('duel-yard', 24, 16), true);
  assert.equal(isMapPlayerPositionValid('duel-yard', -24.001, 0), false);
  assert.equal(isMapPlayerPositionValid('duel-yard', 0, 16.001), false);
  assert.equal(isMapPlayerPositionValid('kestrel-lock', 0, 0), true);
  assert.equal(isMapPlayerPositionValid('kestrel-lock', 160, 120), true);
  assert.equal(isMapPlayerPositionValid('kestrel-lock', -0.001, 60), false);
  assert.equal(isMapPlayerPositionValid('kestrel-lock', 80, 120.001), false);
});
