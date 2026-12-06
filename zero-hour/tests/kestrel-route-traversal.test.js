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

  let position = { x: start.x, y: start.elevationM, z: start.z };
  const dx = destination.x - start.x;
  const dz = destination.z - start.z;
  const distance = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, -dz);
  const maxTicks = Math.ceil(distance / (4 * 0.05)) + 60;
  let stalledTicks = 0;
  let status = 'timeout';

  for (let tick = 0; tick < maxTicks; tick++) {
    const previous = position;
    const next = profile.step(
      previous,
      { forward: 1, strafe: 0, yaw },
      0.05
    );
    if (next === null) {
      status = tick === 0 ? 'invalid_start' : 'invalid_state';
      break;
    }

    position = next;
    const remaining = Math.hypot(
      destination.x - position.x,
      destination.z - position.z
    );
    if (remaining <= 0.45) {
      status = 'reached';
      break;
    }

    const moved = Math.hypot(
      position.x - previous.x,
      position.z - previous.z
    );
    stalledTicks = moved < 1e-8 ? stalledTicks + 1 : 0;
    if (stalledTicks >= 10) {
      status = 'stalled';
      break;
    }
  }

  return {
    edge: edge.from + ' -> ' + edge.to,
    route: edge.route,
    status,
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

test('diagnostic: audit direct traversal of every authored Kestrel graph edge with the shared movement solver', t => {
  const profile = createKestrelMovementProfile(surfaces, blockers);
  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const results = layout.edges.map(edge => auditEdge(profile, nodes, edge));
  const counts = Object.fromEntries(
    ['reached', 'stalled', 'invalid_start', 'invalid_state', 'timeout', 'invalid_layout']
      .map(status => [status, results.filter(result => result.status === status).length])
  );

  t.diagnostic('Kestrel direct-edge traversal audit (diagnostic, not a route-quality pass gate):');
  t.diagnostic(JSON.stringify({ edgeCount: results.length, counts, results }, null, 2));

  assert.equal(results.length, layout.edges.length,
    'the audit must report one result for every authored logical edge');
  assert.ok(results.every(result => Object.hasOwn(counts, result.status)),
    'every edge must receive a recognized audit status');
});
