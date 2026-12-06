import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildKestrelSurfaceIndex, buildKestrelBlockerIndex,
  sampleKestrelWalkableHeight, isKestrelPlayerOverlappingBlocker } from '../public/shared/kestrel-collision.js';

const readJson = relative => JSON.parse(readFileSync(
  fileURLToPath(new URL(relative, import.meta.url)), 'utf8'
));
const layout = readJson('../maps/kestrel-lock/layout.json');
const surfaces = readJson('../public/assets/kestrel/kestrel_lock_collision.json');
const blockers = readJson('../public/assets/kestrel/kestrel_lock_blockers.json');

test('authored Kestrel spawn nodes are grounded and have player clearance', () => {
  const surfaceIndex = buildKestrelSurfaceIndex(surfaces);
  const blockerIndex = buildKestrelBlockerIndex(blockers);
  const spawns = layout.nodes.filter(node => node.kind === 'spawn');
  assert.equal(spawns.length, 2, 'the layout must define attacker and defender spawns');
  for (const spawn of spawns) {
    const floorY = sampleKestrelWalkableHeight(
      surfaceIndex, spawn.x, spawn.z, spawn.elevationM, 0.65
    );
    assert.notEqual(floorY, null, spawn.id + ' must lie on exported walkable geometry');
    assert.ok(Math.abs(floorY - spawn.elevationM) <= 0.65,
      spawn.id + ' floor height must match its layout elevation');
    assert.equal(isKestrelPlayerOverlappingBlocker(
      blockerIndex, spawn.x, floorY, spawn.z, 0.3, 1.8
    ), false, spawn.id + ' must have a clear standing capsule');
  }
});
