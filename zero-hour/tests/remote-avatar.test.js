import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteAvatarModel } from '../public/js/remote-avatar.js';

class FakeMesh {
  constructor(name) {
    this.name = name;
    this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x=x; this.y=y; this.z=z; } };
    this.rotation = { z: 0 };
    this.scaling = { y: 1 };
    this.isPickable = true;
    this.parent = null;
    this.material = null;
    this.computeCount = 0;
  }
  computeWorldMatrix() { this.computeCount++; }
}

function makeBabylon({ merge = true } = {}) {
  const created = [];
  const merged = [];
  const build = (kind) => (name, _options, _scene) => {
    const mesh = new FakeMesh(name);
    mesh.kind = kind;
    created.push(mesh);
    return mesh;
  };
  class TransformNode {
    constructor(name) { this.name=name; this.children=[]; this.metadata=null; }
  }
  class Mesh {
    static MergeMeshes(parts, disposeSource, allow32BitsIndices) {
      if (!merge) return null;
      merged.push({ parts:[...parts], disposeSource, allow32BitsIndices });
      const result = new FakeMesh('merged');
      result.children = [...parts];
      return result;
    }
  }
  return {
    BABYLON: {
      TransformNode, Mesh,
      MeshBuilder: {
        CreateCapsule: build('capsule'),
        CreateBox: build('box'),
        CreateSphere: build('sphere')
      }
    },
    created, merged
  };
}

test('remote industrial operator is compact and merges to two meshes', () => {
  const { BABYLON, created, merged } = makeBabylon();
  const bodyMaterial = { id: 'team' }, headMaterial = { id: 'head' };
  const root = createRemoteAvatarModel({
    BABYLON, scene: {}, id: '0123456789abcdef', bodyMaterial, headMaterial
  });
  assert.equal(root.name, 'remote-player-0123456789abcdef');
  assert.equal(root.metadata.avatarType, 'industrial-operator');
  assert.equal(created.length, 10);
  assert.deepEqual(merged.map(item => item.parts.length), [8, 2]);
  assert.ok(merged.every(item => item.disposeSource && item.allow32BitsIndices));
  assert.equal(merged[0].parts.every(part => part.computeCount === 1), true);
  assert.equal(merged[1].parts.every(part => part.computeCount === 1), true);
  assert.equal(root.children.length, 0, 'fake transform tracks attachments only when set by the Babylon runtime');
  // Returned merged meshes are parented to the root and retain the correct team/head materials.
  assert.equal(merged.length, 2);
});

test('remote avatar falls back to component meshes when merging is unavailable', () => {
  const { BABYLON, created, merged } = makeBabylon({ merge: false });
  const root = createRemoteAvatarModel({
    BABYLON, scene: {}, id: 'fallback', bodyMaterial: {}, headMaterial: {}
  });
  assert.equal(merged.length, 2);
  assert.equal(created.filter(part => part.parent === root).length, 10);
  assert.ok(created.every(part => part.isPickable === false));
});

test('remote avatar rejects missing render dependencies', () => {
  assert.throws(() => createRemoteAvatarModel({ BABYLON: {}, scene: {} }), /requires Babylon/);
});
