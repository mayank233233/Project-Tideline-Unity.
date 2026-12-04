import { InputController } from './input.js';
import { canOccupyXZ, collectWorldXZBounds } from './collision.js';
import { BeaconSession } from './session.js';
import { getBeaconNavigation } from './navigation.js';

const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const menu = $('menu');
const pausePanel = $('pause-panel');
const startButton = $('start-button');
const resumeButton = $('resume-button');
const resultsPanel = $('results-panel');
const restartButton = $('restart-button');
const toast = $('toast');
const BABYLON = window.BABYLON;

function showFatalError(title, detail) {
  if (menu) {
    menu.innerHTML = '<div class="panel-eyebrow">GRAPHICS INITIALIZATION FAILED</div><h2>' + title + '</h2><p class="panel-copy">' + detail + '</p>';
    menu.classList.remove('hidden');
  }
  console.error('ZERO HOUR:', title, detail);
}


function createSignalScanner(camera, scene) {
  const root = new BABYLON.TransformNode('signal-scanner-root', scene);
  root.parent = camera;
  root.position.set(0.46, -0.34, 0.98);
  root.scaling.setAll(0.56);
  root.rotation.set(-0.035, 0.025, -0.025);
  const casing = new BABYLON.StandardMaterial('scanner-casing', scene);
  casing.diffuseColor = new BABYLON.Color3(0.075, 0.13, 0.14);
  casing.specularColor = new BABYLON.Color3(0.24, 0.31, 0.30);
  casing.specularPower = 26;
  casing.freeze();
  const glass = new BABYLON.StandardMaterial('scanner-display', scene);
  glass.disableLighting = true;
  glass.diffuseColor = new BABYLON.Color3(0.035, 0.20, 0.19);
  glass.emissiveColor = new BABYLON.Color3(0.025, 0.18, 0.16);
  glass.specularColor = BABYLON.Color3.Black();
  const status = new BABYLON.StandardMaterial('scanner-status', scene);
  status.disableLighting = true;
  status.diffuseColor = new BABYLON.Color3(0.35, 0.88, 0.75);
  status.emissiveColor = new BABYLON.Color3(0.08, 0.42, 0.34);
  status.specularColor = BABYLON.Color3.Black();
  const trim = new BABYLON.StandardMaterial('scanner-trim', scene);
  trim.diffuseColor = new BABYLON.Color3(0.58, 0.39, 0.20);
  trim.specularColor = new BABYLON.Color3(0.2, 0.16, 0.10);
  trim.freeze();
  const body = BABYLON.MeshBuilder.CreateBox('scanner-body', { width: 0.34, height: 0.055, depth: 0.24 }, scene);
  body.material = casing;
  const display = BABYLON.MeshBuilder.CreateBox('scanner-display', { width: 0.265, height: 0.012, depth: 0.165 }, scene);
  display.position.set(0, 0.034, 0);
  display.material = glass;
  const scanLine = BABYLON.MeshBuilder.CreateBox('scanner-scan-line', { width: 0.18, height: 0.009, depth: 0.012 }, scene);
  scanLine.position.set(-0.025, 0.043, -0.035);
  scanLine.material = status;
  const statusLight = BABYLON.MeshBuilder.CreateSphere('scanner-status-light', { diameter: 0.035, segments: 6 }, scene);
  statusLight.position.set(0.125, 0.045, 0.075);
  statusLight.material = trim;
  const meshes = [body, display, scanLine, statusLight];
  for (const mesh of meshes) {
    mesh.parent = root;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
  }
  root.setEnabled(false);
  let visible = false;
  let sweptAt = -100000;
  return {
    meshCount: meshes.length,
    sweep(now) { sweptAt = now; },
    isVisible() { return visible; },
    setVisible(nextVisible) {
      if (visible === nextVisible) return;
      visible = nextVisible;
      root.setEnabled(visible);
    },
    update(now, active) {
      this.setVisible(active);
      if (!active) return;
      const seconds = now * 0.001;
      root.position.x = 0.46 + Math.sin(seconds * 1.5) * 0.003;
      root.position.y = -0.34 + Math.sin(seconds * 2.0) * 0.002;
      const flash = Math.max(0, 1 - (now - sweptAt) / 260);
      scanLine.position.z = -0.035 + flash * 0.075;
      scanLine.scaling.x = 1 + flash * 0.3;
      glass.emissiveColor.g = 0.18 + flash * 0.42;
      glass.emissiveColor.b = 0.16 + flash * 0.34;
      statusLight.scaling.setAll(1 + flash * 0.7);
    }
  };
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
      texture.anisotropicFilteringLevel = 4;
      texture.gammaSpace = true;
    } catch (error) {
      reject(error);
    }
  });
}

async function loadSurfaceMaps(scene) {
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
  const finish = {
    Concrete:     { specular: [0.095, 0.11, 0.10], power: 12 },
    Floor:        { specular: [0.16, 0.19, 0.17], power: 26 },
    Metal:        { specular: [0.46, 0.52, 0.50], power: 68 },
    PaintedMetal: { specular: [0.24, 0.30, 0.27], power: 38 },
    Rubber:       { specular: [0.035, 0.045, 0.04], power: 8 },
    Warning:      { specular: [0.22, 0.16, 0.07], power: 22 },
    Signal:       { specular: [0.22, 0.52, 0.42], power: 54 },
    DarkMetal:    { specular: [0.35, 0.42, 0.39], power: 48 }
  }[name] || { specular: [0.18, 0.20, 0.18], power: 24 };
  material.specularColor = new BABYLON.Color3(...finish.specular);
  material.specularPower = finish.power;
  material.maxSimultaneousLights = 2;
  material.backFaceCulling = false;
  // Static vertex tint gives each existing environment batch local light falloff
  // without adding dynamic lights, material samplers, meshes, or draw calls.
  material.useVertexColors = true;
  if (name === 'Signal') {
    material.emissiveColor = new BABYLON.Color3(0.12, 0.32, 0.25);
  }
  if (name === 'Warning') {
    material.emissiveColor = new BABYLON.Color3(0.045, 0.024, 0.006);
  }
  material.freeze();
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
  material.freeze();
  cache.set(cacheKey, material);
  return material;
}



function clampUnit(value) {
  return Math.max(0, Math.min(1, value));
}

// Apply very low-frequency, static light variation to the existing M0.8 batches.
// It is deliberately vertex-based: no new meshes, texture maps, lights or passes.
function applyM08VertexLighting(mesh, materialName) {
  const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  if (!positions || positions.length < 3 || positions.length % 3 !== 0) {
    throw new Error('M0.8 vertex-light pass found invalid positions on ' + mesh.name);
  }
  const colors = new Float32Array((positions.length / 3) * 4);
  const beaconLights = [
    [-5.7, -8.4], [0, -11], [5.7, -8.4],
    [-9, -1.2], [9, -1.2], [0, -2.2]
  ];
  const fixtures = [-7, 0, 7];
  let colorOffset = 0;

  for (let index = 0; index < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];
    const height = clampUnit(y / 4.5);
    const wallDepth = clampUnit((Math.abs(z) - 5.5) / 8);
    let r = 0.90;
    let g = 0.92;
    let b = 0.91;

    if (materialName === 'Floor') {
      let fixturePool = 0;
      for (const fx of fixtures) {
        for (const fz of [-8, 0, 8]) {
          const dx = x - fx;
          const dz = z - fz;
          fixturePool = Math.max(fixturePool, Math.exp(-(dx * dx + dz * dz) / 48));
        }
      }
      let beaconPool = 0;
      for (const point of beaconLights) {
        const dx = x - point[0];
        const dz = z - point[1];
        beaconPool = Math.max(beaconPool, Math.exp(-(dx * dx + dz * dz) / 5.5));
      }
      const edgeShade = clampUnit((Math.abs(x) - 8.2) / 4.4);
      const drainShade = Math.exp(-((z - 5.2) * (z - 5.2)) / 0.75);
      const level = 0.79 + fixturePool * 0.075 + beaconPool * 0.055 -
        edgeShade * 0.055 - drainShade * 0.025;
      r = level * (1 + beaconPool * 0.035);
      g = level * (1 + fixturePool * 0.018);
      b = level * (1 - beaconPool * 0.035 + fixturePool * 0.012);
    } else if (materialName === 'Concrete') {
      const level = 0.78 + height * 0.16 - wallDepth * 0.025;
      r = level * (1 + wallDepth * 0.012);
      g = level * (1 + height * 0.012);
      b = level * (1 + height * 0.038);
    } else if (materialName === 'PaintedMetal') {
      const lowerWear = 1 - clampUnit(y / 1.45);
      const level = 0.80 + height * 0.125 - wallDepth * 0.018;
      r = level + lowerWear * 0.018;
      g = level * 0.995;
      b = level * 0.965;
    } else if (materialName === 'Metal') {
      const level = 0.87 + height * 0.105;
      r = level * 1.015;
      g = level * 1.005;
      b = level * 0.985;
    } else if (materialName === 'DarkMetal') {
      const level = 0.83 + height * 0.055;
      r = level * 0.985;
      g = level;
      b = level * 1.018;
    } else if (materialName === 'Warning') {
      r = 0.96;
      g = 0.94;
      b = 0.88;
    } else if (materialName === 'Signal') {
      r = 0.98;
      g = 1.0;
      b = 1.0;
    }

    colors[colorOffset++] = Math.max(0.68, Math.min(1.0, r));
    colors[colorOffset++] = Math.max(0.68, Math.min(1.0, g));
    colors[colorOffset++] = Math.max(0.68, Math.min(1.0, b));
    colors[colorOffset++] = 1.0;
  }

  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors, false, 4);
  return positions.length / 3;
}

async function loadM08EnvironmentAssets(scene, surfaceMaps) {
  const response = await fetch('./assets/m08/manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('M0.8 environment manifest request failed: HTTP ' + response.status);
  const manifest = await response.json();
  if (manifest.milestone !== 'M0.8' || !Array.isArray(manifest.assets) || manifest.assets.length !== 1) {
    throw new Error('M0.8 manifest must describe one original industrial service hall.');
  }
  const asset = manifest.assets[0];
  if (!asset || asset.name !== 'Industrial Service Hall' || !asset.gltfFile) {
    throw new Error('M0.8 industrial service hall manifest is incomplete.');
  }
  const imported = await BABYLON.SceneLoader.ImportMeshAsync(
    null, './assets/m08/', asset.gltfFile.split('/').pop(), scene
  );
  const floorMesh = imported.meshes.find(mesh =>
    mesh && /M08_Floor/.test(mesh.name) && mesh.getTotalVertices && mesh.getTotalVertices() > 0
  );
  if (!floorMesh) throw new Error('M0.8 floor mesh is missing from the imported scene.');
  floorMesh.computeWorldMatrix(true);
  const floorExtent = floorMesh.getBoundingInfo().boundingBox.extendSizeWorld;
  if (floorExtent.x < 12 || floorExtent.y > 0.5 || floorExtent.z < 12) {
    throw new Error(
      'M0.8 Y-up floor validation failed: expected broad X/Z dimensions and thin Y; got ' +
      [floorExtent.x, floorExtent.y, floorExtent.z].join(', ')
    );
  }

  const materialCache = new Map();
  let meshCount = 0;
  let triangleCount = 0;
  let vertexColorMeshCount = 0;
  let vertexColorVertexCount = 0;
  for (const mesh of imported.meshes) {
    if (!mesh || !mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
    mesh.material = createSimpleMaterial(mesh.material, scene, materialCache, surfaceMaps);
    const materialName = mesh.material.name.replace(/^industrial-/, '');
    vertexColorVertexCount += applyM08VertexLighting(mesh, materialName);
    vertexColorMeshCount++;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = false;
    mesh.computeWorldMatrix(true);
    const indices = mesh.getTotalIndices ? mesh.getTotalIndices() : 0;
    triangleCount += indices ? Math.floor(indices / 3) : Math.floor(mesh.getTotalVertices() / 3);
    mesh.freezeWorldMatrix();
    meshCount++;
  }
  if (meshCount < 6 || meshCount > 8 || triangleCount < 1000 || triangleCount > 40000) {
    throw new Error('M0.8 environment budget failed: ' + meshCount + ' batches / ' + triangleCount + ' triangles.');
  }
  if (!Number.isFinite(Number(asset.moduleCount)) || Number(asset.moduleCount) < 6) {
    throw new Error('M0.8 manifest must report at least six architectural groups.');
  }
  return {
    assets: manifest.assets, meshCount, triangleCount,
    moduleCount: Number(asset.moduleCount), materialCount: materialCache.size,
    coordinateSystemYUp: true, vertexColorMeshCount, vertexColorVertexCount
  };
}

async function loadM06HeroAssets(scene) {
  const definitions = [
    {
      slug: 'portable_generator',
      position: [-3.5, 0, 0.0],
      yaw: -Math.PI / 2,
      scale: 1.5
    },
    {
      slug: 'power_box_01',
      position: [3.5, 0, 0.0],
      yaw: Math.PI / 2,
      scale: 1.65
    }
  ];
  const loadedAssets = [];
  const collisionBounds = [];
  let triangleCount = 0;

  for (const definition of definitions) {
    const imported = await BABYLON.SceneLoader.ImportMeshAsync(
      null,
      './assets/m06/' + definition.slug + '/',
      definition.slug + '.gltf',
      scene
    );
    const meshes = imported.meshes.filter(Boolean);
    const root = meshes.find(mesh => mesh.name === '__root__')
      || meshes.find(mesh => !mesh.parent)
      || meshes[0];
    if (!root) throw new Error('M0.6 asset has no scene root: ' + definition.slug);

    root.rotationQuaternion = null;
    root.position.set(definition.position[0], definition.position[1], definition.position[2]);
    root.rotation.y = definition.yaw;
    root.scaling.setAll(definition.scale);
    root.computeWorldMatrix(true);

    let minimumY = Infinity;
    for (const mesh of meshes) {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
      mesh.computeWorldMatrix(true);
      const bounds = mesh.getBoundingInfo().boundingBox;
      minimumY = Math.min(minimumY, bounds.minimumWorld.y);
    }
    if (!Number.isFinite(minimumY)) throw new Error('M0.6 asset contains no renderable geometry: ' + definition.slug);
    root.position.y -= minimumY;
    root.computeWorldMatrix(true);

    const materialCache = new Map();
    let assetMeshes = 0;
    let assetTriangles = 0;
    for (const mesh of meshes) {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
      if (mesh.material) mesh.material = makeLegacyMaterial(mesh.material, scene, materialCache);
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = false;
      mesh.computeWorldMatrix(true);
      const indices = mesh.getTotalIndices ? mesh.getTotalIndices() : 0;
      assetTriangles += indices ? Math.floor(indices / 3) : Math.floor(mesh.getTotalVertices() / 3);
      assetMeshes++;
    }
    for (const mesh of meshes) {
      if (mesh && mesh.getTotalVertices && mesh.getTotalVertices() > 0) mesh.freezeWorldMatrix();
    }
    root.computeWorldMatrix(true);

    if (assetMeshes === 0 || assetTriangles === 0) {
      throw new Error('M0.6 asset failed geometry validation: ' + definition.slug);
    }
    triangleCount += assetTriangles;
    const obstacleBounds = collectWorldXZBounds(meshes);
    if (obstacleBounds) collisionBounds.push({ ...obstacleBounds, asset: definition.slug });
    loadedAssets.push({
      slug: definition.slug,
      meshCount: assetMeshes,
      triangleCount: assetTriangles
    });
  }

  if (triangleCount > 60000) {
    throw new Error('M0.6 low-cost mesh budget exceeded: ' + triangleCount + ' triangles');
  }
  return { assets: loadedAssets, triangleCount, collisionBounds };
}

async function loadM07EnvironmentAssets(scene) {
  const response = await fetch('./assets/m07/manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('M0.7 asset manifest request failed: HTTP ' + response.status);
  const manifest = await response.json();
  if (!Array.isArray(manifest.assets) || manifest.assets.length !== 7) {
    throw new Error('M0.7 manifest must contain the seven reviewed industrial assets.');
  }

  const loadedAssets = [];
  const collisionBounds = [];
  let triangleCount = 0;
  for (const definition of manifest.assets) {
    const placement = definition.placement || {};
    const position = placement.position || [0, 0, 0];
    const imported = await BABYLON.SceneLoader.ImportMeshAsync(
      null,
      './assets/m07/' + definition.slug + '/',
      definition.slug + '.gltf',
      scene
    );
    const meshes = imported.meshes.filter(Boolean);
    const root = meshes.find(mesh => mesh.name === '__root__')
      || meshes.find(mesh => !mesh.parent)
      || meshes[0];
    if (!root) throw new Error('M0.7 asset has no scene root: ' + definition.slug);

    root.rotationQuaternion = null;
    root.position.set(Number(position[0] || 0), Number(position[1] || 0), Number(position[2] || 0));
    root.rotation.y = Number(placement.yaw || 0);
    root.scaling.setAll(Number(placement.scale || 1));
    root.computeWorldMatrix(true);

    let minimumY = Infinity;
    for (const mesh of meshes) {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
      mesh.computeWorldMatrix(true);
      minimumY = Math.min(minimumY, mesh.getBoundingInfo().boundingBox.minimumWorld.y);
    }
    if (!Number.isFinite(minimumY)) throw new Error('M0.7 asset has no renderable geometry: ' + definition.slug);
    if (placement.floorAlign !== false) root.position.y -= minimumY;
    root.computeWorldMatrix(true);

    const materialCache = new Map();
    let assetMeshes = 0;
    let assetTriangles = 0;
    for (const mesh of meshes) {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) continue;
      if (mesh.material) mesh.material = makeLegacyMaterial(mesh.material, scene, materialCache);
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = false;
      mesh.computeWorldMatrix(true);
      const indices = mesh.getTotalIndices ? mesh.getTotalIndices() : 0;
      assetTriangles += indices ? Math.floor(indices / 3) : Math.floor(mesh.getTotalVertices() / 3);
      assetMeshes++;
    }
    for (const mesh of meshes) {
      if (mesh && mesh.getTotalVertices && mesh.getTotalVertices() > 0) mesh.freezeWorldMatrix();
    }
    root.computeWorldMatrix(true);
    if (assetMeshes === 0 || assetTriangles === 0) throw new Error('M0.7 asset failed geometry validation: ' + definition.slug);

    triangleCount += assetTriangles;
    if (placement.floorAlign !== false) {
      const obstacleBounds = collectWorldXZBounds(meshes);
      if (obstacleBounds) collisionBounds.push({ ...obstacleBounds, asset: definition.slug });
    }
    loadedAssets.push({ slug: definition.slug, meshCount: assetMeshes, triangleCount: assetTriangles });
  }
  if (triangleCount > 65000) throw new Error('M0.7 static asset triangle budget exceeded: ' + triangleCount);
  return { assets: loadedAssets, triangleCount, source: 'Poly Haven CC0 1.0', collisionBounds };
}

async function startGameClient() {
  const assetLoadStartedAt = performance.now();
  if (!BABYLON || !BABYLON.Engine || !BABYLON.SceneLoader) {
    showFatalError('BABYLON.JS NOT FOUND', 'Run npm install from the zero-hour directory, then restart the local server.');
    return;
  }

  const viewParameters = new URLSearchParams(window.location.search);
  const previewMode = viewParameters.get('autostart') === '1';
  const qualityPreview = previewMode && viewParameters.get('quality-preview') === '1';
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
  // Keep the normal game at half resolution for low-end GPUs; CI artwork previews render at native resolution.
  engine.setHardwareScalingLevel(qualityPreview ? 1 : 2);

  const scene = new BABYLON.Scene(engine);
  const sceneInstrumentation = new BABYLON.SceneInstrumentation(scene);
  sceneInstrumentation.captureFrameTime = true;
  sceneInstrumentation.captureRenderTime = true;
  sceneInstrumentation.captureActiveMeshesEvaluationTime = true;
  scene.clearColor = new BABYLON.Color4(0.027, 0.040, 0.044, 1);
  scene.skipPointerMovePicking = true;
  // A short linear falloff gives the rear wall a soft industrial haze without a post-process pass.
  scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
  scene.fogColor = new BABYLON.Color3(0.105, 0.142, 0.148);
  scene.fogStart = 12;
  scene.fogEnd = 40;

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
  const signalScanner = createSignalScanner(camera, scene);

  const ambient = new BABYLON.HemisphericLight('soft-ambient', new BABYLON.Vector3(-0.35, 1, 0.25), scene);
  ambient.intensity = 0.90;
  ambient.diffuse = new BABYLON.Color3(0.74, 0.82, 0.86);
  ambient.groundColor = new BABYLON.Color3(0.15, 0.19, 0.18);
  ambient.specular = new BABYLON.Color3(0.22, 0.25, 0.27);
  scene.ambientColor = new BABYLON.Color3(0.15, 0.17, 0.16);
  const key = new BABYLON.DirectionalLight('broad-overhead', new BABYLON.Vector3(0.42, -1, 0.18), scene);
  key.intensity = 1.12;
  key.diffuse = new BABYLON.Color3(0.90, 0.95, 1.0);
  key.specular = new BABYLON.Color3(0.55, 0.60, 0.66);

  window.__zeroHour = { engine, scene, camera, sceneInstrumentation, assetLoaded: false, propsLoaded: false, propTextureMapCount: 0, environmentTextureMapCount: 0, heroAssetsLoaded: false, heroAssetCount: 0, heroTriangleCount: 0, m07AssetsLoaded: false, m07AssetCount: 0, m07TriangleCount: 0, m08AssetsLoaded: false, m08AssetCount: 0, m08MeshCount: 0, m08TriangleCount: 0, m08ModuleCount: 0, m08YUpValid: false, collisionObstacleCount: 0, collisionSystemReady: false, signalScannerLoaded: signalScanner.meshCount === 4, signalScannerMeshCount: signalScanner.meshCount, renderFrames: 0, renderer: 'Babylon.js', webGLVersion: engine.webGLVersion, profile: null };

  const surfaceMaps = await loadSurfaceMaps(scene);
  let m08;
  try {
    m08 = await loadM08EnvironmentAssets(scene, surfaceMaps);
  } catch (error) {
    engine.dispose();
    throw new Error('M0.8 industrial environment import failed: ' + (error && error.message ? error.message : error));
  }
  window.__zeroHour.assetLoaded = true;
  window.__zeroHour.environmentMeshCount = m08.meshCount;
  window.__zeroHour.environmentTextureMapCount = Object.keys(surfaceMaps).length;
  window.__zeroHour.m08AssetsLoaded = true;
  window.__zeroHour.m08AssetCount = m08.assets.length;
  window.__zeroHour.m08MeshCount = m08.meshCount;
  window.__zeroHour.m08TriangleCount = m08.triangleCount;
  window.__zeroHour.m08ModuleCount = m08.moduleCount;
  window.__zeroHour.m08YUpValid = m08.coordinateSystemYUp;
  window.__zeroHour.m08MaterialCount = m08.materialCount;
  window.__zeroHour.m08VertexLightingReady = m08.vertexColorMeshCount === m08.meshCount;
  window.__zeroHour.m08VertexColorMeshCount = m08.vertexColorMeshCount;
  window.__zeroHour.m08VertexColorVertexCount = m08.vertexColorVertexCount;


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
    if (material.albedoColor && material.albedoColor.scaleInPlace) material.albedoColor.scaleInPlace(1.34);
    if (material.metallic !== undefined) material.metallic = Math.min(material.metallic, 0.48);
    if (material.roughness !== undefined) material.roughness = Math.max(material.roughness, 0.62);
    if (material.directIntensity !== undefined) material.directIntensity = 1.18;
    if (material.environmentIntensity !== undefined) material.environmentIntensity = 0.08;
    if (material.freeze) material.freeze();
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

  // Import two artist-authored CC0 models using simple materials for the WebGL 1 renderer.
  let m06;
  try {
    m06 = await loadM06HeroAssets(scene);
  } catch (error) {
    throw new Error('M0.6 artist asset import failed: ' + (error && error.message ? error.message : error));
  }
  window.__zeroHour.heroAssetsLoaded = true;
  window.__zeroHour.heroAssetCount = m06.assets.length;
  window.__zeroHour.heroTriangleCount = m06.triangleCount;
  window.__zeroHour.heroAssets = m06.assets;

  // M0.7 adds a curated, CC0 industrial set without changing the movement or collision model.
  let m07;
  try {
    m07 = await loadM07EnvironmentAssets(scene);
  } catch (error) {
    throw new Error('M0.7 environment asset import failed: ' + (error && error.message ? error.message : error));
  }
  window.__zeroHour.m07AssetsLoaded = true;
  window.__zeroHour.m07AssetCount = m07.assets.length;
  window.__zeroHour.m07TriangleCount = m07.triangleCount;
  window.__zeroHour.m07Assets = m07.assets;
  const collisionBounds = [...m06.collisionBounds, ...m07.collisionBounds];
  window.__zeroHour.collisionObstacleCount = collisionBounds.length;
  window.__zeroHour.collisionSystemReady = true;
  window.__zeroHour.assetLoadMs = performance.now() - assetLoadStartedAt;

  const input = new InputController({ sensitivity: 0.0025 });
  const sessionQuery = new URLSearchParams(window.location.search);
  const requestedSmokeDuration = Number(sessionQuery.get('session-ms')) || 3200;
  const sessionDurationMs = sessionQuery.get('ci-smoke') === '1'
    ? Math.max(1000, Math.min(8000, requestedSmokeDuration))
    : 90000;
  const session = new BeaconSession(sessionDurationMs, 100);
  const state = {
    playing: false,
    paused: false,
    lastScan: -1000,
    lastFrame: performance.now(),
    fpsStart: performance.now(),
    frameCount: 0,
    frameSamples: [],
    toastUntil: 0,
    lastSessionHud: 0
  };
  const beaconPositions = [
    [-5.7, 1.55, -8.4], [0, 1.9, -11], [5.7, 1.55, -8.4],
    [-9, 1.5, -1.2], [9, 1.5, -1.2], [0, 1.55, -2.2]
  ];
  const beaconMaterial = new BABYLON.StandardMaterial('beacon-amber', scene);
  beaconMaterial.diffuseColor = new BABYLON.Color3(0.72, 0.38, 0.12);
  beaconMaterial.emissiveColor = new BABYLON.Color3(0.15, 0.055, 0.012);
  beaconMaterial.specularColor = new BABYLON.Color3(0.52, 0.34, 0.14);
  beaconMaterial.specularPower = 56;
  const beaconHaloMaterial = new BABYLON.StandardMaterial('beacon-ring', scene);
  beaconHaloMaterial.diffuseColor = new BABYLON.Color3(0.22, 0.72, 0.60);
  beaconHaloMaterial.emissiveColor = new BABYLON.Color3(0.10, 0.42, 0.34);
  beaconHaloMaterial.specularColor = new BABYLON.Color3(0.20, 0.38, 0.33);
  beaconHaloMaterial.specularPower = 44;
  const beacons = beaconPositions.map((p, i) => {
    const mesh = BABYLON.MeshBuilder.CreatePolyhedron('beacon-' + i, { type: 2, size: 0.38 }, scene);
    mesh.position.set(p[0], p[1], p[2]);
    mesh.material = beaconMaterial;
    mesh.isPickable = false;
    const ring = BABYLON.MeshBuilder.CreateTorus('beacon-ring-' + i, { diameter: 0.96, thickness: 0.032, tessellation: 16 }, scene);
    // Rotate Babylon's default XZ torus into a vertical ring around the beacon.
    ring.position.set(p[0], p[1], p[2]);
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = 0.14;
    ring.material = beaconHaloMaterial;
    ring.isPickable = false;
    return { x: p[0], y: p[1], z: p[2], active: true, respawn: 0, phase: i * 0.9, mesh, ring };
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
      environmentVertexColorMeshCount: window.__zeroHour.m08VertexColorMeshCount || 0,
      environmentVertexColorVertexCount: window.__zeroHour.m08VertexColorVertexCount || 0,
      environmentVertexColorBytes: (window.__zeroHour.m08VertexColorVertexCount || 0) * 16,
      environmentLightingMode: 'static vertex-colour variation',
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
  window.__zeroHour.sessionSystemReady = true;
  window.__zeroHour.sessionSnapshot = () => session.snapshot(performance.now());
  window.__zeroHour.signalScannerVisible = () => signalScanner.isVisible();
  window.__zeroHour.beaconNavigationReady = true;
  window.__zeroHour.beaconNavigationSnapshot = () => getBeaconNavigation(
    { x: camera.position.x, z: camera.position.z },
    input.yaw,
    beacons
  );
  window.__zeroHour.profile = collectRuntimeSceneProfile();

  function updateResolution() {
    const rect = canvas.getBoundingClientRect();
    const outWidth = Math.max(1, Math.round(rect.width || innerWidth));
    const outHeight = Math.max(1, Math.round(rect.height || innerHeight));
    $('resolution-readout').textContent = 'OUT ' + outWidth + '×' + outHeight + ' / GPU ' + engine.getRenderWidth() + '×' + engine.getRenderHeight();
  }
  function occupied(x, z) {
    // Respect the hall perimeter and transformed bounds of floor-mounted imported machinery.
    return canOccupyXZ(x, z, collisionBounds);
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
  function formatSessionTime(milliseconds) {
    const secondsTotal = Math.max(0, Math.ceil(milliseconds / 1000));
    return String(Math.floor(secondsTotal / 60)).padStart(2, '0') + ':' +
      String(secondsTotal % 60).padStart(2, '0');
  }
  function updateSessionHud(now) {
    const snapshot = session.snapshot(now);
    const navigation = getBeaconNavigation(
      { x: camera.position.x, z: camera.position.z },
      input.yaw,
      beacons
    );
    $('session-time').textContent = 'TIME ' + formatSessionTime(snapshot.remainingMs);
    $('score').textContent = String(snapshot.score).padStart(4, '0');
    $('beacons-left').textContent = snapshot.confirmed + ' / ' + beacons.length + ' VERIFIED';
    $('beacon-direction').textContent = navigation.arrow + ' ' + navigation.sector;
    $('beacon-distance').textContent = navigation.distanceLabel;
    state.lastSessionHud = now;
    return snapshot;
  }
  function resetBeacons() {
    for (const beacon of beacons) {
      beacon.active = true;
      beacon.respawn = 0;
      beacon.mesh.isVisible = true;
      beacon.ring.isVisible = true;
    }
    beaconCount();
  }
  function finishSession() {
    state.playing = false;
    state.paused = false;
    input.clear();
    signalScanner.setVisible(false);
    pausePanel.classList.add('hidden');
    resultsPanel.classList.remove('hidden');
    const snapshot = session.snapshot(performance.now());
    $('result-score').textContent = String(snapshot.score).padStart(4, '0');
    $('result-confirmed').textContent = String(snapshot.confirmed);
    $('result-scans').textContent = String(snapshot.scans);
    $('result-rate').textContent = snapshot.scanRate + '%';
    $('session-time').textContent = 'TIME 00:00';
    window.__zeroHour.completedSession = snapshot;
    if (document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
    updateInput();
  }
  if (viewParameters.get('ci-smoke') === '1') {
    // Headless dump-dom can suspend requestAnimationFrame. This deterministic hook
    // expires the already-resumed CI session so UI completion can still be asserted.
    window.__zeroHour.completeSessionForSmoke = () => {
      if (!session.active || session.paused || !Number.isFinite(session.endsAt)) return false;
      if (!session.tick(session.endsAt)) return false;
      finishSession();
      return true;
    };
  }
  function beaconCount() {
    updateSessionHud(performance.now());
  }
  function scanBeacon(now) {
    if (!state.playing || state.paused || now - state.lastScan < 350) return;
    if (session.tick(now)) {
      finishSession();
      return;
    }
    state.lastScan = now;
    signalScanner.sweep(now);
    const origin = [camera.position.x, camera.position.y, camera.position.z];
    const cp = Math.cos(input.pitch);
    const dir = [Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    let hit = null;
    let best = Infinity;
    for (const beacon of beacons) {
      if (!beacon.active) continue;
      const to = [beacon.x - origin[0], beacon.y - origin[1], beacon.z - origin[2]];
      const along = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
      if (along <= 0 || along > 28) continue;
      const distanceSquared = to[0] * to[0] + to[1] * to[1] + to[2] * to[2];
      const perpendicularSquared = Math.max(0, distanceSquared - along * along);
      if (perpendicularSquared <= 0.56 * 0.56 && along < best) {
        hit = beacon;
        best = along;
      }
    }
    session.recordScan(Boolean(hit));
    if (hit) {
      hit.active = false;
      hit.respawn = now + 2100;
      hit.mesh.isVisible = false;
      hit.ring.isVisible = false;
      say('BEACON VERIFIED  +100', 650);
      $('hit-marker').classList.remove('show');
      void $('hit-marker').offsetWidth;
      $('hit-marker').classList.add('show');
    } else {
      say('SWEEP COMPLETE · NO BEACON LOCK', 500);
    }
    beaconCount();
    updateSessionHud(now);
  }
  function updateInput() {
    $('input-readout').textContent = 'INPUT: ' + (input.pointerLocked ? 'POINTER LOCK' : input.rightMouseDown ? 'RMB FALLBACK' : 'RMB LOOK READY');
  }
  function requestLock() {
    if (previewMode || viewParameters.get('ci-smoke') === '1') return;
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
    const now = performance.now();
    session.start(now);
    resetBeacons();
    state.playing = true;
    state.paused = false;
    state.lastScan = -1000;
    state.lastFrame = now;
    state.lastSessionHud = 0;
    signalScanner.setVisible(true);
    menu.classList.add('hidden');
    pausePanel.classList.add('hidden');
    resultsPanel.classList.add('hidden');
    window.__zeroHour.sessionStartSnapshot = session.snapshot(now);
    window.__zeroHour.pauseSnapshot = null;
    updateSessionHud(now);
    canvas.focus();
    requestLock();
  }
  function pause(message) {
    if (!state.playing || state.paused) {
      input.clear();
      return;
    }
    const now = performance.now();
    if (!session.pause(now)) {
      if (session.snapshot(now).completed) finishSession();
      return;
    }
    state.paused = true;
    input.clear();
    signalScanner.setVisible(false);
    pausePanel.classList.remove('hidden');
    const copy = pausePanel.querySelector('.panel-copy');
    if (copy) copy.textContent = message + '. Survey clock is paused.';
    window.__zeroHour.pauseSnapshot = session.snapshot(now);
    if (document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
    updateSessionHud(now);
    updateInput();
  }
  function resume() {
    if (!state.playing || !session.resume(performance.now())) return;
    state.paused = false;
    signalScanner.setVisible(true);
    pausePanel.classList.add('hidden');
    canvas.focus();
    requestLock();
  }

  startButton.addEventListener('click', start);
  resumeButton.addEventListener('click', resume);
  restartButton.addEventListener('click', start);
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
  canvas.addEventListener('mousedown', event => { if (event.button === 0) scanBeacon(performance.now()); });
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
    if (state.playing && !state.paused) {
      if (session.tick(now)) finishSession();
      if (state.playing) move(dt);
    }
    signalScanner.update(now, state.playing && !state.paused);
    const pitchCos = Math.cos(input.pitch);
    const lookDirection = new BABYLON.Vector3(
      Math.sin(input.yaw) * pitchCos,
      Math.sin(input.pitch),
      -Math.cos(input.yaw) * pitchCos
    );
    camera.setTarget(camera.position.add(lookDirection));
    for (const beacon of beacons) {
      if (!beacon.active && now >= beacon.respawn) {
        beacon.active = true;
        beacon.mesh.isVisible = true;
        beacon.ring.isVisible = true;
        beaconCount();
      }
      if (beacon.active) {
        beacon.mesh.position.y = beacon.y + Math.sin(now * 0.0017 + beacon.phase) * 0.11;
        beacon.mesh.rotation.y += dt * 0.52;
        beacon.mesh.rotation.x = Math.sin(now * 0.0007 + beacon.phase) * 0.10;
        beacon.ring.rotation.y = now * 0.00042 + beacon.phase;
      }
    }
    if (state.playing && !state.paused && now - state.lastSessionHud >= 200) updateSessionHud(now);
    if (now - state.lastScan > 350) $('scan-status-fill')?.style && ($('scan-status-fill').style.transform = 'scaleX(1)');
    if (now > state.toastUntil) toast.textContent = '';
    scene.render();
    window.__zeroHour.renderFrames++;
    state.frameCount++;
    const profile = window.__zeroHour.profile;
    if (profile) {
      profile.drawCallsLastFrame = sceneInstrumentation.drawCallsCounter.current;
      profile.activeMeshesLastFrame = scene.getActiveMeshes().length;
      profile.frameTimeMsLast = frameElapsedMs;
      profile.frameTimeMsAverage = sceneInstrumentation.frameTimeCounter.lastSecAverage || 0;
      profile.renderTimeMsAverage = sceneInstrumentation.renderTimeCounter.lastSecAverage || 0;
    }
    if (now - state.fpsStart >= 700) {
      const measuredFps = state.frameCount > 0 ? Math.round(state.frameCount * 1000 / (now - state.fpsStart)) : 0;
      $('fps-readout').textContent = measuredFps > 0 ? 'FPS ' + measuredFps : 'FPS --';
      if (profile) {
        profile.frameIntervalMsP50 = percentile(state.frameSamples, 0.50);
        profile.frameIntervalMsP95 = percentile(state.frameSamples, 0.95);
      }
      state.frameCount = 0;
      state.fpsStart = now;
    }
  });

  beaconCount();
  updateSessionHud(performance.now());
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