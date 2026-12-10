import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRenderer,
  evaluateWebGL1Probe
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
  assert.equal(evaluateWebGL1Probe({ ...base, drawSucceeded: false }), 'draw-pipeline-failed');
});
