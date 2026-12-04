import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfile } from '../scripts/profile-assets.mjs';

test('M0.7 static scene profile accounts for geometry, materials, draw submissions and textures', () => {
  const profile = buildProfile();
  assert.equal(profile.profileType, 'static-glTF-asset-profile');
  assert.ok(profile.baselineM06.triangleCount > 0);
  assert.ok(profile.baselineM06.primitiveDrawCalls > 0);
  assert.ok(profile.baselineM06.materialDefinitions > 0);
  assert.ok(profile.baselineM06.rgba8TextureBytesEstimate > 0);
  assert.equal(profile.addedM07.assets.length, 7);
  assert.ok(profile.addedM07.assets.some(asset => asset.file.includes('steel_frame_shelves_01')));
  assert.ok(profile.addedM07.assets.some(asset => asset.file.includes('modular_airduct_circular_01')));
  assert.ok(profile.addedM07.triangleCount > 0);
  assert.ok(profile.addedM07.triangleCount <= 65000);
  assert.ok(profile.addedM07.primitiveDrawCalls > 0);
  assert.ok(profile.combined.triangleCount > profile.baselineM06.triangleCount);
  assert.ok(profile.combined.rgba8TextureBytesEstimate >= profile.baselineM06.rgba8TextureBytesEstimate);
});

test('M0.8 industrial architecture stays inside its WebGL 1 geometry and draw-call budgets', () => {
  const profile = buildProfile();
  assert.equal(profile.addedM08.assets.length, 1);
  assert.equal(profile.addedM08.assets[0].file, 'assets/m08/industrial_service_hall.gltf');
  assert.ok(profile.addedM08.triangleCount >= 1000);
  assert.ok(profile.addedM08.triangleCount <= 40000);
  assert.ok(profile.addedM08.primitiveDrawCalls >= 6);
  assert.ok(profile.addedM08.primitiveDrawCalls <= 8);
  assert.equal(profile.addedM08.referencedImages, 0);
  assert.equal(profile.addedM08.coordinateSystem.upAxis, 'Y');
  assert.ok(profile.addedM08.coordinateSystem.floorSpans[0] >= 24);
  assert.ok(profile.addedM08.coordinateSystem.floorSpans[1] <= 0.5);
  assert.ok(profile.addedM08.coordinateSystem.floorSpans[2] >= 24);
  assert.ok(profile.combined.triangleCount >= profile.addedM08.triangleCount);
});
