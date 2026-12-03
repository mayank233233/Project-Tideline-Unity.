import test from 'node:test';
import assert from 'node:assert/strict';
import { batchCubeInstances } from '../public/js/geometry.js';

const oneFace = [
  -0.5,-0.5,0.5, 0,0,1, 0,0,
   0.5,-0.5,0.5, 0,0,1, 1,0,
   0.5, 0.5,0.5, 0,0,1, 1,1,
  -0.5, 0.5,0.5, 0,0,1, 0,1,
  -0.5,-0.5,0.5, 0,0,1, 0,0,
   0.5, 0.5,0.5, 0,0,1, 1,1
];

test('matching material and colour instances share one draw batch', () => {
  const groups = batchCubeInstances(oneFace, [
    { p:[0,0,0], s:[2,2,2], c:[1,1,1], m:'metal', uv:[1,1] },
    { p:[4,0,0], s:[1,1,1], c:[1,1,1], m:'metal', uv:[2,3] }
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].material, 'metal');
  assert.equal(groups[0].vertices.length, oneFace.length * 2);
});

test('batching transforms positions and UVs while preserving axis-aligned normals', () => {
  const groups = batchCubeInstances(oneFace, [
    { p:[3,4,5], s:[2,4,6], c:[0.5,0.6,0.7], m:'paint', uv:[3,2] }
  ]);
  const v = groups[0].vertices;
  assert.deepEqual(v.slice(0,8), [2,2,8,0,0,1,0,0]);
  assert.deepEqual(v.slice(16,24), [4,6,8,0,0,1,3,2]);
});

test('different materials or colours become separate draw batches', () => {
  const groups = batchCubeInstances(oneFace, [
    { p:[0,0,0], s:[1,1,1], c:[1,1,1], m:'metal' },
    { p:[2,0,0], s:[1,1,1], c:[1,1,1], m:'rubber' },
    { p:[4,0,0], s:[1,1,1], c:[0.5,0.5,0.5], m:'rubber' }
  ]);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map(group => group.material), ['metal','rubber','rubber']);
});

test('empty instance list produces no batches', () => {
  assert.deepEqual(batchCubeInstances(oneFace, []), []);
});

test('invalid geometry and transforms are rejected', () => {
  assert.throws(() => batchCubeInstances([1,2,3], []), TypeError);
  assert.throws(() => batchCubeInstances(oneFace, [{p:[0,0,0],s:[1,0,1],c:[1,1,1]}]), RangeError);
});


test('low-poly cylinder vertices are finite and aligned to each requested axis', async () => {
  const { createCylinderVertices } = await import('../public/js/geometry.js');
  for (const axis of ['x', 'y', 'z']) {
    const vertices = createCylinderVertices(8, axis);
    assert.equal(vertices.length % 8, 0);
    assert.ok(vertices.length > 0);
    assert.ok(vertices.every(Number.isFinite));
    const positions = [];
    for (let i = 0; i < vertices.length; i += 8) {
      positions.push(vertices.slice(i, i + 3));
    }
    const max = [0, 0, 0];
    for (const p of positions) {
      for (let k = 0; k < 3; k++) max[k] = Math.max(max[k], Math.abs(p[k]));
    }
    assert.ok(max.every(value => Math.abs(value - 0.5) < 1e-9));
  }
});

test('cylinder generator rejects invalid segment counts and axes', async () => {
  const { createCylinderVertices } = await import('../public/js/geometry.js');
  assert.throws(() => createCylinderVertices(2, 'y'), RangeError);
  assert.throws(() => createCylinderVertices(8, 'q'), TypeError);
});
