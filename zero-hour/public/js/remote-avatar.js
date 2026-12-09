/**
 * Low-poly industrial-operator silhouette for remote multiplayer players.
 * Body and head assemblies are each merged to preserve the old two-mesh/player
 * draw-call footprint when Babylon's Mesh.MergeMeshes is available.
 */
export function createRemoteAvatarModel({ BABYLON, scene, id, bodyMaterial, headMaterial } = {}) {
  if (!BABYLON?.TransformNode || !BABYLON?.MeshBuilder || !scene ||
      !bodyMaterial || !headMaterial) {
    throw new TypeError('Remote avatar requires Babylon, a scene and both materials.');
  }

  const suffix = String(id ?? 'unknown');
  const root = new BABYLON.TransformNode('remote-player-' + suffix, scene);
  const bodyParts = [];
  const headParts = [];

  const addPart = (collection, mesh, name, x, y, z, rotationZ = 0, scaleY = 1) => {
    mesh.name = name + '-' + suffix;
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotationZ;
    if (mesh.scaling) mesh.scaling.y = scaleY;
    mesh.isPickable = false;
    collection.push(mesh);
    return mesh;
  };

  // Torso and hip shell.
  addPart(bodyParts, BABYLON.MeshBuilder.CreateCapsule('operator-torso', {
    height: 0.90, radius: 0.235, tessellation: 8, subdivisions: 1
  }, scene), 'remote-body-torso', 0, 1.13, 0);
  addPart(bodyParts, BABYLON.MeshBuilder.CreateBox('operator-hip-shell', {
    width: 0.43, height: 0.25, depth: 0.29
  }, scene), 'remote-body-hips', 0, 0.65, 0);

  // Arms are simple vertical padded forms, not action or weapon-operation poses.
  addPart(bodyParts, BABYLON.MeshBuilder.CreateCapsule('operator-left-arm', {
    height: 0.74, radius: 0.105, tessellation: 6, subdivisions: 1
  }, scene), 'remote-body-left-arm', -0.34, 0.99, 0, -0.10);
  addPart(bodyParts, BABYLON.MeshBuilder.CreateCapsule('operator-right-arm', {
    height: 0.74, radius: 0.105, tessellation: 6, subdivisions: 1
  }, scene), 'remote-body-right-arm', 0.34, 0.99, 0, 0.10);

  // Two legs and broad utility boots give the avatar a readable grounded stance.
  addPart(bodyParts, BABYLON.MeshBuilder.CreateCapsule('operator-left-leg', {
    height: 0.74, radius: 0.13, tessellation: 6, subdivisions: 1
  }, scene), 'remote-body-left-leg', -0.14, 0.36, 0);
  addPart(bodyParts, BABYLON.MeshBuilder.CreateCapsule('operator-right-leg', {
    height: 0.74, radius: 0.13, tessellation: 6, subdivisions: 1
  }, scene), 'remote-body-right-leg', 0.14, 0.36, 0);
  addPart(bodyParts, BABYLON.MeshBuilder.CreateBox('operator-left-boot', {
    width: 0.25, height: 0.14, depth: 0.34
  }, scene), 'remote-body-left-boot', -0.14, 0.09, 0.035);
  addPart(bodyParts, BABYLON.MeshBuilder.CreateBox('operator-right-boot', {
    width: 0.25, height: 0.14, depth: 0.34
  }, scene), 'remote-body-right-boot', 0.14, 0.09, 0.035);

  // Neutral head with a compact hard-hat dome; same material keeps one draw call.
  addPart(headParts, BABYLON.MeshBuilder.CreateSphere('operator-head', {
    diameter: 0.34, segments: 8
  }, scene), 'remote-head-face', 0, 1.62, 0);
  addPart(headParts, BABYLON.MeshBuilder.CreateSphere('operator-hardhat', {
    diameter: 0.42, segments: 8
  }, scene), 'remote-head-hardhat', 0, 1.81, 0, 0, 0.48);

  const attachAssembly = (parts, meshName, material) => {
    let merged = null;
    if (BABYLON.Mesh && typeof BABYLON.Mesh.MergeMeshes === 'function') {
      for (const part of parts) part.computeWorldMatrix?.(true);
      try {
        merged = BABYLON.Mesh.MergeMeshes(parts, true, true, undefined, false);
      } catch {
        merged = null;
      }
    }
    if (merged) {
      merged.name = meshName + '-' + suffix;
      merged.material = material;
      merged.isPickable = false;
      merged.parent = root;
      return;
    }
    // Compatibility fallback: retain every component if mesh merging is not available.
    for (const part of parts) {
      part.material = material;
      part.parent = root;
    }
  };

  attachAssembly(bodyParts, 'remote-body', bodyMaterial);
  attachAssembly(headParts, 'remote-head', headMaterial);
  root.metadata = { avatarType: 'industrial-operator', team: null };
  return root;
}
