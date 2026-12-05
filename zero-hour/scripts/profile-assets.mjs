import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PROFILE_PATH_M08 = path.join(ROOT, 'docs', 'M0.8_SCENE_PROFILE.json');
const PROFILE_PATH_M09 = path.join(ROOT, 'docs', 'M0.9_SCENE_PROFILE.json');
const BASE_GLTFS = [
  'assets/training-bay.gltf',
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
  const m08Records = m08Manifest.assets.map(asset => inspectGltf('assets/m08/' + asset.gltfFile));
  const m09Manifest = JSON.parse(readFileSync(path.join(PUBLIC, 'assets/m09/manifest.json'), 'utf8'));
  const m09Records = m09Manifest.assets.map(asset => inspectGltf('assets/m09/' + asset.gltfFile));
  const m09AtlasDimensions = imageDimensions('./industrial_atlas.svg', path.join(PUBLIC, 'assets/m09/textures'));
  if (!m09AtlasDimensions || m09AtlasDimensions.width !== 1024 || m09AtlasDimensions.height !== 512) {
    throw new Error('M0.9 shared atlas must be a valid 1024x512 SVG.');
  }
  const m09Atlas = [{ file: 'assets/m09/textures/industrial_atlas.svg', ...m09AtlasDimensions,
    rgba8BytesEstimate: m09AtlasDimensions.width * m09AtlasDimensions.height * 4 }];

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
    rgba8TextureBytesEstimate: sum(records, 'rgba8TextureBytesEstimate'),
    geometryBufferBytes: sum(records, 'geometryBufferBytes')
  });

  // Exact M0.7 baseline: legacy environment, detailed prop pack, M0.6 heroes and seven M0.7 assets.
  const baselineRecords = [...baseRecords, ...m06Records, ...m07Records];
  const baselineM07 = aggregate(baselineRecords);
  baselineM07.rgba8TextureBytesEstimate += mapBytes;
  baselineM07.referencedImages += surfaceMaps.length;
  baselineM07.textureCount = baselineM07.referencedImages;
  baselineM07.assets = baselineRecords;
  baselineM07.surfaceMaps = surfaceMaps;

  // M0.8 runtime: one original Blender-authored glTF scene and the same eight shared surface maps.
  const runtimeM08 = aggregate(m08Records);
  runtimeM08.rgba8TextureBytesEstimate += mapBytes;
  runtimeM08.referencedImages += surfaceMaps.length;
  runtimeM08.textureCount = runtimeM08.referencedImages;
  runtimeM08.assets = m08Records;
  runtimeM08.surfaceMaps = surfaceMaps;

  const runtimeM09 = aggregate(m09Records);
  runtimeM09.rgba8TextureBytesEstimate += sum(m09Atlas, 'rgba8BytesEstimate');
  runtimeM09.referencedImages = 1;
  runtimeM09.textureCount = 1;
  runtimeM09.assets = m09Records;
  runtimeM09.surfaceMaps = m09Atlas;
  runtimeM09.atlasDimensions = [1024, 512];

  const reduction = (before, after) => before > 0 ? Number(((before - after) / before * 100).toFixed(2)) : 0;
  return {
    schemaVersion: 3,
    profileType: 'm0.9-static-glTF-visual-scene-comparison',
    textureEstimate: 'RGBA8 base-level estimate; runtime browser profiling separately adds an estimated mip-chain. Actual driver allocation may differ.',
    baselineM07,
    runtimeM08,
    runtimeM09,
    m09VsM08: {
      triangleChange: runtimeM09.triangleCount - runtimeM08.triangleCount,
      meshInstanceChange: runtimeM09.meshInstances - runtimeM08.meshInstances,
      primitiveSubmissionChange: runtimeM09.primitiveDrawCalls - runtimeM08.primitiveDrawCalls,
      materialDefinitionChange: runtimeM09.materialDefinitions - runtimeM08.materialDefinitions,
      rgba8TextureEstimateChange: runtimeM09.rgba8TextureBytesEstimate - runtimeM08.rgba8TextureBytesEstimate,
      note: 'Static asset counts only; no claim of physical-GPU frame rate or visual acceptance.'
    },
    improvement: {
      triangleReductionPercent: reduction(baselineM07.triangleCount, runtimeM08.triangleCount),
      meshInstanceReductionPercent: reduction(baselineM07.meshInstances, runtimeM08.meshInstances),
      primitiveSubmissionReductionPercent: reduction(baselineM07.primitiveDrawCalls, runtimeM08.primitiveDrawCalls),
      materialDefinitionReductionPercent: reduction(baselineM07.materialDefinitions, runtimeM08.materialDefinitions),
      rgba8TextureEstimateReductionPercent: reduction(baselineM07.rgba8TextureBytesEstimate, runtimeM08.rgba8TextureBytesEstimate)
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const profile = buildProfile();
  const output = JSON.stringify(profile, null, 2) + '\n';
  if (process.argv.includes('--write')) {
    mkdirSync(path.dirname(PROFILE_PATH_M08), { recursive: true });
    const m08Only = {
      schemaVersion: 2,
      profileType: 'm0.8-static-glTF-runtime-comparison',
      textureEstimate: profile.textureEstimate,
      baselineM07: profile.baselineM07,
      runtimeM08: profile.runtimeM08,
      improvement: profile.improvement
    };
    writeFileSync(PROFILE_PATH_M08, JSON.stringify(m08Only, null, 2));
    writeFileSync(PROFILE_PATH_M09, output);
  }
  process.stdout.write(output);
  if (profile.runtimeM08.triangleCount > 40000 || profile.runtimeM08.primitiveDrawCalls > 8) {
    throw new Error('M0.8 static geometry/material budget exceeded.');
  }
  if (profile.runtimeM09.triangleCount > 42000 || profile.runtimeM09.primitiveDrawCalls > 8) {
    throw new Error('M0.9 static geometry/material budget exceeded: ' +
      profile.runtimeM09.triangleCount + ' triangles / ' + profile.runtimeM09.primitiveDrawCalls + ' primitive submissions.');
  }
}
