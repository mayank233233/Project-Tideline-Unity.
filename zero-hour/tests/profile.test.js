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
