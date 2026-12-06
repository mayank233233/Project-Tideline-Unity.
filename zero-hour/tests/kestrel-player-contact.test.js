import test from 'node:test';
import assert from 'node:assert/strict';
import { findKestrelContactRollbacks } from '../public/shared/kestrel-player-contact.js';

const pos = (x, y = 0, z = 0) => ({ x, y, z });

test('simultaneous head-on contact rolls both movers back to their pre-tick positions', () => {
  const before = new Map([['a', pos(-0.4)], ['b', pos(0.4)]]);
  const after = [
    { id: 'a', ...pos(-0.05) },
    { id: 'b', ...pos(0.05) }
  ];
  assert.deepEqual(
    findKestrelContactRollbacks(after, before),
    [
      { id: 'a', x: -0.4, y: 0, z: 0 },
      { id: 'b', x: 0.4, y: 0, z: 0 }
    ]
  );
});

test('sustained contact leaves stationary player fixed and rolls back only the mover', () => {
  const before = new Map([['stationary', pos(0)], ['mover', pos(0.8)]]);
  const after = [
    { id: 'stationary', ...pos(0) },
    { id: 'mover', ...pos(0.5) }
  ];
  assert.deepEqual(findKestrelContactRollbacks(after, before), [
    { id: 'mover', x: 0.8, y: 0, z: 0 }
  ]);
});

test('a pre-existing overlap with no movement does not create a rollback', () => {
  const before = new Map([['a', pos(0)], ['b', pos(0.2)]]);
  const after = [{ id: 'a', ...pos(0) }, { id: 'b', ...pos(0.2) }];
  assert.deepEqual(findKestrelContactRollbacks(after, before), []);
});

test('vertical separation does not trigger contact rollback', () => {
  const before = new Map([['a', pos(0, 0)], ['b', pos(0.2, 2)]]);
  const after = [{ id: 'a', ...pos(0.1, 0) }, { id: 'b', ...pos(0.2, 2) }];
  assert.deepEqual(findKestrelContactRollbacks(after, before), []);
});

test('invalid rollback inputs are rejected', () => {
  assert.throws(() => findKestrelContactRollbacks(null, new Map()), TypeError);
  assert.throws(() => findKestrelContactRollbacks([], []), TypeError);
});

test('a player can escape a pre-existing overlap without being pinned in place', () => {
  const before = new Map([['a', pos(0)], ['b', pos(0.2)]]);
  const after = [{ id: 'a', ...pos(-0.1) }, { id: 'b', ...pos(0.2) }];
  assert.deepEqual(findKestrelContactRollbacks(after, before), []);
});

test('a player cannot deepen a pre-existing overlap', () => {
  const before = new Map([['a', pos(0)], ['b', pos(0.2)]]);
  const after = [{ id: 'a', ...pos(0.05) }, { id: 'b', ...pos(0.2) }];
  assert.deepEqual(findKestrelContactRollbacks(after, before), [
    { id: 'a', x: 0, y: 0, z: 0 }
  ]);
});

test('missing pre-tick player positions are rejected', () => {
  assert.throws(() => findKestrelContactRollbacks(
    [{ id: 'a', ...pos(0) }], new Map()
  ), TypeError);
});
