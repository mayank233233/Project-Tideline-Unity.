import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfile } from '../scripts/profile-assets.mjs';

test('M0.8 replaces the M0.7 blockout scene with a lower-cost authored environment', () => {
  const profile = buildProfile();
  assert.equal(profile.profileType, 'm0.8-static-glTF-runtime-comparison');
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
