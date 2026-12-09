/** Creates a compact, camera-mounted Arc Pulse focus device for the game view. */
export function createPulseEmitter({ BABYLON, scene, camera }) {
  if (!BABYLON?.MeshBuilder || !BABYLON?.TransformNode || !scene || !camera) {
    throw new TypeError('A Babylon.js scene, camera and MeshBuilder are required.');
  }

  const root = new BABYLON.TransformNode('arc-pulse-emitter-root', scene);
  root.parent = camera;
  root.position.set(0.48, -0.32, 0.94);
  root.rotation.set(-0.10, 0.08, -0.12);
  root.scaling.set(0.65, 0.65, 0.65);
  root.setEnabled(false);

  const frameMaterial = new BABYLON.StandardMaterial('arc-pulse-frame-material', scene);
  frameMaterial.diffuseColor = new BABYLON.Color3(0.035, 0.095, 0.105);
  frameMaterial.emissiveColor = new BABYLON.Color3(0.03, 0.12, 0.13);
  frameMaterial.specularColor = new BABYLON.Color3(0.20, 0.32, 0.32);
  frameMaterial.specularPower = 28;

  const coreMaterial = new BABYLON.StandardMaterial('arc-pulse-core-material', scene);
  coreMaterial.diffuseColor = new BABYLON.Color3(0.10, 0.35, 0.34);
  coreMaterial.emissiveColor = new BABYLON.Color3(0.065, 0.36, 0.36);
  coreMaterial.specularColor = new BABYLON.Color3(0.32, 0.44, 0.42);
  coreMaterial.specularPower = 42;

  const housing = BABYLON.MeshBuilder.CreateBox('arc-pulse-housing', {
    width: 0.31, height: 0.15, depth: 0.26
  }, scene);
  housing.parent = root;
  housing.position.z = -0.045;
  housing.material = frameMaterial;
  housing.isPickable = false;

  const focusRing = BABYLON.MeshBuilder.CreateTorus('arc-pulse-focus-ring', {
    diameter: 0.27, thickness: 0.032, tessellation: 18
  }, scene);
  focusRing.parent = root;
  // The first-person camera views along local +Z, so negative Z is the
  // camera-facing side of the housing.
  focusRing.position.z = -0.215;
  // Babylon's torus lies in its local XZ plane by default. Rotate it onto
  // the camera-facing XY plane so it reads as a focus ring, not an edge-on bar.
  focusRing.rotation.x = Math.PI / 2;
  focusRing.material = frameMaterial;
  focusRing.isPickable = false;

  const core = BABYLON.MeshBuilder.CreateSphere('arc-pulse-energy-core', {
    diameter: 0.085, segments: 8
  }, scene);
  core.parent = root;
  // Keep the energy core in front of the housing's near face.
  core.position.z = -0.235;
  core.material = coreMaterial;
  core.isPickable = false;

  let flashUntil = 0;
  const clock = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const pulse = Math.max(0, flashUntil - clock()) / 105;
    coreMaterial.emissiveColor.set(
      0.055 + pulse * 0.13,
      0.30 + pulse * 0.32,
      0.30 + pulse * 0.31
    );
    frameMaterial.emissiveColor.set(
      0.025 + pulse * 0.075,
      0.085 + pulse * 0.18,
      0.09 + pulse * 0.18
    );
  });

  return {
    root,
    setVisible(visible) { root.setEnabled(Boolean(visible)); },
    discharge() { flashUntil = clock() + 105; },
    dispose() {
      scene.onBeforeRenderObservable.remove(observer);
      root.dispose(false, false);
      frameMaterial.dispose();
      coreMaterial.dispose();
    }
  };
}
