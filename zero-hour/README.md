# ZERO HOUR — Babylon.js browser build (M0.3)

ZERO HOUR is a small local browser practice prototype. M0.3 replaces the hand-written raw-WebGL renderer with Babylon.js and imports an original, material-separated glTF 2.0 industrial training-bay environment.

## Requirements

- Node.js 18.20.8 or newer
- npm 10 or newer
- A browser and graphics driver that expose WebGL 1
- Internet access for the first npm install, unless the two npm packages are already cached

## Install and run

From this directory:

```sh
npm install
npm test
npm run check
npm start
```

Open `http://127.0.0.1:8080`. Babylon.js and its glTF loader are installed locally by npm and served from `node_modules`; the running game does not fetch the engine from a third-party CDN. The server exposes only the two required engine bundle paths and the public game assets.

## Controls

- `W A S D`: move relative to camera yaw
- Mouse: look up/down/left/right
- Right mouse + move: look fallback when Pointer Lock is unavailable
- Left click: activate the fictional Arc Pulse target-practice interaction
- `Esc`: release Pointer Lock / pause

The camera's vertical input sign is inverted exactly once in `InputController.applyMouseDelta()`. Pointer Lock and right-mouse fallback share the same sensitivity and pitch clamp. Input state is cleared on focus loss and tab visibility loss.

## M0.3 renderer and environment

- Renderer: Babylon.js 9.38.1, configured to create WebGL 1 only. WebGL 2 is deliberately disabled so the tested renderer path matches the legacy graphics requirement.
- Asset pipeline: Babylon.js glTF loader imports `public/assets/training-bay.gltf`, an original locally stored glTF 2.0 scene with separate material meshes.
- Environment: enclosed industrial training bay with segmented wall cladding, reinforced structural frames, overhead ducts and pipe runs, service lights, louvred ventilation, framed rolling doors, a control station, floor panel seams and safety markings, plus the existing cover layout.
- Materials: small 128×128 repeatable canvas textures for concrete, floor plating, brushed metal, painted metal, rubber, warning paint, signal panels and dark metal. These are stylised procedural materials, not scanned photo textures.
- Lighting: one hemispheric light and one directional light; no real-time shadows, SSAO, bloom, PBR post-processing, WebGPU or WebGL 2-only features.
- Performance profile: antialiasing off, fixed 0.5 internal render scale, low-cost standard materials, static imported mesh world matrices and no physics engine.

The environment is now an imported asset rather than a long list of runtime cube calls. It is still a custom low-poly game environment, not photorealistic art or CS2/Valorant-level content. Character models, animation, sound, multiplayer, server-authoritative gameplay, round progression and a production asset library are not implemented.

## Verification status

The CI workflow installs the pinned npm packages, runs Node tests and opens the game in headless Chromium with SwiftShader. The browser smoke test checks WebGL 1, Babylon's reported WebGL version, glTF import, scene rendering, start/pause and uncaught browser errors.

A passing SwiftShader check is not a GMA 3100 test. Windows 8.1 browser compatibility, the installed Intel driver, actual target-PC frame rate, visual quality on the physical monitor and memory use remain unverified. Do not interpret the in-game FPS counter or CI result as a target-PC performance guarantee.

## Scope

This remains a local practice prototype, not a complete multiplayer FPS. The targets and Arc Pulse are fictional arcade elements. The old `materials.js` and `geometry.js` modules remain only for their isolated regression tests; the Babylon renderer does not use the old raw-WebGL pipeline.
