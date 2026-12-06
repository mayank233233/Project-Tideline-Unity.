import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { ClientPrediction } from '../public/js/client-prediction.js';
import { stepMovement } from '../public/shared/movement.js';
import { buildKestrelSurfaceIndex, buildKestrelBlockerIndex } from '../public/shared/kestrel-collision.js';
import { stepKestrelMovement, createKestrelMovementProfile } from '../public/shared/kestrel-movement.js';
import { stepKestrelAuthority } from '../multiplayer.js';

const closeTo = (actual, expected, epsilon = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be close to ${expected}`);

function step(position, command) {
  return stepMovement(position, command, command.yaw, 0.05);
}

test('predicts sequential 20 Hz commands immediately', () => {
  const spawn = { x: 0, z: 8.5 };
  const prediction = new ClientPrediction({ position: spawn });
  const first = { sequence: 1, forward: 1, strafe: 0, yaw: 0 };
  const second = { sequence: 2, forward: 0, strafe: 1, yaw: 0 };
  const expected = step(step(spawn, first), second);

  prediction.predict(first);
  const predicted = prediction.predict(second);

  closeTo(predicted.x, expected.x);
  closeTo(predicted.z, expected.z);
  assert.equal(prediction.pendingCount, 2);
  assert.equal(prediction.lastAcknowledgedSequence, 0);
});

test('reconciliation drops acknowledged commands and replays the remainder', () => {
  const spawn = { x: 0, z: 8.5 };
  const commands = [
    { sequence: 1, forward: 1, strafe: 0, yaw: 0 },
    { sequence: 2, forward: 0, strafe: 1, yaw: 0 },
    { sequence: 3, forward: 1, strafe: 0, yaw: Math.PI / 2 }
  ];
  const prediction = new ClientPrediction({ position: spawn });
  for (const command of commands) prediction.predict(command);

  const authoritativeAfterFirst = step(spawn, commands[0]);
  // Simulate a small server correction before replaying unacknowledged commands.
  authoritativeAfterFirst.x += 0.025;
  assert.equal(prediction.reconcile(authoritativeAfterFirst, 1), true);

  const expected = step(step(authoritativeAfterFirst, commands[1]), commands[2]);
  closeTo(prediction.predictedPosition.x, expected.x);
  closeTo(prediction.predictedPosition.z, expected.z);
  assert.deepEqual(prediction.pendingInputs.map(input => input.sequence), [2, 3]);
  assert.equal(prediction.lastAcknowledgedSequence, 1);
});

test('ignores stale acknowledgements without rolling prediction backwards', () => {
  const prediction = new ClientPrediction({ position: { x: 0, z: 8.5 } });
  prediction.predict({ sequence: 1, forward: 1, strafe: 0, yaw: 0 });
  prediction.reconcile({ x: 0, z: 8.3 }, 1);
  const before = { ...prediction.predictedPosition };

  assert.equal(prediction.reconcile({ x: 100, z: 100 }, 0), false);
  assert.deepEqual(prediction.predictedPosition, before);
  assert.equal(prediction.lastAcknowledgedSequence, 1);
});

test('rejects future acknowledgements, sequence gaps and malformed commands', () => {
  const prediction = new ClientPrediction({ position: { x: 0, z: 8.5 } });
  assert.throws(() => prediction.predict({ sequence: 2, forward: 1, strafe: 0, yaw: 0 }), RangeError);
  assert.throws(() => prediction.predict({ sequence: 1, forward: 2, strafe: 0, yaw: 0 }), RangeError);
  prediction.predict({ sequence: 1, forward: 0, strafe: 0, yaw: 0 });
  assert.throws(() => prediction.reconcile({ x: 0, z: 8.5 }, 2), RangeError);
});

test('a rejected map movement step preserves the last valid predicted position', () => {
  const spawn = { x: 2, y: 1, z: 3 };
  const prediction = new ClientPrediction({
    position: spawn,
    movementStep: () => null
  });
  assert.deepEqual(
    prediction.predict({ sequence: 1, forward: 1, strafe: 0, yaw: 0 }),
    spawn
  );
  assert.deepEqual(prediction.predictedPosition, spawn);
  assert.equal(prediction.reconcile(spawn, 0), true);
  assert.deepEqual(prediction.predictedPosition, spawn,
    'replay of an unacknowledged rejected command must retain the authoritative state');
});

test('bounds pending prediction history', () => {
  const prediction = new ClientPrediction({ position: { x: 0, z: 8.5 }, maxPending: 2 });
  prediction.predict({ sequence: 1, forward: 0, strafe: 0, yaw: 0 });
  prediction.predict({ sequence: 2, forward: 0, strafe: 0, yaw: 0 });
  assert.throws(
    () => prediction.predict({ sequence: 3, forward: 0, strafe: 0, yaw: 0 }),
    /pending input limit/
  );
});


test('Kestrel prediction and authoritative replay share the same deterministic movement profile', () => {
  const surfaceIndex = buildKestrelSurfaceIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    triangleCount: 2,
    triangles: [
      [[-5,0,-5],[5,0,-5],[5,0,5]],
      [[-5,0,-5],[5,0,5],[-5,0,5]]
    ]
  });
  const blockerIndex = buildKestrelBlockerIndex({
    schemaVersion: 1, mapId: 'kestrel-lock',
    coordinateSystem: 'Y-up; metres; x east, z south',
    boxCount: 1,
    boxes: [{
      name: 'parity wall', center: [0,0.9,0],
      halfExtents: [0.2,0.9,2], yaw: 0
    }]
  });
  const serverStep = (position, command, seconds) =>
    stepKestrelMovement(position, command, command.yaw, seconds, surfaceIndex, blockerIndex);
  const client = new ClientPrediction({
    position: { x: -0.55, y: 0, z: 1 },
    movementStep: serverStep
  });
  const commands = [
    { sequence: 1, forward: 1, strafe: 1, yaw: 0 },
    { sequence: 2, forward: 1, strafe: 0, yaw: 0 },
    { sequence: 3, forward: 0, strafe: 1, yaw: Math.PI / 2 },
    { sequence: 4, forward: -1, strafe: 0, yaw: 0 }
  ];
  let authoritative = { x: -0.55, y: 0, z: 1 };
  for (const command of commands) {
    authoritative = serverStep(authoritative, command, 0.05);
    client.predict(command);
  }
  assert.deepEqual(client.predictedPosition, authoritative);

  const acknowledged = serverStep(
    serverStep({ x: -0.55, y: 0, z: 1 }, commands[0], 0.05),
    commands[1], 0.05
  );
  assert.equal(client.reconcile(acknowledged, 2), true);
  assert.deepEqual(client.predictedPosition, authoritative);
  assert.deepEqual(client.pendingInputs.map(input => input.sequence), [3, 4]);
});


test('server authority and client prediction match on generated Kestrel spawn geometry', () => {
  const readJson = relative => JSON.parse(readFileSync(
    fileURLToPath(new URL(relative, import.meta.url)), 'utf8'
  ));
  const surfaceData = readJson('../public/assets/kestrel/kestrel_lock_collision.json');
  const blockerData = readJson('../public/assets/kestrel/kestrel_lock_blockers.json');
  const layout = readJson('../maps/kestrel-lock/layout.json');
  const profile = createKestrelMovementProfile(surfaceData, blockerData);

  for (const spawn of layout.nodes.filter(node => node.kind === 'spawn')) {
    const yaw = Math.PI; // Exercise the authored south-facing spawn exits on both sides.
    const initial = { x: spawn.x, y: spawn.elevationM, z: spawn.z };
    const client = new ClientPrediction({
      position: initial,
      movementStep: profile.step
    });
    let serverPosition = { ...initial };
    const commands = Array.from({ length: 8 }, (_, index) => ({
      sequence: index + 1, forward: 1, strafe: 0, yaw
    }));

    for (const command of commands) {
      serverPosition = stepKestrelAuthority(serverPosition, command);
      client.predict(command);
      assert.deepEqual(client.predictedPosition, serverPosition,
        spawn.id + ' server/client position must match at input ' + command.sequence);
    }

    assert.equal(client.reconcile({ ...serverPosition }, 8), true);
    assert.deepEqual(client.predictedPosition, serverPosition);
    assert.equal(client.pendingCount, 0);
  }
});
