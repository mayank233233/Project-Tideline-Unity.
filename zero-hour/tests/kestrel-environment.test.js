import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const assetRoot = new URL('../public/assets/kestrel/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', assetRoot), 'utf8'));
const collision = JSON.parse(await readFile(
  new URL('kestrel_lock_collision.json', assetRoot), 'utf8'
));
const blockers = JSON.parse(await readFile(
  new URL('kestrel_lock_blockers.json', assetRoot), 'utf8'
));
const gltf = JSON.parse(await readFile(
  new URL('kestrel_lock_greybox.gltf', assetRoot), 'utf8'
));

test('Kestrel exterior environment is present, visual-only and outside the playable boundary', () => {
  assert.equal(manifest.mapId, 'kestrel-lock');
  assert.equal(manifest.playable, false,
    'exterior scenery must not silently promote the map to production-playable');
  assert.deepEqual(manifest.environmentBackdrop, {
    version: 1,
    visualOnly: true,
    outsidePlayableBoundary: true,
    features: [
      'north reservoir and ripples',
      'faceted north/west/south/east valley escarpments',
      'downstream overflow sheet and stilling basin'
    ],
    usesExistingMaterialBatches: true,
    addsRuntimeLights: false
  });
});

test('Kestrel exterior scenery preserves the low-end static rendering budget', () => {
  const asset = manifest.assets?.[0];
  assert.ok(asset, 'the Kestrel manifest must contain its generated environment');
  assert.ok(asset.triangleCount >= 1000 && asset.triangleCount <= 40000);
  assert.ok(asset.primitiveDrawCalls >= 6 && asset.primitiveDrawCalls <= 8);
  assert.equal(asset.meshCount, asset.primitiveDrawCalls);
  assert.equal(gltf.meshes.length, asset.meshCount);
  assert.equal((gltf.images ?? []).length, 0,
    'the backdrop must not add separate runtime image dependencies');
});

test('Kestrel exterior scenery does not add walkable or blocker collision payloads', () => {
  assert.equal(collision.mapId, 'kestrel-lock');
  assert.equal(collision.triangleCount, 160);
  assert.equal(collision.triangleCount, collision.triangles.length);
  assert.equal(blockers.mapId, 'kestrel-lock');
  assert.equal(blockers.boxCount, 122);
  assert.equal(blockers.boxCount, blockers.boxes.length);
  assert.equal(manifest.collisionDataIsWalkableSurfaceOnly, true);
  assert.equal(manifest.collisionData, 'kestrel_lock_collision.json');
  assert.equal(manifest.blockerData, 'kestrel_lock_blockers.json');
});
