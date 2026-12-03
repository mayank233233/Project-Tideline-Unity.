import { InputController } from './input.js';

const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const menu = $('menu');
const pausePanel = $('pause-panel');
const startButton = $('start-button');
const resumeButton = $('resume-button');
const toast = $('toast');
const BABYLON = window.BABYLON;

function showFatalError(title, detail) {
  if (menu) {
    menu.innerHTML = '<div class="panel-eyebrow">GRAPHICS INITIALIZATION FAILED</div><h2>' + title + '</h2><p class="panel-copy">' + detail + '</p>';
    menu.classList.remove('hidden');
  }
  console.error('ZERO HOUR:', title, detail);
}

function createSurfaceTexture(name, scene, color) {
  const size = 128;
  const texture = new BABYLON.DynamicTexture('surface-' + name, { width: size, height: size }, scene, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = texture.getContext();
  const styles = {
    Concrete: ['#7f8b84', '#a8b1a8'],
    Floor: ['#505c57', '#707c74'],
    Metal: ['#7f8b85', '#b7c0b7'],
    PaintedMetal: ['#5a6e65', '#899b8e'],
    Rubber: ['#303a36', '#53605a'],
    Warning: ['#bc9145', '#e2bd70'],
    Signal: ['#285e59', '#69b2a0'],
    DarkMetal: ['#2b3734', '#52615c']
  };
  const palette = styles[name] || styles.Concrete;
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, size, size);

  let seed = 9137 + name.length * 97;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (name === 'Floor') {
    ctx.strokeStyle = 'rgba(13,22,20,.7)';
    ctx.lineWidth = 2;
    for (let p = 16; p < size; p += 32) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(185,198,187,.42)';
    for (const p of [5, 59, 69, 123]) {
      ctx.beginPath(); ctx.arc(p, 5, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p, 123, 2, 0, Math.PI * 2); ctx.fill();
    }
  } else if (name === 'Metal' || name === 'DarkMetal') {
    ctx.strokeStyle = 'rgba(218,226,217,.22)';
    for (let y = 5; y < size; y += 7) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(10,18,16,.52)';
    ctx.strokeRect(2.5, 2.5, size - 5, size - 5);
    ctx.fillStyle = 'rgba(226,231,220,.55)';
    for (const x of [7, size - 7]) for (const y of [7, size / 2, size - 7]) {
      ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (name === 'PaintedMetal') {
    ctx.strokeStyle = 'rgba(12,24,21,.48)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(213,223,209,.38)';
    for (const p of [8, 120]) for (const y of [8, 120]) {
      ctx.beginPath(); ctx.arc(p, y, 2, 0, Math.PI * 2); ctx.fill();
    }
  } else if (name === 'Rubber') {
    ctx.strokeStyle = 'rgba(5,10,9,.5)';
    ctx.lineWidth = 3;
    for (let y = 4; y < size; y += 12) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    }
  } else if (name === 'Warning') {
    ctx.fillStyle = 'rgba(28,31,28,.92)';
    for (let x = -size; x < size * 2; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 12, 0); ctx.lineTo(x - 18, size); ctx.lineTo(x - 30, size); ctx.closePath(); ctx.fill();
    }
  } else if (name === 'Signal') {
    ctx.fillStyle = 'rgba(8,31,29,.9)';
    ctx.fillRect(5, 5, size - 10, size - 10);
    ctx.strokeStyle = 'rgba(120,218,192,.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.fillStyle = 'rgba(106,226,197,.8)';
    ctx.fillRect(18, 18, size - 36, 5);
    ctx.fillRect(18, 30, size - 54, 3);
  } else {
    ctx.strokeStyle = 'rgba(21,31,28,.25)';
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath(); ctx.moveTo(0, 64.5); ctx.lineTo(size, 64.5); ctx.stroke();
  }

  const light = palette[1];
  for (let i = 0; i < 260; i++) {
    const x = Math.floor(random() * size);
    const y = Math.floor(random() * size);
    ctx.fillStyle = random() > 0.5 ? 'rgba(230,235,225,.10)' : 'rgba(5,12,10,.14)';
    ctx.fillRect(x, y, 1 + Math.floor(random() * 2), 1);
  }
  ctx.strokeStyle = 'rgba(230,235,225,.12)';
  ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(size - 3, 3); ctx.stroke();
  texture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 1;
  texture.update(false);
  return texture;
}

function createSimpleMaterial(source, scene, cache) {
  const name = source && source.name ? source.name : 'Concrete';
  if (cache.has(name)) return cache.get(name);
  const baseColor = source && (source.albedoColor || source.diffuseColor)
    ? (source.albedoColor || source.diffuseColor).clone()
    : new BABYLON.Color3(0.55, 0.60, 0.57);
  const material = new BABYLON.StandardMaterial('simple-' + name, scene);
  material.diffuseColor = baseColor;
  material.specularColor = new BABYLON.Color3(0.12, 0.14, 0.13);
  material.specularPower = 22;
  material.backFaceCulling = false;
  material.diffuseTexture = createSurfaceTexture(name, scene, baseColor);
  if (name === 'Signal') {
    material.emissiveColor = new BABYLON.Color3(0.12, 0.45, 0.38);
  }
  if (name === 'Warning') {
    material.emissiveColor = new BABYLON.Color3(0.10, 0.055, 0.015);
  }
  cache.set(name, material);
  return material;
}

async function startGameClient() {
  if (!BABYLON || !BABYLON.Engine || !BABYLON.SceneLoader) {
    showFatalError('BABYLON.JS NOT FOUND', 'Run npm install from the zero-hour directory, then restart the local server.');
    return;
  }

  const previewMode = new URLSearchParams(window.location.search).get('autostart') === '1';
  const engine = new BABYLON.Engine(canvas, false, {
    alpha: false,
    antialias: false,
    stencil: false,
    preserveDrawingBuffer: previewMode || new URLSearchParams(window.location.search).get('ci-smoke') === '1',
    powerPreference: 'low-power',
    disableWebGL2Support: true,
    failIfMajorPerformanceCaveat: false,
    adaptToDeviceRatio: false
  });
  engine.setHardwareScalingLevel(2);

  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.035, 0.052, 0.054, 1);
  scene.skipPointerMovePicking = true;
  scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
  scene.fogColor = new BABYLON.Color3(0.12, 0.16, 0.15);
  scene.fogStart = 23;
  scene.fogEnd = 62;

  const camera = new BABYLON.UniversalCamera('player-camera', new BABYLON.Vector3(0, 1.65, 8.5), scene);
  camera.inputs.clear();
  camera.fov = 1.08;
  camera.minZ = 0.08;
  camera.maxZ = 58;
  camera.inertia = 0;
  camera.rotation.set(0, 0, 0);
  // Babylon cameras face +Z by default; aim explicitly along the game's original -Z forward axis.
  camera.setTarget(new BABYLON.Vector3(0, 1.65, 7.5));
  scene.activeCamera = camera;

  const ambient = new BABYLON.HemisphericLight('soft-ambient', new BABYLON.Vector3(-0.35, 1, 0.25), scene);
  ambient.intensity = 1.18;
  ambient.groundColor = new BABYLON.Color3(0.27, 0.30, 0.27);
  scene.ambientColor = new BABYLON.Color3(0.16, 0.18, 0.16);
  const key = new BABYLON.DirectionalLight('broad-overhead', new BABYLON.Vector3(0.35, -1, 0.28), scene);
  key.intensity = 0.90;
  key.diffuse = new BABYLON.Color3(0.91, 0.94, 0.88);

  window.__zeroHour = { engine, scene, camera, assetLoaded: false, propsLoaded: false, propTextureMapCount: 0, renderer: 'Babylon.js', webGLVersion: engine.webGLVersion };

  let imported;
  try {
    imported = await BABYLON.SceneLoader.ImportMeshAsync(null, './assets/', 'training-bay.gltf', scene);
  } catch (error) {
    engine.dispose();
    throw new Error('The training-bay.gltf environment could not be loaded: ' + (error && error.message ? error.message : error));
  }
  const materialCache = new Map();
  let environmentMeshCount = 0;
  for (const mesh of imported.meshes) {
    if (!mesh || !mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
    const source = mesh.material;
    mesh.material = createSimpleMaterial(source, scene, materialCache);
    mesh.isPickable = false;
    mesh.computeWorldMatrix(true);
    mesh.freezeWorldMatrix();
    environmentMeshCount++;
  }
  if (environmentMeshCount < 6) throw new Error('Training environment import was incomplete: expected material-separated scene meshes.');
  window.__zeroHour.assetLoaded = true;
  window.__zeroHour.environmentMeshCount = environmentMeshCount;

  // Load detailed machinery as separate glTF mesh instances with embedded PBR maps.
  const textureCountBeforeProps = scene.textures.length;
  let propsImported;
  try {
    propsImported = await BABYLON.SceneLoader.ImportMeshAsync(null, './assets/', 'training-bay-props.gltf', scene);
  } catch (error) {
    throw new Error('The industrial prop pack failed to load: ' + (error && error.message ? error.message : error));
  }
  let propMeshCount = 0;
  for (const material of propsImported.materials || []) {
    if (!material) continue;
    material.backFaceCulling = false;
    if (material.albedoColor && material.albedoColor.scaleInPlace) material.albedoColor.scaleInPlace(1.16);
    if (material.metallic !== undefined) material.metallic = Math.min(material.metallic, 0.48);
    if (material.roughness !== undefined) material.roughness = Math.max(material.roughness, 0.62);
    if (material.directIntensity !== undefined) material.directIntensity = 1.18;
    if (material.environmentIntensity !== undefined) material.environmentIntensity = 0.08;
  }
  for (const mesh of propsImported.meshes) {
    if (!mesh || !mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
    mesh.isPickable = false;
    mesh.computeWorldMatrix(true);
    mesh.freezeWorldMatrix();
    propMeshCount++;
  }
  const importedTextureCount = Math.max(0, scene.textures.length - textureCountBeforeProps);
  if (propMeshCount < 5) throw new Error('Industrial prop import incomplete: expected fan, cabinet, pump, cable-tray and door-drive meshes.');
  if (importedTextureCount < 3) throw new Error('The prop pack did not load its base-colour, normal and metallic/roughness images.');
  window.__zeroHour.propsLoaded = true;
  window.__zeroHour.propMeshCount = propMeshCount;
  window.__zeroHour.propTextureMapCount = importedTextureCount;

  const input = new InputController({ sensitivity: 0.0025 });
  const state = {
    score: 0,
    playing: false,
    paused: false,
    lastShot: -1000,
    lastFrame: performance.now(),
    fpsStart: performance.now(),
    frameCount: 0,
    toastUntil: 0
  };
  const obstacles = [
    [-4.2, -3.1, 3.4, 1.6], [3.9, -4.7, 3.2, 1.6],
    [-7.4, 3.0, 1.7, 3.4], [7.4, 2.0, 1.7, 3.6],
    [0, -1, 2.2, 1.25], [-9.8, -6, 2.4, 2.4], [9.8, -6, 2.4, 2.4]
  ];
  const targetPositions = [
    [-5.7, 1.55, -8.4], [0, 1.9, -11], [5.7, 1.55, -8.4],
    [-9, 1.5, -1.2], [9, 1.5, -1.2], [0, 1.55, -2.2]
  ];
  const targetMaterial = new BABYLON.StandardMaterial('target-amber', scene);
  targetMaterial.diffuseColor = new BABYLON.Color3(0.92, 0.53, 0.17);
  targetMaterial.emissiveColor = new BABYLON.Color3(0.52, 0.19, 0.035);
  targetMaterial.specularColor = BABYLON.Color3.Black();
  const ringMaterial = new BABYLON.StandardMaterial('target-ring', scene);
  ringMaterial.diffuseColor = new BABYLON.Color3(0.32, 0.63, 0.56);
  ringMaterial.emissiveColor = new BABYLON.Color3(0.08, 0.25, 0.20);
  ringMaterial.specularColor = BABYLON.Color3.Black();
  const targets = targetPositions.map((p, i) => {
    const mesh = BABYLON.MeshBuilder.CreatePolyhedron('target-' + i, { type: 1, size: 0.42 }, scene);
    mesh.position.set(p[0], p[1], p[2]);
    mesh.material = targetMaterial;
    mesh.isPickable = false;
    const ring = BABYLON.MeshBuilder.CreateTorus('target-ring-' + i, { diameter: 0.92, thickness: 0.035, tessellation: 12 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(p[0], 0.055, p[2]);
    ring.material = ringMaterial;
    ring.isPickable = false;
    return { x: p[0], y: p[1], z: p[2], active: true, respawn: 0, phase: i * 0.9, mesh, ring };
  });

  function updateResolution() {
    const rect = canvas.getBoundingClientRect();
    const outWidth = Math.max(1, Math.round(rect.width || innerWidth));
    const outHeight = Math.max(1, Math.round(rect.height || innerHeight));
    $('resolution-readout').textContent = 'OUT ' + outWidth + '×' + outHeight + ' / GPU ' + engine.getRenderWidth() + '×' + engine.getRenderHeight();
  }
  function occupied(x, z) {
    if (x < -12.9 || x > 12.9 || z < -12.9 || z > 12.9) return false;
    for (const b of obstacles) {
      const nx = Math.max(b[0] - b[2] / 2, Math.min(x, b[0] + b[2] / 2));
      const nz = Math.max(b[1] - b[3] / 2, Math.min(z, b[1] + b[3] / 2));
      if ((x - nx) * (x - nx) + (z - nz) * (z - nz) < 0.3 * 0.3) return false;
    }
    return true;
  }
  function move(dt) {
    const v = input.getMovement();
    const speed = 4;
    const x = camera.position.x + v.x * speed * dt;
    const z = camera.position.z + v.z * speed * dt;
    if (occupied(x, camera.position.z)) camera.position.x = x;
    if (occupied(camera.position.x, z)) camera.position.z = z;
  }
  function say(message, ms) {
    toast.textContent = message;
    state.toastUntil = performance.now() + (ms || 850);
  }
  function targetCount() {
    const n = targets.filter(t => t.active).length;
    $('targets-left').textContent = n + ' TARGET' + (n === 1 ? '' : 'S') + ' ACTIVE';
  }
  function pulse(now) {
    if (!state.playing || state.paused || now - state.lastShot < 260) return;
    state.lastShot = now;
    const origin = [camera.position.x, camera.position.y, camera.position.z];
    const cp = Math.cos(input.pitch);
    const dir = [Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    let hit = null;
    let best = Infinity;
    for (const target of targets) {
      if (!target.active) continue;
      const to = [target.x - origin[0], target.y - origin[1], target.z - origin[2]];
      const along = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
      if (along <= 0 || along > 28) continue;
      const distanceSquared = to[0] * to[0] + to[1] * to[1] + to[2] * to[2];
      const perpendicularSquared = Math.max(0, distanceSquared - along * along);
      if (perpendicularSquared <= 0.56 * 0.56 && along < best) {
        hit = target;
        best = along;
      }
    }
    if (hit) {
      hit.active = false;
      hit.respawn = now + 2100;
      hit.mesh.isVisible = false;
      hit.ring.isVisible = false;
      state.score += 100;
      $('score').textContent = String(state.score).padStart(4, '0');
      say('TARGET CONFIRMED  +100', 650);
      $('hit-marker').classList.remove('show');
      void $('hit-marker').offsetWidth;
      $('hit-marker').classList.add('show');
    } else {
      say('PULSE DISCHARGED', 400);
    }
    targetCount();
  }
  function updateInput() {
    $('input-readout').textContent = 'INPUT: ' + (input.pointerLocked ? 'POINTER LOCK' : input.rightMouseDown ? 'RMB FALLBACK' : 'RMB LOOK READY');
  }
  function requestLock() {
    if (previewMode) return;
    if (!canvas.requestPointerLock) {
      say('HOLD RIGHT MOUSE AND MOVE TO LOOK', 2200);
      return;
    }
    try {
      const result = canvas.requestPointerLock();
      if (result && result.catch) result.catch(() => say('POINTER LOCK BLOCKED · HOLD RIGHT MOUSE', 2200));
      setTimeout(() => {
        if (state.playing && !state.paused && document.pointerLockElement !== canvas) say('HOLD RIGHT MOUSE AND MOVE TO LOOK', 2200);
      }, 700);
    } catch {
      say('HOLD RIGHT MOUSE AND MOVE TO LOOK', 2200);
    }
  }
  function start() {
    state.playing = true;
    state.paused = false;
    menu.classList.add('hidden');
    pausePanel.classList.add('hidden');
    canvas.focus();
    requestLock();
  }
  function pause(message) {
    if (!state.playing || state.paused) {
      input.clear();
      return;
    }
    state.paused = true;
    input.clear();
    pausePanel.classList.remove('hidden');
    const copy = pausePanel.querySelector('.panel-copy');
    if (copy) copy.textContent = message + '. Input has been cleared.';
    if (document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
    updateInput();
  }
  function resume() {
    if (!state.playing) return;
    state.paused = false;
    pausePanel.classList.add('hidden');
    canvas.focus();
    requestLock();
  }

  startButton.addEventListener('click', start);
  resumeButton.addEventListener('click', resume);
  window.addEventListener('keydown', event => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Escape'].includes(event.code)) event.preventDefault();
    if (event.code === 'Escape' && !event.repeat) {
      if (state.playing && !state.paused) pause('SESSION PAUSED');
      else if (state.playing) resume();
      return;
    }
    if (state.playing && !state.paused) input.setKey(event.code, true);
  }, { passive: false });
  window.addEventListener('keyup', event => input.setKey(event.code, false));
  window.addEventListener('blur', () => pause('FOCUS LOST'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('TAB HIDDEN'); });
  document.addEventListener('pointerlockchange', () => {
    input.setPointerLock(document.pointerLockElement === canvas);
    updateInput();
  });
  document.addEventListener('mousemove', event => {
    if (state.playing && !state.paused) input.mouseMove(event);
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button === 2) {
      event.preventDefault();
      if (input.pointerDown(event)) updateInput();
    }
  });
  window.addEventListener('pointerup', event => { if (input.pointerUp(event)) updateInput(); });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('mousedown', event => { if (event.button === 0) pulse(performance.now()); });
  engine.onContextLostObservable.add(() => pause('GRAPHICS CONTEXT LOST'));

  window.addEventListener('resize', () => {
    engine.resize();
    updateResolution();
  });
  engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - state.lastFrame) / 1000));
    state.lastFrame = now;
    if (state.playing && !state.paused) move(dt);
    const pitchCos = Math.cos(input.pitch);
    const lookDirection = new BABYLON.Vector3(
      Math.sin(input.yaw) * pitchCos,
      Math.sin(input.pitch),
      -Math.cos(input.yaw) * pitchCos
    );
    camera.setTarget(camera.position.add(lookDirection));
    for (const target of targets) {
      if (!target.active && now >= target.respawn) {
        target.active = true;
        target.mesh.isVisible = true;
        target.ring.isVisible = true;
        targetCount();
      }
      if (target.active) target.mesh.position.y = target.y + Math.sin(now * 0.0017 + target.phase) * 0.11;
    }
    if (now - state.lastShot > 260) $('charge-fill')?.style && ($('charge-fill').style.transform = 'scaleX(1)');
    if (now > state.toastUntil) toast.textContent = '';
    scene.render();
    state.frameCount++;
    if (now - state.fpsStart >= 700) {
      $('fps-readout').textContent = 'FPS ' + Math.round(state.frameCount * 1000 / (now - state.fpsStart));
      state.frameCount = 0;
      state.fpsStart = now;
    }
  });

  targetCount();
  updateInput();
  updateResolution();
  window.__zeroHour.ready = true;
  window.dispatchEvent(new Event('zero-hour-ready'));
  if (previewMode) start();
}

try {
  await startGameClient();
} catch (error) {
  if (window.__zeroHour && window.__zeroHour.engine) window.__zeroHour.engine.dispose();
  showFatalError('ENVIRONMENT LOAD FAILED', error && error.message ? error.message : String(error));
  window.__zeroHourBootError = String(error && error.stack ? error.stack : error);
}