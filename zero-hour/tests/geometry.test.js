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
