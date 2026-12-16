import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createKestrelMovementProfile } from '../public/shared/kestrel-movement.js';

const readJson = relative => JSON.parse(readFileSync(
  fileURLToPath(new URL(relative, import.meta.url)), 'utf8'
));
const layout = readJson('../maps/kestrel-lock/layout.json');
const surfaces = readJson('../public/assets/kestrel/kestrel_lock_collision.json');
const blockers = readJson('../public/assets/kestrel/kestrel_lock_blockers.json');

function auditEdge(profile, nodes, edge) {
  const start = nodes.get(edge.from);
  const destination = nodes.get(edge.to);
  if (!start || !destination) {
    return { edge: edge.from + ' -> ' + edge.to, status: 'invalid_layout' };
  }

  const waypoints = edge.waypoints ?? [];
  if (!Array.isArray(waypoints) || waypoints.some(point =>
    !Array.isArray(point) || point.length !== 3 || point.some(value => !Number.isFinite(value))
  )) {
    return { edge: edge.from + ' -> ' + edge.to, status: 'invalid_waypoints' };
  }

  const path = [
    { x: start.x, y: start.elevationM, z: start.z },
    ...waypoints.map(([x, y, z]) => ({ x, y, z })),
    { x: destination.x, y: destination.elevationM, z: destination.z }
  ];
  let position = path[0];
  let status = 'reached';
  let failedSegment = null;

  for (let segment = 1; segment < path.length; segment++) {
    const target = path[segment];
    const dx = target.x - position.x;
    const dz = target.z - position.z;
    const distance = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, -dz);
    const maxTicks = Math.ceil(distance / (4 * 0.05)) + 60;
    let stalledTicks = 0;
    let segmentStatus = 'timeout';

    for (let tick = 0; tick < maxTicks; tick++) {
      const previous = position;
      const next = profile.step(
        previous,
        { forward: 1, strafe: 0, yaw },
        0.05
      );
      if (next === null) {
        segmentStatus = tick === 0 ? 'invalid_start' : 'invalid_state';
        break;
      }

      position = next;
      const remaining = Math.hypot(target.x - position.x, target.z - position.z);
      if (remaining <= 0.45) {
        segmentStatus = 'reached';
        break;
      }

      const moved = Math.hypot(
        position.x - previous.x,
        position.z - previous.z
      );
      stalledTicks = moved < 1e-8 ? stalledTicks + 1 : 0;
      if (stalledTicks >= 10) {
        segmentStatus = 'stalled';
        break;
      }
    }

    if (segmentStatus !== 'reached') {
      status = segmentStatus;
      failedSegment = segment;
      break;
    }
  }

  return {
    edge: edge.from + ' -> ' + edge.to,
    route: edge.route,
    waypointCount: waypoints.length,
    status,
    failedSegment,
    remainingM: Number(Math.hypot(
      destination.x - position.x,
      destination.z - position.z
    ).toFixed(2)),
    finalPosition: {
      x: Number(position.x.toFixed(2)),
      y: Number(position.y.toFixed(2)),
      z: Number(position.z.toFixed(2))
    }
  };
}

test('pass gate: every authored Kestrel route polyline reaches through the shared movement solver', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const results = layout.edges.map(edge => auditEdge(profile, nodes, edge));
  const statuses = [
    'reached', 'stalled', 'invalid_start', 'invalid_state',
    'timeout', 'invalid_layout', 'invalid_waypoints'
  ];
  const counts = Object.fromEntries(
    statuses.map(status => [status, results.filter(result => result.status === status).length])
  );

  t.diagnostic('Kestrel authored route-polyline pass gate:');
  t.diagnostic(JSON.stringify({ edgeCount: results.length, counts, results }, null, 2));

  assert.equal(results.length, layout.edges.length,
    'the audit must report one result for every authored logical edge');
  assert.ok(results.every(result => Object.hasOwn(counts, result.status)),
    'every edge must receive a recognized audit status');
  assert.ok(results.every(result => result.status === 'reached'),
    'every authored route polyline must reach its destination; failures: ' +
    JSON.stringify(results.filter(result => result.status !== 'reached')));
});

test('ridge gantry plaza does not mask descending route ramps', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const ridgeGantry = nodes.get('ridge_gantry');
  assert.deepEqual(ridgeGantry?.plazaFootprint, { width: 18, depth: 12 },
    'the revised ridge gantry pad must retain its planned footprint before either descending ramp');
  const serviceExit = layout.edges.find(item =>
    item.from === 'ridge_gantry' && item.to === 'switch_court');
  assert.deepEqual(serviceExit?.waypoints, [[75, 0, 54]],
    'the service exit must pass east of the switch-court angled cover');
  const turbineAccess = layout.edges.find(item =>
    item.from === 'switch_court' && item.to === 'turbine_approach');
  assert.deepEqual(turbineAccess?.waypoints, [[96, 0, 26]],
    'turbine access must pass east of the ridge guardrail end and west of the turbine wall');

  for (const edgeId of [
    'ridge_gantry -> turbine_approach',
    'ridge_gantry -> switch_court'
  ]) {
    const edge = layout.edges.find(item => item.from + ' -> ' + item.to === edgeId);
    assert.ok(edge, edgeId + ' must exist');
    const result = auditEdge(profile, nodes, edge);
    assert.equal(result.status, 'reached',
      edgeId + ' must leave the revised gantry plaza without a floor discontinuity; got ' +
      JSON.stringify(result));
  }
});

test('Site B lower and court approaches clear the west barrier and spillway kiosk', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  for (const name of [
    'Spillway west barrier north of drain gate',
    'Spillway west barrier south of drain gate',
    'Spillway west drain gate_pillar',
    'Spillway west drain gate_pillar.001',
    'Spillway west drain gate_lintel'
  ]) {
    assert.ok(blockers.boxes.some(box => box.name === name),
      'the lower Site B access opening must keep its structural frame: ' + name);
  }

  const westEntry = layout.edges.find(edge =>
    edge.from === 'sluice_approach' && edge.to === 'site_b_drain_entry');
  assert.ok(westEntry, 'sluice approach to lower drain entry must exist');
  assert.equal(auditEdge(profile, nodes, westEntry).status, 'reached',
    'the lower drain entry must pass through the west barrier opening');

  for (const [from, waypoints] of [
    ['site_b_drain_entry', [[121, 2, 102]]],
    ['site_b_court_entry', [[121, 2, 94]]]
  ]) {
    const edge = layout.edges.find(item => item.from === from && item.to === 'site_b');
    assert.ok(edge, from + ' -> site_b must exist');
    assert.deepEqual(edge.waypoints, waypoints,
      from + ' -> site_b must bypass the spillway control kiosk');
    const result = auditEdge(profile, nodes, edge);
    assert.equal(result.status, 'reached',
      from + ' -> site_b must pass the shared movement solver; got ' + JSON.stringify(result));
  }
});

test('Site A approaches bypass the turbine plinth, switch-court cover and west wall', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const siteARidgeEdge = layout.edges.find(item =>
    item.from === 'site_a_ridge_entry' && item.to === 'site_a');
  assert.deepEqual(siteARidgeEdge?.guardrailSegments, [1, 2],
    'the third ridge guardrail must not cross the east-door defender approach');
  const expected = new Map([
    ['switch_court -> site_a_court_entry', [[89, 0, 40]]],
    ['site_a_court_entry -> site_a', [[115, 1, 29], [126, 1, 29]]],
    ['site_a_ridge_entry -> site_a', [[112, 1, 29], [126, 1, 29]]],
    ['site_a_perimeter_entry -> site_a', undefined],
    ['turbine_approach -> site_a_ridge_entry', [[98, 1, 14]]]
  ]);
  for (const [edgeId, waypoints] of expected) {
    const edge = layout.edges.find(item => item.from + ' -> ' + item.to === edgeId);
    assert.ok(edge, edgeId + ' must exist');
    assert.deepEqual(edge.waypoints, waypoints,
      edgeId + ' must retain its blocker-clearing route point');
    const result = auditEdge(profile, nodes, edge);
    assert.equal(result.status, 'reached',
      edgeId + ' must pass through its authored path with the shared solver; got ' +
      JSON.stringify(result));
  }
});

test('defender routes use the authored service portal through the dam face', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const expectedBlockers = [
    'Kestrel dam face',
    'Kestrel dam face south',
    'Kestrel dam service header',
    'Defender dam service gate_pillar',
    'Defender dam service gate_lintel'
  ];
  for (const name of expectedBlockers) {
    assert.ok(blockers.boxes.some(box => box.name === name),
      'the dam portal must retain its structural component: ' + name);
  }

  for (const [from, to, seconds] of [
    ['defender_spawn', 'defender_north', 16],
    ['defender_spawn', 'defender_south', 10],
    ['defender_mid', 'east_switchyard', 14]
  ]) {
    const edge = layout.edges.find(item => item.from === from && item.to === to);
    assert.ok(edge, from + ' -> ' + to + ' must exist');
    assert.deepEqual(edge.waypoints, [
      [151, 0, 72], [144, 0, 72], [140, 0, 72]
    ], from + ' -> ' + to + ' must use the shared dam service portal');
    assert.equal(edge.seconds, seconds);
    const result = auditEdge(profile, nodes, edge);
    assert.equal(result.status, 'reached',
      from + ' -> ' + to + ' must clear the dam portal and surrounding buttresses; got ' +
      JSON.stringify(result));
  }
});

test('authored waypoints clear switch-court supports and provide an open attacker spawn exit', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));

  const drainNode = layout.nodes.find(node => node.id === 'drain_trench');
  assert.deepEqual(drainNode?.plazaFootprint, { width: 7.6, depth: 12 },
    'the drain trench plaza must end before the rising sluice ramp exceeds the shared floor-step limit');
  const drainExit = layout.edges.find(edge =>
    edge.from === 'drain_trench' && edge.to === 'sluice_approach');
  assert.deepEqual(drainExit?.waypoints, [[68, -2.4, 103.2]],
    'the sluice ascent must use a short intermediate landing ramp to bridge the drain-trench floor-step limit');
  assert.deepEqual(drainExit?.drainRailGaps, [
    { side: 'right', startFraction: 0.01, endFraction: 0.10, segmentIndex: 1 },
    { side: 'right', startFraction: 0.01, endFraction: 0.10, segmentIndex: 2 }
  ], 'the drain ramp must keep its original junction gap and open the northward service crossing on segment two');
  assert.equal(auditEdge(profile, nodes, drainExit).status, 'reached',
    'the drain trench to sluice ramp must be directly traversable with the shared solver');

  const southDrain = layout.edges.find(edge =>
    edge.from === 'south_approach' && edge.to === 'drain_trench');
  assert.deepEqual(southDrain?.drainRailGap, {
    side: 'right',
    startFraction: 0.94,
    endFraction: 1
  }, 'the south drain rail must have an opening at the trench junction');
  assert.equal(auditEdge(profile, nodes, southDrain).status, 'reached',
    'the south approach to trench path must remain traversable after opening the junction');

  const serviceExit = layout.edges.find(edge =>
    edge.from === 'drain_trench' && edge.to === 'switch_court');
  assert.deepEqual(serviceExit?.waypoints, [[68, -2.4, 103.2]],
    'the switch-court service exit must use the shared landing at the drain-trench junction');
  assert.equal(auditEdge(profile, nodes, serviceExit).status, 'reached',
    'the drain trench to switch-court service exit must pass through both authored curb openings');
  const spawnDrain = layout.edges.find(item =>
    item.from === 'attacker_spawn' && item.to === 'south_approach');
  assert.deepEqual(spawnDrain?.drainRailGap, {
    side: 'right',
    startFraction: 0.34,
    endFraction: 0.43
  }, 'the spawn-side drain curb must retain its authored crossing opening');

  const northRoute = layout.edges.find(item =>
    item.from === 'attacker_spawn' && item.to === 'north_approach');
  assert.deepEqual(northRoute?.guardrailSegments, [],
    'the spawn connector must not place ridge guardrails across the shared drain-gate route');
  assert.deepEqual(northRoute?.waypoints?.[2], [29, 2, 39],
    'the north connector must approach the north node around the west end of the adjacent ridge guardrail');

  const ridgeAscent = layout.edges.find(item =>
    item.from === 'north_approach' && item.to === 'ridge_gantry');
  assert.deepEqual(ridgeAscent?.waypoints, [[39.5, 2, 26]],
    'the ridge ascent must leave the overlapping flat node plaza before climbing the ramp');

  const expectedWaypointCounts = new Map([
    ['attacker_spawn -> central_entry', 2],
    ['attacker_spawn -> north_approach', 3],
    ['central_entry -> switch_court', 1],
    ['switch_court -> east_switchyard', 1]
  ]);
  for (const [edgeId, waypointCount] of expectedWaypointCounts) {
    const edge = layout.edges.find(item => item.from + ' -> ' + item.to === edgeId);
    assert.ok(edge, edgeId + ' must exist');
    assert.equal(edge.waypoints?.length, waypointCount,
      edgeId + ' must define its authored route waypoints');
    const result = auditEdge(profile, nodes, edge);
    assert.equal(result.status, 'reached',
      edgeId + ' must be traversable through its authored waypoint path; got ' +
      JSON.stringify(result));
  }
});

test('production-spawn ingress: every team spawn reaches both Kestrel relay sites through authored routes', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const paths = [
    {
      team: 'attackers', site: 'site_a', route: 'ridge',
      edges: [
        ['attacker_spawn', 'north_approach'],
        ['north_approach', 'ridge_gantry'],
        ['ridge_gantry', 'turbine_approach'],
        ['turbine_approach', 'site_a_ridge_entry'],
        ['site_a_ridge_entry', 'site_a']
      ]
    },
    {
      team: 'attackers', site: 'site_a', route: 'central',
      edges: [
        ['attacker_spawn', 'central_entry'],
        ['central_entry', 'switch_court'],
        ['switch_court', 'site_a_court_entry'],
        ['site_a_court_entry', 'site_a']
      ]
    },
    {
      team: 'attackers', site: 'site_b', route: 'drain',
      edges: [
        ['attacker_spawn', 'south_approach'],
        ['south_approach', 'drain_trench'],
        ['drain_trench', 'sluice_approach'],
        ['sluice_approach', 'site_b_drain_entry'],
        ['site_b_drain_entry', 'site_b']
      ]
    },
    {
      team: 'attackers', site: 'site_b', route: 'central',
      edges: [
        ['attacker_spawn', 'central_entry'],
        ['central_entry', 'switch_court'],
        ['switch_court', 'east_switchyard'],
        ['east_switchyard', 'site_b_court_entry'],
        ['site_b_court_entry', 'site_b']
      ]
    },
    {
      team: 'defenders', site: 'site_a', route: 'north',
      edges: [
        ['defender_spawn', 'defender_north'],
        ['defender_north', 'site_a_perimeter_entry'],
        ['site_a_perimeter_entry', 'site_a']
      ]
    },
    {
      team: 'defenders', site: 'site_b', route: 'south',
      edges: [
        ['defender_spawn', 'defender_south'],
        ['defender_south', 'site_b_perimeter_entry'],
        ['site_b_perimeter_entry', 'site_b']
      ]
    },
    {
      team: 'defenders', site: 'site_b', route: 'mid',
      edges: [
        ['defender_spawn', 'defender_mid'],
        ['defender_mid', 'east_switchyard'],
        ['east_switchyard', 'site_b_court_entry'],
        ['site_b_court_entry', 'site_b']
      ]
    }
  ];

  function advanceTo(position, target) {
    const dx = target.x - position.x;
    const dz = target.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.45) return { status: 'reached', position };
    const yaw = Math.atan2(dx, -dz);
    const maxTicks = Math.ceil(distance / (4 * 0.05)) + 60;
    let stalledTicks = 0;

    for (let tick = 0; tick < maxTicks; tick++) {
      const previous = position;
      const next = profile.step(previous, { forward: 1, strafe: 0, yaw }, 0.05);
      if (next === null) {
        return {
          status: tick === 0 ? 'invalid_start' : 'invalid_state',
          position,
          failedTick: tick
        };
      }
      position = next;
      const remaining = Math.hypot(target.x - position.x, target.z - position.z);
      if (remaining <= 0.45) return { status: 'reached', position };

      const moved = Math.hypot(position.x - previous.x, position.z - previous.z);
      stalledTicks = moved < 1e-8 ? stalledTicks + 1 : 0;
      if (stalledTicks >= 10) {
        return {
          status: 'stalled',
          position,
          failedTick: tick,
          remainingM: Number(remaining.toFixed(2))
        };
      }
    }
    return {
      status: 'timeout',
      position,
      remainingM: Number(Math.hypot(target.x - position.x, target.z - position.z).toFixed(2))
    };
  }

  const results = [];
  for (const path of paths) {
    const spawnNodeId = path.team === 'attackers' ? 'attacker_spawn' : 'defender_spawn';
    const spawnNode = nodes.get(spawnNodeId);
    const spawns = layout.teamSpawns?.[path.team];
    assert.ok(Array.isArray(spawns) && spawns.length === 5,
      path.team + ' must provide exactly five authored production spawn positions');

    for (let spawnIndex = 0; spawnIndex < spawns.length; spawnIndex++) {
      const [x, y, z] = spawns[spawnIndex];
      let position = { x, y, z };
      let failure = null;

      const spawnApproach = advanceTo(position, {
        x: spawnNode.x, y: spawnNode.elevationM, z: spawnNode.z
      });
      position = spawnApproach.position;
      if (spawnApproach.status !== 'reached') {
        failure = {
          edge: 'production spawn -> ' + spawnNodeId,
          ...spawnApproach,
          position: undefined
        };
      }

      let expectedFrom = spawnNodeId;
      for (const [from, to] of path.edges) {
        if (failure) break;
        assert.equal(from, expectedFrom,
          path.route + ' path must remain connected at ' + expectedFrom);
        const edge = layout.edges.find(item => item.from === from && item.to === to);
        assert.ok(edge, 'missing authored ingress edge: ' + from + ' -> ' + to);

        for (let waypointIndex = 0; waypointIndex < (edge.waypoints ?? []).length; waypointIndex++) {
          const [wx, wy, wz] = edge.waypoints[waypointIndex];
          const advance = advanceTo(position, { x: wx, y: wy, z: wz });
          position = advance.position;
          if (advance.status !== 'reached') {
            failure = {
              edge: from + ' -> ' + to,
              target: 'waypoint ' + (waypointIndex + 1),
              status: advance.status,
              failedTick: advance.failedTick,
              remainingM: advance.remainingM,
              finalPosition: position
            };
            break;
          }
        }

        if (failure) break;
        const destination = nodes.get(to);
        assert.ok(destination, 'missing destination node: ' + to);
        const advance = advanceTo(position, {
          x: destination.x, y: destination.elevationM, z: destination.z
        });
        position = advance.position;
        if (advance.status !== 'reached') {
          failure = {
            edge: from + ' -> ' + to,
            target: to,
            status: advance.status,
            failedTick: advance.failedTick,
            remainingM: advance.remainingM,
            finalPosition: position
          };
        }
        expectedFrom = to;
      }

      results.push({
        team: path.team,
        site: path.site,
        route: path.route,
        spawn: spawnIndex + 1,
        status: failure?.status ?? 'reached',
        failure
      });
    }
  }

  t.diagnostic('Kestrel production-spawn ingress pass gate:');
  t.diagnostic(JSON.stringify({
    routeVariants: paths.length,
    spawnPositions: results.length,
    reached: results.filter(result => result.status === 'reached').length,
    failed: results.filter(result => result.status !== 'reached')
  }, null, 2));

  assert.equal(results.length, 35, 'the ingress audit must test seven routes from all ten production spawn positions');
  assert.ok(results.every(result => result.status === 'reached'),
    'every production spawn must reach both relay sites through its authored route; failures: ' +
    JSON.stringify(results.filter(result => result.status !== 'reached')));
});
