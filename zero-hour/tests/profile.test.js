import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfile } from '../scripts/profile-assets.mjs';

test('M0.8 replaces the M0.7 blockout scene with a lower-cost authored environment', () => {
  const profile = buildProfile();
  assert.equal(profile.profileType, 'm0.9-static-glTF-visual-scene-comparison');
  assert.ok(profile.baselineM07.triangleCount > 100000);
  assert.ok(profile.baselineM07.primitiveDrawCalls >= 80);
  assert.equal(profile.runtimeM08.assets.length, 1);
  assert.equal(profile.runtimeM08.assets[0].file, 'assets/m08/industrial_training_bay.gltf');
  assert.ok(profile.runtimeM08.triangleCount > 1000);
  assert.ok(profile.runtimeM08.triangleCount <= 40000);
  assert.ok(profile.runtimeM08.meshInstances >= 6);
  assert.ok(profile.runtimeM08.primitiveDrawCalls >= 6);
  assert.ok(profile.runtimeM08.primitiveDrawCalls <= 8);
  assert.ok(profile.runtimeM08.materialDefinitions >= 6);
  assert.equal(profile.runtimeM08.textureCount, 8);
  assert.ok(profile.runtimeM08.rgba8TextureBytesEstimate < profile.baselineM07.rgba8TextureBytesEstimate);
  assert.ok(profile.runtimeM08.triangleCount < profile.baselineM07.triangleCount);
  assert.ok(profile.runtimeM08.primitiveDrawCalls < profile.baselineM07.primitiveDrawCalls);
  assert.ok(profile.improvement.triangleReductionPercent > 0);
  assert.ok(profile.improvement.primitiveSubmissionReductionPercent > 0);
});

test('M0.9 uses one shared atlas and stays inside its static scene budget', () => {
  const profile = buildProfile();
  assert.equal(profile.runtimeM09.assets.length, 1);
  assert.equal(profile.runtimeM09.assets[0].file, 'assets/m09/industrial_training_bay.gltf');
  assert.ok(profile.runtimeM09.triangleCount > 1000);
  assert.ok(profile.runtimeM09.triangleCount <= 42000);
  assert.ok(profile.runtimeM09.meshInstances >= 6);
  assert.ok(profile.runtimeM09.meshInstances <= 8);
  assert.ok(profile.runtimeM09.primitiveDrawCalls <= 8);
  assert.equal(profile.runtimeM09.textureCount, 1);
  assert.deepEqual(profile.runtimeM09.atlasDimensions, [1024, 512]);
  assert.equal(profile.runtimeM09.surfaceMaps[0].file, 'assets/m09/textures/industrial_atlas.svg');
  assert.ok(Number.isFinite(profile.m09VsM08.triangleChange));
  assert.match(profile.m09VsM08.note, /no claim of physical-GPU frame rate/);
});
