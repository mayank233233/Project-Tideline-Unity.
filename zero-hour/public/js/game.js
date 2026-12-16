import { InputController } from './input.js';
import { createKestrelTacticalMap } from './tactical-map.js';
import { PerformanceWindow } from './performance-window.js';
import { createPulseEmitter } from './pulse-emitter.js';
import { PulseAudio } from './pulse-audio.js';
import { createRemoteAvatarModel } from './remote-avatar.js';
import { ArcPulseTargeting, calculateFocusScale, calculateHorizontalFocusSpeed } from './arc-pulse-targeting.js';
import { SnapshotBuffer } from './snapshot-buffer.js';
import { ClientPrediction } from './client-prediction.js';
import { FixedStepClock } from './fixed-step-clock.js';
import { parseServerMessage } from './server-message.js';
import { wouldExceedBufferedLimit, MAX_BUFFERED_BYTES } from '../shared/network-limits.js';
import { stepMovement } from '../shared/movement.js';
import { createKestrelMovementProfile } from '../shared/kestrel-movement.js';
import { isValidKestrelRoundSnapshot } from '../shared/kestrel-rounds.js';
import { isValidKestrelDuelRoundSnapshot } from '../shared/kestrel-duel-rounds.js';
import { isValidKestrelObjectiveSnapshot } from '../shared/kestrel-objectives.js';
import { isMapPlayerPositionValid } from '../shared/map-bounds.js';

const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const menu = $('menu');
const pausePanel = $('pause-panel');
const startButton = $('start-button');
const resumeButton = $('resume-button');
const toast = $('toast');
const networkStatus = $('network-status');
const sessionCodeInput = $('session-code');
const BABYLON = window.BABYLON;

function showFatalError(title, detail) {
  if (menu) {
    menu.innerHTML = '<div class="panel-eyebrow">GRAPHICS INITIALIZATION FAILED</div><h2>' + title + '</h2><p class="panel-copy">' + detail + '</p>';
    menu.classList.remove('hidden');
  }
  console.error('ZERO HOUR:', title, detail);
}

function readWebGLCapabilities(engine, canvas) {
  try {
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return { available: false, webGLVersion: engine.webGLVersion || 0 };
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const fragmentHighPrecision = gl.getShaderPrecisionFormat(
      gl.FRAGMENT_SHADER, gl.HIGH_FLOAT
    );
    const parameter = key => {
      try { return gl.getParameter(key); }
      catch { return null; }
    };
    return {
      available: true,
      webGLVersion: engine.webGLVersion || 0,
      version: parameter(gl.VERSION),
      shadingLanguageVersion: parameter(gl.SHADING_LANGUAGE_VERSION),
      vendor: parameter(gl.VENDOR),
      renderer: parameter(gl.RENDERER),
      unmaskedVendor: debugInfo ? parameter(debugInfo.UNMASKED_VENDOR_WEBGL) : null,
      unmaskedRenderer: debugInfo ? parameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null,
      maxTextureSize: parameter(gl.MAX_TEXTURE_SIZE),
      maxRenderbufferSize: parameter(gl.MAX_RENDERBUFFER_SIZE),
      maxVertexAttributes: parameter(gl.MAX_VERTEX_ATTRIBS),
      maxVaryingVectors: parameter(gl.MAX_VARYING_VECTORS),
      maxTextureImageUnits: parameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxVertexTextureImageUnits: parameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS),
      maxVertexUniformVectors: parameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxFragmentUniformVectors: parameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      fragmentHighPrecisionBits: fragmentHighPrecision ? fragmentHighPrecision.precision : 0,
      extensionCount: (gl.getSupportedExtensions() || []).length
    };
  } catch (error) {
    return {
      available: false,
      webGLVersion: engine.webGLVersion || 0,
      error: String(error && error.message ? error.message : error)
    };
  }
}

const MATERIAL_TEXTURE_KEYS = {
  Concrete: 'concrete',
  Floor: 'floor',
  Metal: 'metal',
  PaintedMetal: 'painted-metal',
  Rubber: 'rubber',
  Warning: 'warning',
  Signal: 'signal',
  DarkMetal: 'dark-metal'
};

function loadImageTexture(url, scene) {
  return new Promise((resolve, reject) => {
    let texture;
    try {
      texture = new BABYLON.Texture(
        url,
        scene,
        false,
        false,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
        () => resolve(texture),
        message => reject(new Error('Surface map failed to load: ' + url + ' — ' + message))
      );
      texture.name = url;
      texture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
      texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 2;
      texture.gammaSpace = true;
    } catch (error) {
      reject(error);
    }
  });
}

async function loadSurfaceMaps(scene, version) {
  if (version === 'm09' || version === 'duel-yard') {
    const atlas = await loadImageTexture('./assets/m09/textures/industrial_atlas.svg', scene);
    atlas.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    atlas.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    atlas.anisotropicFilteringLevel = 1;
    return Object.fromEntries(Object.keys(MATERIAL_TEXTURE_KEYS).map(name => [name, atlas]));
  }
  const result = Object.create(null);
  await Promise.all(Object.entries(MATERIAL_TEXTURE_KEYS).map(async ([materialName, key]) => {
    result[materialName] = await loadImageTexture('./assets/textures/' + key + '-albedo.svg', scene);
  }));
  return result;
}


function createSimpleMaterial(source, scene, cache, surfaceMaps) {
  const name = source && source.name ? source.name : 'Concrete';
  if (cache.has(name)) return cache.get(name);
  const material = new BABYLON.StandardMaterial('industrial-' + name, scene);
  // Albedo is carried by the image; do not multiply it by the source glTF factor again.
  material.diffuseColor = new BABYLON.Color3(0.96, 0.98, 0.95);
  material.diffuseTexture = surfaceMaps[name] || surfaceMaps.Concrete;
  material.specularColor = new BABYLON.Color3(0.20, 0.22, 0.20);
  material.specularPower = ({
    Concrete: 16, Floor: 24, Metal: 42, PaintedMetal: 30,
    Rubber: 10, Warning: 20, Signal: 34, DarkMetal: 32
  })[name] || 22;
  material.maxSimultaneousLights = 2;
  material.backFaceCulling = true;
  if (name === 'Signal') {
    material.emissiveColor = new BABYLON.Color3(0.16, 0.34, 0.27);
  }
  if (name === 'Warning') {
    material.emissiveColor = new BABYLON.Color3(0.06, 0.035, 0.012);
  }
  cache.set(name, material);
  return material;
}

function makeLegacyMaterial(source, scene, cache) {
  const cacheKey = source && (source.uniqueId || source.name) || 'default';
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const material = new BABYLON.StandardMaterial('m06-legacy-' + cacheKey, scene);
  material.diffuseTexture = source && source.albedoTexture ? source.albedoTexture : null;
  material.diffuseColor = source && source.albedoColor && source.albedoColor.clone
    ? source.albedoColor.clone()
    : new BABYLON.Color3(0.68, 0.70, 0.67);
  material.specularColor = new BABYLON.Color3(0.16, 0.18, 0.16);
  material.specularPower = 24;
  material.maxSimultaneousLights = 2;
  material.backFaceCulling = source && typeof source.backFaceCulling === 'boolean'
    ? source.backFaceCulling
    : true;
  cache.set(cacheKey, material);
  return material;
}

async function loadEnvironmentAssets(scene, surfaceMaps, version) {
  const root = './assets/' + version + '/';
  const response = await fetch(root + 'manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(version.toUpperCase() + ' manifest request failed: HTTP ' + response.status);
  const manifest = await response.json();
  const asset = manifest.assets && manifest.assets[0];
  if (!asset || manifest.assets.length !== 1 || !asset.gltfFile) throw new Error('Expected one environment asset.');
  if (version === 'm09' && (!asset.textureAtlas || asset.textureAtlasDimensions?.[0] !== 1024 || asset.textureAtlasDimensions?.[1] !== 512)) {
    throw new Error('M0.9 manifest must declare its shared 1024×512 atlas.');
  }
  const imported = await BABYLON.SceneLoader.ImportMeshAsync(null, root, asset.gltfFile.split('/').pop(), scene);
  const materialCache = new Map();
  let meshCount = 0, triangleCount = 0;
  for (const mesh of imported.meshes) {
    if (!mesh || !mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
    mesh.material = createSimpleMaterial(mesh.material, scene, materialCache, surfaceMaps);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = false;
    mesh.computeWorldMatrix(true);
    const indices = mesh.getTotalIndices ? mesh.getTotalIndices() : 0;
    triangleCount += indices ? Math.floor(indices / 3) : Math.floor(mesh.getTotalVertices() / 3);
    mesh.freezeWorldMatrix();
    meshCount++;
  }
  const budget = version === 'm09' ? 42000 : 40000;
  if (meshCount < 6 || meshCount > 8 || triangleCount < 1000 || triangleCount > budget) {
    throw new Error(version.toUpperCase() + ' static budget failed: ' + triangleCount + ' triangles / ' + meshCount + ' batches.');
  }
  return { assets: manifest.assets, meshCount, triangleCount,
    moduleCount: Number(asset.moduleCount || 0), materialCount: materialCache.size };
}


async function startGameClient() {
  const assetLoadStartedAt = performance.now();
  if (!BABYLON || !BABYLON.Engine || !BABYLON.SceneLoader) {
    showFatalError('BABYLON.JS NOT FOUND', 'Run npm install from the zero-hour directory, then restart the local server.');
    return;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const previewMode = urlParams.get('autostart') === '1';
  const captureMode = previewMode || urlParams.get('capture') === '1';
  const ciSmokeMode = urlParams.get('ci-smoke') === '1';
  const requestedMode = urlParams.get('mode');
  const selectedMode = ['training-range', 'competitive-5v5', 'duel-1v1'].includes(requestedMode)
    ? requestedMode
    : (urlParams.get('map') === 'kestrel-lock' ? 'competitive-5v5'
      : urlParams.get('map') === 'duel-yard' ? 'duel-1v1' : 'training-range');
  const selectedMapId = selectedMode === 'training-range' ? 'training-range'
    : selectedMode === 'duel-1v1' ? 'duel-yard' : 'kestrel-lock';
  const isDuel = selectedMode === 'duel-1v1';
  const tacticalMap = selectedMode === 'competitive-5v5' ? createKestrelTacticalMap() : null;
  let lastTacticalMapUpdateAt = 0;
  const isKestrel = selectedMapId === 'kestrel-lock' || selectedMapId === 'duel-yard';
  const environmentVersion = isDuel ? 'duel-yard'
    : isKestrel ? 'kestrel' : (urlParams.get('scene') === 'm08' ? 'm08' : 'm09');
  const sceneLabel = isKestrel ? 'KESTREL LOCK' : environmentVersion.toUpperCase();
  const brandSubtitle = document.querySelector('.brand small');
  if (brandSubtitle) brandSubtitle.textContent = isKestrel
    ? (isDuel ? 'DUEL YARD // PRIVATE 1V1' : 'KESTREL LOCK // COMPETITIVE 5V5')
    : 'INDUSTRIAL RANGE // ' + sceneLabel;
  const footerLabel = document.querySelector('.footer span:last-child');
  if (footerLabel) footerLabel.textContent = isKestrel
    ? (isDuel ? 'DUEL YARD · PRIVATE SERVER-AUTHORITATIVE 1V1' : 'SERVER-AUTHORITATIVE 5V5 · KESTREL LOCK')
    : 'LOCAL PRACTICE BUILD · ORIGINAL ' + sceneLabel + ' BLENDER ASSETS';
  const allowedScales = [1, 1.5, 2, 2.5, 3];
  let savedScale = 2;
  try {
    const stored = Number.parseFloat(localStorage.getItem('zero-hour-render-scale'));
    if (allowedScales.includes(stored)) savedScale = stored;
  } catch { /* Optional browser preference. */ }
  const requestedScale = urlParams.has('scale') ? Number.parseFloat(urlParams.get('scale')) : savedScale;
  const renderScale = allowedScales.includes(requestedScale) ? requestedScale : 2;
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
  engine.setHardwareScalingLevel(renderScale);

  const scene = new BABYLON.Scene(engine);
  const sceneInstrumentation = new BABYLON.SceneInstrumentation(scene);
  sceneInstrumentation.captureFrameTime = true;
  sceneInstrumentation.captureRenderTime = true;
  sceneInstrumentation.captureActiveMeshesEvaluationTime = true;
  // Kestrel is an exposed spillway under overcast daylight. A lighter,
  // neutral haze keeps far architectural silhouettes legible without extra
  // lights, shadows or post-processing on the WebGL 1 target.
  const kestrelHaze = new BABYLON.Color3(0.25, 0.29, 0.28);
  scene.clearColor = isKestrel
    ? new BABYLON.Color4(0.25, 0.29, 0.28, 1)
    : new BABYLON.Color4(0.035, 0.052, 0.054, 1);
  scene.skipPointerMovePicking = true;
  scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
  scene.fogColor = isKestrel ? kestrelHaze : new BABYLON.Color3(0.12, 0.16, 0.15);
  scene.fogStart = isKestrel ? 34 : 23;
  scene.fogEnd = isKestrel ? 92 : 62;

  const camera = new BABYLON.UniversalCamera('player-camera',
    isKestrel
      ? (isDuel ? new BABYLON.Vector3(0, 1.65, -12.5)
        : (captureMode ? new BABYLON.Vector3(-37, 1.65, 60) : new BABYLON.Vector3(-12, 1.65, 60)))
      : new BABYLON.Vector3(0, 1.65, 8.5), scene);
  camera.inputs.clear();
  camera.fov = 1.08;
  camera.minZ = 0.08;
  camera.maxZ = isKestrel ? 96 : 58;
  camera.inertia = 0;
  camera.rotation.set(0, 0, 0);
  // Babylon cameras face +Z by default; aim explicitly along the game's original -Z forward axis.
  camera.setTarget(isKestrel
    ? new BABYLON.Vector3(camera.position.x, 1.65, camera.position.z + 1)
    : new BABYLON.Vector3(0, 1.65, 7.5));
  scene.activeCamera = camera;
  const pulseEmitter = createPulseEmitter({ BABYLON, scene, camera });
  const pulseTargeting = new ArcPulseTargeting({ scene, camera, maxDistance: 28 });
  const pulseAudio = new PulseAudio();
  window.addEventListener('pagehide', () => pulseAudio.dispose(), { once: true });

  const ambient = new BABYLON.HemisphericLight('soft-ambient', new BABYLON.Vector3(-0.35, 1, 0.25), scene);
  // Shared, restrained directional contrast for both comparison scenes.
  // Contact shading is baked into M0.9 floor geometry/atlas; no real-time shadows.
  ambient.intensity = 1.12;
  ambient.groundColor = new BABYLON.Color3(0.23, 0.26, 0.23);
  scene.ambientColor = new BABYLON.Color3(0.16, 0.18, 0.16);
  const key = new BABYLON.DirectionalLight('broad-overhead', new BABYLON.Vector3(0.35, -1, 0.28), scene);
  key.intensity = 1.08;
  key.diffuse = new BABYLON.Color3(0.96, 0.95, 0.89);

  window.__zeroHour = {
    engine, scene, camera, sceneInstrumentation,
    assetLoaded: false, environmentMeshCount: 0, environmentTextureMapCount: 0,
    environmentVersion, renderScale, captureMode,
    m08AssetsLoaded: false, m08AssetCount: 0, m08ModuleCount: 0, m08TriangleCount: 0,
    m09AssetsLoaded: false, m09AssetCount: 0, m09ModuleCount: 0, m09TriangleCount: 0,
    pulseEmitterLoaded: Boolean(pulseEmitter), pulseTargetingReady: Boolean(pulseTargeting),
    pulseAudioAvailable: pulseAudio.available,
    renderFrames: 0, renderer: 'Babylon.js', webGLVersion: engine.webGLVersion,
    graphicsCapabilities: readWebGLCapabilities(engine, canvas), profile: null,
    captureContract: { scene: environmentVersion, cameraPosition: isKestrel ? (isDuel ? [0, 1.65, -12.5] : (captureMode ? [-37, 1.65, 60] : [-12, 1.65, 60])) : [0, 1.65, 8.5], cameraYaw: isKestrel ? (isDuel ? (captureMode ? Math.PI / 2 : Math.PI) : (captureMode ? Math.PI / 2 : Math.PI)) : 0, cameraFov: 1.08, renderScale }
  };

  const surfaceMaps = await loadSurfaceMaps(scene, isDuel
    ? 'm09' : isKestrel ? 'kestrel' : environmentVersion);
  let m08;
  try {
    m08 = await loadEnvironmentAssets(scene, surfaceMaps, environmentVersion);
  } catch (error) {
    engine.dispose();
    throw new Error(environmentVersion.toUpperCase() + ' environment import failed: ' + (error && error.message ? error.message : error));
  }
  let kestrelMovementProfile = null;
  if (isKestrel) {
    const collisionRoot = isDuel ? './assets/duel-yard/duel_yard_' : './assets/kestrel/kestrel_lock_';
    const [surfaceResponse, blockerResponse] = await Promise.all([
      fetch(collisionRoot + 'collision.json', { cache: 'no-cache' }),
      fetch(collisionRoot + 'blockers.json', { cache: 'no-cache' })
    ]);
    if (!surfaceResponse.ok || !blockerResponse.ok) {
      engine.dispose();
      throw new Error((isDuel ? 'Duel Yard' : 'Kestrel') + ' collision payloads failed to load.');
    }
    const [surfaceData, blockerData] = await Promise.all([
      surfaceResponse.json(), blockerResponse.json()
    ]);
    kestrelMovementProfile = createKestrelMovementProfile(surfaceData, blockerData);
  }
  if (isKestrel) {
    document.body.classList.add('kestrel-match');
    const eyebrow = menu?.querySelector('.panel-eyebrow');
    const heading = menu?.querySelector('h1');
    const subtitle = menu?.querySelector('.subtitle');
    const copy = menu?.querySelector('.panel-copy');
    if (eyebrow) eyebrow.textContent = isDuel ? 'DUEL YARD // PRIVATE MATCH TEST' : 'KESTREL LOCK // MAP TEST';
    if (heading) heading.innerHTML = isDuel ? 'DUEL <span>YARD</span>' : 'KESTREL <span>LOCK</span>';
    if (subtitle) subtitle.textContent = isDuel
      ? 'Purpose-built compact 1v1 industrial arena · three ground-level routes.'
      : 'Competitive 5v5 map greybox with server-authoritative 3D movement.';
    if (copy) copy.textContent = isDuel
      ? 'A symmetric arena with a central firing lane, two machinery flanks and mirrored cover. First to five round wins; sides swap after round four. Geometry and collision are a prototype and require gameplay balance testing.'
      : 'Restore either relay and defend it, or isolate an active relay. Rounds, pulse damage and respawns are server-authoritative; complete map collision is still under development.';
    if (startButton) startButton.textContent = isDuel ? 'ENTER PRIVATE DUEL' : 'ENTER KESTREL LOCK';
    const modeSelect = $('session-mode');
    if (modeSelect) modeSelect.value = selectedMode;
    const objectivePanel = $('objective-panel');
    if (objectivePanel && isDuel) objectivePanel.classList.add('hidden');
    if (isDuel) document.body.classList.add('duel-yard-match');
    const mission = document.querySelector('.mission-label');
    if (mission) mission.textContent = isDuel
      ? 'PRIVATE DUEL / DUEL YARD'
      : 'COMPETITIVE 5V5 / KESTREL LOCK';
    const trainingTargets = $('targets-left');
    if (trainingTargets) trainingTargets.classList.add('hidden');
    const trainingScore = document.querySelector('.score-panel');
    if (trainingScore) trainingScore.classList.add('hidden');
    const objective = document.querySelector('.objective');
    if (objective?.firstChild) objective.firstChild.textContent = isDuel
      ? 'Eliminate your opponent '
      : 'Restore a relay, isolate it or eliminate the opposing squad ';
  }
  window.__zeroHour.assetLoaded = true;
  window.__zeroHour.environmentMeshCount = m08.meshCount;
  window.__zeroHour.environmentTextureMapCount = new Set(Object.values(surfaceMaps)).size;
  window.__zeroHour.m08AssetsLoaded = environmentVersion === 'm08';
  window.__zeroHour.m08AssetCount = environmentVersion === 'm08' ? m08.assets.length : 0;
  window.__zeroHour.m08ModuleCount = environmentVersion === 'm08' ? m08.moduleCount : 0;
  window.__zeroHour.m08TriangleCount = environmentVersion === 'm08' ? m08.triangleCount : 0;
  window.__zeroHour.m09AssetsLoaded = environmentVersion === 'm09';
  window.__zeroHour.m09AssetCount = environmentVersion === 'm09' ? m08.assets.length : 0;
  window.__zeroHour.m09ModuleCount = environmentVersion === 'm09' ? m08.moduleCount : 0;
  window.__zeroHour.m09TriangleCount = environmentVersion === 'm09' ? m08.triangleCount : 0;
  window.__zeroHour.environmentMaterialCount = m08.materialCount;
  window.__zeroHour.environmentAssets = m08.assets;
  window.__zeroHour.assetLoadMs = performance.now() - assetLoadStartedAt;

  const input = new InputController({ sensitivity: 0.0025 });
  let touchInteractHeld = false;
  let touchInteractPointerId = null;
  let touchInteractTouchId = null;
  function resetTouchInteract() {
    touchInteractHeld = false;
    touchInteractPointerId = null;
    touchInteractTouchId = null;
    const button = $('touch-interact');
    if (button) button.classList.remove('held');
  }
  // Kestrel spawn compounds open south; face the usable exit before the first input.
  if (isKestrel) input.yaw = captureMode ? Math.PI / 2 : Math.PI;
  const state = {
    score: 0,
    playing: false,
    paused: false,
    lastShot: -1000,
    lastFrame: performance.now(),
    fpsStart: performance.now(),
    frameCount: 0,
    frameSamples: [],
    toastUntil: 0,
    movementSpeed: 0,
    focusLastX: camera.position.x,
    focusLastZ: camera.position.z,
    focusPositionReady: false,
    rechargeFeedbackAt: 0,
    performanceSnapshotAt: 0
  };
  const network = {
    socket: null, connected: false, connecting: false, playerId: null, sessionId: null,
    sequence: 0, lastSend: 0, lastServerSnapshotSequence: -1, lastServerTime: 0,
    receivedMessageCount: 0, lastReceivedMessageType: null,
    socketOpened: false, initialMessageSent: false,
    lastSocketError: null, lastCloseCode: null, lastCloseReason: null, lastSessionError: null,
    team: null, health: 100, alive: true, fireSequence: 0,
    round: null, objective: null, duelReady: false, duelReadyCount: 0,
    kestrelReady: false, kestrelReadyCount: 0,
    kestrelCountdownReadyCount: 0, kestrelCountdownAckRound: null,
    kestrelCountdownStartAt: null, kestrelCountdownRound: 0,
    duelCountdownReadyCount: 0, duelCountdownAckRound: null,
    duelCountdownStartAt: null, duelCountdownRound: 0,
    tickClock: new FixedStepClock(), prediction: null, remotePlayers: new Map()
  };
  const remoteBodyMaterial = new BABYLON.StandardMaterial('remote-player-body', scene);
  remoteBodyMaterial.diffuseColor = new BABYLON.Color3(0.22, 0.48, 0.43);
  remoteBodyMaterial.emissiveColor = new BABYLON.Color3(0.025, 0.055, 0.045);
  remoteBodyMaterial.specularColor = new BABYLON.Color3(0.12, 0.14, 0.12);
  const remoteAttackerMaterial = new BABYLON.StandardMaterial('remote-player-attacker', scene);
  remoteAttackerMaterial.diffuseColor = new BABYLON.Color3(0.22, 0.39, 0.68);
  remoteAttackerMaterial.emissiveColor = new BABYLON.Color3(0.025, 0.045, 0.085);
  remoteAttackerMaterial.specularColor = new BABYLON.Color3(0.10, 0.12, 0.16);
  const remoteDefenderMaterial = new BABYLON.StandardMaterial('remote-player-defender', scene);
  remoteDefenderMaterial.diffuseColor = new BABYLON.Color3(0.68, 0.31, 0.19);
  remoteDefenderMaterial.emissiveColor = new BABYLON.Color3(0.075, 0.025, 0.012);
  remoteDefenderMaterial.specularColor = new BABYLON.Color3(0.15, 0.10, 0.08);
  const remoteHeadMaterial = new BABYLON.StandardMaterial('remote-player-head', scene);
  remoteHeadMaterial.diffuseColor = new BABYLON.Color3(0.72, 0.69, 0.59);
  remoteHeadMaterial.specularColor = new BABYLON.Color3(0.08, 0.08, 0.08);

  function setNetworkStatus(message) {
    if (networkStatus) networkStatus.textContent = message;
  }
  function removeRemotePlayers() {
    for (const entry of network.remotePlayers.values()) entry.root.dispose(false, false);
    network.remotePlayers.clear();
  }
  function createRemotePlayer(id, team) {
    const bodyMaterial = isKestrel
      ? (team === 'attackers' ? remoteAttackerMaterial : remoteDefenderMaterial)
      : remoteBodyMaterial;
    const root = createRemoteAvatarModel({
      BABYLON, scene, id, bodyMaterial, headMaterial: remoteHeadMaterial
    });
    return { root, snapshots: new SnapshotBuffer({ delayMs: 100, maxSamples: 8 }), sample: {} };
  }
  function rejectNetworkSnapshot(reason) {
    setNetworkStatus('INVALID SERVER SNAPSHOT · RECONNECTING');
    network.socket?.close(1002, reason);
  }

  function applyNetworkSnapshot(message) {
    if (
      !message || message.type !== 'snapshot' ||
      message.sessionId !== network.sessionId ||
      message.mapId !== selectedMapId ||
      !Number.isSafeInteger(message.sequence) || message.sequence < 0 ||
      !Number.isSafeInteger(message.serverTime) || message.serverTime <= 0 || message.serverTime <= network.lastServerTime ||
      !Array.isArray(message.players) || message.players.length < 1 ||
      message.players.length > (isKestrel ? (isDuel ? 2 : 10) : 4) ||
      (isKestrel && message.mode !== selectedMode) ||
      (isKestrel && (isDuel
        ? !isValidKestrelDuelRoundSnapshot(message.round)
        : !isValidKestrelRoundSnapshot(message.round))) ||
      (isKestrel && !isValidKestrelObjectiveSnapshot(message.objective)) ||
      (isDuel && (!Number.isSafeInteger(message.readyCount) ||
        message.readyCount < 0 || message.readyCount > 2 ||
        !Number.isSafeInteger(message.countdownReadyCount) ||
        message.countdownReadyCount < 0 || message.countdownReadyCount > 2)) ||
      (isKestrel && !isDuel && (!Number.isSafeInteger(message.readyCount) ||
        message.readyCount < 0 || message.readyCount > 10 ||
        !Number.isSafeInteger(message.countdownReadyCount) ||
        message.countdownReadyCount < 0 || message.countdownReadyCount > 10)) ||
      (!isKestrel && (Object.hasOwn(message, 'round') || Object.hasOwn(message, 'objective') ||
        Object.hasOwn(message, 'readyCount') || Object.hasOwn(message, 'countdownReadyCount')))
    ) {
      rejectNetworkSnapshot('Invalid snapshot envelope');
      return;
    }
    if (message.sequence <= network.lastServerSnapshotSequence) return;

    const roundAdvanced = isKestrel && network.round &&
      message.round.number > network.round.number;
    if (isKestrel) {
      if (roundAdvanced) {
        for (const entry of network.remotePlayers.values()) entry.snapshots.clear();
        if (isDuel) {
          network.duelCountdownStartAt = null;
          network.duelCountdownRound = 0;
        } else {
          network.kestrelCountdownStartAt = null;
          network.kestrelCountdownRound = 0;
          network.kestrelCountdownAckRound = null;
        }
      }
      network.round = message.round;
      if (isDuel) {
        network.duelReadyCount = message.readyCount;
        network.duelCountdownReadyCount = message.countdownReadyCount;
        if (message.round.phase === 'countdown' && Number.isFinite(message.round.startsAt)) {
          network.duelCountdownStartAt = message.round.startsAt;
          network.duelCountdownRound = message.round.number;
        }
        if (message.round.phase === 'countdown' &&
            network.duelCountdownAckRound !== message.round.number) {
          const socket = network.socket;
          if (socket && socket.readyState === WebSocket.OPEN) {
            const payload = JSON.stringify({ type: 'countdown-ack', round: message.round.number });
            if (wouldExceedBufferedLimit(socket.bufferedAmount, payload.length)) {
              setNetworkStatus('CLIENT SEND BUFFER EXCEEDED · DISCONNECTING');
              socket.close(1013, 'Client send buffer would exceed ' + MAX_BUFFERED_BYTES + ' bytes');
            } else {
              network.duelCountdownAckRound = message.round.number;
              try { socket.send(payload); }
              catch {
                network.duelCountdownAckRound = null;
                socket.close(1011, 'Duel countdown acknowledgement failed');
              }
            }
          }
        }
      } else {
        network.kestrelReadyCount = message.readyCount;
        network.kestrelCountdownReadyCount = message.countdownReadyCount;
        if (message.round.phase === 'countdown' && Number.isFinite(message.round.startsAt)) {
          network.kestrelCountdownStartAt = message.round.startsAt;
          network.kestrelCountdownRound = message.round.number;
        }
        if (message.round.phase === 'countdown' &&
            network.kestrelCountdownAckRound !== message.round.number) {
          const socket = network.socket;
          if (socket && socket.readyState === WebSocket.OPEN) {
            const payload = JSON.stringify({ type: 'countdown-ack', round: message.round.number });
            if (wouldExceedBufferedLimit(socket.bufferedAmount, payload.length)) {
              setNetworkStatus('CLIENT SEND BUFFER EXCEEDED · DISCONNECTING');
              socket.close(1013, 'Client send buffer would exceed ' + MAX_BUFFERED_BYTES + ' bytes');
            } else {
              network.kestrelCountdownAckRound = message.round.number;
              try { socket.send(payload); }
              catch {
                network.kestrelCountdownAckRound = null;
                socket.close(1011, 'Kestrel countdown acknowledgement failed');
              }
            }
          }
        } else if (message.round.phase !== 'countdown') {
          network.kestrelCountdownAckRound = null;
          network.kestrelCountdownStartAt = null;
          network.kestrelCountdownRound = 0;
        }
      }
      const roundStatus = $('round-status');
      const roundScore = $('round-score');
      if (roundStatus) {
        if (message.round.phase === 'waiting') {
          if (isDuel) {
            roundStatus.textContent = message.players.length < 2
              ? 'WAITING FOR OPPONENT · ' + (network.duelReady ? 'READY' : 'NOT READY')
              : message.readyCount === 0
                ? 'BOTH PLAYERS · READY UP'
                : message.readyCount === 1
                  ? '1/2 READY · WAITING'
                  : '2/2 READY · STARTING';
          } else {
            roundStatus.textContent = 'WAITING · ' + message.players.length + '/10 PLAYERS · ' + message.readyCount + '/10 READY';
          }
        } else if (message.round.phase === 'countdown') {
          if (message.round.startsAt === null) {
            roundStatus.textContent = 'SYNCHRONIZING PLAYERS · ' +
              message.countdownReadyCount + (isDuel ? '/2' : '/10');
          } else {
            const seconds = Math.max(1, Math.ceil(
              (message.round.startsAt - message.serverTime) / 1000
            ));
            roundStatus.textContent = 'ROUND ' + message.round.number +
              ' · STARTING IN ' + seconds;
          }
        } else if (message.round.phase === 'live') {
          roundStatus.textContent = 'ROUND ' + message.round.number + ' · LIVE';
        } else if (message.round.phase === 'intermission') {
          const winner = message.round.roundWinner;
          roundStatus.textContent = (winner
            ? 'ROUND ' + message.round.number + ' · ' + winner.toUpperCase() + ' WON'
            : 'ROUND ' + message.round.number + ' · DRAW') +
            (!isDuel ? ' · READY ' + message.readyCount + '/10' : '');
        } else {
          roundStatus.textContent = message.round.matchWinner
            ? 'MATCH COMPLETE · ' + message.round.matchWinner.toUpperCase() + ' WINS'
            : 'MATCH COMPLETE · DRAW';
        }
      }
      if (roundScore) {
        roundScore.textContent = 'ALPHA ' + message.round.scoreAlpha +
          '  —  ' + message.round.scoreBravo + ' BRAVO';
      }

      network.objective = message.objective;
      const objectiveStatus = $('objective-status');
      const objectiveProgress = $('objective-progress-label');
      const objectiveFill = $('objective-progress-fill');
      const objective = message.objective;
      const siteLabel = objective.siteId === 'site_a'
        ? 'SITE A · TURBINE HALL'
        : objective.siteId === 'site_b'
          ? 'SITE B · SPILLWAY CONTROL'
          : null;
      const localTeam = message.players.find(player => player.id === network.playerId)?.team ?? network.team;
      const isAttacker = localTeam === 'attackers';
      let objectiveText = isAttacker
        ? 'RESTORE A RELAY · HOLD INTERACT'
        : 'WAIT FOR AN ATTACKER TO RESTORE A RELAY';
      let progressText = 'CHOOSE EITHER RELAY';
      let progressPercent = 0;
      if (objective.phase === 'arming') {
        objectiveText = isAttacker
          ? 'RESTORING ' + siteLabel + ' · HOLD INTERACT'
          : 'INTERRUPT ATTACKER AT ' + siteLabel;
        progressText = (objective.progressMs / 1000).toFixed(1) + ' / 4.0 SEC';
        progressPercent = objective.progressMs / 4000 * 100;
      } else if (objective.phase === 'active') {
        const remainingMs = Math.max(0, objective.deadlineAt - message.serverTime);
        objectiveText = isAttacker
          ? siteLabel + ' RESTORED · DEFEND THE RELAY'
          : 'ISOLATE ' + siteLabel + ' · HOLD INTERACT';
        progressText = isAttacker
          ? 'STABILIZING · ' + Math.ceil(remainingMs / 1000) + ' SEC'
          : '0.0 / 4.0 SEC · CONTEST IF ATTACKERS APPROACH';
        progressPercent = isAttacker
          ? (1 - remainingMs / 35000) * 100
          : 0;
      } else if (objective.phase === 'disarming') {
        objectiveText = isAttacker
          ? 'CONTEST ' + siteLabel + ' TO INTERRUPT ISOLATION'
          : 'ISOLATING ' + siteLabel + ' · HOLD INTERACT';
        progressText = (objective.progressMs / 1000).toFixed(1) + ' / 4.0 SEC';
        progressPercent = objective.progressMs / 4000 * 100;
      } else if (objective.phase === 'complete') {
        objectiveText = siteLabel + (objective.result === 'attackers'
          ? ' RESTORED · ATTACKERS WIN'
          : ' ISOLATED · DEFENDERS WIN');
        progressText = 'ROUND RESULT CONFIRMED';
        progressPercent = 100;
      }
      if (objectiveStatus) objectiveStatus.textContent = objectiveText;
      if (objectiveProgress) objectiveProgress.textContent = progressText;
      if (objectiveFill) objectiveFill.style.width =
        Math.max(0, Math.min(100, progressPercent)) + '%';
    }

    const ids = new Set();
    let localPlayer = null;
    for (const player of message.players) {
      if (
        !player || typeof player.id !== 'string' ||
        Object.keys(player).length !== (isKestrel ? 9 : 5) ||
        !/^[a-f0-9]{16}$/.test(player.id) || ids.has(player.id) ||
        !Number.isFinite(player.x) || !Number.isFinite(player.z) ||
        (isKestrel
          ? !isMapPlayerPositionValid(selectedMapId, player.x, player.z)
          : (Math.abs(player.x) > 12.9 || Math.abs(player.z) > 12.9)) ||
        (isKestrel && (!Number.isFinite(player.y) || player.y < -4 || player.y > 8)) ||
        (isKestrel && !['attackers', 'defenders'].includes(player.team)) ||
        (isKestrel && (!Number.isInteger(player.health) || player.health < 0 || player.health > 100 ||
          typeof player.alive !== 'boolean' || player.alive !== (player.health > 0))) ||
        !Number.isFinite(player.yaw) || player.yaw < -Math.PI || player.yaw > Math.PI ||
        !Number.isSafeInteger(player.lastProcessedInputSequence) ||
        player.lastProcessedInputSequence < 0
      ) {
        rejectNetworkSnapshot('Invalid player state in snapshot');
        return;
      }
      ids.add(player.id);
      if (player.id === network.playerId) localPlayer = player;
    }
    if (!localPlayer) {
      rejectNetworkSnapshot('Local player missing from authoritative snapshot');
      return;
    }
    // A late-joining duel client can receive its first snapshot after round 1
    // has already started. In that case roundAdvanced is false, but the
    // server-assigned south spawn faces the opposite direction from the
    // default north-spawn camera orientation.
    if (roundAdvanced || !network.prediction) {
      input.yaw = localPlayer.yaw;
      input.pitch = 0;
    }
    if (isKestrel && network.team !== localPlayer.team) {
      network.team = localPlayer.team;
      setNetworkStatus('TEAM ' + localPlayer.team.toUpperCase() +
        ' · CONNECTED · SHARE SESSION CODE ' + network.sessionId);
    }
    if (isKestrel) {
      network.health = localPlayer.health;
      network.alive = localPlayer.alive;
      const healthReadout = $('player-health');
      if (healthReadout) healthReadout.textContent = 'HP ' + localPlayer.health;
    }
    if (
      network.prediction &&
      localPlayer.lastProcessedInputSequence < network.prediction.lastAcknowledgedSequence
    ) {
      rejectNetworkSnapshot('Input acknowledgement regressed');
      return;
    }

    try {
      if (!network.prediction) {
        network.prediction = new ClientPrediction({
          position: isKestrel
            ? { x: localPlayer.x, y: localPlayer.y, z: localPlayer.z }
            : { x: localPlayer.x, z: localPlayer.z },
          movementStep: isKestrel ? kestrelMovementProfile.step : null
        });
      }
      network.prediction.reconcile(
        isKestrel ? { x: localPlayer.x, y: localPlayer.y, z: localPlayer.z } : { x: localPlayer.x, z: localPlayer.z },
        localPlayer.lastProcessedInputSequence
      );
      if (ciSmokeMode) {
        window.dispatchEvent(new CustomEvent('zero-hour-network-reconciled', {
          detail: {
            snapshotSequence: message.sequence,
            acknowledgement: localPlayer.lastProcessedInputSequence,
            pendingInputCount: network.prediction.pendingInputs.length,
            x: localPlayer.x,
            z: localPlayer.z
          }
        }));
      }
    } catch (error) {
      setNetworkStatus('PREDICTION RECONCILIATION FAILED');
      network.socket?.close(1002, 'Prediction reconciliation failed');
      console.error('ZERO HOUR prediction:', error);
      return;
    }

    network.lastServerSnapshotSequence = message.sequence;
    network.lastServerTime = message.serverTime;
    const present = new Set();
    for (const player of message.players) {
      if (player.id === network.playerId) continue;
      present.add(player.id);
      let entry = network.remotePlayers.get(player.id);
      if (!entry) {
        entry = createRemotePlayer(player.id, player.team);
        entry.team = player.team;
        entry.root.position.set(isKestrel ? -player.x : player.x, isKestrel ? player.y : 0, player.z);
        entry.root.rotation.y = isKestrel ? -player.yaw : player.yaw;
        network.remotePlayers.set(player.id, entry);
      }
      entry.team = player.team;
      entry.snapshots.push(
        { sequence: message.sequence, serverTime: message.serverTime, x: player.x, ...(isKestrel ? { y: player.y } : {}), z: player.z, yaw: player.yaw },
        performance.now()
      );
      if (isKestrel) entry.root.setEnabled(player.alive);
    }
    for (const [id, entry] of network.remotePlayers) {
      if (!present.has(id)) {
        entry.root.dispose(false, false);
        network.remotePlayers.delete(id);
      }
    }
  }
  function connectNetwork(mode, code) {
    if (network.socket && network.socket.readyState < WebSocket.CLOSING) network.socket.close();
    network.connected = false;
    network.connecting = true;
    network.playerId = null;
    network.sessionId = null;
    network.sequence = 0;
    network.fireSequence = 0;
    network.health = 100;
    network.alive = true;
    network.lastSend = 0;
    network.lastServerSnapshotSequence = -1;
    network.lastServerTime = 0;
    network.receivedMessageCount = 0;
    network.lastReceivedMessageType = null;
    network.socketOpened = false;
    network.initialMessageSent = false;
    network.lastSocketError = null;
    network.lastCloseCode = null;
    network.lastCloseReason = null;
    network.lastSessionError = null;
    network.team = null;
    network.round = null;
    network.objective = null;
    network.duelReady = false;
    network.duelReadyCount = 0;
    network.kestrelReady = false;
    network.kestrelReadyCount = 0;
    network.kestrelCountdownReadyCount = 0;
    network.kestrelCountdownAckRound = null;
    network.kestrelCountdownStartAt = null;
    network.kestrelCountdownRound = 0;
    network.duelCountdownReadyCount = 0;
    network.duelCountdownAckRound = null;
    network.duelCountdownStartAt = null;
    network.duelCountdownRound = 0;
    network.health = 100;
    network.alive = true;
    network.fireSequence = 0;
    resetTouchInteract();
    network.tickClock.reset();
    network.prediction = null;
    removeRemotePlayers();
    setNetworkStatus('CONNECTING TO SESSION SERVER…');
    const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const socket = new WebSocket(scheme + location.host + '/ws');
    network.socket = socket;
    const sendInitialSessionRequest = () => {
      if (network.socket !== socket) return;
      network.socketOpened = socket.readyState === WebSocket.OPEN;
      if (network.initialMessageSent || socket.readyState !== WebSocket.OPEN) return;
      network.initialMessageSent = true;
      try {
        socket.send(JSON.stringify(mode === 'create'
          ? { type: 'create', mapId: selectedMapId, ...(isKestrel ? { mode: selectedMode } : {}) }
          : { type: 'join', sessionId: code, mapId: selectedMapId, ...(isKestrel ? { mode: selectedMode } : {}) }));
      } catch (error) {
        network.lastSocketError = String(error && error.message ? error.message : error);
        setNetworkStatus('SESSION REQUEST SEND FAILED');
        socket.close(1011, 'Session request send failed');
      }
    };
    socket.addEventListener('open', sendInitialSessionRequest, { once: true });
    // Handle implementations that report OPEN before the listener is attached.
    if (socket.readyState === WebSocket.OPEN) sendInitialSessionRequest();
    socket.addEventListener('message', event => {
      if (network.socket !== socket) return;
      let message;
      try { message = parseServerMessage(event.data); }
      catch { socket.close(1007, 'Invalid server message'); return; }
      network.receivedMessageCount++;
      network.lastReceivedMessageType = message && message.type ? message.type : 'unknown';
      if (message.type === 'created' || message.type === 'joined') {
        if (
          message.type !== (mode === 'create' ? 'created' : 'joined') ||
          Object.keys(message).length !== (isKestrel ? 5 : 4) ||
          message.mapId !== selectedMapId ||
          (isKestrel && message.mode !== selectedMode) ||
          !/^[A-F0-9]{12}$/.test(message.sessionId || '') ||
          (mode === 'join' && message.sessionId !== code) ||
          !/^[a-f0-9]{16}$/.test(message.playerId || '') ||
          network.connected
        ) {
          socket.close(1002, 'Invalid session response');
          return;
        }
        network.connected = true;
        network.connecting = false;
        network.playerId = message.playerId;
        network.sessionId = message.sessionId;
        if (sessionCodeInput) sessionCodeInput.value = message.sessionId;
        if (isKestrel && startButton) startButton.textContent = 'READY UP';
        setNetworkStatus('CONNECTED · ' + (isDuel ? 'PRIVATE DUEL' : isKestrel ? 'COMPETITIVE 5V5' : 'TRAINING RANGE') + ' · SHARE SESSION CODE ' + message.sessionId);
        say('MULTIPLAYER SESSION CONNECTED', 1600);
      } else if (message.type === 'snapshot') {
        applyNetworkSnapshot(message);
      } else if (message.type === 'error') {
        const code = typeof message.code === 'string' ? message.code : 'UNKNOWN';
        network.lastSessionError = code;
        if (!network.connected) {
          network.connecting = false;
          setNetworkStatus('SESSION ERROR · ' + code);
          // Rejected create/join requests must not leave an unjoined socket open
          // until the server's 10-second idle-connection timeout.
          socket.close(1008, 'Session request rejected: ' + code);
        } else if (['INVALID_INPUT', 'INVALID_INPUT_SEQUENCE', 'INPUT_QUEUE_FULL',
          'INVALID_FIRE', 'INVALID_FIRE_SEQUENCE', 'INVALID_COUNTDOWN_ACK'].includes(code)) {
          setNetworkStatus('INPUT PROTOCOL ERROR · DISCONNECTING');
          socket.close(1002, 'Input protocol error: ' + code);
        } else if (code === 'FIRE_COOLDOWN') {
          say('FIRE COOLDOWN', 350);
        } else if (code === 'PLAYER_ELIMINATED') {
          say('ELIMINATED · AWAIT ROUND RESET', 900);
        } else if (code === 'ROUND_NOT_LIVE') {
          say('WAITING FOR LIVE ROUND', 900);
        } else if (code === 'INVALID_READY') {
          if (isDuel) network.duelReady = false;
          else network.kestrelReady = false;
          say(isDuel ? 'DUEL READY REQUEST REJECTED' : 'MATCH READY REQUEST REJECTED', 1000);
        } else {
          setNetworkStatus('SERVER ERROR · ' + code);
        }
      } else if (message.type === 'shot-result') {
        const validOutcomes = ['hit', 'miss', 'blocked', 'friendly_block'];
        const hit = message.outcome === 'hit';
        if (
          !isKestrel || Object.keys(message).length !== 9 ||
          message.sessionId !== network.sessionId ||
          !Number.isSafeInteger(message.sequence) || message.sequence < 1 ||
          !/^[a-f0-9]{16}$/.test(message.shooterId || '') ||
          !validOutcomes.includes(message.outcome) ||
          (hit
            ? (!/^[a-f0-9]{16}$/.test(message.targetId || '') ||
              message.damage !== 34 || !Number.isInteger(message.health) ||
              message.health < 0 || message.health > 100 ||
              typeof message.eliminated !== 'boolean' ||
              message.eliminated !== (message.health === 0))
            : (message.targetId !== null || message.damage !== 0 ||
              message.health !== null || message.eliminated !== false))
        ) {
          socket.close(1002, 'Invalid shot result');
          return;
        }
        if (message.targetId === network.playerId && hit) {
          pulseAudio.playDamageAlert();
          network.health = message.health;
          network.alive = !message.eliminated;
          const healthReadout = $('player-health');
          if (healthReadout) healthReadout.textContent = 'HP ' + message.health;
          say(message.eliminated
            ? 'ELIMINATED · AWAIT ROUND RESET'
            : 'HIT RECEIVED · HP ' + message.health, 1100);
        } else if (message.shooterId === network.playerId) {
          if (hit) {
            pulseAudio.playHitConfirm();
            $('hit-marker').classList.remove('show');
            void $('hit-marker').offsetWidth;
            $('hit-marker').classList.add('show');
            say(message.eliminated ? 'TARGET ELIMINATED' : 'HIT CONFIRMED', 700);
          } else if (message.outcome === 'blocked') {
            say('SHOT BLOCKED BY COVER', 700);
          } else if (message.outcome === 'friendly_block') {
            say('FRIENDLY PLAYER IN THE WAY', 800);
          } else {
            say('NO HIT', 450);
          }
        }
      } else if (message.type === 'player-joined' || message.type === 'player-left') {
        if (Object.keys(message).length !== 2 || !/^[a-f0-9]{16}$/.test(message.id || '')) {
          socket.close(1002, 'Invalid player event');
        }
      } else {
        socket.close(1002, 'Unknown server message');
      }
    });
    socket.addEventListener('error', event => {
      if (network.socket !== socket) return;
      network.lastSocketError = event && event.message ? event.message : 'WebSocket transport error';
      setNetworkStatus('CONNECTION FAILED · CHECK SERVER');
    });
    socket.addEventListener('close', event => {
      if (network.socket !== socket) return;
      network.lastCloseCode = event.code;
      network.lastCloseReason = event.reason || '';
      network.connected = false;
      network.connecting = false;
      network.playerId = null;
      network.sessionId = null;
      network.team = null;
      network.round = null;
      network.objective = null;
      network.duelReady = false;
      network.duelReadyCount = 0;
      network.kestrelReady = false;
      network.kestrelReadyCount = 0;
      network.kestrelCountdownReadyCount = 0;
      network.kestrelCountdownAckRound = null;
      network.kestrelCountdownStartAt = null;
      network.kestrelCountdownRound = 0;
      network.duelCountdownReadyCount = 0;
      network.duelCountdownAckRound = null;
      network.duelCountdownStartAt = null;
      network.duelCountdownRound = 0;
      resetTouchInteract();
      network.prediction = null;
      input.clear();
      resetTouchMove();
      resetTouchLook();
      network.tickClock.reset();
      network.lastServerSnapshotSequence = -1;
    network.lastServerTime = 0;
      removeRemotePlayers();
      setNetworkStatus(network.lastSessionError ? 'SESSION FAILED · ' + network.lastSessionError : 'DISCONNECTED · LOCAL PRACTICE AVAILABLE');
    });
  }
  function sendNetworkInput(now, force = false) {
    const socket = network.socket;
    if (
      !network.connected || !network.prediction ||
      !socket || socket.readyState !== WebSocket.OPEN
    ) return;
    if (!force && now - network.lastSend < 50) return;
    network.lastSend = now;
    const canMove = state.playing && !state.paused &&
      (!isKestrel || (network.alive && network.round?.phase === 'live'));
    const movement = canMove ? input.getMovement() : { forward: 0, strafe: 0 };
    const yaw = ((input.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const command = {
      sequence: network.sequence + 1,
      forward: movement.forward,
      strafe: movement.strafe,
      yaw,
      pitch: input.pitch,
      ...(!isDuel && isKestrel ? {
        interact: canMove && (input.keys.has('KeyE') || touchInteractHeld)
      } : {})
    };
    const payload = JSON.stringify({ type: 'input', ...command });
    // This protocol payload is ASCII-only, so string length equals UTF-8 bytes.
    if (wouldExceedBufferedLimit(socket.bufferedAmount, payload.length)) {
      setNetworkStatus('CLIENT SEND BUFFER EXCEEDED · DISCONNECTING');
      socket.close(1013, 'Client send buffer would exceed ' + MAX_BUFFERED_BYTES + ' bytes');
      return;
    }
    try {
      network.prediction.predict(command);
      network.sequence = command.sequence;
      socket.send(payload);
    } catch (error) {
      setNetworkStatus('INPUT QUEUE OVERFLOW · RECONNECTING');
      socket.close(1011, 'Prediction input queue overflow');
      console.error('ZERO HOUR input:', error);
    }
  }
  const networkApi = {
    get connected() { return network.connected; },
    get sessionId() { return network.sessionId; },
    get playerId() { return network.playerId; },
    get remotePlayerCount() { return network.remotePlayers.size; },
    get health() { return network.health; },
    get alive() { return network.alive; },
    get round() { return network.round ? { ...network.round } : null; },
    get objective() { return network.objective ? { ...network.objective } : null; },
    get duelReady() { return network.duelReady; },
    get duelReadyCount() { return network.duelReadyCount; },
    get kestrelReady() { return network.kestrelReady; },
    get kestrelReadyCount() { return network.kestrelReadyCount; },
    get kestrelCountdownReadyCount() { return network.kestrelCountdownReadyCount; },
    get kestrelCountdownAckRound() { return network.kestrelCountdownAckRound; },
    get kestrelCountdownStartAt() { return network.kestrelCountdownStartAt; },
    get kestrelCountdownRound() { return network.kestrelCountdownRound; },
    get duelCountdownReadyCount() { return network.duelCountdownReadyCount; },
    get duelCountdownAckRound() { return network.duelCountdownAckRound; },
    get duelCountdownStartAt() { return network.duelCountdownStartAt; },
    get duelCountdownRound() { return network.duelCountdownRound; },
    get interactionHeld() {
      return Boolean(isKestrel && !isDuel && state.playing && !state.paused &&
        (input.keys.has('KeyE') || touchInteractHeld));
    },
    get pendingInputCount() { return network.prediction ? network.prediction.pendingInputs.length : 0; },
    get lastAcknowledgedInputSequence() { return network.prediction ? network.prediction.lastAcknowledgedSequence : 0; },
    get lastSentInputSequence() { return network.sequence; },
    get socketReadyState() { return network.socket ? network.socket.readyState : null; },
    get receivedMessageCount() { return network.receivedMessageCount; },
    get lastReceivedMessageType() { return network.lastReceivedMessageType; },
    get socketOpened() { return network.socketOpened; },
    get initialMessageSent() { return network.initialMessageSent; },
    get lastSocketError() { return network.lastSocketError; },
    get lastCloseCode() { return network.lastCloseCode; },
    get lastCloseReason() { return network.lastCloseReason; },
    get isConnecting() { return network.connecting; },
    get predictedPosition() { return network.prediction ? { ...network.prediction.predictedPosition } : null; },
    get authoritativePosition() { return network.prediction ? { ...network.prediction.authoritativePosition } : null; }
  };
  if (ciSmokeMode) {
    networkApi.advanceSimulationForTest = seconds => advanceNetworkSimulation(seconds, performance.now());
    networkApi.remotePlayerPositionsForTest = () => Array.from(
      network.remotePlayers.values(),
      entry => ({ x: entry.root.position.x, z: entry.root.position.z })
    );
    networkApi.inputYawForTest = () => input.yaw;
  }
  window.__zeroHour.network = networkApi;

  function advanceNetworkSimulation(elapsedSeconds, now = performance.now()) {
    if (!network.connected || !network.prediction) return 0;
    const ticks = network.tickClock.advance(elapsedSeconds);
    for (let tick = 0; tick < ticks; tick++) sendNetworkInput(now, true);
    const predicted = network.prediction.predictedPosition;
    camera.position.x = isKestrel ? -predicted.x : predicted.x;
    if (isKestrel) camera.position.y = predicted.y + 1.65;
    camera.position.z = predicted.z;
    return ticks;
  }

  const targetPositions = isKestrel ? [] : [
    [-5.7, 1.55, -8.4], [0, 1.9, -11], [5.7, 1.55, -8.4],
    [-9, 1.5, -1.2], [9, 1.5, -1.2], [0, 1.55, -2.2]
  ];
  const targetMaterial = new BABYLON.StandardMaterial('target-machined-disc', scene);
  targetMaterial.diffuseColor = new BABYLON.Color3(0.76, 0.39, 0.12);
  targetMaterial.emissiveColor = new BABYLON.Color3(0.075, 0.025, 0.004);
  targetMaterial.specularColor = new BABYLON.Color3(0.22, 0.20, 0.16);
  targetMaterial.specularPower = 28;
  const ringMaterial = new BABYLON.StandardMaterial('target-machined-rim', scene);
  ringMaterial.diffuseColor = new BABYLON.Color3(0.42, 0.58, 0.52);
  ringMaterial.emissiveColor = new BABYLON.Color3(0.025, 0.07, 0.05);
  ringMaterial.specularColor = new BABYLON.Color3(0.36, 0.40, 0.36);
  ringMaterial.specularPower = 42;
  if (environmentVersion === 'm08') {
    targetMaterial.diffuseColor = new BABYLON.Color3(0.92, 0.53, 0.17);
    targetMaterial.emissiveColor = new BABYLON.Color3(0.52, 0.19, 0.035);
    targetMaterial.specularColor = BABYLON.Color3.Black();
    ringMaterial.diffuseColor = new BABYLON.Color3(0.32, 0.63, 0.56);
    ringMaterial.emissiveColor = new BABYLON.Color3(0.08, 0.25, 0.20);
    ringMaterial.specularColor = BABYLON.Color3.Black();
  }
  const targets = targetPositions.map((p, i) => {
    let mesh;
    let ring;
    if (environmentVersion === 'm08') {
      // Preserve the original M0.8 target and floor ring in baseline captures.
      mesh = BABYLON.MeshBuilder.CreatePolyhedron('target-' + i, { type: 1, size: 0.42 }, scene);
      mesh.position.set(p[0], p[1], p[2]);
      mesh.material = targetMaterial;
      ring = BABYLON.MeshBuilder.CreateTorus('target-ring-' + i, {
        diameter: 0.92, thickness: 0.035, tessellation: 12
      }, scene);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(p[0], 0.055, p[2]);
    } else {
      mesh = BABYLON.MeshBuilder.CreateCylinder('target-disc-' + i, {
        height: 0.14, diameter: 0.96, tessellation: 32
      }, scene);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(p[0], p[1], p[2]);
      mesh.material = targetMaterial;
      ring = BABYLON.MeshBuilder.CreateTorus('target-rim-' + i, {
        diameter: 1.22, thickness: 0.064, tessellation: 24
      }, scene);
      ring.position.set(p[0], p[1], p[2] + 0.07);
    }
    mesh.isPickable = true;
    ring.material = ringMaterial;
    ring.isPickable = false;
    return { x: p[0], y: p[1], z: p[2], radius: 0.48, active: true, respawn: 0, phase: i * 0.9, mesh, ring };
  });

  function collectRuntimeSceneProfile() {
    const meshes = scene.meshes.filter(mesh => mesh && mesh.getTotalVertices && mesh.getTotalVertices() > 0);
    let triangles = 0;
    for (const mesh of meshes) {
      const indices = mesh.getTotalIndices ? mesh.getTotalIndices() : 0;
      triangles += indices ? Math.floor(indices / 3) : Math.floor(mesh.getTotalVertices() / 3);
    }
    const seenTextures = new Set();
    let textureMemoryBytesEstimate = 0;
    for (const texture of scene.textures) {
      const internal = texture.getInternalTexture ? texture.getInternalTexture() : null;
      const identity = internal || texture;
      if (seenTextures.has(identity)) continue;
      seenTextures.add(identity);
      const size = texture.getSize ? texture.getSize() : null;
      if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height)) continue;
      // RGBA8 estimate with a 4/3 allowance for a complete mip chain.
      textureMemoryBytesEstimate += Math.ceil(size.width * size.height * 4 * 4 / 3);
    }
    return {
      meshCount: meshes.length,
      sceneMeshObjects: scene.meshes.length,
      totalTriangles: triangles,
      materialCount: scene.materials.length,
      textureCount: scene.textures.length,
      textureMemoryBytesEstimate,
      textureMemoryBasis: 'RGBA8 plus estimated mip-chain overhead; driver allocation may differ',
      assetLoadMs: window.__zeroHour.assetLoadMs,
      drawCallsLastFrame: 0,
      activeMeshesLastFrame: 0,
      frameTimeMsLast: 0,
      frameTimeMsAverage: 0,
      renderTimeMsAverage: 0,
      frameIntervalMsP50: 0,
      frameIntervalMsP95: 0
    };
  }
  function percentile(values, percent) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * percent))];
  }
  window.__zeroHour.profile = collectRuntimeSceneProfile();
  const performanceWindow = new PerformanceWindow({ windowMs: 60_000, targetFps: 30 });

  function createPerformanceEvidence(summary) {
    const capture = window.__zeroHour.captureContract || {};
    const rect = canvas.getBoundingClientRect();
    const outputResolution = capture.outputResolution || [
      Math.max(1, Math.round(rect.width || innerWidth)),
      Math.max(1, Math.round(rect.height || innerHeight))
    ];
    const internalResolution = capture.internalResolution || [
      engine.getRenderWidth(), engine.getRenderHeight()
    ];
    return {
      ...summary,
      capturedAt: new Date().toISOString(),
      context: {
        mapId: selectedMapId,
        mode: selectedMode,
        scene: environmentVersion,
        renderScale: window.__zeroHour.renderScale,
        outputResolution: [...outputResolution],
        internalResolution: [...internalResolution],
        browser: {
          userAgent: navigator.userAgent || null,
          platform: navigator.platform || null
        },
        graphicsCapabilities: window.__zeroHour.graphicsCapabilities || null
      }
    };
  }

  function downloadPerformanceReport() {
    const report = window.__zeroHour.performance;
    if (!report || typeof Blob !== 'function' ||
        typeof window.URL?.createObjectURL !== 'function') return false;
    const url = window.URL.createObjectURL(new Blob(
      [JSON.stringify(report, null, 2)], { type: 'application/json' }
    ));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'zero-hour-performance-' + selectedMapId + '.json';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    return true;
  }

  window.__zeroHour.downloadPerformanceReport = downloadPerformanceReport;
  window.__zeroHour.performance = createPerformanceEvidence(performanceWindow.snapshot());

  function updateResolution() {
    const rect = canvas.getBoundingClientRect();
    const outWidth = Math.max(1, Math.round(rect.width || innerWidth));
    const outHeight = Math.max(1, Math.round(rect.height || innerHeight));
    $('resolution-readout').textContent = 'OUT ' + outWidth + '×' + outHeight + ' / GPU ' + engine.getRenderWidth() + '×' + engine.getRenderHeight();
    if (window.__zeroHour.captureContract) {
      window.__zeroHour.captureContract.outputResolution = [outWidth, outHeight];
      window.__zeroHour.captureContract.internalResolution = [engine.getRenderWidth(), engine.getRenderHeight()];
    }
  }
  const scaleSelect = $('render-scale');
  if (scaleSelect) {
    scaleSelect.value = String(renderScale);
    scaleSelect.addEventListener('change', () => {
      const next = Number.parseFloat(scaleSelect.value);
      if (!allowedScales.includes(next)) return;
      engine.setHardwareScalingLevel(next);
      window.__zeroHour.renderScale = next;
      window.__zeroHour.captureContract.renderScale = next;
      try { localStorage.setItem('zero-hour-render-scale', String(next)); } catch { /* Optional preference. */ }
      updateResolution();
    });
  }

  function move(dt) {
    if (isDuel && network.connected && network.round?.phase !== 'live') return;
    const movement = input.getMovement();
    const next = isKestrel
      ? kestrelMovementProfile.step(
        { x: camera.position.x, y: camera.position.y - 1.65, z: camera.position.z },
        { ...movement, yaw: input.yaw },
        dt
      )
      : stepMovement(
        { x: camera.position.x, z: camera.position.z },
        movement,
        input.yaw,
        dt
      );
    if (!next) return;
    camera.position.x = next.x;
    if (isKestrel) camera.position.y = next.y + 1.65;
    camera.position.z = next.z;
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
    if (isKestrel) {
      const socket = network.socket;
      if (!network.connected || !socket || socket.readyState !== WebSocket.OPEN) {
        say('JOIN A KESTREL SESSION TO FIRE', 900);
        return;
      }
      if (!network.alive) {
        say('ELIMINATED · AWAIT ROUND RESET', 1200);
        return;
      }
      if (network.round?.phase !== 'live') {
        say('WAITING FOR LIVE ROUND', 900);
        return;
      }
      const sequence = network.fireSequence + 1;
      const payload = JSON.stringify({ type: 'fire', sequence });
      if (wouldExceedBufferedLimit(socket.bufferedAmount, payload.length)) {
        setNetworkStatus('CLIENT SEND BUFFER EXCEEDED · DISCONNECTING');
        socket.close(1013, 'Client send buffer would exceed ' + MAX_BUFFERED_BYTES + ' bytes');
        return;
      }
      network.fireSequence = sequence;
      socket.send(payload);
      // Kestrel's current server action is a combat-test placeholder.
      // Keep the Arc Pulse prop and its synthetic discharge/recharge audio
      // confined to the local training range until production assets exist.
      state.rechargeFeedbackAt = 0;
      say('SHOT REQUEST SENT', 350);
      return;
    }
    state.rechargeFeedbackAt = now + 260;
    pulseEmitter.discharge();
    pulseAudio.playDischarge();
    const hitResult = pulseTargeting.pick(targets, state.movementSpeed);
    const hit = hitResult ? hitResult.target : null;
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
    if (previewMode || window.matchMedia('(pointer: coarse)').matches) return;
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
    const requiresServerReady = isDuel || (isKestrel && network.connected);
    if (requiresServerReady) {
      if (!network.connected || !network.socket || network.socket.readyState !== WebSocket.OPEN) {
        say(isDuel ? 'CREATE OR JOIN A PRIVATE DUEL FIRST' : '5V5 SESSION NOT CONNECTED', 1100);
        return;
      }
      const alreadyReady = isDuel ? network.duelReady : network.kestrelReady;
      if (!alreadyReady) {
        try {
          network.socket.send(JSON.stringify({ type: 'ready' }));
          if (isDuel) network.duelReady = true;
          else network.kestrelReady = true;
        } catch {
          say(isDuel ? 'DUEL READY REQUEST FAILED' : 'MATCH READY REQUEST FAILED', 1100);
          return;
        }
      }
    }
    state.playing = true;
    state.paused = false;
    pulseEmitter.setVisible(!isKestrel);
    pulseAudio.unlock();
    document.body.classList.add('playing');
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
    pulseEmitter.setVisible(false);
    document.body.classList.remove('playing');
    input.clear();
    resetTouchMove();
    resetTouchLook();
    resetTouchInteract();
    sendNetworkInput(performance.now(), true);
    network.tickClock.reset();
    pausePanel.classList.remove('hidden');
    const copy = pausePanel.querySelector('.panel-copy');
    if (copy) copy.textContent = message + '. Input has been cleared.';
    if (document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
    updateInput();
  }
  function resume() {
    if (!state.playing) return;
    state.paused = false;
    pulseEmitter.setVisible(!isKestrel);
    pulseAudio.unlock();
    document.body.classList.add('playing');
    pausePanel.classList.add('hidden');
    canvas.focus();
    requestLock();
  }

  const sessionModeSelect = $('session-mode');
  if (sessionModeSelect) {
    sessionModeSelect.value = selectedMode;
    sessionModeSelect.addEventListener('change', () => {
      const nextMode = sessionModeSelect.value;
      if (!['training-range', 'competitive-5v5', 'duel-1v1'].includes(nextMode)) {
        sessionModeSelect.value = selectedMode;
        return;
      }
      if (network.connected || network.connecting) {
        sessionModeSelect.value = selectedMode;
        say('LEAVE THE CURRENT SESSION BEFORE CHANGING MODE', 1400);
        return;
      }
      const params = new URLSearchParams(window.location.search);
      if (nextMode === 'training-range') {
        params.delete('mode');
        params.delete('map');
      } else {
        params.set('mode', nextMode);
        params.set('map', nextMode === 'duel-1v1' ? 'duel-yard' : 'kestrel-lock');
      }
      window.location.search = params.toString();
    });
  }
  $('create-session-button')?.addEventListener('click', () => connectNetwork('create'));
  $('join-session-button')?.addEventListener('click', () => {
    const code = (sessionCodeInput?.value || '').trim().toUpperCase();
    if (!/^[A-F0-9]{12}$/.test(code)) { setNetworkStatus('ENTER A VALID 12-CHARACTER SESSION CODE'); return; }
    connectNetwork('join', code);
  });
  $('leave-session-button')?.addEventListener('click', () => {
    if (network.socket) network.socket.close(1000, 'Player left session');
  });
  startButton.addEventListener('click', start);
  resumeButton.addEventListener('click', resume);
  window.addEventListener('keydown', event => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Escape'].includes(event.code) ||
        (event.code === 'KeyE' && isKestrel && !isDuel && state.playing && !state.paused)) {
      event.preventDefault();
    }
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
  // Touch controls are separate pointer surfaces, so they never depend on synthetic mouse events.
  const moveZone = $('touch-move-zone');
  const stick = $('touch-stick');
  const lookZone = $('touch-look-zone');
  const fireButton = $('touch-fire');
  const interactButton = $('touch-interact');
  let movePointerId = null;
  let lookPointerId = null;
  let moveCenter = null;
  let lookPrevious = null;
  const stickRadius = 43;
  function resetTouchMove() {
    movePointerId = null;
    moveCenter = null;
    input.setTouchMovement(0, 0);
    if (stick) stick.style.transform = 'translate(-50%,-50%)';
  }
  function updateTouchMove(event) {
    if (!moveCenter || event.pointerId !== movePointerId) return;
    const dx = event.clientX - moveCenter.x;
    const dy = event.clientY - moveCenter.y;
    const distance = Math.hypot(dx, dy);
    const scale = distance > stickRadius ? stickRadius / distance : 1;
    const x = dx * scale;
    const y = dy * scale;
    input.setTouchMovement(-y / stickRadius, x / stickRadius);
    if (stick) stick.style.transform = 'translate(calc(-50% + ' + x + 'px), calc(-50% + ' + y + 'px))';
  }
  moveZone?.addEventListener('pointerdown', event => {
    if (!state.playing || state.paused || movePointerId !== null) return;
    event.preventDefault();
    movePointerId = event.pointerId;
    const rect = moveZone.getBoundingClientRect();
    moveCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    moveZone.setPointerCapture(event.pointerId);
    updateTouchMove(event);
  });
  moveZone?.addEventListener('pointermove', event => { if (event.pointerId === movePointerId) { event.preventDefault(); updateTouchMove(event); } });
  const endMovePointer = event => {
    if (event.pointerId !== movePointerId) return;
    resetTouchMove();
  };
  moveZone?.addEventListener('pointerup', endMovePointer);
  moveZone?.addEventListener('pointercancel', endMovePointer);
  moveZone?.addEventListener('lostpointercapture', endMovePointer);
  lookZone?.addEventListener('pointerdown', event => {
    if (!state.playing || state.paused || lookPointerId !== null) return;
    event.preventDefault();
    lookPointerId = event.pointerId;
    lookPrevious = { x: event.clientX, y: event.clientY };
    lookZone.setPointerCapture(event.pointerId);
  });
  lookZone?.addEventListener('pointermove', event => {
    if (event.pointerId !== lookPointerId || !lookPrevious) return;
    event.preventDefault();
    input.applyTouchLook(event.clientX - lookPrevious.x, event.clientY - lookPrevious.y);
    lookPrevious = { x: event.clientX, y: event.clientY };
  });
  function resetTouchLook() {
    lookPointerId = null;
    lookPrevious = null;
  }
  const endLookPointer = event => {
    if (event.pointerId !== lookPointerId) return;
    lookPointerId = null;
    lookPrevious = null;
  };
  lookZone?.addEventListener('pointerup', endLookPointer);
  lookZone?.addEventListener('pointercancel', endLookPointer);
  lookZone?.addEventListener('lostpointercapture', endLookPointer);
  fireButton?.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (state.playing && !state.paused) pulse(performance.now());
  });
  fireButton?.addEventListener('contextmenu', event => event.preventDefault());
  interactButton?.addEventListener('pointerdown', event => {
    if (!state.playing || state.paused || !isKestrel || isDuel ||
        !network.connected || !network.alive || network.round?.phase !== 'live' ||
        touchInteractPointerId !== null || touchInteractTouchId !== null) return;
    event.preventDefault();
    touchInteractPointerId = event.pointerId;
    touchInteractHeld = true;
    interactButton.classList.add('held');
    interactButton.setPointerCapture(event.pointerId);
  });
  const endTouchInteract = event => {
    if (event.pointerId !== touchInteractPointerId) return;
    resetTouchInteract();
  };
  interactButton?.addEventListener('pointerup', endTouchInteract);
  interactButton?.addEventListener('pointercancel', endTouchInteract);
  interactButton?.addEventListener('lostpointercapture', endTouchInteract);
  interactButton?.addEventListener('touchstart', event => {
    if (!state.playing || state.paused || !isKestrel || isDuel ||
        !network.connected || !network.alive || network.round?.phase !== 'live' ||
        touchInteractPointerId !== null || touchInteractTouchId !== null ||
        !event.changedTouches || event.changedTouches.length === 0) return;
    event.preventDefault();
    touchInteractTouchId = event.changedTouches[0].identifier;
    touchInteractHeld = true;
    interactButton.classList.add('held');
  }, { passive: false });
  const endTouchInteractFallback = event => {
    if (touchInteractTouchId === null || !event.changedTouches) return;
    for (const touch of event.changedTouches) {
      if (touch.identifier === touchInteractTouchId) {
        resetTouchInteract();
        return;
      }
    }
  };
  interactButton?.addEventListener('touchend', endTouchInteractFallback, { passive: false });
  interactButton?.addEventListener('touchcancel', endTouchInteractFallback, { passive: false });
  interactButton?.addEventListener('contextmenu', event => event.preventDefault());

  engine.onContextLostObservable.add(() => pause('GRAPHICS CONTEXT LOST'));

  window.addEventListener('resize', () => {
    engine.resize();
    updateResolution();
  });
  engine.runRenderLoop(() => {
    const now = performance.now();
    const frameElapsedMs = Math.max(0, now - state.lastFrame);
    const dt = Math.min(0.05, frameElapsedMs / 1000);
    state.lastFrame = now;
    if (frameElapsedMs > 0 && frameElapsedMs < 2000) {
      state.frameSamples.push(frameElapsedMs);
      if (state.frameSamples.length > 300) state.frameSamples.shift();
    }
    if (network.connected) {
      if (network.prediction) {
        // The fixed-step clock decouples 20 Hz movement from render cadence.
        // Bounded catch-up prevents a suspended tab from producing an input burst.
        if (!ciSmokeMode) advanceNetworkSimulation(frameElapsedMs / 1000, now);
        const predicted = network.prediction.predictedPosition;
        camera.position.x = isKestrel ? -predicted.x : predicted.x;
        if (isKestrel) camera.position.y = predicted.y + 1.65;
        camera.position.z = predicted.z;
      }
    } else if (state.playing && !state.paused) {
      move(dt);
    }
    for (const entry of network.remotePlayers.values()) {
      const sample = entry.snapshots.sample(now, entry.sample);
      if (!sample) continue;
      entry.root.position.x = isKestrel ? -sample.x : sample.x;
      if (isKestrel && Number.isFinite(sample.y)) entry.root.position.y = sample.y;
      entry.root.position.z = sample.z;
      entry.root.rotation.y = isKestrel ? -sample.yaw : sample.yaw;
    }
    if (tacticalMap && now - lastTacticalMapUpdateAt >= 50) {
      lastTacticalMapUpdateAt = now;
      const teammates = [];
      if (network.connected && network.team) {
        for (const [id, entry] of network.remotePlayers) {
          if (entry.team !== network.team || !entry.root.isEnabled()) continue;
          teammates.push({
            id,
            x: -entry.root.position.x,
            z: entry.root.position.z
          });
        }
      }
      tacticalMap.update({
        visible: network.connected && state.playing && !state.paused,
        position: network.prediction?.predictedPosition ?? null,
        yaw: input.yaw,
        objective: network.objective,
        teammates
      });
    }
    const focusDeltaSeconds = frameElapsedMs / 1000;
    const hasFocusSample = state.focusPositionReady;
    const measuredSpeed = hasFocusSample
      ? calculateHorizontalFocusSpeed(
        { x: state.focusLastX, z: state.focusLastZ },
        { x: camera.position.x, z: camera.position.z },
        focusDeltaSeconds
      )
      : 0;
    state.focusLastX = camera.position.x;
    state.focusLastZ = camera.position.z;
    state.focusPositionReady = true;
    const stableFocusSpeed = hasFocusSample ? measuredSpeed : 0;
    const focusBlend = focusDeltaSeconds > 0 && focusDeltaSeconds <= 0.15
      ? 1 - Math.exp(-focusDeltaSeconds / 0.09)
      : 1;
    state.movementSpeed += (stableFocusSpeed - state.movementSpeed) * focusBlend;
    const crosshair = $('crosshair');
    if (crosshair) {
      crosshair.style.transform = 'translate(-50%,-50%) scale(' +
        calculateFocusScale(state.movementSpeed).toFixed(3) + ')';
    }
    const pitchCos = Math.cos(input.pitch);
    const lookDirection = new BABYLON.Vector3(
      (isKestrel ? -1 : 1) * Math.sin(input.yaw) * pitchCos,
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
      if (target.active) {
        const bob = captureMode ? 0 : Math.sin(now * 0.0017 + target.phase) * 0.11;
        target.mesh.position.y = target.y + bob;
        if (environmentVersion === 'm09') target.ring.position.y = target.y + bob;
      }
    }
    if (state.rechargeFeedbackAt > 0 && now >= state.rechargeFeedbackAt) {
      if (!isKestrel) pulseAudio.playRecharge();
      state.rechargeFeedbackAt = 0;
    }
    if (now - state.lastShot > 260) $('charge-fill')?.style && ($('charge-fill').style.transform = 'scaleX(1)');
    if (now > state.toastUntil) toast.textContent = '';
    scene.render();
    window.__zeroHour.renderFrames++;
    state.frameCount++;
    const profile = window.__zeroHour.profile;
    const drawCalls = sceneInstrumentation.drawCallsCounter.current;
    const activeMeshes = scene.getActiveMeshes().length;
    if (profile) {
      profile.drawCallsLastFrame = drawCalls;
      profile.activeMeshesLastFrame = activeMeshes;
      profile.frameTimeMsLast = frameElapsedMs;
      profile.frameTimeMsAverage = sceneInstrumentation.frameTimeCounter.lastSecAverage || 0;
      profile.renderTimeMsAverage = sceneInstrumentation.renderTimeCounter.lastSecAverage || 0;
    }
    // Measure actual active gameplay, not menu time or paused frames. The
    // 60-second gate prevents a short browser smoke from being called a pass.
    if (state.playing && !state.paused && frameElapsedMs > 0 && frameElapsedMs < 2_000) {
      performanceWindow.record(
        now,
        frameElapsedMs,
        sceneInstrumentation.renderTimeCounter.current || 0,
        drawCalls,
        activeMeshes
      );
      if (now - state.performanceSnapshotAt >= 1_000) {
        state.performanceSnapshotAt = now;
        const performanceReport = createPerformanceEvidence(performanceWindow.snapshot(now));
        window.__zeroHour.performance = performanceReport;
        if (profile) profile.performance = performanceReport;
      }
    }
    if (captureMode) {
      $('fps-readout').textContent = 'FPS --';
    } else if (now - state.fpsStart >= 700) {
      $('fps-readout').textContent = 'FPS ' + Math.round(state.frameCount * 1000 / (now - state.fpsStart));
      if (profile) {
        profile.frameIntervalMsP50 = percentile(state.frameSamples, 0.50);
        profile.frameIntervalMsP95 = percentile(state.frameSamples, 0.95);
      }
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
