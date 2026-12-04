import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PROFILE_PATH = path.join(ROOT, 'docs', 'M0.8_SCENE_PROFILE.json');
const BASE_GLTFS = [
  'assets/training-bay-props.gltf'
];

function imageDimensions(uri, baseDirectory) {
  let bytes;
  let extension = '';
  if (uri.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(uri);
    if (!match) return null;
    extension = match[1].split('/')[1] || '';
    bytes = Buffer.from(match[2], 'base64');
  } else {
    const target = path.resolve(baseDirectory, decodeURIComponent(uri));
    if (!target.startsWith(baseDirectory + path.sep) || !existsSync(target)) return null;
    bytes = readFileSync(target);
    extension = path.extname(target).slice(1).toLowerCase();
  }

  if (bytes.length >= 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), format: 'png' };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset++; continue; }
      const marker = bytes[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 7 >= bytes.length) break;
      const length = bytes.readUInt16BE(offset);
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3), format: 'jpeg' };
      }
      if (length < 2) break;
      offset += length;
    }
  }
  if (extension === 'svg' || bytes.subarray(0, 256).toString('utf8').includes('<svg')) {
    const svg = bytes.toString('utf8');
    const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] || '';
    const width = /\bwidth=["']([0-9.]+)/i.exec(tag);
    const height = /\bheight=["']([0-9.]+)/i.exec(tag);
    const viewBox = /\bviewBox=["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)/i.exec(tag);
    return {
      width: width ? Number(width[1]) : (viewBox ? Number(viewBox[1]) : 0),
      height: height ? Number(height[1]) : (viewBox ? Number(viewBox[2]) : 0),
      format: 'svg'
    };
  }
  return null;
}

function inspectGltf(relativePath) {
  const gltfPath = path.join(PUBLIC, relativePath);
  const directory = path.dirname(gltfPath);
  const gltf = JSON.parse(readFileSync(gltfPath, 'utf8'));
  if (gltf.asset?.version !== '2.0') throw new Error('Not glTF 2.0: ' + relativePath);

  const accessors = gltf.accessors || [];
  const meshStats = (gltf.meshes || []).map(mesh => {
    let triangles = 0;
    let primitives = 0;
    for (const primitive of mesh.primitives || []) {
      if ((primitive.mode ?? 4) !== 4) continue;
      const indexAccessor = primitive.indices === undefined ? null : accessors[primitive.indices];
      const positionAccessor = accessors[primitive.attributes?.POSITION];
      const count = indexAccessor?.count ?? positionAccessor?.count ?? 0;
      triangles += Math.floor(count / 3);
      primitives++;
    }
    return { triangles, primitives };
  });
  const meshInstances = new Array(meshStats.length).fill(0);
  for (const node of gltf.nodes || []) {
    if (Number.isInteger(node.mesh) && node.mesh >= 0 && node.mesh < meshInstances.length) {
      meshInstances[node.mesh]++;
    }
  }
  const instanceCount = meshInstances.reduce((sum, count) => sum + count, 0);
  let triangles = 0;
  let drawCalls = 0;
  for (let index = 0; index < meshStats.length; index++) {
    const instances = meshInstances[index];
    triangles += meshStats[index].triangles * instances;
    drawCalls += meshStats[index].primitives * instances;
  }

  const textureIndices = new Set();
  for (const material of gltf.materials || []) {
    const pbr = material.pbrMetallicRoughness || {};
    for (const slot of [
      pbr.baseColorTexture, pbr.metallicRoughnessTexture,
      material.normalTexture, material.occlusionTexture, material.emissiveTexture
    ]) {
      if (Number.isInteger(slot?.index)) textureIndices.add(slot.index);
    }
  }
  const imageIndices = new Set();
  for (const index of textureIndices) {
    const source = gltf.textures?.[index]?.source;
    if (Number.isInteger(source)) imageIndices.add(source);
  }
  let textureBytes = 0;
  const imageStats = [];
  for (const index of imageIndices) {
    const image = gltf.images?.[index];
    if (!image?.uri) continue;
    const dimensions = imageDimensions(image.uri, directory);
    if (!dimensions) continue;
    const bytes = dimensions.width * dimensions.height * 4;
    textureBytes += bytes;
    imageStats.push({ name: image.name || image.uri.split('/').pop(), ...dimensions, rgba8Bytes: bytes });
  }

  const bufferBytes = (gltf.buffers || []).reduce((sum, buffer) => {
    if (buffer.uri?.startsWith('data:')) {
      const base64 = buffer.uri.slice(buffer.uri.indexOf(',') + 1);
      return sum + Buffer.from(base64, 'base64').length;
    }
    if (buffer.uri) {
      const target = path.resolve(directory, decodeURIComponent(buffer.uri));
      return sum + (target.startsWith(directory + path.sep) && existsSync(target) ? statSync(target).size : 0);
    }
    return sum + Number(buffer.byteLength || 0);
  }, 0);

  return {
    file: relativePath,
    meshRecords: (gltf.meshes || []).length,
    meshInstances: instanceCount,
    nodeCount: (gltf.nodes || []).length,
    primitiveDrawCalls: drawCalls,
    triangleCount: triangles,
    materialDefinitions: (gltf.materials || []).length,
    referencedImages: imageStats.length,
    rgba8TextureBytesEstimate: textureBytes,
    geometryBufferBytes: bufferBytes,
    images: imageStats
  };
}

function validateM08CoordinateSystem(relativePath) {
  const gltf = JSON.parse(readFileSync(path.join(PUBLIC, relativePath), 'utf8'));
  const floor = (gltf.meshes || []).find(mesh => mesh.name === 'M08_Floor_mesh');
  const primitive = floor?.primitives?.find(item => Number.isInteger(item.attributes?.POSITION));
  const accessor = primitive ? gltf.accessors?.[primitive.attributes.POSITION] : null;
  const minimum = accessor?.min;
  const maximum = accessor?.max;
  if (!Array.isArray(minimum) || !Array.isArray(maximum) || minimum.length !== 3 || maximum.length !== 3) {
    throw new Error('M0.8 Y-up validation failed: floor bounds are missing.');
  }
  const spans = maximum.map((value, index) => value - minimum[index]);
  if (spans[0] < 24 || spans[1] > 0.5 || spans[2] < 24) {
    throw new Error('M0.8 Y-up validation failed: floor must span X/Z and remain thin on Y; got ' + spans.join(', '));
  }
  return { upAxis: 'Y', floorSpans: spans, floorBounds: { min: minimum, max: maximum } };
}

function sum(records, field) {
  return records.reduce((total, record) => total + Number(record[field] || 0), 0);
}

export function buildProfile() {
  const baseRecords = BASE_GLTFS.map(inspectGltf);
  const m06Manifest = JSON.parse(readFileSync(path.join(PUBLIC, 'assets/m06/manifest.json'), 'utf8'));
  const m06Records = m06Manifest.assets.map(asset => inspectGltf('assets/m06/' + asset.gltfFile));
  const m07Manifest = JSON.parse(readFileSync(path.join(PUBLIC, 'assets/m07/manifest.json'), 'utf8'));
  const m07Records = m07Manifest.assets.map(asset => inspectGltf('assets/m07/' + asset.gltfFile));
  const m08Manifest = JSON.parse(readFileSync(path.join(PUBLIC, 'assets/m08/manifest.json'), 'utf8'));
  if (m08Manifest.milestone !== 'M0.8' || !Array.isArray(m08Manifest.assets) || m08Manifest.assets.length !== 1) {
    throw new Error('M0.8 manifest must describe exactly one industrial service hall.');
  }
  if (m08Manifest.coordinateSystem !== 'Y-up') {
    throw new Error('M0.8 manifest must explicitly declare the Y-up runtime coordinate system.');
  }
  const m08Records = m08Manifest.assets.map(asset => inspectGltf('assets/m08/' + asset.gltfFile));
  const m08CoordinateSystem = validateM08CoordinateSystem('assets/m08/' + m08Manifest.assets[0].gltfFile);

  const surfaceMapNames = [
    'concrete-albedo.svg','floor-albedo.svg','metal-albedo.svg','painted-metal-albedo.svg',
    'rubber-albedo.svg','warning-albedo.svg','signal-albedo.svg','dark-metal-albedo.svg'
  ];
  const surfaceMaps = surfaceMapNames.map(name => {
    const relative = 'assets/textures/' + name;
    const dimensions = imageDimensions('./' + name, path.join(PUBLIC, 'assets/textures'));
    return { file: relative, ...dimensions, rgba8BytesEstimate: dimensions.width * dimensions.height * 4 };
  });
  const mapBytes = sum(surfaceMaps, 'rgba8BytesEstimate');

  const aggregate = records => ({
    meshRecords: sum(records, 'meshRecords'),
    meshInstances: sum(records, 'meshInstances'),
    primitiveDrawCalls: sum(records, 'primitiveDrawCalls'),
    triangleCount: sum(records, 'triangleCount'),
    materialDefinitions: sum(records, 'materialDefinitions'),
    referencedImages: sum(records, 'referencedImages'),
    rgba8TextureBytesEstimate: sum(records, 'rgba8TextureBytesEstimate')
  });

  const baselineRecords = [...baseRecords, ...m06Records];
  const baseline = aggregate(baselineRecords);
  baseline.rgba8TextureBytesEstimate += mapBytes;
  const m07 = aggregate(m07Records);
  const m08 = aggregate(m08Records);
  const combined = aggregate([...baselineRecords, ...m07Records, ...m08Records]);
  combined.rgba8TextureBytesEstimate += mapBytes;

  return {
    schemaVersion: 1,
    profileType: 'static-glTF-asset-profile',
    textureEstimate: 'RGBA8 base-level allocation; driver padding, mipmaps and material duplication are not included',
    baselineM06: { ...baseline, assets: baselineRecords, surfaceMaps },
    addedM07: { ...m07, assets: m07Records },
    addedM08: { ...m08, coordinateSystem: m08CoordinateSystem, assets: m08Records },
    combined: {
      ...combined,
      assets: [...baselineRecords, ...m07Records, ...m08Records],
      sceneMaterialsAreRuntimeDeduplicated: false
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const profile = buildProfile();
  const output = JSON.stringify(profile, null, 2) + '\n';
  if (process.argv.includes('--write')) {
    mkdirSync(path.dirname(PROFILE_PATH), { recursive: true });
    writeFileSync(PROFILE_PATH, output);
  }
  process.stdout.write(output);
  if (profile.addedM07.triangleCount > 65000) {
    throw new Error('M0.7 runtime triangle budget exceeded: ' + profile.addedM07.triangleCount);
  }
  if (profile.addedM08.triangleCount < 1000 || profile.addedM08.triangleCount > 40000) {
    throw new Error('M0.8 industrial environment triangle budget exceeded: ' + profile.addedM08.triangleCount);
  }
  if (profile.addedM08.primitiveDrawCalls < 6 || profile.addedM08.primitiveDrawCalls > 8) {
    throw new Error('M0.8 industrial environment draw-call budget exceeded: ' + profile.addedM08.primitiveDrawCalls);
  }
  if (profile.addedM08.referencedImages !== 0) {
    throw new Error('M0.8 must reuse the shared SVG surface maps instead of embedding image assets.');
  }
}
