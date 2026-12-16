import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveKestrelShot } from '../public/shared/kestrel-combat.js';

const shooter = Object.freeze({
  id: 'aaaaaaaaaaaaaaaa', team: 'attackers',
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, alive: true
});
const enemy = Object.freeze({
  id: 'bbbbbbbbbbbbbbbb', team: 'defenders',
  x: 0, y: 0, z: -10, alive: true
});
const clearMap = { boxes: [] };

test('server ray selects the nearest enemy within the fictional pulse hit volume', () => {
  const farther = { ...enemy, id: 'dddddddddddddddd', z: -18 };
  const nearer = { ...enemy, id: 'cccccccccccccccc', z: -10 };
  const result = resolveKestrelShot(shooter, [farther, nearer], clearMap);
  assert.equal(result.outcome, 'hit');
  assert.equal(result.targetId, nearer.id);
  assert.ok(result.distance > 0 && result.distance < 60);
});

test('exported oriented blockers stop a ray before an enemy target', () => {
  const blockers = {
    boxes: [{
      name: 'test wall',
      center: [0, 1.5, -5],
      halfExtents: [2, 2, 0.25],
      yaw: 0
    }]
  };
  const result = resolveKestrelShot(shooter, [enemy], blockers);
  assert.equal(result.outcome, 'blocked');
  assert.equal(result.targetId, null);
});

test('a teammate blocks the ray without receiving damage or allowing a hit through', () => {
  const teammate = {
    id: 'cccccccccccccccc', team: 'attackers',
    x: 0, y: 0, z: -5, alive: true
  };
  const result = resolveKestrelShot(shooter, [enemy, teammate], clearMap);
  assert.equal(result.outcome, 'friendly_block');
  assert.equal(result.targetId, null);
});

test('shots outside the hit volume or maximum range miss', () => {
  assert.equal(resolveKestrelShot(
    shooter, [{ ...enemy, x: 3 }], clearMap
  ).outcome, 'miss');
  assert.equal(resolveKestrelShot(
    shooter, [{ ...enemy, z: -70 }], clearMap
  ).outcome, 'miss');
});

test('eliminated players cannot be hit again and invalid blocker data fails closed', () => {
  assert.equal(resolveKestrelShot(
    shooter, [{ ...enemy, alive: false }], clearMap
  ).outcome, 'miss');
  assert.equal(resolveKestrelShot(
    shooter, [enemy], { boxes: [{ center: [0, 0, -2], halfExtents: [1, 1, 1] }] }
  ).outcome, 'blocked');
  assert.equal(resolveKestrelShot(
    { ...shooter, alive: false }, [enemy], clearMap
  ).outcome, 'invalid');
});


const exportedBlockers = JSON.parse(readFileSync(
  new URL('../public/assets/kestrel/kestrel_lock_blockers.json', import.meta.url),
  'utf8'
));

test('exported turbine plinth and transformer bases stop server-authoritative shots', () => {
  const plinth = exportedBlockers.boxes.filter(box =>
    box.name.startsWith('Turbine main plinth collision proxy ')
  );
  assert.equal(plinth.length, 8);
  const plinthShot = resolveKestrelShot(
    {
      id: 'eeeeeeeeeeeeeeee', team: 'attackers',
      x: 109, y: 1, z: 23, yaw: Math.PI / 2, pitch: 0, alive: true
    },
    [{
      id: 'ffffffffffffffff', team: 'defenders',
      x: 126, y: 1, z: 23, alive: true
    }],
    { boxes: plinth }
  );
  assert.equal(plinthShot.outcome, 'blocked',
    'a pulse aimed through the turbine plinth must not hit the defender on the east service pad');

  const bank = exportedBlockers.boxes.find(box => box.name === 'Transformer bank base 0');
  assert.ok(bank, 'the first transformer base must be present in the blocker export');
  const bankShot = resolveKestrelShot(
    {
      id: '1111111111111111', team: 'attackers',
      x: 63, y: 0, z: 60, yaw: 0, pitch: 0, alive: true
    },
    [{
      id: '2222222222222222', team: 'defenders',
      x: 63, y: 0, z: 42, alive: true
    }],
    { boxes: [bank] }
  );
  assert.equal(bankShot.outcome, 'blocked',
    'a transformer base must be opaque to the authoritative shot resolver');
});


test('every exported Kestrel blocker independently occludes a server-side ray through its rotated local X axis', () => {
  assert.equal(exportedBlockers.boxCount, exportedBlockers.boxes.length);
  const failures = [];

  for (let index = 0; index < exportedBlockers.boxes.length; index++) {
    const box = exportedBlockers.boxes[index];
    const [cx, cy, cz] = box.center;
    const [halfX] = box.halfExtents;
    const directionX = Math.cos(box.yaw);
    const directionZ = -Math.sin(box.yaw);
    const yaw = Math.atan2(directionX, -directionZ);
    const offset = halfX + 2.0;
    const shooter = {
      id: 'a' + String(index).padStart(15, '0'),
      team: 'attackers',
      x: cx - directionX * offset,
      y: cy - 1.55,
      z: cz - directionZ * offset,
      yaw,
      pitch: 0,
      alive: true
    };
    const target = {
      id: 'b' + String(index).padStart(15, '0'),
      team: 'defenders',
      x: cx + directionX * offset,
      y: cy - 1.05,
      z: cz + directionZ * offset,
      alive: true
    };
    const result = resolveKestrelShot(
      shooter,
      [target],
      { boxes: [box] },
      { maxDistance: 100 }
    );
    if (result.outcome !== 'blocked' || result.targetId !== null) {
      failures.push({
        index,
        name: box.name,
        yaw: box.yaw,
        halfExtents: box.halfExtents,
        result
      });
    }
  }

  assert.deepEqual(failures, [],
    'every exported oriented blocker must stop a ray through its local X axis');
});
