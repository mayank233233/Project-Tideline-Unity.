import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedStepClock } from '../public/js/fixed-step-clock.js';

test('60 Hz rendering produces 20 Hz simulation ticks without drift', () => {
  const clock = new FixedStepClock();
  let ticks = 0;
  for (let frame = 0; frame < 60; frame++) ticks += clock.advance(1 / 60);
  assert.equal(ticks, 20);
  assert.ok(clock.remainderSeconds < 1e-8);
});

test('144 Hz rendering produces the same 20 Hz simulation rate', () => {
  const clock = new FixedStepClock();
  let ticks = 0;
  for (let frame = 0; frame < 144; frame++) ticks += clock.advance(1 / 144);
  assert.equal(ticks, 20);
  assert.ok(clock.remainderSeconds < 1e-8);
});

test('jittered frame intervals preserve fractional time instead of changing movement speed', () => {
  const clock = new FixedStepClock();
  const frames = [0.012, 0.021, 0.008, 0.019, 0.014, 0.026];
  let ticks = 0;
  for (const elapsed of frames) ticks += clock.advance(elapsed);
  assert.equal(ticks, 2);
  assert.ok(Math.abs(clock.remainderSeconds - 0.000) < 1e-8);
});

test('long frame stalls are capped at four catch-up ticks', () => {
  const clock = new FixedStepClock();
  assert.equal(clock.advance(1), 4);
  assert.equal(clock.remainderSeconds, 0);
});

test('custom catch-up limits retain bounded debt for subsequent frames', () => {
  const clock = new FixedStepClock({
    stepSeconds: 0.1,
    maxFrameSeconds: 0.5,
    maxStepsPerFrame: 2
  });
  assert.equal(clock.advance(0.5), 2);
  assert.ok(Math.abs(clock.remainderSeconds - 0.3) < 1e-8);
  assert.equal(clock.advance(0), 2);
  assert.ok(Math.abs(clock.remainderSeconds - 0.1) < 1e-8);
  assert.equal(clock.advance(0), 1);
  assert.equal(clock.remainderSeconds, 0);
});

test('reset clears partial tick time and invalid intervals are rejected', () => {
  const clock = new FixedStepClock();
  assert.equal(clock.advance(0.025), 0);
  clock.reset();
  assert.equal(clock.remainderSeconds, 0);
  assert.equal(clock.advance(0.049), 0);
  assert.throws(() => clock.advance(-0.01), RangeError);
  assert.throws(() => clock.advance(Number.NaN), RangeError);
  assert.throws(() => new FixedStepClock({ stepSeconds: 0 }), RangeError);
  assert.throws(() => new FixedStepClock({ maxStepsPerFrame: 0 }), RangeError);
});
