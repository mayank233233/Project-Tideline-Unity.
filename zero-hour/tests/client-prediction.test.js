import test from 'node:test';
import assert from 'node:assert/strict';
import { ClientPrediction } from '../public/js/client-prediction.js';
import { stepMovement } from '../public/shared/movement.js';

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

test('bounds pending prediction history', () => {
  const prediction = new ClientPrediction({ position: { x: 0, z: 8.5 }, maxPending: 2 });
  prediction.predict({ sequence: 1, forward: 0, strafe: 0, yaw: 0 });
  prediction.predict({ sequence: 2, forward: 0, strafe: 0, yaw: 0 });
  assert.throws(
    () => prediction.predict({ sequence: 3, forward: 0, strafe: 0, yaw: 0 }),
    /pending input limit/
  );
});
