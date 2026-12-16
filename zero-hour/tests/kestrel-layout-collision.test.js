import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildKestrelSurfaceIndex, buildKestrelBlockerIndex,
  sampleKestrelWalkableHeight, isKestrelPlayerOverlappingBlocker } from '../public/shared/kestrel-collision.js';
import { createKestrelMovementProfile } from '../public/shared/kestrel-movement.js';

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


test('every Kestrel route and objective node is grounded and has standing clearance', () => {
  const surfaceIndex = buildKestrelSurfaceIndex(surfaces);
  const blockerIndex = buildKestrelBlockerIndex(blockers);
  for (const node of layout.nodes) {
    const floorY = sampleKestrelWalkableHeight(
      surfaceIndex, node.x, node.z, node.elevationM, 0.65
    );
    assert.notEqual(floorY, null, node.id + ' must lie on exported walkable geometry');
    assert.ok(Math.abs(floorY - node.elevationM) <= 0.65,
      node.id + ' floor height must match its layout elevation');
    assert.equal(isKestrelPlayerOverlappingBlocker(
      blockerIndex, node.x, floorY, node.z, 0.3, 1.8
    ), false, node.id + ' must have standing clearance from authored blockers');
  }
});

test('both authored spawn profiles accept ten grounded fixed ticks toward the map interior', () => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const spawns = layout.nodes.filter(node => node.kind === 'spawn');
  for (const spawn of spawns) {
    const yaw = Math.PI; // Both protected spawn compounds open toward the south route.
    let position = { x: spawn.x, y: spawn.elevationM, z: spawn.z };
    for (let tick = 0; tick < 10; tick++) {
      const next = profile.step(position, { forward: 1, strafe: 0, yaw }, 0.05);
      assert.ok(next, spawn.id + ' movement must remain on grounded, unblocked geometry');
      position = next;
    }
    assert.ok(Math.abs(position.z - spawn.z) > 0.35,
      spawn.id + ' should clear its protected spawn toward the south route after ten ticks');
    assert.ok(Math.abs(position.x - spawn.x) < 1e-9);
  }
});


test('generated dam face blocks a live movement step without tunnelling through it', () => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  let position = { x: 150, y: 0, z: 60 };
  for (let tick = 0; tick < 20; tick++) {
    position = profile.step(
      position,
      { forward: 1, strafe: 0, yaw: -Math.PI / 2 },
      0.05
    );
    assert.ok(position, 'the player must remain grounded beside the dam');
  }
  assert.ok(position.x >= 148.79 && position.x < 149,
    'the player should stop at the authored dam face plus the 0.30 m radius');
  assert.ok(Math.abs(position.z - 60) < 1e-9,
    'blocked east-west movement must not create unintended lateral drift');
});

test('every exported Kestrel blocker independently rejects a player capsule at its center', () => {
  const blockerIndex = buildKestrelBlockerIndex(blockers);
  assert.equal(blockerIndex.boxCount, blockers.boxes.length);
  const misses = [];

  for (const box of blockers.boxes) {
    const [x, y, z] = box.center;
    const blocked = isKestrelPlayerOverlappingBlocker(
      blockerIndex, x, y - 0.9, z, 0.3, 1.8
    );
    if (!blocked) misses.push({
      name: box.name,
      center: box.center,
      halfExtents: box.halfExtents,
      yaw: box.yaw
    });
  }

  assert.deepEqual(misses, [],
    'every authored oriented blocker must participate in player-capsule collision');
});


test('Kestrel movement profile snapshots its configuration at construction', () => {
  const config = { speed: 4 };
  const profile = createKestrelMovementProfile(surfaces, blockers, config);
  config.speed = 0;
  const result = profile.step(
    { x: 12, y: 0, z: 60 },
    { forward: 1, strafe: 0, yaw: Math.PI / 2 },
    0.05
  );
  assert.ok(result);
  assert.ok(result.x > 12.19,
    'mutating the caller config must not alter the initialized server/client profile');
});

test('all ten Kestrel 5v5 team spawns are grounded, clear and have usable south exits', () => {
  const surfaceIndex = buildKestrelSurfaceIndex(surfaces);
  const blockerIndex = buildKestrelBlockerIndex(blockers);
  const profile = createKestrelMovementProfile(surfaces, blockers);
  assert.deepEqual(Object.keys(layout.teamSpawns).sort(), ['attackers', 'defenders']);
  assert.equal(layout.teamSpawns.attackers.length, 5);
  assert.equal(layout.teamSpawns.defenders.length, 5);
  const allSpawns = Object.entries(layout.teamSpawns).flatMap(([team, points]) =>
    points.map(point => ({ team, point }))
  );
  assert.equal(allSpawns.length, 10);
  const coordinates = new Set();
  for (const { team, point: [x, y, z] } of allSpawns) {
    const key = [x, y, z].join(',');
    assert.equal(coordinates.has(key), false, 'team spawn coordinates must be unique');
    coordinates.add(key);
    assert.ok(x >= 0.3 && x <= 159.7 && z >= 0.3 && z <= 119.7,
      team + ' spawn must remain inside the playable boundary');
    const floorY = sampleKestrelWalkableHeight(surfaceIndex, x, z, y, 0.65);
    assert.notEqual(floorY, null, team + ' spawn must stand on generated walkable geometry');
    assert.ok(Math.abs(floorY - y) <= 0.65,
      team + ' spawn floor must match its authored elevation');
    assert.equal(isKestrelPlayerOverlappingBlocker(
      blockerIndex, x, floorY, z, 0.3, 1.8
    ), false, team + ' spawn must have a free standing capsule');
    const entryEdge = layout.edges.find(edge => team === 'attackers'
      ? edge.from === 'attacker_spawn' && edge.to === 'central_entry'
      : edge.from === 'defender_spawn' && edge.to === 'defender_north');
    assert.ok(entryEdge, team + ' must have an authored spawn-to-map route');
    const destination = layout.nodes.find(node => node.id === entryEdge.to);
    assert.ok(destination, team + ' spawn route destination must exist');
    const targets = [
      ...(entryEdge.waypoints ?? []),
      [destination.x, destination.elevationM, destination.z]
    ];
    let position = { x, y: floorY, z };
    for (const target of targets) {
      const dx = target[0] - position.x;
      const dz = target[2] - position.z;
      const distance = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, -dz);
      const maxTicks = Math.ceil(distance / (4 * 0.05)) + 60;
      let stalledTicks = 0;
      let reached = false;
      for (let tick = 0; tick < maxTicks; tick++) {
        const previous = position;
        const next = profile.step(previous, { forward: 1, strafe: 0, yaw }, 0.05);
        assert.ok(next, team + ' spawn route must remain a valid grounded player state');
        position = next;
        const remaining = Math.hypot(target[0] - position.x, target[2] - position.z);
        if (remaining <= 0.45) {
          reached = true;
          break;
        }
        const moved = Math.hypot(position.x - previous.x, position.z - previous.z);
        stalledTicks = moved < 1e-8 ? stalledTicks + 1 : 0;
        assert.ok(stalledTicks < 10,
          team + ' spawn must not stall before its authored route waypoint ' + JSON.stringify(target));
      }
      assert.equal(reached, true,
        team + ' spawn must reach its authored route waypoint within the movement budget');
    }
  }
  for (const points of Object.values(layout.teamSpawns)) {
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const distance = Math.hypot(points[i][0] - points[j][0], points[i][2] - points[j][2]);
        assert.ok(distance >= 1.0, 'same-team spawn capsules need separation');
      }
    }
  }
});


test('Turbine Hall cylinders and transformer bases are solid while the relocated Site A pad is clear', () => {
  const surfaceIndex = buildKestrelSurfaceIndex(surfaces);
  const blockerIndex = buildKestrelBlockerIndex(blockers);
  const plinth = blockers.boxes.filter(box =>
    box.name.startsWith('Turbine main plinth collision proxy ')
  );
  const housing = blockers.boxes.filter(box =>
    box.name.startsWith('Turbine upper housing collision proxy ')
  );
  const hub = blockers.boxes.filter(box =>
    box.name.startsWith('Turbine rotor hub collision proxy ')
  );
  const transformerBases = blockers.boxes.filter(box =>
    /^Transformer bank base \d+$/.test(box.name)
  );
  assert.equal(plinth.length, 8, 'the full turbine plinth needs an eight-strip OBB approximation');
  assert.equal(housing.length, 8, 'the raised turbine housing needs shot-occlusion proxies');
  assert.equal(hub.length, 8, 'the rotor hub needs shot-occlusion proxies');
  assert.equal(transformerBases.length, 3, 'all three transformer bases must be blockers');
  assert.ok(blockers.boxes.some(box => box.name === 'Kiosk canopy'),
    'the solid spillway canopy must occlude shots');
  assert.ok(blockers.boxes.some(box => box.name === 'Switch court overhead gantry'),
    'the overhead gantry must occlude shots');

  assert.equal(isKestrelPlayerOverlappingBlocker(
    blockerIndex, 119, 1, 23, 0.3, 1.8
  ), true, 'the turbine plinth must reject player occupancy');
  const padFloor = sampleKestrelWalkableHeight(surfaceIndex, 126, 23, 1, 0.65);
  assert.equal(padFloor, 1, 'the relocated service pad must remain grounded');
  assert.equal(isKestrelPlayerOverlappingBlocker(
    blockerIndex, 126, padFloor, 23, 0.3, 1.8
  ), false, 'the east service pad must remain clear of the turbine assembly');

  for (const base of transformerBases) {
    const [x, y, z] = base.center;
    assert.equal(isKestrelPlayerOverlappingBlocker(
      blockerIndex, x, y - base.halfExtents[1], z, 0.3, 1.8
    ), true, base.name + ' must block player capsules');
  }
});
