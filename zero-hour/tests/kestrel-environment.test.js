import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const assetRoot = new URL('../public/assets/kestrel/', import.meta.url);
const builderSource = await readFile(
  new URL('../scripts/build-kestrel-greybox-blender.py', import.meta.url), 'utf8'
);
const manifest = JSON.parse(await readFile(new URL('manifest.json', assetRoot), 'utf8'));
const collision = JSON.parse(await readFile(
  new URL('kestrel_lock_collision.json', assetRoot), 'utf8'
));
const blockers = JSON.parse(await readFile(
  new URL('kestrel_lock_blockers.json', assetRoot), 'utf8'
));
const layout = JSON.parse(await readFile(
  new URL('../maps/kestrel-lock/layout.json', import.meta.url), 'utf8'
));
const gltf = JSON.parse(await readFile(
  new URL('kestrel_lock_greybox.gltf', assetRoot), 'utf8'
));

test('Kestrel exterior environment is authored as visual-only geometry', t => {
  assert.match(builderSource, /def build_environment_backdrop\(\):/);
  assert.match(builderSource, /North reservoir water/);
  assert.match(builderSource, /Downstream spillway overflow sheet/);
  assert.match(builderSource, /"environmentBackdrop": \{/);
  if (!manifest.environmentBackdrop) {
    t.skip('The lightweight gameplay workflow uses committed assets; generated-asset verification runs in the Blender pipeline.');
    return;
  }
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

test('Kestrel generated backdrop preserves the low-end static rendering budget', t => {
  if (!manifest.environmentBackdrop) {
    t.skip('The lightweight gameplay workflow does not regenerate Blender assets.');
    return;
  }
  const asset = manifest.assets?.[0];
  assert.ok(asset, 'the Kestrel manifest must contain its generated environment');
  assert.ok(asset.triangleCount >= 1000 && asset.triangleCount <= 40000);
  assert.ok(asset.primitiveDrawCalls >= 6 && asset.primitiveDrawCalls <= 8);
  assert.equal(asset.meshCount, asset.primitiveDrawCalls);
  assert.equal(gltf.meshes.length, asset.meshCount);
  assert.equal((gltf.images ?? []).length, 0,
    'the backdrop must not add separate runtime image dependencies');
});

test('Kestrel exterior scenery stays visual-only and the ridge mast has explicit blockers', () => {
  assert.equal(collision.mapId, 'kestrel-lock');
  assert.equal(collision.triangleCount, 160);
  assert.equal(collision.triangleCount, collision.triangles.length);
  assert.equal(blockers.mapId, 'kestrel-lock');
  assert.equal(blockers.boxCount, 127);
  assert.equal(blockers.boxCount, blockers.boxes.length);
  const mastBoxes = blockers.boxes.filter(box =>
    box.name.startsWith('High ridge service mast') || box.name.startsWith('Ridge mast crossbar')
  );
  assert.equal(mastBoxes.length, 5);
  assert.deepEqual(mastBoxes.map(box => [box.name, box.center, box.halfExtents, box.yaw]), [
    ['High ridge service mast foot', [55, 6.4245, 14], [2.25, 1.2, 2.25], 0],
    ['High ridge service mast', [55, 13.8745, 14], [0.45, 6.25, 0.45], 0],
    ['Ridge mast crossbar', [55, 10, 14], [2.75, 0.175, 0.175], 0],
    ['Ridge mast crossbar.001', [55, 14.5, 14], [2.75, 0.175, 0.175], 0],
    ['Ridge mast crossbar.002', [55, 18, 14], [2.75, 0.175, 0.175], 0]
  ], 'the mast foot must seat on the west-side slope while leaving the gantry pad unchanged');
  assert.equal(layout.nodes.find(node => node.id === 'ridge_gantry').plazaFootprint.width, 8);
  assert.equal(layout.nodes.find(node => node.id === 'ridge_gantry').plazaFootprint.depth, 8);
  assert.equal(manifest.collisionDataIsWalkableSurfaceOnly, true);
  assert.equal(manifest.collisionData, 'kestrel_lock_collision.json');
  assert.equal(manifest.blockerData, 'kestrel_lock_blockers.json');
});
