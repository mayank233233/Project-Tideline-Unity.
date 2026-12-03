import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const port = 18080 + Math.floor(Math.random() * 1000);
const baseUrl = 'http://127.0.0.1:' + port;
let server;

test('static server responds with Babylon.js, the glTF environment and health endpoint', async t => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  server.stderr.on('data', chunk => { stderr += chunk.toString(); });
  t.after(async () => {
    if (!server) return;
    if (server.exitCode !== null || server.signalCode !== null) return;
    await new Promise(resolve => {
      const forceTimer = setTimeout(() => server.kill('SIGKILL'), 700);
      forceTimer.unref();
      server.once('exit', () => { clearTimeout(forceTimer); resolve(); });
      server.kill('SIGTERM');
    });
  });

  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(baseUrl + '/healthz', { signal: AbortSignal.timeout(400) });
      if (response.ok) { ready = true; break; }
    } catch { /* server is still starting */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, 'server did not start: ' + stderr);

  const health = await fetch(baseUrl + '/healthz');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).renderer, 'Babylon.js WebGL 1');

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /BABYLON\.JS/i);

  const engine = await fetch(baseUrl + '/vendor/babylon.js');
  assert.equal(engine.status, 200, 'Babylon.js core must be installed');
  assert.match(engine.headers.get('content-type') || '', /javascript/);
  assert.match(await engine.text(), /BABYLON/);

  const loader = await fetch(baseUrl + '/vendor/babylonjs.loaders.js');
  assert.equal(loader.status, 200, 'Babylon.js glTF loader must be installed');
  assert.match(loader.headers.get('content-type') || '', /javascript/);

  const environment = await fetch(baseUrl + '/assets/training-bay.gltf');
  assert.equal(environment.status, 200);
  assert.match(environment.headers.get('content-type') || '', /model\/gltf\+json/);
  const model = await environment.json();
  assert.equal(model.asset.version, '2.0');
  assert.ok(model.meshes.length >= 6);
  assert.ok(model.materials.length >= 6);


  const props = await fetch(baseUrl + '/assets/training-bay-props.gltf');
  assert.equal(props.status, 200);
  assert.ok((props.headers.get('content-type') || '').includes('model/gltf+json'));
  const propPack = await props.json();
  assert.equal(propPack.asset.version, '2.0');
  assert.ok(propPack.nodes.length >= 10);
  assert.ok(propPack.nodes.some(node => node.name.includes('Ventilation') && node.translation[2] < -2));
  assert.ok(propPack.nodes.some(node => node.name.includes('Pressure pump') && Math.abs(node.translation[0]) < 10));
  assert.ok(propPack.meshes.length >= 5);
  const propVertexCount = propPack.meshes.flatMap(mesh => mesh.primitives).reduce((total, primitive) => total + propPack.accessors[primitive.attributes.POSITION].count, 0);
  assert.ok(propVertexCount > 12000, 'industrial assemblies must contain authored mesh detail, not only placeholder primitives');
  assert.ok(propPack.materials.length >= 5);
  assert.equal(propPack.images.length, 3);
  assert.ok(propPack.images.every(image => image.uri.startsWith('data:image/png;base64,')));
  assert.ok(propPack.materials.every(material =>
    material.pbrMetallicRoughness.baseColorTexture &&
    material.pbrMetallicRoughness.metallicRoughnessTexture &&
    material.normalTexture
  ));

  const surfaceMaps = [
    'concrete-albedo.svg','floor-albedo.svg','metal-albedo.svg','painted-metal-albedo.svg',
    'rubber-albedo.svg','warning-albedo.svg','signal-albedo.svg','dark-metal-albedo.svg'
  ];
  for (const file of surfaceMaps) {
    const response = await fetch(baseUrl + '/assets/textures/' + file);
    assert.equal(response.status, 200, 'missing authored surface map: ' + file);
    assert.equal((response.headers.get('content-type') || '').split(';')[0], 'image/svg+xml');
    assert.ok((await response.text()).includes('<svg'));
  }

  const m06Response = await fetch(baseUrl + '/assets/m06/manifest.json');
  assert.equal(m06Response.status, 200, 'M0.6 artist asset manifest must be served');
  const m06 = await m06Response.json();
  assert.equal(m06.license, 'CC0 1.0');
  assert.equal(m06.assets.length, 2);
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  assert.deepEqual(m06.assets.map(asset => asset.placement.position), [[-3.5, 0, 0], [3.5, 0, 0]]);

  for (const asset of m06.assets) {
    assert.ok(asset.slug && asset.gltfFile && asset.sourceUrl);
    const gltfResponse = await fetch(baseUrl + '/assets/m06/' + asset.gltfFile);
    assert.equal(gltfResponse.status, 200, 'missing artist-authored glTF: ' + asset.slug);
    const gltf = await gltfResponse.json();
    assert.equal(gltf.asset.version, '2.0');
    assert.ok(gltf.meshes.length > 0);
    assert.ok(gltf.materials.every(material =>
      !material.normalTexture &&
      !material.occlusionTexture &&
      !material.pbrMetallicRoughness.metallicRoughnessTexture
    ), 'runtime export should retain the lightweight WebGL 1 material profile');
    const blendPath = path.join(projectRoot, 'source-assets', 'polyhaven', asset.slug, asset.slug + '.blend');
    const blendHeader = readFileSync(blendPath).subarray(0, 7).toString('ascii');
    assert.equal(blendHeader, 'BLENDER', 'original Blender source must be retained: ' + asset.slug);
  }

  const m07Response = await fetch(baseUrl + '/assets/m07/manifest.json');
  assert.equal(m07Response.status, 200, 'M0.7 artist asset manifest must be served');
  const m07 = await m07Response.json();
  assert.equal(m07.license, 'CC0 1.0');
  assert.equal(m07.assets.length, 7);
  assert.deepEqual(m07.assets.map(asset => asset.slug).sort(), [
    'concrete_road_barrier_02', 'fire_alarm', 'modular_airduct_circular_01',
    'security_light', 'steel_frame_shelves_01', 'steel_frame_shelves_02', 'utility_box_02'
  ]);
  const ductPlacement = m07.assets.find(asset => asset.slug === 'modular_airduct_circular_01').placement;
  assert.deepEqual(ductPlacement.position, [0, 3.0, -11.25]);
  assert.equal(ductPlacement.scale, 0.65);
  assert.equal(ductPlacement.floorAlign, false);
  let m07TriangleCount = 0;
  for (const asset of m07.assets) {
    assert.ok(asset.author && asset.sourceUrl && asset.license === 'CC0 1.0 Universal');
    const gltfResponse = await fetch(baseUrl + '/assets/m07/' + asset.gltfFile);
    assert.equal(gltfResponse.status, 200, 'missing M0.7 glTF asset: ' + asset.slug);
    const gltf = await gltfResponse.json();
    assert.equal(gltf.asset.version, '2.0');
    assert.ok(gltf.meshes.length > 0);
    assert.ok(gltf.materials.length > 0);
    assert.ok(gltf.materials.every(material =>
      !material.normalTexture &&
      !material.occlusionTexture &&
      !material.pbrMetallicRoughness.metallicRoughnessTexture
    ), 'M0.7 runtime exports must use the simple WebGL 1 material profile');
    const meshTriangles = gltf.meshes.map(mesh => mesh.primitives.reduce((sum, primitive) => {
      const accessor = gltf.accessors[primitive.indices ?? primitive.attributes.POSITION];
      return sum + Math.floor(accessor.count / 3);
    }, 0));
    const instances = new Array(gltf.meshes.length).fill(0);
    for (const node of gltf.nodes || []) if (Number.isInteger(node.mesh)) instances[node.mesh]++;
    m07TriangleCount += meshTriangles.reduce((sum, count, index) => sum + count * instances[index], 0);
    const blendPath = path.join(projectRoot, 'source-assets', 'polyhaven', 'm07', asset.slug, asset.slug + '.blend');
    assert.equal(readFileSync(blendPath).subarray(0, 7).toString('ascii'), 'BLENDER');
    for (const dependency of [...(gltf.buffers || []), ...(gltf.images || [])]) {
      if (!dependency.uri || dependency.uri.startsWith('data:')) continue;
      const encoded = dependency.uri.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(baseUrl + '/assets/m07/' + asset.slug + '/' + encoded);
      assert.equal(response.status, 200, 'missing M0.7 asset dependency: ' + asset.slug + '/' + dependency.uri);
    }
  }
  assert.ok(m07TriangleCount <= 65000, 'M0.7 artist assets must remain within the 65K runtime triangle budget');

  const script = await fetch(baseUrl + '/js/input.js');
  assert.equal(script.status, 200);
  assert.match(await script.text(), /class InputController/);

  const missing = await fetch(baseUrl + '/not-found');
  assert.equal(missing.status, 404);
  const post = await fetch(baseUrl, { method: 'POST' });
  assert.equal(post.status, 405);
  const traversal = await fetch(baseUrl + '/%2e%2e/server.js');
  assert.ok([403, 404].includes(traversal.status));
});