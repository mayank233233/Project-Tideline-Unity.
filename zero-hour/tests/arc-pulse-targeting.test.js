import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ArcPulseTargeting,
  calculateAccuracyRadius,
  calculateFocusScale
} from '../public/js/arc-pulse-targeting.js';

const mesh = { position: { x: 0, y: 2, z: -8 } };
const target = { mesh, active: true, radius: 0.48 };

function makeTargeting(pickResult) {
  const calls = [];
  const ray = { origin: { x: 0, y: 2, z: 0 }, direction: { x: 0, y: 0, z: -1 } };
  const camera = { getForwardRay(distance) { calls.push({ distance }); return ray; } };
  const scene = {
    pickWithRay(receivedRay, predicate, fastCheck) {
      calls.push({ receivedRay, fastCheck, predicateResult: predicate(mesh) });
      return typeof pickResult === 'function' ? pickResult(predicate) : pickResult;
    }
  };
  return { targeting: new ArcPulseTargeting({ scene, camera, maxDistance: 28 }), calls, ray };
}

test('movement accuracy radius tightens smoothly and never exceeds its stationary value', () => {
  assert.equal(calculateAccuracyRadius(0), 0.48);
  assert.equal(calculateAccuracyRadius(2), 0.3792);
  assert.equal(calculateAccuracyRadius(4), 0.2784);
  assert.equal(calculateAccuracyRadius(99), 0.2784);
  assert.equal(calculateAccuracyRadius(-2), 0.48);
  assert.ok(calculateAccuracyRadius(3) < calculateAccuracyRadius(1));
});

test('focus ring scales from neutral to its bounded movement value', () => {
  assert.equal(calculateFocusScale(0), 1);
  assert.equal(calculateFocusScale(2), 1.325);
  assert.equal(calculateFocusScale(4), 1.65);
  assert.equal(calculateFocusScale(99), 1.65);
  assert.equal(calculateFocusScale(-1), 1);
});

test('center raycast chooses only active target meshes and respects the configured range', () => {
  const pickedPoint = { x: 0.1, y: 2, z: -7.5 };
  const { targeting, calls, ray } = makeTargeting(predicate => ({
    hit: predicate(mesh), pickedMesh: mesh, pickedPoint, distance: 7.5
  }));
  const result = targeting.pick([target, { ...target, active: false, mesh: { position: mesh.position } }], 0);
  assert.equal(calls[0].distance, 28);
  assert.equal(calls[1].receivedRay, ray);
  assert.equal(calls[1].fastCheck, false);
  assert.equal(result.target, target);
  assert.equal(result.distance, 7.5);
  assert.equal(result.radialOffset, 0.1);
});

test('movement focus tolerance can reject a target edge that is valid while stationary', () => {
  const pickedPoint = { x: 0.4, y: 2, z: -7.5 };
  const { targeting } = makeTargeting(() => ({
    hit: true, pickedMesh: mesh, pickedPoint, distance: 7.5
  }));
  assert.equal(targeting.pick([target], 0)?.target, target);
  assert.equal(targeting.pick([target], 4), null);
});

test('targeting ignores inactive targets, misses and incomplete pick results', () => {
  const inactive = makeTargeting(() => ({ hit: true, pickedMesh: mesh, pickedPoint: { x: 0, y: 2, z: -8 } }));
  assert.equal(inactive.targeting.pick([{ ...target, active: false }]), null);
  const miss = makeTargeting(() => ({ hit: false, pickedMesh: null, pickedPoint: null }));
  assert.equal(miss.targeting.pick([target]), null);
  const incomplete = makeTargeting(() => ({ hit: true, pickedMesh: mesh }));
  assert.equal(incomplete.targeting.pick([target]), null);
});

test('invalid construction and accuracy parameters fail explicitly', () => {
  assert.throws(() => new ArcPulseTargeting({ scene: {}, camera: {} }), /requires a Babylon scene and camera/);
  assert.throws(() => calculateAccuracyRadius(0, -1), /invalid Arc Pulse accuracy/);
  assert.throws(() => calculateFocusScale(0, 0), /invalid Arc Pulse focus/);
});

test('focus accuracy uses measured horizontal displacement, not movement-button intent', async () => {
  const { calculateHorizontalFocusSpeed: measure } = await import('../public/js/arc-pulse-targeting.js');
  assert.equal(measure({ x: 0, z: 0 }, { x: 0, z: 0 }, 0.05), 0);
  assert.equal(measure({ x: 0, z: 0 }, { x: 0.1, z: 0 }, 0.05), 2);
  assert.equal(measure({ x: 0, z: 0 }, { x: 0.2, z: 0 }, 0.05), 4);
  assert.equal(measure({ x: 0, z: 0 }, { x: 0.8, z: 0 }, 0.05), 0,
    'spawn corrections and teleports do not register as movement');
  assert.equal(measure({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.2), 0,
    'stale samples after a suspended tab are ignored');
  assert.equal(measure({ x: 0, z: 0 }, { x: 0.1, z: 0 }, 0.05, 3), 2);
  assert.throws(() => measure({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.05, 0), /maximum focus speed/);
});
