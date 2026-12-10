import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRenderer,
  describeRenderer,
  evaluateWebGL1Probe,
  shouldFinalizeGraphicsMeasurement
} from '../public/js/graphics-compatibility.js';

test('identifies the GMA 3100-era G31/G33 renderer as a hardware candidate only', () => {
  assert.equal(
    classifyRenderer('WebKit', 'Intel(R) G33/G31 Express Chipset Family'),
    'legacy-intel-hardware-candidate'
  );
  assert.equal(classifyRenderer('Intel', 'Intel GMA 3100'), 'legacy-intel-hardware-candidate');
});

test('recognizes common software rendering paths', () => {
  for (const renderer of [
    'Google SwiftShader',
    'llvmpipe (LLVM 18.1.0, 256 bits)',
    'Mesa lavapipe',
    'Microsoft Basic Render Driver',
    'Microsoft WARP'
  ]) {
    assert.equal(classifyRenderer('WebKit', renderer), 'software', renderer);
  }
});

test('does not infer hardware acceleration from an unknown renderer string', () => {
  assert.equal(classifyRenderer('WebKit', 'ANGLE (Unknown Vendor, Generic GPU)'), 'unclassified');
  assert.equal(classifyRenderer(null, null), 'unclassified');
});

test('accepts only a working WebGL 1 shader and draw pipeline', () => {
  assert.equal(evaluateWebGL1Probe({
    available: true,
    webGLVersion: 1,
    shaderCompiled: true,
    programLinked: true,
    drawSucceeded: true,
    contextLost: false
  }), 'webgl1-basic-pass');
});

test('reports context, shader and version failures distinctly', () => {
  const base = {
    available: true,
    webGLVersion: 1,
    shaderCompiled: true,
    programLinked: true,
    drawSucceeded: true,
    contextLost: false
  };
  assert.equal(evaluateWebGL1Probe({ ...base, available: false }), 'webgl1-unavailable');
  assert.equal(evaluateWebGL1Probe({ ...base, contextLost: true }), 'context-lost');
  assert.equal(evaluateWebGL1Probe({ ...base, webGLVersion: 2 }), 'not-webgl1');
  assert.equal(evaluateWebGL1Probe({ ...base, shaderCompiled: false }), 'shader-pipeline-failed');
  assert.equal(evaluateWebGL1Probe({ ...base, programLinked: false }), 'shader-pipeline-failed');
  assert.equal(evaluateWebGL1Probe({ ...base, babylonMaterialReady: false }), 'babylon-material-not-ready');
  assert.equal(evaluateWebGL1Probe({ ...base, drawSucceeded: false }), 'draw-pipeline-failed');
});


test('reports ANGLE Direct3D 9 as a backend string, not as proof of hardware acceleration', () => {
  const assessment = describeRenderer(
    'Google Inc.',
    'ANGLE (Intel(R) G33/G31 Express Chipset Family Direct3D9)'
  );
  assert.equal(assessment.classification, 'legacy-intel-hardware-candidate');
  assert.equal(assessment.backend, 'angle-direct3d9');
  assert.equal(assessment.evidence, 'legacy-intel-renderer-string-only');
  assert.equal(assessment.hardwareAccelerationConfirmed, false);
});

test('reports software renderer signatures and does not label them as hardware', () => {
  const assessment = describeRenderer('Google Inc.', 'ANGLE (Google, SwiftShader Device)');
  assert.equal(assessment.classification, 'software');
  assert.equal(assessment.backend, 'software');
  assert.equal(assessment.hardwareAccelerationConfirmed, false);
});

test('does not infer a graphics backend from a generic or masked renderer', () => {
  const assessment = describeRenderer('WebKit', 'WebKit WebGL');
  assert.equal(assessment.classification, 'unclassified');
  assert.equal(assessment.backend, 'unknown');
  assert.equal(assessment.hardwareAccelerationConfirmed, false);
});


test('does not finalize a 60-second diagnostic before the first-frame window is complete', () => {
  const startAt = 12_345.67;
  const completeStats = { acceptanceReady: true };
  assert.equal(
    shouldFinalizeGraphicsMeasurement(startAt, startAt + 59_999.99, completeStats),
    false
  );
  assert.equal(
    shouldFinalizeGraphicsMeasurement(startAt, startAt + 60_000, completeStats),
    true
  );
});

test('does not finalize a diagnostic if its sampled frame window is incomplete', () => {
  assert.equal(
    shouldFinalizeGraphicsMeasurement(1_000, 61_000, { acceptanceReady: false }),
    false
  );
  assert.equal(
    shouldFinalizeGraphicsMeasurement(1_000, 61_000, null),
    false
  );
});
