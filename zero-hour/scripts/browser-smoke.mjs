import { WebSocket } from 'ws';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const endpoint = process.env.CHROME_CDP_ENDPOINT || 'http://127.0.0.1:9222';
const baseUrl = (process.env.ZERO_HOUR_BASE_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const maxWaitMs = 30_000;
const startedAt = Date.now();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findPageTarget() {
  while (Date.now() - startedAt < maxWaitMs) {
    try {
      const response = await fetch(endpoint + '/json/list');
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(target =>
          target.type === 'page' &&
          typeof target.webSocketDebuggerUrl === 'string' &&
          target.url.includes('/browser-smoke.html')
        );
        if (page) return page;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error('Chrome DevTools page target did not become available');
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    let closed = false;
    socket.once('open', () => resolve({
      socket,
      command(method, params = {}, timeoutMs = 5000) {
        if (closed || socket.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('Chrome DevTools connection is not open'));
        }
        const id = ++nextId;
        return new Promise((commandResolve, commandReject) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            commandReject(new Error('Chrome DevTools command timed out: ' + method));
          }, timeoutMs);
          pending.set(id, {
            resolve: value => { clearTimeout(timer); commandResolve(value); },
            reject: error => { clearTimeout(timer); commandReject(error); }
          });
          socket.send(JSON.stringify({ id, method, params }), error => {
            if (!error) return;
            const entry = pending.get(id);
            pending.delete(id);
            if (entry) entry.reject(error);
          });
        });
      },
      close() {
        closed = true;
        for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools connection closed'));
        pending.clear();
        socket.close();
      }
    }));
    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (!message.id) return;
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || 'Chrome DevTools command failed'));
      else entry.resolve(message);
    });
    socket.once('error', reject);
    socket.once('close', () => {
      closed = true;
      for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools socket closed'));
      pending.clear();
    });
  });
}

async function evaluate(cdp, expression) {
  const response = await cdp.command('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || 'browser evaluation failed');
  }
  return response.result?.result?.value;
}

async function captureProductionScene(cdp, sceneName, outputPath, mapId = null) {
  const mapQuery = mapId ? '&map=' + encodeURIComponent(mapId) : '';
  const url = baseUrl + '/?scene=' + sceneName + mapQuery + '&autostart=1&capture=1&scale=2';
  await cdp.command('Page.navigate', { url });

  const readyExpression = '(' + function () {
    const runtime = window.__zeroHour;
    if (window.__zeroHourBootError) return { bootError: window.__zeroHourBootError };
    if (!runtime) return null;
    return {
      ready: runtime.ready === true,
      frames: runtime.renderFrames || 0,
      assetLoaded: runtime.assetLoaded === true,
      scene: runtime.environmentVersion || null
    };
  }.toString() + ')()';

  let ready = null;
  const deadline = Date.now() + 22_000;
  while (Date.now() < deadline) {
    ready = await evaluate(cdp, readyExpression);
    if (ready && ready.bootError) throw new Error(sceneName + ' boot failed: ' + ready.bootError);
    if (ready && ready.ready && ready.assetLoaded && ready.frames >= 8) break;
    await sleep(100);
  }
  if (!ready || !ready.ready || !ready.assetLoaded || ready.frames < 8) {
    throw new Error(sceneName + ' production page did not reach render readiness: ' + JSON.stringify(ready));
  }

  const diagnosticsExpression = '(' + function () {
    const runtime = window.__zeroHour;
    const canvas = document.getElementById('game-canvas');
    const gl = canvas && canvas.getContext('webgl');
    if (!runtime || !runtime.engine || !runtime.scene || !gl) {
      return { ok: false, reason: 'Babylon runtime or WebGL canvas missing' };
    }

    runtime.engine.resize();
    for (let frame = 0; frame < 3; frame++) runtime.scene.render();
    gl.finish();

    const background = [9, 13, 14];
    let visibleGeometrySamples = 0;
    for (let row = 1; row <= 9; row++) {
      for (let column = 1; column <= 11; column++) {
        const pixel = new Uint8Array(4);
        const x = Math.min(canvas.width - 1, Math.floor(canvas.width * column / 12));
        const y = Math.min(canvas.height - 1, Math.floor(canvas.height * row / 10));
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const difference = Math.abs(pixel[0] - background[0]) +
          Math.abs(pixel[1] - background[1]) +
          Math.abs(pixel[2] - background[2]);
        if (pixel[3] > 0 && difference > 24) visibleGeometrySamples++;
      }
    }

    const drawCalls = runtime.sceneInstrumentation
      ? runtime.sceneInstrumentation.drawCallsCounter.current
      : 0;
    const activeMeshes = runtime.scene.getActiveMeshes().length;
    return {
      ok: runtime.assetLoaded === true &&
        runtime.environmentMeshCount >= 6 &&
        (runtime.environmentVersion !== 'kestrel' || runtime.environmentTextureMapCount === 8) &&
        drawCalls > 0 &&
        activeMeshes > 0 &&
        visibleGeometrySamples >= 8 &&
        gl.getError() === gl.NO_ERROR,
      scene: runtime.environmentVersion,
      canvas: [canvas.width, canvas.height],
      renderScale: runtime.renderScale,
      textureMapCount: runtime.environmentTextureMapCount,
      cameraPosition: [runtime.camera.position.x, runtime.camera.position.y, runtime.camera.position.z],
      cameraRotation: [runtime.camera.rotation.x, runtime.camera.rotation.y, runtime.camera.rotation.z],
      cameraForward: runtime.camera.getDirection(BABYLON.Axis.Z).asArray(),
      meshBounds: runtime.scene.meshes
        .filter(mesh => mesh && mesh.getTotalVertices && mesh.getTotalVertices() > 0)
        .map(mesh => {
          mesh.computeWorldMatrix(true);
          const bounds = mesh.getBoundingInfo().boundingBox;
          return {
            name: mesh.name,
            min: bounds.minimumWorld.asArray(),
            max: bounds.maximumWorld.asArray()
          };
        }),
      drawCalls,
      activeMeshes,
      visibleGeometrySamples
    };
  }.toString() + ')()';

  const diagnostics = await evaluate(cdp, diagnosticsExpression);
  if (!diagnostics || diagnostics.ok !== true || diagnostics.scene !== sceneName) {
    throw new Error(sceneName + ' production render failed visibility gate: ' + JSON.stringify(diagnostics));
  }
  if (sceneName === 'kestrel' && (
    !Array.isArray(diagnostics.cameraForward) || diagnostics.cameraForward[0] > -0.8
  )) {
    throw new Error('Kestrel capture camera is not facing across the playable map: ' + JSON.stringify(diagnostics));
  }

  const captured = await cdp.command('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: false
  }, 15_000);
  if (!captured.result?.data) throw new Error(sceneName + ' screenshot capture returned no PNG data');
  await writeFile(outputPath, Buffer.from(captured.result.data, 'base64'));
  process.stdout.write(
    'Production visual capture ' + sceneName.toUpperCase() + ': ' +
    JSON.stringify(diagnostics) + ' -> ' + outputPath + '\n'
  );
}

const target = await findPageTarget();
const cdp = await connectCdp(target.webSocketDebuggerUrl);
try {
  await cdp.command('Runtime.enable');
  await cdp.command('Page.enable');
  const smokeExpression = '(' + function () {
    const output = document.getElementById('browser-smoke-result');
    return {
      state: document.documentElement.getAttribute('data-browser-smoke'),
      output: output ? output.textContent : 'browser smoke output element missing',
      url: location.href,
      readyState: document.readyState
    };
  }.toString() + ')()';

  let latest = null;
  while (Date.now() - startedAt < maxWaitMs) {
    latest = await evaluate(cdp, smokeExpression);
    if (latest && (latest.state === 'passed' || latest.state === 'failed')) break;
    await sleep(200);
  }
  if (!latest || latest.state !== 'passed') {
    throw new Error('ZERO HOUR browser smoke failed or timed out: ' + JSON.stringify(latest));
  }
  process.stdout.write('ZERO HOUR browser smoke passed: ' + latest.output + '\n');

  await cdp.command('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });
  const outputDirectory = process.env.RUNNER_TEMP || tmpdir();
  await mkdir(outputDirectory, { recursive: true });
  await captureProductionScene(cdp, 'm08', path.join(outputDirectory, 'zero-hour-m0.8-baseline.png'));
  await captureProductionScene(cdp, 'm09', path.join(outputDirectory, 'zero-hour-m0.9-preview.png'));
  await captureProductionScene(
    cdp, 'kestrel', path.join(outputDirectory, 'zero-hour-kestrel-preview.png'), 'kestrel-lock'
  );
} finally {
  cdp.close();
}
