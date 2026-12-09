/** Creates a compact, camera-mounted Arc Pulse focus device for the game view. */
export function createPulseEmitter({ BABYLON, scene, camera }) {
  if (!BABYLON?.MeshBuilder || !BABYLON?.TransformNode || !scene || !camera) {
    throw new TypeError('A Babylon.js scene, camera and MeshBuilder are required.');
  }

  const root = new BABYLON.TransformNode('arc-pulse-emitter-root', scene);
  root.parent = camera;
  root.position.set(0.47, -0.31, 0.86);
  root.rotation.set(-0.10, 0.08, -0.12);
  root.setEnabled(false);

  const frameMaterial = new BABYLON.StandardMaterial('arc-pulse-frame-material', scene);
  frameMaterial.diffuseColor = new BABYLON.Color3(0.035, 0.095, 0.105);
  frameMaterial.emissiveColor = new BABYLON.Color3(0.025, 0.085, 0.09);
  frameMaterial.specularColor = new BABYLON.Color3(0.20, 0.32, 0.32);
  frameMaterial.specularPower = 28;

  const coreMaterial = new BABYLON.StandardMaterial('arc-pulse-core-material', scene);
  coreMaterial.diffuseColor = new BABYLON.Color3(0.10, 0.35, 0.34);
  coreMaterial.emissiveColor = new BABYLON.Color3(0.055, 0.30, 0.30);
  coreMaterial.specularColor = new BABYLON.Color3(0.32, 0.44, 0.42);
  coreMaterial.specularPower = 42;

  const housing = BABYLON.MeshBuilder.CreateBox('arc-pulse-housing', {
    width: 0.31, height: 0.15, depth: 0.26
  }, scene);
  housing.parent = root;
  housing.position.z = -0.045;
  housing.material = frameMaterial;
  housing.isPickable = false;

  const leftCoil = BABYLON.MeshBuilder.CreateBox('arc-pulse-left-coil', {
    width: 0.055, height: 0.115, depth: 0.18
  }, scene);
  leftCoil.parent = root;
  leftCoil.position.set(-0.19, 0, -0.025);
  leftCoil.material = frameMaterial;
  leftCoil.isPickable = false;

  const rightCoil = BABYLON.MeshBuilder.CreateBox('arc-pulse-right-coil', {
    width: 0.055, height: 0.115, depth: 0.18
  }, scene);
  rightCoil.parent = root;
  rightCoil.position.set(0.19, 0, -0.025);
  rightCoil.material = frameMaterial;
  rightCoil.isPickable = false;

  const focusRing = BABYLON.MeshBuilder.CreateTorus('arc-pulse-focus-ring', {
    diameter: 0.27, thickness: 0.032, tessellation: 18
  }, scene);
  focusRing.parent = root;
  focusRing.position.z = 0.105;
  focusRing.material = frameMaterial;
  focusRing.isPickable = false;

  const core = BABYLON.MeshBuilder.CreateSphere('arc-pulse-energy-core', {
    diameter: 0.085, segments: 8
  }, scene);
  core.parent = root;
  core.position.z = 0.12;
  core.material = coreMaterial;
  core.isPickable = false;

  const lowerMarker = BABYLON.MeshBuilder.CreateBox('arc-pulse-lower-indicator', {
    width: 0.075, height: 0.012, depth: 0.018
  }, scene);
  lowerMarker.parent = root;
  lowerMarker.position.set(0, -0.095, -0.01);
  lowerMarker.material = coreMaterial;
  lowerMarker.isPickable = false;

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
