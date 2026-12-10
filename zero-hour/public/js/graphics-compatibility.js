import { PerformanceWindow } from './performance-window.js';

export function describeRenderer(vendor, renderer) {
  const identity = [vendor, renderer].filter(Boolean).join(' ').trim();
  if (!identity) {
    return {
      classification: 'unclassified',
      backend: 'unknown',
      evidence: 'renderer-unavailable',
      hardwareAccelerationConfirmed: false
    };
  }

  const software = /(swiftshader|llvmpipe|lavapipe|softpipe|software rasterizer|microsoft basic render driver|warp\b|gdi generic|mesa offscreen)/i.test(identity);
  const legacyIntel = /(gma\s*3100|g31\s*\/\s*g33|g33\s*\/\s*g31|g31\/g33|g33\/g31|express chipset family)/i.test(identity);

  let backend = 'unknown';
  if (software) backend = 'software';
  else if (/(direct3d\s*9|d3d9\b)/i.test(identity)) backend = 'angle-direct3d9';
  else if (/(direct3d\s*11|d3d11\b)/i.test(identity)) backend = 'angle-direct3d11';
  else if (/opengl/i.test(identity)) backend = 'opengl';
  else if (/vulkan/i.test(identity)) backend = 'vulkan';
  else if (/metal/i.test(identity)) backend = 'metal';

  return {
    classification: software
      ? 'software'
      : legacyIntel ? 'legacy-intel-hardware-candidate' : 'unclassified',
    backend,
    evidence: software
      ? 'software-renderer-signature'
      : legacyIntel ? 'legacy-intel-renderer-string-only' : 'renderer-string-not-conclusive',
    hardwareAccelerationConfirmed: false
  };
}

export function classifyRenderer(vendor, renderer) {
  return describeRenderer(vendor, renderer).classification;
}

export function shouldFinalizeGraphicsMeasurement(startAt, now, frameStats) {
  return Number.isFinite(startAt) &&
    Number.isFinite(now) &&
    now - startAt >= 60_000 &&
    frameStats?.acceptanceReady === true;
}

export function evaluateWebGL1Probe({
  available,
  webGLVersion,
  shaderCompiled,
  programLinked,
  babylonMaterialReady,
  drawSucceeded,
  contextLost
}) {
  if (!available) return 'webgl1-unavailable';
  if (contextLost) return 'context-lost';
  if (webGLVersion !== 1) return 'not-webgl1';
  if (!shaderCompiled || !programLinked) return 'shader-pipeline-failed';
  if (babylonMaterialReady === false) return 'babylon-material-not-ready';
  if (!drawSucceeded) return 'draw-pipeline-failed';
  return 'webgl1-basic-pass';
}

function safeParameter(gl, key) {
  try {
    return gl.getParameter(key);
  } catch {
    return null;
  }
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return { ok: false, log: 'createShader returned null' };
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true;
  const log = gl.getShaderInfoLog(shader) || '';
  gl.deleteShader(shader);
  return { ok, log };
}

function runMinimalDraw(gl) {
  const vertex = [
    'attribute vec2 aPosition;',
    'void main(void) {',
    '  gl_Position = vec4(aPosition, 0.0, 1.0);',
    '}'
  ].join('\n');
  const fragment = [
    'precision mediump float;',
    'void main(void) {',
    '  gl_FragColor = vec4(0.18, 0.72, 0.68, 1.0);',
    '}'
  ].join('\n');

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertex);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragment);
  if (!vertexShader.ok || !fragmentShader.ok) {
    return {
      shaderCompiled: false,
      programLinked: false,
      drawSucceeded: false,
      vertexShaderLog: vertexShader.log,
      fragmentShaderLog: fragmentShader.log
    };
  }

  const program = gl.createProgram();
  const vertexObject = gl.createShader(gl.VERTEX_SHADER);
  const fragmentObject = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(vertexObject, vertex);
  gl.compileShader(vertexObject);
  gl.shaderSource(fragmentObject, fragment);
  gl.compileShader(fragmentObject);
  gl.attachShader(program, vertexObject);
  gl.attachShader(program, fragmentObject);
  gl.linkProgram(program);

  const linked = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
  const linkLog = gl.getProgramInfoLog(program) || '';
  let drawSucceeded = false;
  let drawError = null;

  if (linked) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -0.75, -0.65,
       0.75, -0.65,
       0.00,  0.75
    ]), gl.STATIC_DRAW);
    gl.useProgram(program);
    const location = gl.getAttribLocation(program, 'aPosition');
    if (location >= 0) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0.04, 0.06, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawError = gl.getError();
      drawSucceeded = drawError === gl.NO_ERROR;
      gl.disableVertexAttribArray(location);
    }
    gl.deleteBuffer(buffer);
  }

  gl.deleteProgram(program);
  gl.deleteShader(vertexObject);
  gl.deleteShader(fragmentObject);

  return {
    shaderCompiled: true,
    programLinked: linked,
    drawSucceeded,
    linkLog,
    drawError
  };
}

export async function startGraphicsCompatibilityTest() {
  const canvas = document.getElementById('compatibility-canvas');
  const startButton = document.getElementById('start-test');
  const downloadButton = document.getElementById('download-report');
  const status = document.getElementById('status');
  const progress = document.getElementById('progress');
  const reportElement = document.getElementById('report');

  if (!canvas || !startButton || !status || !reportElement) {
    throw new Error('Compatibility test page is missing required elements');
  }

  const state = {
    engine: null,
    scene: null,
    gl: null,
    contextLost: false,
    hiddenDuringTest: false,
    latestReport: null
  };

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    state.contextLost = true;
    status.textContent = 'FAILED: WebGL context was lost.';
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) state.hiddenDuringTest = true;
  });

  function collectCapabilities() {
    const gl = state.gl;
    const engine = state.engine;
    const debugInfo = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const precision = gl && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const unmaskedVendor = debugInfo ? safeParameter(gl, debugInfo.UNMASKED_VENDOR_WEBGL) : null;
    const unmaskedRenderer = debugInfo ? safeParameter(gl, debugInfo.UNMASKED_RENDERER_WEBGL) : null;
    const vendor = gl ? safeParameter(gl, gl.VENDOR) : null;
    const renderer = gl ? safeParameter(gl, gl.RENDERER) : null;
    const rendererIdentity = unmaskedRenderer || renderer;
    const vendorIdentity = unmaskedVendor || vendor;
    const rendererAssessment = describeRenderer(vendorIdentity, rendererIdentity);

    return {
      requestedRenderer: 'Babylon.js Engine, WebGL 1 forced (disableWebGL2Support)',
      engineVersion: window.BABYLON && window.BABYLON.Engine ? window.BABYLON.Engine.Version : null,
      engineWebGLVersion: engine ? engine.webGLVersion : 0,
      version: gl ? safeParameter(gl, gl.VERSION) : null,
      shadingLanguageVersion: gl ? safeParameter(gl, gl.SHADING_LANGUAGE_VERSION) : null,
      vendor,
      renderer,
      unmaskedVendor,
      unmaskedRenderer,
      rendererClass: rendererAssessment.classification,
      rendererBackend: rendererAssessment.backend,
      rendererEvidence: rendererAssessment.evidence,
      rendererIdentitySource: unmaskedRenderer
        ? 'WEBGL_debug_renderer_info'
        : renderer ? 'masked-gl.RENDERER' : 'unavailable',
      hardwareAccelerationConfirmed: rendererAssessment.hardwareAccelerationConfirmed,
      maxTextureSize: gl ? safeParameter(gl, gl.MAX_TEXTURE_SIZE) : null,
      maxRenderbufferSize: gl ? safeParameter(gl, gl.MAX_RENDERBUFFER_SIZE) : null,
      maxVertexAttributes: gl ? safeParameter(gl, gl.MAX_VERTEX_ATTRIBS) : null,
      maxVaryingVectors: gl ? safeParameter(gl, gl.MAX_VARYING_VECTORS) : null,
      maxTextureImageUnits: gl ? safeParameter(gl, gl.MAX_TEXTURE_IMAGE_UNITS) : null,
      maxVertexTextureImageUnits: gl ? safeParameter(gl, gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) : null,
      maxVertexUniformVectors: gl ? safeParameter(gl, gl.MAX_VERTEX_UNIFORM_VECTORS) : null,
      maxFragmentUniformVectors: gl ? safeParameter(gl, gl.MAX_FRAGMENT_UNIFORM_VECTORS) : null,
      fragmentHighPrecisionBits: precision ? precision.precision : 0,
      contextAttributes: gl ? gl.getContextAttributes() : null,
      extensions: gl ? (gl.getSupportedExtensions() || []) : [],
      drawingBuffer: gl ? {
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight
      } : null
    };
  }

  function makeReport(probe, frameStats) {
    const caps = collectCapabilities();
    return {
      project: 'ZERO HOUR',
      reportVersion: 2,
      generatedAt: new Date().toISOString(),
      browser: {
        userAgent: navigator.userAgent || null,
        platform: navigator.platform || null,
        language: navigator.language || null,
        hardwareConcurrency: navigator.hardwareConcurrency || null,
        deviceMemoryGb: navigator.deviceMemory || null,
        screen: {
          width: screen.width,
          height: screen.height,
          devicePixelRatio: window.devicePixelRatio || 1
        }
      },
      targetMachine: 'Pentium Dual-Core E5200 / Intel GMA 3100 / 3 GB RAM / Windows 8.1 x86',
      test: {
        kind: '60-second Babylon.js WebGL 1 single-box graphics diagnostic',
        durationTargetMs: 60000,
        canvasResolution: canvas.width + 'x' + canvas.height,
        scene: 'one rotating box, one camera, one emissive material, no network',
        hiddenDuringTest: state.hiddenDuringTest,
        activeVisibilityContinuous: !state.hiddenDuringTest,
        measurementWindowStartsAt: 'first recorded animation frame',
        contextLost: state.contextLost
      },
      webGL1: {
        status: probe.status,
        available: !!state.gl,
        shaderCompiled: !!probe.shaderCompiled,
        programLinked: !!probe.programLinked,
        babylonMaterialReady: probe.babylonMaterialReady !== false,
        drawSucceeded: !!probe.drawSucceeded,
        linkLog: probe.linkLog || '',
        drawError: probe.drawError === undefined ? null : probe.drawError
      },
      capabilities: caps,
      frameStats: frameStats || null,
      interpretation: {
        rendererClassIsProof: false,
        hardwareAccelerationConfirmed: false,
        gamePerformanceAccepted: false,
        note: 'Renderer/backend strings are diagnostic evidence only, not proof of hardware acceleration. This simple scene is not representative gameplay and cannot pass the ZERO HOUR 30 FPS acceptance gate.'
      }
    };
  }

  function displayReport(report) {
    state.latestReport = report;
    reportElement.textContent = JSON.stringify(report, null, 2);
    if (downloadButton) downloadButton.disabled = false;
    const statusText = report.webGL1.status;
    status.textContent = statusText === 'webgl1-basic-pass'
      ? 'PASS: WebGL 1 + Babylon.js basic scene rendered. This does not confirm GMA 3100 hardware acceleration.'
      : 'FAIL: ' + statusText;
  }

  try {
    if (!window.BABYLON || !window.BABYLON.Engine) {
      throw new Error('Babylon.js did not load from the local vendor bundle');
    }

    canvas.width = 640;
    canvas.height = 360;
    state.engine = new window.BABYLON.Engine(canvas, false, {
      preserveDrawingBuffer: false,
      stencil: false,
      antialias: false,
      disableWebGL2Support: true,
      powerPreference: 'low-power'
    }, false);
    state.gl = state.engine._gl || null;

    if (!state.gl) {
      throw new Error('Babylon.js did not expose a WebGL context');
    }

    const gl = state.gl;
    const versionText = safeParameter(gl, gl.VERSION) || '';
    const engineVersion = state.engine.webGLVersion;
    const isWebGL1 = engineVersion === 1 && /WebGL\s*1/i.test(versionText);
    const drawProbe = isWebGL1
      ? runMinimalDraw(gl)
      : {
          shaderCompiled: false,
          programLinked: false,
          drawSucceeded: false,
          linkLog: 'The engine did not create a WebGL 1 context'
        };

    state.scene = new window.BABYLON.Scene(state.engine);
    state.scene.clearColor = new window.BABYLON.Color4(0.035, 0.055, 0.07, 1);
    const camera = new window.BABYLON.FreeCamera(
      'compatibility-camera',
      new window.BABYLON.Vector3(0, 0, -4),
      state.scene
    );
    camera.setTarget(window.BABYLON.Vector3.Zero());
    state.scene.activeCamera = camera;

    const box = window.BABYLON.MeshBuilder.CreateBox(
      'compatibility-box',
      { size: 1.4 },
      state.scene
    );
    const material = new window.BABYLON.StandardMaterial('compatibility-material', state.scene);
    material.diffuseColor = new window.BABYLON.Color3(0.18, 0.72, 0.68);
    material.emissiveColor = new window.BABYLON.Color3(0.08, 0.30, 0.28);
    material.specularColor = new window.BABYLON.Color3(0, 0, 0);
    box.material = material;

    state.engine.resize();

    // Babylon compiles StandardMaterial effects lazily. The first render can
    // trigger compilation while isReady() still returns false, so poll across
    // rendered frames instead of treating that transient state as a GPU failure.
    const materialReadyDeadline = performance.now() + 5000;
    let materialReady = material.isReady(box);
    while (!materialReady && performance.now() < materialReadyDeadline && !state.contextLost) {
      state.scene.render();
      await new Promise(resolve => requestAnimationFrame(resolve));
      materialReady = material.isReady(box);
    }
    state.scene.render();
    materialReady = material.isReady(box);
    const sceneError = gl.getError();
    const probe = {
      status: evaluateWebGL1Probe({
        available: isWebGL1,
        webGLVersion: engineVersion,
        shaderCompiled: drawProbe.shaderCompiled,
        programLinked: drawProbe.programLinked,
        babylonMaterialReady: materialReady,
        drawSucceeded: drawProbe.drawSucceeded && sceneError === gl.NO_ERROR,
        contextLost: state.contextLost
      }),
      shaderCompiled: drawProbe.shaderCompiled,
      programLinked: drawProbe.programLinked,
      babylonMaterialReady: materialReady,
      drawSucceeded: drawProbe.drawSucceeded && sceneError === gl.NO_ERROR,
      linkLog: drawProbe.linkLog || '',
      drawError: sceneError === gl.NO_ERROR ? drawProbe.drawError : sceneError
    };
    state.initialProbe = probe;

    if (probe.status !== 'webgl1-basic-pass') {
      displayReport(makeReport(probe, null));
      startButton.disabled = true;
      return state;
    }

    status.textContent = 'WebGL 1 initialized. Start the 60-second graphics-only test.';
    reportElement.textContent = JSON.stringify(makeReport(probe, null), null, 2);

    startButton.addEventListener('click', () => {
      startButton.disabled = true;
      state.hiddenDuringTest = false;
      state.contextLost = false;
      const measurement = new PerformanceWindow({ windowMs: 60000, targetFps: 30 });
      const clickedAt = performance.now();
      let previousFrameAt = clickedAt;
      let measurementStartedAt = null;
      let lastUiUpdate = 0;

      function frame(now) {
        if (state.contextLost) {
          const failed = makeReport(Object.assign({}, probe, { status: 'context-lost' }), null);
          displayReport(failed);
          return;
        }

        const frameInterval = now - previousFrameAt;
        previousFrameAt = now;
        const renderStartedAt = performance.now();
        box.rotation.y += 0.008;
        box.rotation.x += 0.003;
        state.scene.render();
        const renderCpuMs = performance.now() - renderStartedAt;
        const drawCalls = state.engine._drawCalls &&
          Number.isFinite(state.engine._drawCalls.current)
          ? state.engine._drawCalls.current
          : 1;
        measurement.record(now, frameInterval, renderCpuMs, drawCalls, 1);
        if (measurementStartedAt === null) measurementStartedAt = now;

        // Count the full window from the first recorded frame, not the button click.
        // The final snapshot must contain a complete 60 seconds of frame samples.
        const elapsed = now - measurementStartedAt;
        if (elapsed - lastUiUpdate >= 1000) {
          lastUiUpdate = elapsed;
          progress.textContent = Math.min(60, Math.floor(elapsed / 1000)) + ' / 60 seconds';
        }

        if (elapsed >= 60000) {
          const measuredStats = measurement.snapshot(now);
          if (shouldFinalizeGraphicsMeasurement(measurementStartedAt, now, measuredStats)) {
            const frameStats = state.hiddenDuringTest
              ? {
                  ...measuredStats,
                  acceptanceReady: false,
                  targetMet: false,
                  status: 'invalidated-hidden-tab'
                }
              : measuredStats;
            const report = makeReport(probe, frameStats);
            displayReport(report);
            startButton.textContent = 'TEST COMPLETE';
            progress.textContent = '60 / 60 seconds';
            return;
          }
        }
        requestAnimationFrame(frame);
      }

      progress.textContent = '0 / 60 seconds';
      requestAnimationFrame(frame);
    }, { once: true });
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    status.textContent = 'FAILED: ' + message;
    const report = {
      project: 'ZERO HOUR',
      reportVersion: 2,
      generatedAt: new Date().toISOString(),
      browser: { userAgent: navigator.userAgent || null, platform: navigator.platform || null },
      targetMachine: 'Pentium Dual-Core E5200 / Intel GMA 3100 / 3 GB RAM / Windows 8.1 x86',
      webGL1: { status: 'initialization-error', error: message },
      interpretation: {
        gamePerformanceAccepted: false,
        note: 'This is an initialization failure, not a measured FPS result.'
      }
    };
    displayReport(report);
    startButton.disabled = true;
  }

  if (downloadButton) {
    downloadButton.addEventListener('click', () => {
      if (!state.latestReport) return;
      const blob = new Blob([JSON.stringify(state.latestReport, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'zero-hour-gma3100-graphics-report.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    });
  }

  return state;
}
