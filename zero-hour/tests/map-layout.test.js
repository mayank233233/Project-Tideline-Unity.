import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const layout = JSON.parse(readFileSync(
  new URL('../maps/kestrel-lock/layout.json', import.meta.url),
  'utf8'
));
const svg = readFileSync(
  new URL('../maps/kestrel-lock/layout.svg', import.meta.url),
  'utf8'
);

function adjacency(routeIds = null) {
  const graph = new Map(layout.nodes.map(node => [node.id, []]));
  for (const edge of layout.edges) {
    if (routeIds && !routeIds.includes(edge.route)) continue;
    graph.get(edge.from).push({ id: edge.to, seconds: edge.seconds });
    graph.get(edge.to).push({ id: edge.from, seconds: edge.seconds });
  }
  return graph;
}

function shortestPathSeconds(start, goal, routeIds = null) {
  const graph = adjacency(routeIds);
  const distances = new Map([...graph.keys()].map(id => [id, Infinity]));
  const visited = new Set();
  distances.set(start, 0);

  while (visited.size < graph.size) {
    let current = null;
    let best = Infinity;
    for (const [id, distance] of distances) {
      if (!visited.has(id) && distance < best) {
        best = distance;
        current = id;
      }
    }
    if (current === null) break;
    if (current === goal) return best;
    visited.add(current);
    for (const edge of graph.get(current)) {
      const candidate = best + edge.seconds;
      if (candidate < distances.get(edge.id)) distances.set(edge.id, candidate);
    }
  }
  return Infinity;
}

test('Kestrel Lock map metadata and geometry stay inside the declared irregular envelope', () => {
  assert.equal(layout.id, 'kestrel-lock');
  assert.equal(layout.dimensions.width, 160);
  assert.equal(layout.dimensions.depth, 120);
  assert.ok(layout.boundary.length >= 8);
  assert.ok(layout.boundary.every(([x, z]) =>
    x >= 0 && x <= layout.dimensions.width &&
    z >= 0 && z <= layout.dimensions.depth
  ));
  assert.ok(layout.nodes.every(node =>
    node.x >= 0 && node.x <= layout.dimensions.width &&
    node.z >= 0 && node.z <= layout.dimensions.depth
  ));
});

test('every route graph node is unique, connected, and has valid positive traversal costs', () => {
  const ids = layout.nodes.map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  const known = new Set(ids);
  for (const edge of layout.edges) {
    assert.ok(known.has(edge.from), 'edge source must exist: ' + edge.from);
    assert.ok(known.has(edge.to), 'edge destination must exist: ' + edge.to);
    assert.ok(edge.from !== edge.to, 'self-loop is not a valid route');
    assert.ok(Number.isFinite(edge.seconds) && edge.seconds > 0 && edge.seconds <= 30);
    assert.ok(layout.routes.some(route => route.id === edge.route));
  }

  const graph = adjacency();
  const visited = new Set(['attacker_spawn']);
  const queue = ['attacker_spawn'];
  while (queue.length) {
    const id = queue.shift();
    for (const edge of graph.get(id)) {
      if (!visited.has(edge.id)) {
        visited.add(edge.id);
        queue.push(edge.id);
      }
    }
  }
  assert.equal(visited.size, layout.nodes.length, 'all spawn, junction and objective nodes must connect');
});

test('attackers have two different route families into each objective', () => {
  const routeSets = {
    site_a: [['ridge'], ['central']],
    site_b: [['drain'], ['central']]
  };
  for (const [site, alternatives] of Object.entries(routeSets)) {
    for (const routeSet of alternatives) {
      assert.ok(
        Number.isFinite(shortestPathSeconds('attacker_spawn', site, routeSet)),
        site + ' must be reachable through ' + routeSet.join('+')
      );
    }
  }
});

test('estimated approach times stay within the intended first-pass design bands', () => {
  const attackerA = shortestPathSeconds('attacker_spawn', 'site_a', ['ridge','central']);
  const attackerB = shortestPathSeconds('attacker_spawn', 'site_b', ['drain','central']);
  const defenderA = shortestPathSeconds('defender_spawn', 'site_a', ['defender']);
  const defenderB = shortestPathSeconds('defender_spawn', 'site_b', ['defender']);

  assert.ok(attackerA >= 35 && attackerA <= 50, 'attacker Site A estimate: ' + attackerA);
  assert.ok(attackerB >= 35 && attackerB <= 55, 'attacker Site B estimate: ' + attackerB);
  assert.ok(defenderA >= 27 && defenderA <= 29, 'defender Site A estimate should remain in the 27–29 s band: ' + defenderA);
  assert.ok(defenderB >= 27 && defenderB <= 29, 'defender Site B estimate should remain in the 27–29 s band: ' + defenderB);
  assert.ok(Math.abs(attackerA - attackerB) <= 10, 'attacker site approaches should not be grossly uneven');
  assert.ok(Math.abs(defenderA - defenderB) <= 10, 'defender rotations should not be grossly uneven');
});

test('objectives are distinct spaces and neither spawn is an objective', () => {
  assert.equal(layout.sites.length, 2);
  assert.deepEqual(layout.nodes.filter(n => n.kind === 'objective').map(n => n.id).sort(), ['site_a','site_b']);
  for (const site of layout.sites) {
    assert.equal(site.entries.length, 3, site.name + ' needs three separate entry nodes');
    for (const entry of site.entries) {
      assert.ok(layout.nodes.some(node => node.id === entry && node.kind === 'entry'), 'entry node must exist: ' + entry);
      assert.ok(layout.edges.some(edge => edge.to === entry || edge.from === entry), 'entry must connect to the route graph: ' + entry);
    }
    assert.equal(layout.edges.filter(edge => edge.to === site.id || edge.from === site.id).length, 3,
      site.name + ' must expose three independent site-entry links');
  }
  assert.ok(layout.nodes.find(n => n.id === 'attacker_spawn').protected);
  assert.ok(layout.nodes.find(n => n.id === 'defender_spawn').protected);
  assert.ok(!layout.edges.some(edge =>
    (edge.from.endsWith('_spawn') && edge.to.startsWith('site_')) ||
    (edge.to.endsWith('_spawn') && edge.from.startsWith('site_'))
  ));
});

test('the SVG schematic exposes the three route families, objectives and elevation callouts', () => {
  assert.match(svg, /KESTREL LOCK/i);
  assert.match(svg, /RIDGE WALK/);
  assert.match(svg, /SWITCH COURT/);
  assert.match(svg, /FLOOD DRAIN/);
  assert.match(svg, /TURBINE HALL/);
  assert.match(svg, /SPILLWAY CONTROL/);
  assert.match(svg, /\+6 m/);
  assert.match(svg, /−3 m/);
});
