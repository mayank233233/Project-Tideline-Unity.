import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KESTREL_OBJECTIVE_RULES,
  createKestrelObjectiveState,
  advanceKestrelObjective,
  isValidKestrelObjectiveSnapshot
} from '../public/shared/kestrel-objectives.js';

const sites = [
  { id: 'site_a', x: 119, y: 1, z: 23 },
  { id: 'site_b', x: 123, y: 2, z: 98 }
];

function player(id, team, x, y, z, interactUntil = 0) {
  return { id, team, x, y, z, alive: true, interactUntil };
}

function advanceFor(state, players, site, startAt, durationMs, team = 'attackers') {
  let next = state;
  for (let elapsed = 0; elapsed <= durationMs; elapsed += 50) {
    const now = startAt + elapsed;
    const actor = player('actor', team, site.x, site.y, site.z, now + 100);
    next = advanceKestrelObjective(next, [actor, ...players], sites, now);
  }
  return next;
}

test('attacker must actively hold the selected relay for four seconds before it activates', () => {
  const site = sites[0];
  let state = createKestrelObjectiveState();
  state = advanceFor(state, [], site, 0, KESTREL_OBJECTIVE_RULES.armHoldMs - 50);
  assert.equal(state.phase, 'arming');
  assert.equal(state.siteId, 'site_a');
  assert.ok(state.progressMs < KESTREL_OBJECTIVE_RULES.armHoldMs);
  state = advanceFor(state, [], site, 3950, 100);
  assert.equal(state.phase, 'active');
  assert.equal(state.siteId, 'site_a');
  assert.equal(state.deadlineAt, 4000 + KESTREL_OBJECTIVE_RULES.stabilizationMs);
});


test('attacker can select and arm Site B when it is the nearest eligible relay', () => {
  const site = sites[1];
  let state = createKestrelObjectiveState();
  state = advanceFor(state, [], site, 0, KESTREL_OBJECTIVE_RULES.armHoldMs);
  assert.equal(state.phase, 'active');
  assert.equal(state.siteId, 'site_b');
  assert.equal(state.deadlineAt, KESTREL_OBJECTIVE_RULES.armHoldMs +
    KESTREL_OBJECTIVE_RULES.stabilizationMs);
});
\ntest('defender presence blocks attacker arming even when an attacker is interacting', () => {
  const state = createKestrelObjectiveState();
  const site = sites[0];
  const attackers = player('a', 'attackers', site.x, site.y, site.z, 500);
  const defender = player('d', 'defenders', site.x + 2, site.y, site.z);
  const next = advanceKestrelObjective(state, [attackers, defender], sites, 400);
  assert.equal(next.phase, 'idle');
  assert.equal(next.siteId, null);
});


test('a defender arriving during attacker arming interrupts and clears the arming attempt', () => {
  const site = sites[0];
  const state = {
    phase: 'arming',
    siteId: 'site_a',
    progressMs: 1700,
    deadlineAt: null,
    result: null,
    lastUpdatedAt: 1000
  };
  const attacker = player('a', 'attackers', site.x, site.y, site.z, 1150);
  const defender = player('d', 'defenders', site.x + 2, site.y, site.z);
  const next = advanceKestrelObjective(state, [attacker, defender], sites, 1050);
  assert.equal(next.phase, 'idle');
  assert.equal(next.siteId, null);
  assert.equal(next.progressMs, 0);
});
test('defender can disarm only by holding interaction while attackers do not contest', () => {
  const site = sites[1];
  let state = {
    phase: 'active',
    siteId: 'site_b',
    progressMs: 0,
    deadlineAt: 50000,
    result: null,
    lastUpdatedAt: 1000
  };
  state = advanceFor(state, [], site, 1000, KESTREL_OBJECTIVE_RULES.disarmHoldMs, 'defenders');
  assert.equal(state.phase, 'complete');
  assert.equal(state.result, 'defenders');
});

test('attacker contest interrupts and resets defender disarm progress', () => {
  const site = sites[0];
  let state = {
    phase: 'disarming',
    siteId: 'site_a',
    progressMs: 1800,
    deadlineAt: 50000,
    result: null,
    lastUpdatedAt: 1000
  };
  const defender = player('d', 'defenders', site.x, site.y, site.z, 2000);
  const attacker = player('a', 'attackers', site.x + 1, site.y, site.z);
  state = advanceKestrelObjective(state, [defender, attacker], sites, 1050);
  assert.equal(state.phase, 'active');
  assert.equal(state.progressMs, 0);
});

test('unopposed relay stabilization timer awards the round to attackers', () => {
  const state = {
    phase: 'active',
    siteId: 'site_a',
    progressMs: 0,
    deadlineAt: 5000,
    result: null,
    lastUpdatedAt: 1000
  };
  const next = advanceKestrelObjective(state, [], sites, 5000);
  assert.equal(next.phase, 'complete');
  assert.equal(next.result, 'attackers');
  assert.equal(next.deadlineAt, null);
});

test('out-of-range, dead, stale and malformed interactions cannot arm a relay', () => {
  const site = sites[0];
  const initial = createKestrelObjectiveState();
  for (const actor of [
    player('far', 'attackers', site.x + 8, site.y, site.z, 1000),
    { ...player('dead', 'attackers', site.x, site.y, site.z, 1000), alive: false },
    player('stale', 'attackers', site.x, site.y, site.z, 100),
    { ...player('bad', 'attackers', site.x, site.y, site.z, 1000), x: Number.NaN }
  ]) {
    const next = advanceKestrelObjective(initial, [actor], sites, 500);
    assert.equal(next.phase, 'idle');
  }
});

test('objective snapshots reject impossible phase/progress combinations', () => {
  assert.equal(isValidKestrelObjectiveSnapshot(createKestrelObjectiveState()), true);
  assert.equal(isValidKestrelObjectiveSnapshot({
    phase: 'active', siteId: 'site_a', progressMs: 1,
    deadlineAt: 5000, result: null, lastUpdatedAt: 1000
  }), false);
  assert.equal(isValidKestrelObjectiveSnapshot({
    phase: 'complete', siteId: 'site_a', progressMs: 0,
    deadlineAt: null, result: 'attackers', lastUpdatedAt: 1000
  }), true);
  assert.equal(isValidKestrelObjectiveSnapshot({
    phase: 'idle', siteId: 'site_b', progressMs: 0,
    deadlineAt: null, result: null, lastUpdatedAt: 1000
  }), false);
});
