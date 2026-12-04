import test from 'node:test';
import assert from 'node:assert/strict';
import { getBeaconNavigation } from '../public/js/navigation.js';

test('selects the nearest active beacon and reports bearing relative to forward', () => {
  const result = getBeaconNavigation({ x: 0, z: 0 }, 0, [
    { x: 0, z: -9, active: true },
    { x: 2, z: -2, active: true }
  ]);
  assert.equal(result.found, true);
  assert.equal(result.sector, 'AHEAD-R');
  assert.equal(result.arrow, '↗');
  assert.equal(result.distanceLabel, '3 u');
});

test('reports ahead, behind and right relative to player yaw', () => {
  const ahead = getBeaconNavigation({ x: 0, z: 0 }, 0, [{ x: 0, z: -4, active: true }]);
  const behind = getBeaconNavigation({ x: 0, z: 0 }, 0, [{ x: 0, z: 4, active: true }]);
  const right = getBeaconNavigation({ x: 0, z: 0 }, 0, [{ x: 4, z: 0, active: true }]);
  assert.equal(ahead.sector, 'AHEAD');
  assert.equal(behind.sector, 'BEHIND');
  assert.equal(right.sector, 'RIGHT');
});

test('rotates relative navigation with player yaw', () => {
  const facingEast = getBeaconNavigation({ x: 0, z: 0 }, Math.PI / 2, [{ x: 4, z: 0, active: true }]);
  assert.equal(facingEast.sector, 'AHEAD');
  assert.equal(facingEast.arrow, '↑');
});

test('returns clear status when every beacon is inactive', () => {
  assert.deepEqual(getBeaconNavigation({ x: 1, z: 1 }, 0, [{ x: 2, z: 2, active: false }]), {
    found: false, distance: null, distanceLabel: '-- u', sector: 'CLEAR', arrow: '✓', relativeAngle: null
  });
});

test('ignores invalid beacon positions and finds the next valid beacon', () => {
  const result = getBeaconNavigation({ x: 0, z: 0 }, 0, [
    { x: Number.NaN, z: 1, active: true },
    { x: 0, z: -5, active: true }
  ]);
  assert.equal(result.distanceLabel, '5 u');
});

test('rejects invalid player coordinates, yaw and beacon arrays', () => {
  assert.throws(() => getBeaconNavigation(null, 0, []), TypeError);
  assert.throws(() => getBeaconNavigation({ x: 0, z: 0 }, Number.NaN, []), TypeError);
  assert.throws(() => getBeaconNavigation({ x: 0, z: 0 }, 0, null), TypeError);
});
