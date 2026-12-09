/** Creates a camera-mounted, abstract Arc Pulse focus device for the game view. */
export function createPulseEmitter({ BABYLON, scene, camera }) {
  if (!BABYLON?.MeshBuilder || !BABYLON?.TransformNode || !scene || !camera) {
    throw new TypeError('A Babylon.js scene, camera and MeshBuilder are required.');
  }

  const root = new BABYLON.TransformNode('arc-pulse-emitter-root', scene);
  root.parent = camera;
  root.position.set(0.39, -0.29, 0.66);
  root.rotation.set(-0.12, 0.10, -0.16);

  const frameMaterial = new BABYLON.StandardMaterial('arc-pulse-frame-material', scene);
  frameMaterial.diffuseColor = new BABYLON.Color3(0.035, 0.095, 0.105);
  frameMaterial.emissiveColor = new BABYLON.Color3(0.035, 0.17, 0.17);
  frameMaterial.specularColor = new BABYLON.Color3(0.20, 0.32, 0.32);
  frameMaterial.specularPower = 30;

  const coreMaterial = new BABYLON.StandardMaterial('arc-pulse-core-material', scene);
  coreMaterial.diffuseColor = new BABYLON.Color3(0.10, 0.35, 0.34);
  coreMaterial.emissiveColor = new BABYLON.Color3(0.07, 0.43, 0.43);
  coreMaterial.specularColor = new BABYLON.Color3(0.32, 0.44, 0.42);
  coreMaterial.specularPower = 48;

  const ring = BABYLON.MeshBuilder.CreateTorus('arc-pulse-focus-ring', {
    diameter: 0.44, thickness: 0.045, tessellation: 20
  }, scene);
  ring.parent = root;
  ring.position.z = 0.035;
  ring.material = frameMaterial;
  ring.isPickable = false;

  const core = BABYLON.MeshBuilder.CreateSphere('arc-pulse-energy-core', {
    diameter: 0.145, segments: 8
  }, scene);
  core.parent = root;
  core.position.z = 0.055;
  core.material = coreMaterial;
  core.isPickable = false;

  const vector = (x, y, z) => new BABYLON.Vector3(x, y, z);
  const cage = BABYLON.MeshBuilder.CreateLineSystem('arc-pulse-cage', {
    lines: [
      [vector(-0.29, -0.25, 0), vector(0.29, -0.25, 0), vector(0.29, 0.25, 0),
        vector(-0.29, 0.25, 0), vector(-0.29, -0.25, 0)],
      [vector(-0.29, 0, 0), vector(-0.18, 0, 0.025), vector(0, 0, 0.035),
        vector(0.18, 0, 0.025), vector(0.29, 0, 0)],
      [vector(-0.16, -0.25, 0), vector(-0.09, -0.16, 0.02)],
      [vector(0.16, -0.25, 0), vector(0.09, -0.16, 0.02)],
      [vector(-0.16, 0.25, 0), vector(-0.09, 0.16, 0.02)],
      [vector(0.16, 0.25, 0), vector(0.09, 0.16, 0.02)]
    ]
  }, scene);
  cage.parent = root;
  cage.color = new BABYLON.Color3(0.28, 0.62, 0.60);
  cage.alpha = 0.92;
  cage.isPickable = false;

  let flashUntil = 0;
  const clock = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const remaining = Math.max(0, flashUntil - clock());
    const pulse = remaining / 105;
    coreMaterial.emissiveColor.set(
      0.07 + pulse * 0.17,
      0.43 + pulse * 0.38,
      0.43 + pulse * 0.36
    );
  });

  return {
    root,
    discharge() { flashUntil = clock() + 105; },
    dispose() {
      scene.onBeforeRenderObservable.remove(observer);
      root.dispose(false, false);
      frameMaterial.dispose();
      coreMaterial.dispose();
    }
  };
}
